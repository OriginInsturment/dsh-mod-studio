import test from 'node:test'
import assert from 'node:assert/strict'
import * as design from '../../../design.js'
import {implementationShape} from '../src/implementation-scope.mjs'
import {parseClass} from '../src/entry-csharp.mjs'

test('机制骨架不生成注释，步骤与来源留在说明',()=>{
  const plan=design.generateMechanismSkeleton({name:'法力',steps:['消耗'],docTitle:'规则',symbols:{methods:[{name:'Spend'}],events:['Changed']}},{className:'Mana',namespace:'Game.UI'})
  assert.doesNotMatch(plan.content,/\/\/|\/\*|TODO/)
  assert.match(plan.warnings.join(' '),/消耗/)
  for(const value of [{className:'class'},{namespace:'A.namespace'},{className:'bad-name'}])
    assert.throws(()=>design.generateMechanismSkeleton({},value))
})
test('按目录和已声明类型建议机制目标，中文短编号稳定',()=>{
  const item={id:'a1',name:'附属法力 UI'}, project={modId:'Demo'}
  const files=[{path:'Scripts/UI/B.cs',declarations:[{namespace:'A.B'}]}]
  assert.deepEqual(design.mechanismTarget(item,project,files,'Scripts/UI'),{className:'ManaBar',namespace:'A.B',directory:'Scripts/UI'})
  assert.match(design.mechanismTarget({...item,name:'未知'},project,[]).className,/^Mechanism[A-Z0-9]+$/)
  for(const directory of ['Scripts/Pools','Scripts/../X','/Scripts/UI','D:/X','Scripts/aux'])
    assert.throws(()=>design.checkMechanismTarget({className:'C',namespace:'X',directory}))
})
test('Roslyn 按声明解析嵌套命名空间、全局类型及失败',async()=>{
  const result=await parseClass('',{kind:'structureBatch'},['namespace A { namespace B { partial class C{} } } namespace D { class C{} }','class Top{}','class Bad {'])
  assert.deepEqual(result[0].declarations.map(d=>d.namespace),['A.B','D'])
  assert.equal(result[1].declarations[0].namespace,'')
  assert.equal(result[2].parseFailed,true)
})
test('按 C# 语法保留旧注释、字符串和指令，标明违规行列',async()=>{
  const text='#nullable enable\n/// 说明\nclass A { /*保留*/ string S = "https://site/"; }'
  await implementationShape(text.replace('site','site/*str*/'),text)
  const region='#region Preserved\n'+text+'\n#endregion'
  await implementationShape(region.replace('site','new'),region)
  await assert.rejects(implementationShape(region.replace('Preserved','Changed'),region),/预处理指令/)
  for(const updated of [text.replace('说明','修改'),text.replace('/*保留*/',''),text+' // 新增',text+' /* 新增 */',text+'\n/// 新增'])
    await assert.rejects(implementationShape(updated,text),/注释.*行.*列/)
})

test('工程结构按规范路径去重并分开未实现、辅助资料、失效和同名候选',async()=>{
  const {structureRows}=await import('../src/shell/design-code.mjs')
  const file={path:'Scripts/UI/Panel.cs',declarations:[{namespace:'G.UI',className:'ManaBar'},{namespace:'G.B',className:'Other'}]}
  const paths=[file,{...file,path:'Scripts\\UI\\Panel.cs'},{path:'Notes.md'},{path:'Root.cs',declarations:[{namespace:'',className:'C'}]}]
  const items=[{id:'1',name:'附属法力 UI',kind:'mechanism',files:[file.path]},
    {id:'2',name:'支持资料',kind:'mechanism',files:['Notes.md']},
    {id:'3',name:'失效',kind:'mechanism',files:['Gone.cs']},
    {id:'4',name:'同名',kind:'mechanism',className:'ManaBar',files:[]}]
  const rows=structureRows({designFiles:paths},items)
  assert.equal(rows.files.length,3)
  assert.deepEqual(rows.pending.map(x=>x.item.id),['2','4'])
  assert.deepEqual(rows.broken.map(x=>x.item.id),['3'])
  assert.deepEqual(rows.pending[1].candidates,[file.path])
  assert.deepEqual(rows.files[0].entries.map(i=>i.id),['1'])
  assert.ok(rows.files[0].tags.has('UI')&&rows.files[0].tags.has('机制'))
  assert.ok(rows.files[0].search.includes('附属法力'))
  assert.deepEqual(rows.files[0].spaces,['G.UI','G.B'])
})

test('代码树、配置文本与场景深链互相独立，混合关联只根据实际源码判断失效',async()=>{
  const {Code,structureRows}=await import('../src/shell/design-code.mjs')
  const {createElement}=await import('react')
  const {renderToStaticMarkup}=await import('react-dom/server')
  const code='Scripts/Foo.cs',config='Demo/localization/zhs/cards.json'
  const media=['Scripts/Panel.tscn','Scripts/Atlas.tres','Scripts/Ink.GDSHADER']
  const designFiles=[code,config,...media].map(path=>({path}))
  const item={id:'ui',name:'面板',kind:'mechanism',files:[code,...media]}
  const rows=structureRows({designFiles},[item,{...item,id:'lost',files:['Gone.cs',...media]}])
  assert.deepEqual(rows.files.map(x=>x.path),[code,config])
  assert.deepEqual(rows.art.map(x=>x.path),media)
  assert.deepEqual(rows.files[0].entries,[item])
  assert.deepEqual(rows.broken.map(x=>x.item.id),['lost'])
  assert.deepEqual(rows.pending,[])
  const page=(focus={})=>renderToStaticMarkup(createElement(Code,{
    ctx:{view:{},state:{root:'fixture',project:{modId:'Demo'},designFiles},focus},w:{docs:[],items:[]}}))
  const source=page()
  assert.match(source,/文件 Scripts\/Foo.cs/)
  assert.doesNotMatch(source,/cards.json|Panel.tscn|Ink.GDSHADER|Atlas.tres/)
  assert.match(page({file:config}),/完整源码 Demo\/localization\/zhs\/cards.json/)
  for(const file of media){
    const linked=page({file,line:2,returnTo:'media'})
    assert.ok(linked.includes('完整源码 '+file))
    assert.ok(!linked.includes('data-path="'+file+'"'))
    assert.match(linked,/返回素材资源/)
    assert.doesNotMatch(linked,/文件操作|AI 写入|文件已失效/)
  }
})

test('设计右栏区分机制、失效、词条和 UI 描述，绝不预读无关文件',async()=>{
  const {Code}=await import('../src/shell/design-code.mjs')
  const {createElement}=await import('react')
  const {renderToStaticMarkup}=await import('react-dom/server')
  const page=(extra={})=>{
    const item={docId:'d',id:'m',kind:'mechanism',name:'附属法力 UI',line:1,excerpt:'附属法力 UI',...extra}
    const ctx={view:{group:item.files?'broken':'pending'},implementationEnabled:true,ruleReview:true,state:{
      root:'fixture',project:{modId:'G'},designFiles:[{path:'MainFile.cs'}]}}
    const w={docs:[{id:'d',title:'设计',category:'设计',content:item.excerpt}],items:[item]}
    return renderToStaticMarkup(createElement(Code,{ctx,w}))
  }
  assert.match(page(),/编辑机制.*AI 解析.*AI 写入.*机制类名.*ManaBar.*命名空间.*Scripts\/Mechanisms\/ManaBar.cs/s)
  for(const extra of [{subtype:'词条'},{subtype:'器具'},{kind:'cards'},{files:['Lost.cs']}]){
    const text=page(extra)
    assert.doesNotMatch(text,/AI 写入|机制类名|MainFile.cs/)
  }
})
test('AI 创建收据只标记匹配的文件，手改失效且不授予生成归属',async t=>{
  const {mkdtemp,readFile,writeFile,realpath,rm}=await import('node:fs/promises')
  const path=await import('node:path'),{tmpdir}=await import('node:os')
  const {replace}=await import('../src/implementation-files.mjs'),{ownership}=await import('../src/entry-transaction.mjs')
  const {projectFileList}=await import('../src/design-files.mjs')
  const root=await realpath(await mkdtemp(path.join(tmpdir(),'ai-origin-')))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const file='Scripts/UI/Test.cs',code='namespace G.UI; partial class Test {}'
  const resolve=async p=>path.join(root,p)
  const list=async()=>projectFileList(root,resolve,async file=>({text:await readFile(path.join(root,file),'utf8')}))
  await replace(root,file,null,code)
  const [entry]=(await list()).files
  assert.equal(entry.origin,'AI 确认')
  assert.equal(entry.declarations[0].partial,true)
  assert.equal(entry.declarations[0].namespace,'G.UI')
  assert.deepEqual((await ownership(root)).files,{})
  await writeFile(path.join(root,file),code+' // 手工补注')
  assert.equal((await list()).files[0].origin,'手写')
})

test('另行确认关联会重核原文、修订号与新文件，已有绑定不重复写入',async()=>{
  const {linkCreatedMechanism}=await import('../src/shell/implementation.mjs')
  const item={kind:'mechanism',id:'m',docId:'d',name:'法力',excerpt:'法力',line:1,files:['notes.md']}
  const value={items:[item],docs:[{id:'d',category:'设计',content:'法力'}]}
  const path='Scripts/UI/Mana.cs',expected='class Mana {}'
  let calls=0
  const ctx={state:{root:'test'},api:async(action,args)=>{
    if(action==='project-file-read')return {text:expected}
    if(action==='project-record-read')return {value,revision:'v'}
    assert.equal(action,'project-design-save')
    assert.equal(args.revision,'v')
    assert.deepEqual(args.value.items[0].files,['notes.md',path])
    calls++
  }}
  await assert.rejects(linkCreatedMechanism(ctx,item,path,'different'))
  await linkCreatedMechanism(ctx,item,path,expected)
  item.files.push(path)
  await assert.rejects(linkCreatedMechanism(ctx,item,path,expected))
  assert.equal(calls,1)
})

test('预览和实现路径采用同一规则，不创建工程列表排除的文件',async()=>{
  const {implementationFile}=await import('../src/implementation-files.mjs')
  for(const className of ['Auth','Token','Password','ApiKey','Client_Secret','Vendor','Bin','Build','Secrets']){
    assert.throws(()=>design.checkMechanismTarget({className,namespace:'Demo',directory:'Scripts/UI'}))
    assert.throws(()=>implementationFile('Scripts/UI/'+className+'.cs'))
  }
})
test('旧头的已释放角色、未知独立归属和手改记录均受保护',async()=>{
  const path='Scripts/Characters/Old.cs',text='// <auto-generated by Mod Studio.\nclass Old {}'
  const origin=data=>design.sourceOrigin(path,text,data,'hash')
  assert.equal(origin({}),'旧版生成')
  assert.equal(origin({released:{[path]:{version:1,hash:'hash'}}}),'手写')
  const record={hash:'hash',version:1,source:'mechanism'}
  for(const altered of [{source:'unknown'},{version:4},{hash:'other'}])
    assert.notEqual(origin({standalone:{[path]:{...record,...altered}}}),'生成')
  assert.equal(origin({standalone:{[path]:record}}),'生成')
})
test('保留原关联形式，仅绑定扫描到的唯一真实路径',()=>{
  const path='Scripts/UI/Mana.cs'
  for(const name of ['Scripts\\UI\\Mana.cs','scripts/ui/mana.cs']){
    assert.equal(design.resolveImplementationPath([{path}],name),path)
    assert.equal(design.resolveImplementationPath([{path},{path:'Scripts/UI/mana.cs'}],name),null)
  }
})

test('工程结构使用真实文件名并保留原关联路径，大小写歧义时不展示写入',async()=>{
  const {Code}=await import('../src/shell/design-code.mjs')
  const {createElement}=await import('react'),{renderToStaticMarkup}=await import('react-dom/server')
  for(const saved of ['Scripts\\UI\\Mana.cs','scripts/ui/mana.cs']){
    const item={docId:'d',id:'m',kind:'mechanism',name:'法力',line:1,excerpt:'法力',files:[saved]}
    const w={docs:[{id:'d',title:'设计',category:'设计',content:'法力'}],items:[item]}
    const ctx={implementationEnabled:true,ruleReview:true,state:{root:'fixture',project:{modId:'G'},
      designFiles:[{path:'Scripts/UI/Mana.cs',declarations:[{className:'Mana',namespace:'Demo.UI'}]}]}}
    const view=()=>renderToStaticMarkup(createElement(Code,{ctx,w}))
    assert.match(view(),/法力 · 已关联.*AI 写入/s)
    assert.doesNotMatch(view(),/文件已失效/)
    assert.deepEqual(item.files,[saved])
    ctx.state.designFiles.push({path:'Scripts/UI/mana.cs'})
    assert.doesNotMatch(view(),/AI 写入|法力 · 已关联/)
    assert.match(view(),/关联失效 1/)
  }
})
