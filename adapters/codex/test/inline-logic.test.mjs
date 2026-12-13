import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {workflowFixture} from './fixtures.mjs'
const original='\ufeffnamespace ExampleMod;\r\npublic class Prism : CustomCardModel {\r\n  // 保留原本的声明与注释\r\n  private const string Key = "PRISM";\r\n  public override int StartingCost => Flag ? 2 : 1;\r\n  protected override async Task OnPlay() {\r\n    if (Flag) await Gain(2);\r\n  }\r\n}\r\npublic class Tail { public int Same => 2; }\r\n'
const ref={kind:'cards',file:'Scripts/Prism.cs',namespace:'ExampleMod',className:'Prism',name:'折光'}
async function sample(){
 const {host,project}=await workflowFixture()
 const file=path.join(project,ref.file)
 await writeFile(file,original)
 const call=async(action,data={})=>(await host.dispatch(action,{projectRoot:project,modId:'ExampleMod',ref,mode:'logic',...data})).body
 const ok=async(...args)=>{const r=await call(...args);assert.ok(r.ok,r.error?.message);return r}
 const read=()=>readFile(file,'utf8')
 return {file,call,ok,read}
}
test('edit custom callback body and conditional formula together; preview and restore exact bytes',async()=>{
 const {ok,read,call}=await sample()
 const {fields,revision}=await ok('entry-read')
 const method=fields.find(f=>f.label.includes('OnPlay'))
 const formula=fields.find(f=>f.label.includes('StartingCost'))
 assert.ok(method&&formula)
 assert.equal(fields.some(f=>f.label.includes('Same')||f.label.includes('Key')),false)
 assert.equal(formula.value,'Flag ? 2 : 1')
 const values={[method.key]:method.value.replace('Gain(2)','Gain(3 + Bonus)'),[formula.key]:'Flag ? 5 : 0'}
 const {token,changes}=await ok('entry-preview',{values,revision})
 assert.ok(changes.some(c=>c.after.includes('Gain(3 + Bonus)')))
 assert.equal(await read(),original)
 assert.equal((await call('entry-apply',{token})).ok,false)
 const {undoId}=await ok('entry-apply',{token,confirm:true})
 assert.equal(await read(),original.replace('Flag ? 2 : 1',values[formula.key]).replace('Gain(2)','Gain(3 + Bonus)'))
 assert.equal((await call('entry-apply',{token,confirm:true})).ok,false)
 await ok('entry-undo',{undoId,confirm:true})
 assert.equal(await read(),original)
})
test('constructor chaining and argument lists stay in lexical order beside handwritten callbacks',async()=>{
 const {file,ok,read}=await sample()
 const text=original.replace('  //','  public Prism() : this(1) {}\r\n  private Prism(int cost) : base(cost) { Init(); }\r\n  //')
 await writeFile(file,text)
 const {fields,revision}=await ok('entry-read')
 const args=fields.filter(f=>f.part==='arguments')
 assert.deepEqual(args.map(f=>f.label),['Prism() : this','Prism(int cost) : base'])
 const {token}=await ok('entry-preview',{revision,values:{[args[1].key]:'(cost + 2)'}})
 await ok('entry-apply',{token,confirm:true})
 assert.equal(await read(),text.replace('base(cost)','base(cost + 2)'))
})
test('preserved drafts follow signatures, not ordinal positions; refuse edits that would remove the file from the scan',async()=>{
 const {file,ok,call}=await sample()
 const {fields}=await ok('entry-read')
 const play=fields.find(f=>f.label.startsWith('OnPlay'))
 await writeFile(file,original.replace('  //','  private void Extra() {}\r\n  //'))
 const updated=await ok('entry-read')
 assert.equal(updated.fields.find(f=>f.key===play.key)?.label,'OnPlay()')
 for(const value of ['{/*\uFFFD*/}','{/*'+'中'.repeat(180000)+'*/}']){
   const r=await call('entry-preview',{revision:updated.revision,values:{[play.key]:value}})
   assert.equal(r.ok,false)
 }
})
test('shared terms and mechanism links do not grant class-wide editing of unrelated implementations',async()=>{
 const {logicSnapshot}=await import('../src/entry-logic.mjs')
 const inspect=(kind,body=original)=>logicSnapshot({},{actual:{...ref,kind},files:{[ref.file]:body},manifest:{files:{}},warnings:[]})
 for(const kind of ['keywords','tips','mechanism','monsterRule'])await assert.rejects(inspect(kind),/所属内容|对应内容/)
 const record=await inspect('variables','namespace ExampleMod; public class Prism : DynamicVar { public Prism(decimal n):base("PrismCount", n) {} public int GetCount()=>4; }')
 assert.deepEqual(record.fields.map(f=>f.part),['block','expression'])
})
test('invalid syntax, member escape, changed files, and a wrong identity cannot write',async()=>{
 const {ok,read,call,file}=await sample()
 const {fields,revision}=await ok('entry-read')
 const method=fields.find(f=>f.label.includes('OnPlay'))
 for(const bad of ['{ invalid( }','{ } public void Oops() { }','{ } } class Outside { public void Run() { }','{\n#if TEST\n;\n#endif\n}']){
   const res=await call('entry-preview',{revision,values:{[method.key]:bad}})
   assert.equal(res.ok,false,bad)
   assert.equal(await read(),original)
 }
 assert.equal((await call('entry-read',{ref:{...ref,file:'../Prism.cs'}})).ok,false)
 const {token}=await ok('entry-preview',{revision,values:{[method.key]:'{ await Gain(40); }'}})
 await writeFile(file,original+'// external')
 assert.equal((await call('entry-apply',{token,confirm:true})).ok,false)
 assert.equal(await read(),original+'// external')
})
