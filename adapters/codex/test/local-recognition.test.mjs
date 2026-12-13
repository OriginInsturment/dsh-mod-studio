import test from 'node:test'
import assert from 'node:assert/strict'
import {workflowFixture} from './fixtures.mjs'
import {designDigest} from '../src/shell/design-model.mjs'
import {liveOutline} from '../src/shell/live-outline.mjs'
import {instantItems} from '../src/shell/instant-items.mjs'
import {readRecord} from '../src/project-data.mjs'
import {reviewRows,resolveRow} from '../src/shell/review-model.mjs'
import {wordXmlToText} from '../../../docx.js'

function preview(content){
  const doc={id:'d',category:'设计',title:'设计稿',content}
  const batch={...instantItems([doc]),source:'local',docIds:['d']}
  return reviewRows({workspace:{docs:[doc],items:[]},batch})
}

test('explicit declarations and names in a card list become drafts, not invented presets or effects',()=>{
  const rows=preview('【卡牌】流云\n费用：0\n类型：技能\n\n卡牌：寒月\n费用：1\n\n## 卡牌\n- 星光\n- 晴天\n- 每回合，抽一张牌。\n## 备注\n- 不能成为卡牌')
  assert.deepEqual(rows.map(r=>[r.name,r.status,resolveRow(r).values.cost]),[
    ['流云','pending',0],['寒月','pending',1],['星光','pending',''],['晴天','pending','']
  ])
  for(const row of rows)assert.equal(resolveRow(row).values.className,'')
})

test('cost, starter rarity, keywords and upgrade are independent, including zero',()=>{
  const [row]=preview('听潮 x3\n初始，技能，保留\n0费1FP\n获得 4 点格挡。\n// 升级：4 => 7')
  const {values,preset}=resolveRow(row)
  assert.deepEqual([values.rarity,values.cost,values.block,values.upgradeBlock,values.keywords],['Basic',0,4,7,['Retain']])
  assert.equal(preset.upgradeBlock,3)
  assert.equal(preset.starter,false)
})

const content='初光 x3\r\n初始，攻击\r\n回旋（每回合只生效一次）\r\n0费 1FP\r\n造成3点伤害\r\n//升级3=>5'
const doc={id:'a',title:'第一册',category:'设计',content}
const w={version:1,items:[],docs:[doc,{...doc,id:'b',content:'## 遗物\n### 夜曲'}]}

test('inline mechanism and card share neither an anchor nor a destination',()=>{
  const outline=liveOutline(doc)
  assert.deepEqual(outline.map(i=>[i.kind,i.name,i.line]),[['cards','初光',1],['mechanism','回旋',3]])
  for(const row of outline)assert.equal(content.replaceAll('\r\n','\n').slice(row.start,row.end),row.excerpt)
  const {items:[card,mechanism]}=instantItems([doc])
  assert.deepEqual(card.mechanisms,[mechanism.id])
  assert.equal(card.facts.fpCost,1)
  assert.equal(card.facts.quantity,3)
  assert.equal(card.facts.upgrade,'3=>5')
})

test('a Markdown entry cannot borrow fields from examples, notes, or another declaration',()=>{
  for(const next of ['~~~js\n类名：Demo\n效果：抽 3 张牌。\n~~~','【卡牌】晚风\n类名：Late\n费用：0\n效果：抽 2 张牌。']){
    const [row]=preview('## 卡牌\n### 追风！\n费用：1\n类型：技能\n'+next)
    assert.equal(row.name,'追风！')
    assert.equal(row.status,'pending')
    const {values}=resolveRow(row)
    assert.deepEqual([values.className,values.cost,values.draw],['',1,''])
    assert.doesNotMatch(row.item.excerpt,/类名|~~~|晚风/)
  }
  assert.equal(preview('## 卡牌\n### 备注\n费用：2\n类型：技能').length,0)
  const [first,second]=preview('## 卡牌\n### 清泉\n费用：1\n类型：技能\n【卡牌】晚风\n费用：0\n类型：技能')
  assert.deepEqual([first,second].map(r=>[r.status,resolveRow(r).values.cost]),[['pending',1],['pending',0]])
})

test('local Markdown requires explicit class before creating a formal preset',()=>{
  const [row]=preview('## 卡牌\n### 晨曦\n类型：技能\n费用：1\n效果：抽1张牌。')
  assert.equal(row.status,'pending')
  assert.equal(resolveRow(row).values.className,'')
})

test('card effects are not a list of names; compact fields can follow a declaration or a heading',()=>{
  assert.deepEqual(preview('## 卡牌\n- 小灯\n- 获得 5 点格挡\n- 造成 3 点伤害\n- 抽 2 张牌').map(r=>r.name),['小灯'])
  for(const name of ['【卡牌】雪落','## 卡牌\n### 雪落']){
    const rows=preview(name+'\n普通，攻击\n1费\n造成8点伤害')
    assert.deepEqual(rows.map(r=>[r.name,r.status,resolveRow(r).values.damage]),[['雪落','pending',8]])
  }
  const [named]=preview('卡牌：照影\n费用：2\n类型：攻击\n稀有度：初始')
  assert.equal(resolveRow(named).values.rarity,'Basic')
})

test('two cards can share one identical mechanism without suppressing either source anchor',()=>{
  const text='山雨\n普通，攻击\n1费\n回旋（每回合只生效一次）\n\n落潮\n普通，技能\n2费\n回旋（每回合只生效一次）'
  assert.equal(liveOutline({...doc,content:text}).length,4)
  const rows=preview(text)
  assert.deepEqual(rows.map(r=>r.status),['pending','design','pending'])
  for(const i of [0,2])assert.deepEqual(rows[i].item.mechanisms,[rows[1].id])
  const different=preview(text.replace('每回合只生效一次','每回合只生效两次'))
  assert.deepEqual(different.filter(r=>r.kind==='mechanism').map(r=>r.status),['blocked','blocked'])
})

test('explicit names allow incomplete compact notes but option costs and classes never escape',()=>{
  for(const name of ['【卡牌】雪落','## 卡牌\n### 雪落']){
    const [draft]=preview(name+'\n普通，攻击\n造成8点伤害')
    assert.equal(draft?.status,'pending')
    assert.deepEqual([resolveRow(draft).values.cost,resolveRow(draft).values.damage],['',8])
    const [unknown]=preview(name+'\n普通，冰霜\n2费\n造成8点伤害')
    assert.deepEqual([unknown?.status,resolveRow(unknown).values.type],['pending',''])
  }
  const [row]=preview('雪落\n普通，技能\n1费\n选项：\n类名：Fake\n0费\n抽1张牌')
  assert.equal(row.status,'pending')
  const values=resolveRow(row).values
  assert.deepEqual([values.cost,values.className,values.draw],[1,'',''])
  assert.match(values.description,/类名：Fake\n0费/)
  const outline=liveOutline({...doc,content:'## 卡牌\n- 小灯\n- 获得 5 点格挡\n- 造成 3 点伤害\n- 抽 2 张牌'})
  assert.deepEqual(outline.map(r=>r.name),['小灯'])
})

test('Word table rows retain physical anchors and use the correct column under a card category',()=>{
  const p=s=>'<w:p><w:t>'+s+'</w:t></w:p>'
  const row=cells=>'<w:tr>'+cells.map(c=>'<w:tc>'+p(c)+'</w:tc>').join('')+'</w:tr>'
  const content=wordXmlToText(p('卡牌')+'<w:tbl>'+row(['费用','名称','类型'])+row(['0','流云','技能'])+row(['1','暮色','攻击'])+'</w:tbl>')
  const docs=[{...doc,content,format:'docx'}]
  const batch={...instantItems(docs),source:'local',docIds:['a']}
  const rows=reviewRows({workspace:{docs,items:[]},batch})
  assert.deepEqual(rows.map(r=>[r.name,r.status,resolveRow(r).values.cost]),[['流云','pending',0],['暮色','pending',1]])
})

test('local inspection is selection-bound, reversible, reusable, and never starts a chat request',async()=>{
  const f=await workflowFixture()
  const run=async(action,args={})=>f.host.dispatch(action,{projectRoot:f.project,...args})
  const ok=async(...args)=>{
    const {body}=await run(...args)
    assert.equal(body.ok,true,body.error?.message)
    return body
  }
  await ok('project-design-save',{kind:'design',name:'workspace',value:w})
  const args={local:true,docIds:['a'],designDigest:await designDigest(w,['a'])}
  assert.equal((await run('review-inspect',{...args,designDigest:'stale'})).status,409)
  const {batch,rows,token}=await ok('review-inspect',args)
  assert.equal(batch.source,'local')
  assert.equal(batch.scope,'selected')
  assert.deepEqual(rows.map(r=>[r.name,r.status]),[['初光','pending'],['回旋','design']])
  assert.deepEqual(await readRecord(f.project,'design','workspace'),w)
  assert.deepEqual((await ok('review-state')).pending,[])
  assert.equal((await ok('review-recognition')).status,'empty')
  const decisions=rows.map(({id})=>({id}))
  assert.equal((await run('review-apply',{token,decisions})).body.ok,false)
  assert.deepEqual(await readRecord(f.project,'design','workspace'),w)
  const after=await ok('review-apply',{token,decisions,confirm:true})
  assert.equal(after.pending.length,1)
  assert.equal(after.pending[0].values.cost,0)
  assert.equal(after.pending[0].values.description,'造成3点伤害')
  assert.equal(after.pending[0].values.damage,3)
  assert.equal(after.pending[0].values.upgradeDamage,5)
  const saved=await readRecord(f.project,'design','workspace')
  assert.deepEqual(saved.docs,w.docs)
  assert.equal(saved.items.length,2)
  assert.deepEqual(saved.items[0].mechanisms,[saved.items[1].id])
  assert.deepEqual((await ok('review-state')).batches.map(x=>x.remaining),[0])
})
