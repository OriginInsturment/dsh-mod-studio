import test from 'node:test'
import assert from 'node:assert/strict'
import {make} from './recognition-fixture.mjs'
import {checkAnswers,modelSource} from '../src/ai-document.mjs'
import {rememberAudit} from '../src/insight-protocol.mjs'
import {rulesForItem} from '../src/rule-evidence.mjs'
import {pageKey,savePage} from '../src/recognition-cache.mjs'
import {hash,ledgerFor} from '../src/review-store.mjs'
import {formulaPreview} from '../src/shell/insight-formula.mjs'
import {recognitionEstimate} from '../src/recognition-batches.mjs'
import {auditNotes} from '../src/shell/recognition.mjs'

const card=(name,line,end=line,fields=[])=>({kind:'cards',name,line,end,fields,parts:[],behaviors:[],insights:[]})
const fact=(kind,text,lines)=>({kind,text,lines,target:'',origin:'explicit'})
const token={kind:'mechanism',name:'晶化',line:1,end:2,parts:[],fields:[],behaviors:[],
  insights:[fact('rule','仅在尚有水晶时结算',[2,4]),fact('formula','伤害 = 12 + 水晶数 × 2',[2])]}
const manuscript='晶化\n伤害 = 12 + 水晶数 × 2\n其他规则\n没有水晶时不触发晶化'
test('终审补足条件但漏掉第二个动作时必须核对',()=>{
  const quote='若有冰霜，抽一张牌，然后清空冰霜。'
  const doc={id:'d',content:'晶化\n'+quote}
  const prior={line:2,quote,trigger:'',actions:['抽一张牌','清空冰霜'],dependencies:[],
    origin:'explicit',cleanup:'',condition:{op:'unknown',text:'',keys:[]},assets:[]}
  const first={...token,insights:[],behaviors:[prior]}
  const before=checkAnswers([doc],{items:[first]},true,true)[0].parsed.items
  const current={...first,behaviors:[{...prior,actions:['抽一张牌'],condition:{op:'all',text:'有冰霜',keys:['冰霜']}}]}
  const audit={before,unsent:[],themes:[]}
  const [answer]=checkAnswers([doc],rememberAudit({items:[current]},[audit]),true,true)
  assert.equal(answer.parsed.items[0].insights?.[0].kind,'question')
  assert.match(answer.parsed.items[0].insights[0].text,/清空冰霜/)
})
test('行为拆分不能丢失条件或清理，完整拆句无需再问',()=>{
  const doc={id:'d',content:'晶化\n回合开始时获得标记，回合结束时清空标记'}
  const b=(quote,trigger,action,cleanup='')=>({line:2,quote,trigger,actions:action?[action]:[],dependencies:[],
    origin:'explicit',cleanup,condition:{op:'unknown',text:'',keys:[]},assets:[]})
  const first=b('回合开始时获得标记，','回合开始时','获得标记')
  const last=b('回合结束时清空标记','回合结束时','','清空标记')
  const merged=b(first.quote+last.quote,first.trigger,'获得标记','清空标记')
  const audit={before:[{...token,modelEvidence:{fields:[]},insights:[],behaviors:[merged]}],unsent:[],themes:[]}
  const parse=behaviors=>checkAnswers([doc],rememberAudit({items:[{...token,insights:[],behaviors}]},[audit]),true,true)[0].parsed
  assert.deepEqual(parse([first,last]).warnings,[])
  assert.equal(parse([first,{...last,cleanup:''}]).items[0].insights[0].kind,'question')
})
test('已存在的暂缓只记一次，含制表符的引文生成核对提示后仍可回读',()=>{
  const quote='回合结束时\t清空层数。'
  const doc={id:'doc',content:'晶化\n'+quote}
  const deferred=fact('deferred','晶化暂缓',[1,2])
  const first={...token,insights:[],behaviors:[{line:2,quote,trigger:'回合结束时',actions:['清空层数'],dependencies:[],
    origin:'explicit',cleanup:'',condition:{op:'always',text:'',keys:[]},assets:[]}]}
  const before=checkAnswers([doc],{items:[first]},true,true)[0].parsed.items
  const fresh={...token,insights:[{...deferred,origin:'inferred'}]}
  const reply=rememberAudit({items:[fresh]},[{before,unsent:[],themes:[{name:'晶化',line:1,insights:[deferred]}]}])
  const {items}=checkAnswers([doc],reply,true,true)[0].parsed
  assert.equal(items[0].insights.filter(i=>i.kind==='deferred').length,1)
  assert.ok(items[0].insights.some(i=>i.kind==='question'&&!i.text.includes('\t')))
  assert.ok(modelSource(doc,items[0],new Map(),items).source)
})
async function load(content){
  const f=await make(1),{w,root,store,ids}=f,doc=w.docs[0]
  doc.content=content
  await f.save()
  const read=()=>ledgerFor(store,root)
  async function preview(items,audit){
    const ledger=await read(),seq=++ledger.seq,mode='deep'
    const settings={transport:'desktop',model:'gpt-6.3-astra',effort:'high',instructionHash:'',evidence:2,insights:1}
    const digest=hash([[doc.id,doc.title,doc.content,doc.status]])
    const input={docId:doc.id,key:pageKey(root,'ExampleMod',doc,settings,mode,digest)}
    const requestId='r'+seq,batchId='model-'+requestId
    const req={source:'model',modId:'ExampleMod',batchId,requestId,seq,docIds:ids,sendIds:ids,mode,
      settings,inputs:[input],groups:[{groupId:1,docIds:ids}],pages:[],failures:[]}
    const [reply]=checkAnswers([doc],audit?rememberAudit({items},[audit]):{items},true,true)
    assert.ok(reply.parsed,reply.message)
    if(reply.message)req.failures.push({docId:doc.id,message:reply.message})
    savePage(req,input,1,reply.parsed)
    req.view={refs:[{docId:doc.id,requestId,signature:req.pages[0].signature}],designDigest:digest}
    req.signature=hash([batchId,req.view.refs,digest])
    ledger.requests.push(req)
    await store.save(root,ledger)
    return f.inspect({batchId})
  }
  async function withdraw(result){
    const plan=await f.ok('review-undo-plan',{batchId:result.report.batchId})
    return f.ok('review-undo-apply',{confirm:true,token:plan.token})
  }
  return {...f,preview,withdraw,read}
}

test('跨段机制结论随原句保存，二次仅更新分析，撤回后完整恢复',async()=>{
  const f=await load(manuscript)
  const a=await f.preview([token])
  const first=await f.apply(a,...a.rows)
  const [saved]=first.workspace.items
  assert.equal(saved.insights.length,2)
  assert.deepEqual(saved.insightSources,[{line:2,text:'伤害 = 12 + 水晶数 × 2'},{line:4,text:'没有水晶时不触发晶化'}])
  assert.equal(formulaPreview(saved.insights[1].text).calculate({水晶数:6}),24)
  const b=await f.preview([{...token,insights:[...token.insights,fact('test','水晶数为 6 时伤害为 24',[2])]}])
  assert.equal(b.rows[0].status,'evidence')
  const second=await f.apply(b,...b.rows)
  assert.equal(second.workspace.items[0].insights.length,3)
  assert.deepEqual((await f.withdraw(second)).workspace.items,[saved])
})

test('必填齐全的起始牌一次确认直接保存，数量行与定义同进同退',async()=>{
  const f=await load('初始卡组\n打击x4\n初始卡牌\n打击\n1费 攻击')
  const rows=[card('打击',2),card('打击',4,5,[{key:'type',value:'攻击',line:5},{key:'cost',value:'1',line:5}])]
  const view=await f.preview(rows)
  assert.equal(view.rows.length,1)
  const result=await f.apply(view,...view.rows)
  const ledger=await f.read()
  assert.equal(ledger.pending.length,0)
  assert.equal(result.report.results[0].action,'create')
  const saved=result.drafts.cards.find(p=>p.uid===result.report.results[0].uid)
  assert.equal(saved.starterCount,4)
  assert.equal(saved.starter,false)
  assert.equal(ledger.processed[0].mergedIds.length,1)
  const undone=await f.withdraw(result)
  assert.ok(!undone.drafts.cards.some(p=>p.uid===saved.uid))
  assert.equal((await f.read()).processed.length,0)
  assert.equal((await f.read()).pending.length,0)
})

test('确认前分批估算不计缓存，终审前的公式可见但不是可执行字段',()=>{
  const args={options:{transport:'cli',mode:'deep'},docs:[{id:'a',content:Array(65).fill('甲').join('\n')},
    {id:'b',content:'乙'},{id:'c',content:'未发送'}],sendIds:['a','b'],reuseIds:['c']}
  assert.equal(recognitionEstimate(args),'预计 7 次模型请求 · 跨稿引用仅在本地核对 · 缓存稿件不发送')
  assert.match(recognitionEstimate({...args,options:{transport:'chat',mode:'deep'}}),/共同终审/)
  assert.match(recognitionEstimate({...args,options:{transport:'chat',mode:'quick'}}),/不做独立终审/)
  assert.deepEqual(auditNotes({previous:token.insights}),token.insights.map(i=>i.text))
  assert.deepEqual(auditNotes({previous:token}),token.insights.map(i=>i.text))
})

test('必填齐的预设直接保存，保留机制疑问、描述与未确认状态，缺项留待补全',async()=>{
  const f=await load('微光\n初始生命：65\n初始金币：88\n普通卡牌\n星火\n1费 攻击\n造成6点伤害\n能量不足时如何结算？\n余烬\n技能\n结霜\n每回合获得1点格挡')
  const field=(key,value,line)=>({key,value,line})
  const complete={...card('星火',5,8,[field('cost','1',6),field('type','攻击',6),field('damage','6',7),field('description','造成6点伤害',7)]),
    insights:[fact('question','能量不足时如何结算？',[8])]}
  const hero={...card('微光',1,3,[field('maxHp','65',2),field('startingGold','88',3)]),kind:'character'}
  const power={...card('结霜',11,12,[field('description','每回合获得1点格挡',12)]),kind:'powers'}
  const view=await f.preview([hero,complete,card('余烬',9,10,[field('type','技能',10)]),power])
  assert.deepEqual(view.rows.map(r=>r.status),['new','new','pending','new'])
  assert.equal((await f.read()).bindings.length,0)
  assert.equal((await f.call('review-apply',{token:view.token,decisions:view.rows.map(r=>({id:r.id}))})).ok,false)
  const result=await f.apply(view,...view.rows)
  assert.deepEqual(result.report.results.map(r=>r.action),['create','create','pending','create'])
  assert.equal(result.pending.length,1)
  assert.equal(result.pending[0].name,'余烬')
  assert.ok(result.drafts.characters.some(p=>p.title==='微光'&&p.maxHp===65))
  assert.notEqual(result.drafts.character?.title,'微光')
  assert.ok(result.drafts.powers.some(p=>p.title==='结霜'))
  const saved=result.drafts.cards.find(p=>p.title==='星火')
  assert.equal(saved.damage,6)
  assert.equal(saved.description,'造成6点伤害')
  assert.equal(saved.descriptionManual,true)
  assert.equal(result.report.results[1].pendingId,null)
  const rule=rulesForItem(f.docs[0],result.workspace.items.find(i=>i.name==='星火')).find(r=>r.topic==='question')
  assert.ok(rule)
  assert.equal((await f.read()).bindings.find(b=>b.name==='星火').uid,saved.uid)
  const undone=await f.withdraw(result)
  assert.equal(undone.workspace.items.length,0)
  assert.ok(!undone.drafts.cards.some(p=>p.uid===saved.uid))
  assert.equal(undone.pending.length,0)
})

test('重提补齐费用后保留原待补全 UID 与手填类名，撤回仅还原该批',async()=>{
  const f=await load('普通卡牌\n星火\n1费 技能')
  const type={key:'type',line:3,value:'技能'},cost={key:'cost',line:3,value:'1'}
  const first=await f.preview([card('星火',2,3,[type])])
  const [old]=(await f.apply(first,...first.rows)).pending
  await f.ok('review-progress',{pendingId:old.id,revision:old.revision,patch:{className:'OwnStarCard'}})
  const view=await f.preview([card('星火',2,3,[type,cost])])
  const result=await f.apply(view,...view.rows)
  assert.equal(result.pending.length,0)
  assert.ok(result.drafts.cards.some(p=>p.uid===old.id&&p.className==='OwnStarCard'&&p.cost===1))
  const reverted=await f.withdraw(result)
  assert.equal(reverted.pending[0].id,old.id)
  assert.equal(reverted.pending[0].values.className,'OwnStarCard')
  assert.ok(!reverted.drafts.cards.some(p=>p.uid===old.id))
})

test('同组先古途径确认后随关系保存，不是稀有度或自动批准的游戏代码',async()=>{
  const f=await load('初始遗物：铜环\n初始升级遗物：金环')
  const rows=['铜环','金环'].map((name,i)=>({...card(name,i+1),kind:'relics'}))
  const first=await f.preview(rows)
  const decisions=first.rows.map(r=>({id:r.id,ancient:true}))
  const applied=await f.ok('review-apply',{token:first.token,confirm:true,decisions})
  assert.equal(applied.workspace.items.length,2)
  for(const i of applied.workspace.items){
    assert.equal(i.recognitionRelations.upgradeEvent.act,2)
    assert.equal(i.recognitionRelations.upgradeEvent.source,'ancient')
    assert.equal(i.recognitionRelations.upgradeCandidate,undefined)
  }
  assert.equal((await f.read()).pending.length,2)
  const replay=await f.preview(rows)
  assert.ok(replay.rows.every(r=>r.relations?.upgradeEvent?.basis==='convention'))
})

test('重提含复杂目标的待补全项，补齐费用后保存并保留原文',async()=>{
  const f=await load('普通卡牌\n星火\n1费 攻击\n随机目标造成6点伤害')
  const fields=[{key:'type',line:3,value:'攻击'},{key:'target',line:4,value:'随机目标'},
    {key:'description',line:4,value:'随机目标造成6点伤害'}]
  const first=await f.preview([card('星火',2,4,fields)])
  const [entry]=(await f.apply(first,...first.rows)).pending
  const second=await f.preview([card('星火',2,4,[...fields,{key:'cost',line:3,value:'1'}])])
  assert.equal(second.rows[0].status,'new')
  const result=await f.apply(second,...second.rows)
  assert.equal(result.pending.length,0)
  assert.ok(result.drafts.cards.some(p=>p.uid===entry.id&&p.descriptionManual))
})

test('直接保存后再次识别可更新卡组份数和说明，不会自动加入角色',async()=>{
  const f=await load('初始卡组\n打击x4\n初始卡牌\n打击\n1费 攻击\n造成6点伤害')
  const fields=[{key:'type',value:'攻击',line:5},{key:'cost',value:'1',line:5}]
  const first=await f.preview([card('打击',2),card('打击',4,6,fields)])
  const one=await f.apply(first,...first.rows)
  f.w.items=one.workspace.items
  f.docs[0].content=f.docs[0].content.replace('x4','x6')
  await f.save()
  const second=await f.preview([card('打击',2),card('打击',4,6,[...fields,{key:'description',value:'造成6点伤害',line:6}])])
  assert.equal(second.rows[0].fields.find(f=>f.key==='starterCount').incoming,6)
  const result=await f.apply(second,...second.rows)
  const saved=result.drafts.cards.find(p=>p.uid===one.report.results[0].uid)
  assert.deepEqual([saved.starterCount,saved.starter,saved.descriptionManual],[6,false,true])
})

test('终审删除的暂缓、问题和例外必须留在规则复核，不污染另一条目',async()=>{
  const f=await load(manuscript+'\n冰冻')
  const doc=f.docs[0]
  const prior={...token,insights:[...token.insights,
    fact('deferred','特殊形态暂缓',[1,4]),fact('exception','零水晶例外',[2,4])]}
  const [before]=checkAnswers([doc],{items:[prior]},true,true)
  const audit={before:before.parsed.items,unsent:[],themes:[
    {name:'晶化',line:1,insights:[fact('question','是否只触发一次？',[1,2])]}]}
  const fresh={...token,insights:[]}
  const independent={...token,line:5,end:5,name:'冰冻',insights:[]}
  const [result]=checkAnswers([doc],rememberAudit({items:[fresh,independent]},[audit]),true,true)
  assert.ok(result.parsed.items[0].insights?.some(x=>x.kind==='deferred'))
  assert.equal(result.parsed.items[1].insights,undefined)
  assert.ok(modelSource(doc,result.parsed.items[0],new Map(),result.parsed.items).source)
  const preview=await f.preview([fresh,independent],audit)
  const saved=await f.apply(preview,...preview.rows)
  const rules=rulesForItem(doc,saved.workspace.items.find(i=>i.name==='晶化'))
  assert.ok(rules.some(r=>r.topic==='deferred'))
  assert.ok(rules.some(r=>r.topic==='question'&&r.insights[0].text.includes('是否只触发一次')))
  assert.ok(rules.some(r=>r.topic==='question'&&r.insights[0].text.includes('零水晶例外')))
})

test('重识别不能静默消除仍有原文依据的暂缓项和玩法问题',async()=>{
  const f=await load(manuscript)
  const first=await f.preview([{...token,insights:[...token.insights,
    fact('deferred','特殊形态暂缓',[1,4]),fact('question','是否保留？',[1])]}])
  await f.apply(first,...first.rows)
  const next=await f.preview([token])
  assert.equal(next.rows[0].status,'blocked')
  assert.match(next.rows[0].reason,/暂缓|待决定/)
})

test('生成牌从仅设计转待补全，手填值与本稿确认可回读',async()=>{
  const f=await load('普通卡牌\n水星\n生成一张碎片。\n碎片\n1费 技能')
  const items=[card('水星',2,3),card('碎片',4,5,[{key:'cost',line:5,value:'1'}])]
  const first=await f.preview(items)
  await f.apply(first,first.rows[1])
  assert.equal((await f.read()).pending.length,0)
  const second=await f.preview(items)
  await f.ok('review-apply',{token:second.token,confirm:true,decisions:[{id:second.rows[1].id,poolConfirmed:true}]})
  const [entry]=(await f.read()).pending
  assert.equal(entry.values.cost,1)
  assert.equal(entry.values.rarity,'')
  await f.ok('review-progress',{pendingId:entry.id,revision:entry.revision,patch:{cost:7}})
  const final=await f.preview(items)
  assert.equal(final.rows[1].status,'same')
  assert.equal(final.rows[1].pending.cost,7)
  assert.equal(final.rows[1].targetUid,entry.id)
})
