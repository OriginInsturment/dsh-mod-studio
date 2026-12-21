import {checkedCases} from './combat-model.mjs'
export const colors={gold:'#EFC851',green:'#7FFF00',blue:'#87CEEB',red:'#FF5555',purple:'#EE82EE',orange:'#FFA518',aqua:'#2AEBBE',pink:'#FF78A0',cream:'#FFF6E2'}
export const labels={gold:'关键词 / 金色',green:'提升 / 绿色',blue:'数值 / 蓝色',red:'降低 / 红色',purple:'紫色',orange:'橙色',aqua:'青色',pink:'粉色',cream:'正文 / 米白'}
export const hex=v=>typeof v==='string'&&/^#[a-f0-9]{6}$/i.test(v)
export const keywordNames={Unplayable:'不能被打出',Innate:'固有',Retain:'保留',Sly:'奇巧',Ethereal:'虚无',Exhaust:'消耗',Eternal:'永恒'}
export const pinKey=p=>JSON.stringify([p.scope||'',p.version,p.id])
export const defaults=()=>({colors:{},keywords:{},swatches:[],cases:[],pins:[],font:16,space:1.8})
const valid=(ok)=>{if(!ok)throw Error('请核对颜色、字号与收藏。颜色格式为 #RRGGBB。')}
export function checkedSwatches(list){
 valid(Array.isArray(list)&&list.length<=24)
 const names=new Set()
 return list.map(s=>{
  const name=typeof s?.name==='string'?s.name.trim():''
  if(!name||name.length>16||/[\u0000-\u001f\u007f]/.test(name)||names.has(name.toLowerCase()))throw Error('请填写不重复的常用色名称，最多 16 字。')
  names.add(name.toLowerCase())
  valid(hex(s.color))
  return {name,color:s.color.toUpperCase()}
 })
}
export function validateVanilla(prefs){
 valid(prefs&&typeof prefs==='object'&&!Array.isArray(prefs))
 const keywords=prefs.keywords===undefined?{}:prefs.keywords
 valid(keywords&&typeof keywords==='object'&&!Array.isArray(keywords))
 valid(Object.entries(keywords).every(([k,v])=>Object.hasOwn(keywordNames,k)&&hex(v)))
 const c=prefs.colors
 valid(c&&typeof c==='object'&&!Array.isArray(c))
 valid(Object.entries(c).every(([k,v])=>Object.hasOwn(colors,k)&&hex(v)))
 valid(Number.isInteger(prefs.font)&&prefs.font>=12&&prefs.font<=28&&[1.4,1.6,1.8,2,2.2].includes(prefs.space))
 valid(Array.isArray(prefs.pins)&&prefs.pins.length<=60)
 const ids=new Set()
 const pins=prefs.pins.map(p=>{
  valid(p&&typeof p.id==='string'&&p.id.length>0&&p.id.length<=768&&!ids.has(pinKey(p)))
  valid(p.scope===undefined||typeof p.scope==='string'&&/^[a-f0-9]{64}$/.test(p.scope))
  ids.add(pinKey(p))
  valid(['models','hooks','scenes','locale','code'].includes(p.section))
  for(const [v,cap] of [[p.name,150],[p.group,100],[p.note,1000],[p.version,120]])valid(typeof v==='string'&&v.length<=cap)
  return {...(p.scope?{scope:p.scope}:{}),id:p.id,section:p.section,name:p.name,group:p.group,note:p.note,version:p.version}
 })
 const swatches=checkedSwatches(prefs.swatches===undefined?[]:prefs.swatches)
 return {colors:{...c},keywords:{...keywords},swatches,cases:checkedCases(prefs.cases===undefined?[]:prefs.cases),pins,font:prefs.font,space:prefs.space}
}
