import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {workBrief,contentText,mechanismText,groupText,promptText,issueText,WorkButton} from '../src/shell/work-button.mjs'
import {ContentPage} from '../src/shell/content.mjs'
import {Entities} from '../src/shell/design-code.mjs'
import {Overview} from '../src/shell/mechanism-details.mjs'
import {planArgs} from '../src/shell/collaboration.mjs'
import {capture} from '../src/collaboration-review.mjs'

const ctx={state:{root:'X',project:{modId:'M',characters:[]}},api(){assert.fail('页面不得自动派发任务')}}
test('仅分配显式选段，保留已加载路径和原行号，原材料超长不自动缩短',()=>{
  const text='首行\r\n计算💡\r\n'+'示例'.repeat(10000)
  const area={value:text.replaceAll('\r',''),selectionStart:3,selectionEnd:7}
  const brief=(part,path='Scripts/Test.cs')=>workBrief('code','源码审查',text,part,path)
  assert.throws(()=>brief(),/超过/)
  assert.throws(()=>brief({...area,selectionEnd:3}),/选中/)
  assert.throws(()=>brief({...area,selectionEnd:6}),/选中/)
  assert.throws(()=>brief({...area,value:area.value+'新'}),/选中/)
  assert.deepEqual(brief(area),{category:'code',title:'源码审查',text:'Scripts/Test.cs\n仅选段 · L2–2\n计算💡'})
  const max='字'.repeat(18000)
  assert.equal(workBrief('contents','条目',max).text,max)
  assert.throws(()=>workBrief('code','源码审查',max,null,'X.cs'),/超过/)
})
test('敏感材料与二进制数据被阻止，提示和问题只包括指定文字',()=>{
  assert.throws(()=>workBrief('verify','诊断','错误 C:\\Example\\fixture\\a.cs'),/绝对路径/)
  for(const text of ['apiKey = "test"','密钥：abc','token=abc','Authorization: Bearer test','data:image/png;base64,aGVsbG8=','\0abc'])
    assert.throws(()=>workBrief('media','美术',text),/凭据/)
  const extra={config:{apiKey:'不要带入'},secret:'不要带入',log:'不要带入',attachments:[{text:'不要带入'}]}
  const prompt=promptText({...extra,prompt:'青灯',negative:'过曝',refs:[{purpose:'位置',data:'不要带入'}]})
  assert.match(prompt,/青灯.*过曝.*位置/s)
  assert.doesNotMatch(prompt,/不要带入/)
  const issue={...extra,title:'进入战斗',related:'灯',steps:'打出',actual:'意外结束',analysis:'待核对'}
  assert.doesNotMatch(issueText(issue,false),/不要带入|待核对/)
  assert.doesNotMatch(issueText(issue,true),/不要带入/)
  assert.match(issueText(issue,true),/待核对/)
  assert.doesNotMatch(contentText('状态',{...extra,title:'专注',value:0,code:'不要带入'}),/不要带入/)
})
test('六类材料经过派发参数和本机快照后保持只读，未选数据不进入请求',async()=>{
  for(const category of ['mechanisms','code','media','analysis','verify','contents']){
    const brief=workBrief(category,'核对','已选材料')
    const args=planArgs({brief:{...brief,config:'未选数据'}},{to:'codex',purpose:'review',display:'background'},
      {codex:{available:true,background:true}})
    assert.deepEqual(args.brief,brief)
    assert.equal(args.kind,'brief')
    const {children}=await capture({root:process.cwd(),project:{modId:'M'}},args)
    assert.equal(children.length,1)
    assert.equal(children[0].snapshot.purpose,'review')
    assert.equal(children[0].snapshot.category,category)
    assert.match(children[0].request,/已选材料/)
    assert.doesNotMatch(children[0].request,/未选数据/)
  }
})
test('整组只取传入的成员与可见字段，省略归档、来源全文和其他组',()=>{
  const group={id:'g',name:'风',commonRule:'每回合生效'}
  const item={id:'i',name:'灯',kind:'t',text:'点亮',primaryGroupId:'g',groupIds:['g'],sources:[{text:'不要带入',stale:true}],
    values:{v:0,hidden:'不要带入'},rules:[{name:'回合开始',test:'检查',file:'X.cs',method:'Start'}]}
  const lib={groups:[group],types:[{id:'t',name:'道具',fields:[{id:'v',name:'次数'},{id:'hidden',conditionId:'v',conditionValue:'1',name:'隐藏'}]}],
    items:[item,{id:'not-picked',name:'不要带入'}]}
  assert.match(mechanismText(item,lib),/道具 · 灯.*次数 · 0.*待复核.*验收 · 检查.*X.cs · Start/s)
  const text=groupText(group,[item],true,lib)
  assert.match(text,/仅直接成员.*每回合生效.*点亮/s)
  assert.doesNotMatch(text,/不要带入/)
  assert.match(render(h(Overview,{ctx,group,lib,revision:'r',scope:'g',items:[item]})),/分配整组 · 1 项/)
})
test('五种非卡牌库有单项与批量入口，角色、词条、扩展实体详情支持分配',()=>{
  const project={modId:'M',library:'ritsu',characters:[{className:'Hero',title:'旅人'}]}
  const drafts={characters:[],keywords:[{uid:'kw',className:'MyKeywords',fieldName:'Lamp',label:'灯'}],tips:[],variables:[],cards:[]}
  const kinds=['powers','relics','potions','events','enchantments']
  for(const key of kinds)drafts[key]=[{uid:'a',className:'Test',title:'测试',keywords:[],powers:[],hoverTips:[]}]
  const props={...ctx,api:undefined,state:{root:'X',project},drafts,contentTools:{keywordLibraryIndex:()=>new Map(),TYPE_LABEL:{},RARITY_LABEL:{}},
    t:v=>v,Icon:()=>null,legacy:()=>h(({contentExtra})=>contentExtra,{characters:[],project})}
  for(const tab of [...kinds,'character','tips']){
    const html=render(h(ContentPage,{...props,tab}))
    assert.match(html,/分配任务…/,tab)
    if(kinds.includes(tab))assert.match(html,/批量协作/,tab)
  }
  for(const [tab,kind] of [['orbs','orb'],['ancients','ancient'],['monsters','monster']]){
    const state={...props.state,designFiles:[{kind,path:'Test.cs',className:'Test'}]}
    assert.match(render(h(Entities,{ctx:{...props,state,tab},w:{items:[],docs:[]}})),/分配任务…/,tab)
  }
})
test('未点击时不组装材料，不展示未选数据',()=>{
  const html=render(h(WorkButton,{ctx,label:'分配排查…',category:'analysis',disabled:true,text:()=>assert.fail('不应提前读取材料')}))
  assert.match(html,/disabled=""[^>]*>分配排查…/)
  assert.doesNotMatch(html,/textarea/)
})
