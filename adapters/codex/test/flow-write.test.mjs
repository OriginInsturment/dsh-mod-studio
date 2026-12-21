import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,writeFile,link,unlink} from 'node:fs/promises'
import {join} from 'node:path'
import {workflowFixture} from './fixtures.mjs'
import {freshFlow,defaultScene,describeFlow,methods} from '../src/shell/flow-model.mjs'
import {flowReplacement} from '../src/flow-write.mjs'
import {createHost} from '../src/host.mjs'

const card=['\ufeff// 霜盾 🛡','namespace ExampleMod.Cards;','public sealed class Frost : CardModel','{',
 '    public Frost() : base(1, CardType.Attack, CardRarity.Common, TargetType.AnyEnemy) {}',
 '    protected override async Task OnPlay(PlayerChoiceContext ctx, CardPlay play)',
 '    {','        // 旧逻辑','        await Existing(ctx, play);','    }',
 '    public int Keep => 42;','}',''].join('\r\n')
async function fixture(){
 const f=await workflowFixture('base',true)
 const path='Scripts/Frost.cs',abs=join(f.project,path)
 await writeFile(abs,card)
 const call=async(action,payload={},host=f.host)=>(await host.dispatch(action,{projectRoot:f.project,...payload})).body
 const initial=await call('mechanism-library-read')
 const flow=freshFlow(),rule={id:'r1',name:'反击',text:describeFlow(flow),test:'核对伤害',state:'未实现',result:'未验证',flow,flowScene:defaultScene(),file:path,method:'OnPlay'}
 initial.library.items.push({id:'ice',name:'霜盾',kind:'规则',text:'测试',groupIds:[],sources:[],rules:[rule]})
 const saved=await call('mechanism-library-save',{library:initial.library,revision:initial.revision})
 assert.ok(saved.ok,JSON.stringify(saved.error))
 const request={modId:'ExampleMod',itemId:'ice',ruleId:'r1',path,libraryRevision:saved.revision}
 const send=(operation,extra={},host)=>call('source-ops-flow',{...request,operation,...extra},host)
 const read=()=>readFile(abs,'utf8')
 const fresh=async()=>{const data=await call('mechanism-library-read');request.libraryRevision=data.revision;return data}
 return {f,path,abs,call,send,read,fresh,rule,request}
}
test('preview and revision-bound confirmation preserve exact signature, BOM, newlines and neighboring code; reopen and undo',async()=>{
 const {f,send,read,fresh}=await fixture()
 const plan=await send('preview')
 assert.ok(plan.ok,JSON.stringify(plan.error))
 assert.match(plan.before,/旧逻辑/)
 assert.match(plan.after,/FromCard\(this, play\)/)
 assert.match(plan.after,/Execute\(ctx\)/)
 assert.equal(await read(),card)
 assert.equal((await send('apply',{token:plan.token})).ok,false)
 assert.equal((await send('apply',{confirm:true,token:'bad'})).ok,false)
 const result=await send('apply',{confirm:true,token:plan.token,text:'ignore client',after:'ignore client'})
 assert.ok(result.ok,JSON.stringify(result.error))
 const output=await read()
 assert.equal(output,card.slice(0,plan.start)+plan.after+card.slice(plan.end))
 assert.equal(output[0],'\uFEFF')
 assert.ok(!output.replaceAll('\r\n','').includes('\n'))
 assert.equal((await send('apply',{confirm:true,token:plan.token})).ok,false)
 const data=await fresh()
 assert.equal(data.library.items[0].rules[0].result,'未验证')
 assert.equal(data.library.items[0].rules[0].state,'未实现')
 const current=await send('preview')
 assert.equal(current.unchanged,true)
 const reopened=await createHost(f.config,f.load)
 const undo=await send('undo-preview',{},reopened)
 assert.equal(undo.before,plan.after)
 assert.equal(undo.after,plan.before)
 assert.equal((await send('undo',{token:undo.token,confirm:true},reopened)).ok,true)
 assert.equal(await read(),card)
 await fresh()
 assert.equal((await send('undo-preview')).ok,false)
})
test('modified source, changed draft, foreign identity, alias and invalid binding block writes',async()=>{
 const {send,abs,call,path,read,fresh}=await fixture()
 for(const extra of [{path:'../outside.cs'},{path:path.toLowerCase()},{modId:'Other'},{ruleId:'absent'},{itemId:'foreign'}])
  assert.equal((await send('preview',extra)).ok,false)
 const p=await send('preview')
 assert.ok(p.ok)
 await writeFile(abs,card+'// 编辑')
 assert.equal((await send('apply',{confirm:true,token:p.token})).ok,false)
 assert.equal(await read(),card+'// 编辑')
 await writeFile(abs,card)
 await fresh()
 const plan=await send('preview')
 const base=await call('source-ops-read',{path})
 await call('source-ops-draft',{path,revision:base.revision,base:card,text:card+'// 草稿'})
 assert.equal((await send('apply',{confirm:true,token:plan.token})).ok,false)
 assert.equal(await read(),card)
})
test('changed flow cannot reuse a prior token; reject a second rule pointing at the same method',async()=>{
 const {send,fresh,call,read}=await fixture()
 const plan=await send('preview')
 const {library,revision}=await fresh()
 const rule=library.items[0].rules[0]
 rule.flow.steps[0].amount=12;rule.text=describeFlow(rule.flow)
 assert.ok((await call('mechanism-library-save',{library,revision})).ok)
 await fresh()
 assert.equal((await send('apply',{confirm:true,token:plan.token})).ok,false)
 const updated=await fresh()
 updated.library.items[0].rules.push({...rule,id:'r2',name:'重复'})
 assert.ok((await call('mechanism-library-save',updated)).ok)
 await fresh()
 assert.equal((await send('preview')).ok,false)
 assert.equal(await read(),card)
})
test('undo never overwrites intervening manual edits; hard links and generated headers stay protected',async()=>{
 const {f,abs,send,read,fresh}=await fixture()
 const plan=await send('preview')
 assert.ok((await send('apply',{token:plan.token,confirm:true})).ok)
 await fresh()
 const undo=await send('undo-preview')
 const changed=(await read())+'// 新'
 await writeFile(abs,changed)
 assert.equal((await send('undo',{token:undo.token,confirm:true})).ok,false)
 await fresh()
 assert.equal((await send('undo-preview')).ok,false)
 assert.equal(await read(),changed)
 await writeFile(abs,'// <auto-generated by Mod Studio>\r\n'+card.slice(1))
 await fresh()
 assert.equal((await send('preview')).ok,false)
 await writeFile(abs,card)
 const alias=join(f.project,'linked.txt')
 await link(abs,alias)
 try{assert.equal((await send('preview')).ok,false)}finally{await unlink(alias)}
})
test('power, relic and card are isolated and a single attack with hit count differs from independent commands',async()=>{
 for(const [index,base,args] of [[1,'RelicModel','PlayerChoiceContext p, Player who'],[2,'RelicModel','PlayerChoiceContext p, CombatSide s, IEnumerable<Creature> party'],[3,'PowerModel','PlayerChoiceContext p, Player who'],[4,'PowerModel','PlayerChoiceContext p, CombatSide s, IEnumerable<Creature> party']]){
  const flow=freshFlow(index)
  const source='class Sample : '+base+' { public override async Task '+methods[flow.trigger]+'('+args+') => await Old(); }'
  const result=await flowReplacement(source,flow)
  assert.match(result.after,index%2?/who != /:/Contains\(party,/)
  assert.ok(!result.after.includes('Old()'))
  await assert.rejects(flowReplacement(source.replace(base,base==='PowerModel'?'RelicModel':'PowerModel'),flow))
 }
 assert.match((await flowReplacement(card,freshFlow(5))).body,/WithHitCount\(3\)/)
 await assert.rejects(flowReplacement(card.replace('AnyEnemy','Self'),freshFlow(5)))
})


test('cross-rule references also protect undo, including secondary bindings and whitespace variants',async()=>{
 const {send,fresh,path,call,read}=await fixture()
 const plan=await send('preview')
 assert.ok((await send('apply',{confirm:true,token:plan.token})).ok)
 const updated=await read()
 const {library,revision}=await fresh()
 const other={id:'r3',name:'引用者',file:'',method:'',state:'未实现',result:'未验证',text:'不覆盖',test:'检查',extraBindings:[{file:path,method:'On Play'}]}
 library.items[0].rules.push(other)
 const saved=await call('mechanism-library-save',{library,revision})
 assert.ok(saved.ok,JSON.stringify(saved.error))
 assert.equal(saved.library.items[0].rules[1].invalidBinding,false)
 await fresh()
 for(const op of ['undo-preview','preview']){
  const res=await send(op)
  assert.ok(!res.ok)
  assert.match(res.error.message,/其他细则/)
 }
 assert.equal(await read(),updated)
})
test('conventional generated headers and mixed newlines are rejected; swapped arguments remain positional',async()=>{
 const {send,abs,fresh,read}=await fixture()
 for(const original of ['// <auto-generated/>\r\n'+card.slice(1),card.replace('\r\n','\n')]){
  await writeFile(abs,original)
  await fresh()
  assert.equal((await send('preview')).ok,false)
  assert.equal(await read(),original)
 }
 const swapped=card.replace('ctx, CardPlay play','cardPlay, CardPlay choiceContext')
 const result=await flowReplacement(swapped,freshFlow(0))
 assert.match(result.after,/FromCard\(this, choiceContext\)/)
 assert.match(result.after,/Execute\(cardPlay\)/)
})
