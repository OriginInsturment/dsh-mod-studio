import {useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
const button=(label,click,extra={})=>h('button',{type:'button',className:'mc-action',onClick:click,...extra},label)
function Pane({label,value,side,line}){
 return h('section',{className:'fd-pane '+side},
  h('div',{className:'fd-label'},label,h('small',null,value.split('\n').length+' 行')),
  h('pre',{tabIndex:0,'aria-label':label},...value.split(/\r?\n/).map((s,i)=>h('div',{key:i},
   h('i',{'aria-hidden':true},line+i),h('code',null,s||' ')))))
}
export function FlowDiff({plan,confirm,close,busy}){
 const [ok,allow]=useState(false)
 const {path,namespace,className,method,line,before,after,unchanged,undo}=plan
 const name=[namespace,className,method].filter(Boolean).join('.')
 const action=undo?'确认撤销写入':plan.insert?'确认新增方法':'确认替换方法体'
 return h('div',{className:'fd-wrap'},
  h('div',{className:'fd-id'},h('strong',null,plan.ruleName),h('code',null,name+' · L'+line)),
  h('code',{className:'fd-path'},path),
  h('div',{className:'fd-note'},unchanged?'当前方法体与生成结果完全一致，无需写入。':undo?(plan.insert?'仅撤销上次新增的方法，保留已保存的编排和绑定。':'恢复上次编排写入前的代码。已保存的编排和试算输入保持不变。'):plan.insert?'此类中没有该方法，将新增完整回调。现有成员不变，新增后会覆盖对应基类的默认回调。':'将替换整个方法体，原有逻辑、局部变量和体内注释会被移除。方法签名及文件其他内容保持不变。'),
  h('div',{className:'fd-pair'},h(Pane,{label:plan.insert?'当前类':'当前方法体',value:before||'尚无此方法',side:'fd-before',line}),!unchanged&&h(Pane,{label:undo?'撤销后':plan.insert?'待新增方法':'替换后',value:after||'恢复为无此方法',side:'fd-after',line})),
  h('small',null,undo?'撤销后需重新核对源码与验收记录。':'仅检查 C# 语法。确认后可在本端撤销该文件最近一次写入，仍需编译和游戏验证。'+(plan.hadBackup&&!unchanged?'本次将替换该文件在本端的上次撤销记录。':'')),
  !unchanged&&h('label',{className:'fd-ack'},h('input',{type:'checkbox',checked:ok,onChange:e=>allow(e.target.checked)}),plan.insert&&!undo?'我已核对目标类，同意新增此方法':'我已核对目标和完整方法体'),
  h('div',{className:'mc-row fd-actions'},button('返回细则',close,{disabled:busy}),
   !unchanged&&button(busy?'正在核对…':action,confirm,{disabled:!ok||busy,className:'mc-action mc-primary'})))
}
