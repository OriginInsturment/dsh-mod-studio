import {useEffect,useState} from 'react'
import {h,btn,hint,row} from './design-ui.mjs'

export function SoundOutput({ctx,close}){
 const projectRoot=ctx.state.root
 const [plan,show]=useState(),[busy,wait]=useState(true),[error,warn]=useState(''),[done,finish]=useState('')
 const [prior,compare]=useState(false)
 const call=args=>ctx.api('b2-sound-output',{projectRoot,...args})
 useEffect(()=>{
  let live=true
  wait(true);warn('');show(null);finish('');compare(false)
  call({}).then(data=>{if(live)show({...data,projectRoot})},e=>{if(live)warn(e.message)})
    .finally(()=>{if(live)wait(false)})
  return ()=>{live=false}
 },[projectRoot])
 async function run(undo,confirm=false){
  if(busy||ctx.isCurrentProject?.()===false)return
  wait(true);warn('');compare(false);finish('')
  try{
   const result=await call(confirm?{undo,confirm:true,stamp:plan.stamp}:{undo})
   if(confirm){
    show(null)
    finish(undo?'已恢复生成前的文件状态。':'已写入 '+plan.file+'。编译和游戏内触发仍需验证。')
   }else show({...result,undo,projectRoot})
  }catch(e){warn(e.message);show(null)}
  finally{wait(false)}
 }
 const valid=plan?.projectRoot===projectRoot
 const label=valid&&(plan.recovering?'恢复中断写入':plan.undo?(plan.text===null?'确认移除生成文件':'确认撤销'):plan.before===null?'确认新建':'确认更新')
 return h('div',{className:'sound-output'},
  row(btn('预览生成',()=>run(false),valid&&!plan.undo,busy),
      btn('撤销上次生成',()=>run(true),valid&&plan.undo,busy)),
  busy&&hint('正在核对工程与音频…'),
  error&&h('p',{role:'alert'},error),
  done&&h('p',{role:'status'},done),
  valid&&h('div',{className:'sound-preview'},
   row(h('strong',null,plan.file),plan.undo?hint('只恢复代码，保留当前音频绑定。'):hint(plan.count+' 条已保存事件 · '+(plan.unchanged?'代码一致':plan.before===null?'新文件':'更新'))),
   !plan.undo&&hint('只生成 Godot 播放接口，不自动接入游戏。优先匹配关联对象，再使用通用绑定。循环终点按帧检查。'),
   !plan.undo&&plan.count===0&&hint('绑定已全部解除。更新后保留接口，清空事件。'),
   !!plan.examples?.length&&h('details',null,
    h('summary',null,'查看调用示例与停止方法'),
    hint('在主线程传入场景中的节点 owner。各行独立调用，提前停止时执行 playback?.Dispose()，节点退出时自动清理。'),
    h('pre',{tabIndex:0},plan.examples.join('\n'))),
   row(btn('变更后',()=>compare(false),!prior,busy),btn('变更前',()=>compare(true),prior,busy)),
   h('pre',{tabIndex:0,'aria-label':prior?'变更前代码':'变更后代码'},(prior?plan.before:plan.text)??'此文件不存在'),
   !plan.unchanged&&row(btn(label,()=>run(plan.undo,true),true,busy||prior))),
  row(btn('关闭',close,false,busy)))
}
