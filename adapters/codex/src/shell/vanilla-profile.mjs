import {useState,Fragment} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {SaveColor} from './vanilla-custom.mjs'

const button=(text,onClick,props={})=>h('button',{className:'vr-btn',type:'button',onClick,...props},text)
const row=(...children)=>h('div',{className:'vr-row'},...children)
const basename=p=>p.split('/').at(-1)
const codeLine=(f,read)=>button('L'+f.line,()=>read({path:f.source||f.path,line:f.line}),{title:(f.source||f.path)+' · '+f.line,className:'vr-btn link'})
const dim=text=>h('small',null,text)
const facts=(list,read,follow)=>h('div',{className:'vp-facts'},...list.map((f,i)=>h('div',{key:i,className:'vp-fact'},
 row(dim(f.label),codeLine(f,read)),f.jump?button(f.value,()=>follow(f.jump),{className:'vr-btn link'}):h('strong',{className:String(f.value).length>23?'vp-expression':''},f.value))))

export function Dial({dial,read}){
 const [empty,set]=useState(false)
 const speed=empty?dial.rules?.zero:dial.rules?.normal
 const issueCount=dial.checks.filter(x=>x.issue).length
 const locate=(line,label)=>read&&line?button(label,()=>read({path:dial.path,line}),{className:'vr-btn link',title:'定位场景 · L'+line}):h('span',null,label+(line?' · L'+line:''))
 return h('div',{className:'vp-dial'},
  row(h('strong',null,'能量表盘 · '+dial.name),dim((dial.script||'脚本未识别')+' · '+dial.rotating+' 个旋转子节点')),
  dim('对照原版 NEnergyCounter 的五个节点。自定义脚本、继承和运行时创建的节点需在 Godot 确认。'),
  h('div',{className:'vp-checks'},...dial.checks.map(c=>h('div',{key:c.name,'data-review':!!c.issue},locate(c.line,c.name),dim(c.issue||'已定位')))),
  dim((issueCount?'待核对 '+issueCount+' 项':'五个名称均已定位')+(dial.font?' · 字号 '+dial.font:'')+(dial.min&&dial.max?' · 自动范围 '+dial.min+'–'+dial.max:'')),
  dial.layers.length>0&&row(h('strong',null,'图层顺序'),Number.isFinite(speed)&&h(Fragment,null,
   button('有能量',()=>set(false),{'aria-pressed':!empty}),button('零能量',()=>set(true),{'aria-pressed':empty}))),
  ...dial.layers.map(l=>h('div',{key:l.line,className:'vp-layer'},
   locate(l.line,l.name),h('code',null,l.texture||'未解析贴图'),h('strong',null,l.issue||(l.index===null?'非旋转组':Number.isFinite(speed)?speed*(l.index+1)+'°/秒':'旋转组 #'+(l.index+1))),
   l.pivot&&dim('轴心 '+l.pivot))),
  dial.count>dial.layers.length&&dim('仅显示前 '+dial.layers.length+' 层，共 '+dial.count+' 层'),
  dial.rules?.refs?.length>0&&h(Fragment,null,dim('转速按当前源码的基速和子节点顺序推导。选择条件可定位到具体代码。'),
   row(...dial.rules.refs.map(r=>button(r.label,()=>read(r),{key:r.line,title:basename(r.path)+' · L'+r.line})))))
}

function Assets({assets,read}){
 return h(Fragment,null,dim('点击路径查看已索引的资源，点行号核对路径来源。推导路径和候选资源不代表运行时一定使用。'),
  ...assets.map((x,i)=>h('div',{key:i,className:'vp-asset'},
   h('strong',null,x.label),
   x.exists?button(x.path.slice(8),()=>read({path:x.path,line:1}),{className:'vr-btn link',title:x.path}):h('code',null,x.path.slice(8)+' · 未定位'),
   codeLine(x,read))))
}

export function Profile({item,read,follow,tab,select}){
 const p=item.profile
 if(!p)return null
 const {starting=[],colors=[],facts:list=[],assets=[],callbacks=[],dial}=p
 const card=item.group==='卡牌'
 const options=[]
 const add=(id,name,node)=>options.push({id,name,node})
 if(list.length||starting.length){
  const deck=starting.filter(x=>x.group==='卡牌')
  add('facts',item.group==='角色'?'开局配置':item.group==='能力'?'叠层与触发':'卡池与外观',
   h(Fragment,null,
    p.distinct&&h('div',{className:'vr-note'},'所属卡池与显示卡池不同。卡图和费用基础描边取所属池，卡框材质和费用图标取显示池。手牌状态可能进一步改色。'),
    facts(list,read,follow),
    ...['卡牌','遗物','药水','资源池'].map(group=>{
     const items=starting.filter(x=>group==='资源池'?x.group.endsWith('池'):x.group===group)
     if(!items.length)return null
     return h('div',{key:group,className:'vp-starter'},
      h('strong',null,group==='卡牌'?'初始牌组 · '+deck.reduce((n,c)=>n+c.count,0)+' 张':group==='资源池'?group:'初始'+group),
      row(...items.map((x,i)=>button((x.jump?.name||x.name)+(x.count>1?' × '+x.count:''),()=>x.jump?follow(x.jump):read(x),{key:i,title:x.name+' · L'+x.line})) ))
    })))
 }
 if(dial)add('dial','能量表盘',h(Dial,{dial,read}))
 if(callbacks.length)add('callbacks','方法重写 · '+callbacks.length,h(Fragment,null,
  dim('按方法名关联 Hook 分发。条件、循环和补丁可能影响实际触发顺序。'),
  ...callbacks.map((c,i)=>h('div',{key:i,className:'vp-callback'},
   row(h('strong',null,c.name),dim(basename(c.path)),codeLine(c,read)),
   c.targets.length?row(...c.targets.map(t=>button('查看分发 '+t.name,()=>follow(t),{key:t.id}))):dim('未匹配到显式分发，可查看方法原文')))))
 if(colors.length)add('colors','配色 · '+colors.length,h(Fragment,null,
  dim('可将不透明 RGB 加入当前工程的常用色。原版色值和游戏文件保持不变。'),
  ...colors.map(c=>h('div',{key:c.key,className:'vp-color'},row(
   h('i',{style:{backgroundColor:c.value}}),h('strong',null,c.label),h('code',null,c.value),codeLine(c,read)),
   h(SaveColor,{color:c.value,initial:(item.name+'·'+c.label).slice(0,16)})))))
 if(assets.length)add('assets','资源 · '+assets.length,h(Assets,{assets,read}))
 if(!options.length)return null
 const active=options.find(o=>o.id===tab)||options[0]
 const body=h('div',{className:'vr-profile'},
  row(...options.map(o=>button(o.name,()=>select(o.id),{key:o.id,'aria-pressed':o.id===active.id}))),
  h('div',{className:'vp-content',key:active.id},active.node))
 return card?h('details',{className:'vp-fold',...(tab?{open:true}:{})},h('summary',null,'卡池与外观'+(p.distinct?' · 显示卡池不同':'')),body):body
}
