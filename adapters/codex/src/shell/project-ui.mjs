import {studioElement as h} from '../client-bridge.mjs'
export const button = (label,onClick,disabled=false,style='',props={}) =>
  h('button',{type:'button',className:'ms2-btn '+style,onClick,disabled,...props},label)
export const icon = (ctx,name,size=17) => h(ctx.Icon,{name,size})
export const time = date => date ? new Date(date).toLocaleString('zh-CN',{hour12:false}) : '暂无记录'
export const hint = text => h('p',{className:'ms2-hint'},text)
export const warn = text => text ? h('div',{className:'cs-alert',role:'alert'},text) : null
