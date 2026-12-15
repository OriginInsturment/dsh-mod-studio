import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as html} from 'react-dom/server'
import {EntryActions,entryRef} from '../src/shell/entry-actions.mjs'
import {ContentDetail} from '../src/shell/content-detail.mjs'
import {characterCopy,Character} from '../src/shell/content-character.mjs'
import {EntryReport,mainOnly} from '../src/shell/entry-report.mjs'
import {termCopy,termSource} from '../src/shell/content-terms.mjs'
import {editValues} from '../src/shell/entry-editor.mjs'
const kinds={character:'角色',cards:'卡牌',powers:'状态',relics:'遗物',potions:'药水',events:'事件',enchantments:'附魔',ancient:'先古',monster:'怪物',monsterRule:'怪物规则',orb:'充能球',keywords:'词条',tips:'词条',variables:'词条',mechanism:'机制'}
const ctx={tab:'cards',state:{root:'isolated',project:{modId:'Demo'}},drafts:{},contentTools:{GameCard:()=>h('b',null,'预览图'),uid:()=>'new',derivedPools:c=>({cardPool:c+'Cards'}),uniqueClassName:c=>c+'2'}}
test('每个入口均先编辑后以此新建；无源码时禁用外发与编辑器',()=>{
  for(const [kind,type] of Object.entries(kinds)){
    const header=html(h(EntryActions,{ctx,entry:{kind,name:'示例',docId:'d',designId:'s'}}))
    assert.match(header,new RegExp('编辑'+type+'</button>.*以此新建</button>.*打开.*AI 解析</button>'))
    assert.match(header,/disabled=""[^>]*>AI 解析<\/button>/)
    assert.doesNotMatch(header,/交给 AI|上下文|聊天|删除/)
  }
})
test('卡牌图下不显示仅文案，且未知归属源码不授予删除权',()=>{
  const item={className:'Flash',file:'X.cs',title:'闪',description:'伤害',powers:[]}
  const detail=html(h(ContentDetail,{ctx,row:{item,code:item},keywordIndex:new Map()}))
  assert.match(detail,/预览图.*升级后.*编辑卡牌.*以此新建.*打开.*AI 解析.*预览工程变更.*disabled=""[^>]*>删除卡牌….*来源/)
  assert.doesNotMatch(detail,/仅文案|交给 AI|上下文|导入为预设/)
})
test('ref 不采用推算文件或浏览中的文件；机制多文件不默认选第一个',()=>{
  const entry=entryRef('mechanism',{name:'余音',file:'unrelated.cs'},null,{id:'dz',docId:'d'},['A.cs','B.cs'])
  assert.equal(entry.file,undefined)
  assert.deepEqual(entry.files,['A.cs','B.cs'])
  assert.equal(entry.designId,'dz')
  assert.equal(entryRef('cards',{className:'Strike',file:'guess.cs'}).file,undefined)
})
test('角色副本与词条副本只有新身份和允许复制的字段；非本 Mod 词条无来源',()=>{
  const base={uid:'old',key:'CUSTOM',className:'Hero',title:'示例',label:'用例',source:'mod',file:'Hero.cs',levelVariableUid:'other',cardPool:'Original',ref:'power:Source'}
  const hero=characterCopy(ctx,base)
  assert.notEqual(hero.className,base.className)
  assert.notEqual(hero.uid,base.uid)
  assert.notEqual(hero.cardPool,base.cardPool)
  assert.equal(hero.file,undefined)
  const term=termCopy({...ctx,contentTools:{...ctx.contentTools,newTipDraft:()=>({uid:'new',key:'DEMO-NEW'})}},'tips',base)
  assert.equal(term.uid,'new')
  assert.equal(term.key,'DEMO-NEW')
  assert.equal(term.ref,undefined)
  assert.equal(term.file,undefined)
  for(const x of [base,{...base,ref:null,source:'game'},{...base,ref:null,source:'unknown'},{...base,ref:null,builtin:true}]){
    assert.equal(termSource(ctx,'tips',x),null)
  }
})
test('预览仅提交变化字段，空值不转换为 0，不提交只读字段',()=>{
  const fields=[{key:'n',value:1,type:'number'},{key:'notes',value:'x'},{key:'lock',value:'a',readOnly:true}]
  assert.deepEqual(editValues(fields,{n:'0',notes:'x',lock:'b'}),{n:0})
  assert.throws(()=>editValues(fields,{n:''}))
})
test('异步设计不能改变已打开条目的身份；换文件、Mod、机制仍须重置',()=>{
  const a={kind:'cards',file:'A.cs',className:'A',name:'晨光'}
  const late={...a,designId:'d',docId:'doc',subtype:'效果'}
  const before=EntryActions({ctx,entry:a}),after=EntryActions({ctx,entry:late})
  assert.equal(before.key,after.key)
  assert.deepEqual(before.props.entry,after.props.entry)
  assert.notEqual(before.key,EntryActions({ctx,entry:{...a,file:'B.cs'}}).key)
  assert.notEqual(before.key,EntryActions({ctx:{...ctx,state:{...ctx.state,project:{modId:'B'}}},entry:a}).key)
  assert.notEqual(EntryActions({ctx,entry:{...late,kind:'mechanism'}}).key,
    EntryActions({ctx,entry:{...late,kind:'mechanism',designId:'other'}}).key)
})
test('仅主实现重新核对不携带失效依赖、设计、任务或发送许可；设计正文按文本展开',()=>{
  const entry={kind:'cards',file:'A.cs',name:'晨光',designId:'d'}
  assert.deepEqual(mainOnly(entry),{primary:'A.cs',dependencies:[],designId:''})
  const plan={materials:[{id:'s',role:'source',chars:6,text:'不展示源码全文'},{id:'d',role:'design',chars:5,text:'<费用>1'}]}
  const key=JSON.stringify([ctx.state.root,ctx.state.project.modId,entry])
  const view={entryJobs:new Map([[key,{plan,jobId:'old'}]])}
  const markup=html(h(EntryReport,{ctx:{...ctx,view,Modal:({children})=>children},entry}))
  assert.match(markup,/设计原文.*&lt;费用&gt;1/)
  assert.doesNotMatch(markup,/不展示源码全文/)
})
test('起始牌缺图时使用类型占位，不渲染无 src 的图片',()=>{
  const project={modId:'Demo',characters:[{className:'Hero',startingCards:['Strike']}],cards:[{className:'Strike',type:'Attack',image:'missing.png',imageExists:false}]}
  const props={...ctx,tab:'character',state:{...ctx.state,project},legacy:()=>h(({contentExtra})=>contentExtra,{characters:[],project}),
    contentTools:{...ctx.contentTools,TYPE_LABEL:{Attack:'攻击'},assetUrl:()=>''}}
  const markup=html(h(Character,props))
  assert.match(markup,/cs-starterIcon[^>]*><span class="th"[^>]*>攻/)
  assert.doesNotMatch(markup,/<img/)
})
test('source action uses the selected editor icon and a short Open label',()=>{
  const editor={current:{name:'Rider',icon:'data:image/png;base64,QUJD'}}
  const markup=html(h(EntryActions,{ctx:{...ctx,editor},entry:{kind:'cards',name:'卡',file:'Scripts/C.cs'}}))
  assert.match(markup,/用 Rider 打开源码.*ct-editorLabel.*<img[^>]+QUJD[^>]*>打开/)
  assert.doesNotMatch(markup,/>编辑源码|>Rider</)
})
