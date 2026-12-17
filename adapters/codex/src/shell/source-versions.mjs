import {useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'

const labels={name:'名称',kind:'类型',text:'原文或定义',fields:'字段',primary:'主归属',shared:'共享',groups:'关联机制',rules:'细则',sources:'来源',mechanisms:'机制',files:'文件'}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const clean=s=>typeof s==='string'?s.replace(/\r?\n/g,''):s
const unique=list=>new Set(list.map(i=>i.id)).size===list.length
const keys=xs=>new Map(xs.map(x=>[x.id,x]))
const show=v=>v==null?'无':typeof v==='string'?v:JSON.stringify(v,null,2)
function changes(left,right){
 const result=[]
 for(const [key,label] of Object.entries(labels)){
  const a=left?.[key],b=right?.[key]
  if(same(a,b)||key==='text'&&clean(a)===clean(b))continue
  if(['fields','rules'].includes(key)&&[a,b].every(xs=>Array.isArray(xs)&&xs.every(x=>x?.id)&&unique(xs))){
   const before=keys(a),after=keys(b)
   for(const id of new Set([...before.keys(),...after.keys()])){
    const l=before.get(id),r=after.get(id)
    if(!same(l,r))result.push({label:label+' · '+(r?.name||l?.name||id),a:l,b:r})
   }
  }else result.push({label,a,b})
 }
 return result
}
export function compareSourceVersions(left,right){
 const cross=left.docId!==right.docId
 const result=[]
 for(const type of cross?['objects']:['rows','objects']){
  if(!unique(left[type])||!unique(right[type])){
   result.push({name:'存在重复标识，请先复核',kind:'歧义',details:[]})
   continue
  }
  const older=keys(left[type]),newer=keys(right[type])
  for(const id of new Set([...older.keys(),...newer.keys()])){
   const a=older.get(id),b=newer.get(id)
   if(cross&&(!a||!b))continue
   const details=changes(a,b).filter(d=>!cross||d.label!=='来源')
   if(cross){
    const source=(version,object)=>version.rows.filter(row=>object.sources.includes(row.id)).map(row=>row.text).join('\n')
    details.push({label:'对应原文',a:source(left,a),b:source(right,b)})
   }
   if(!cross&&a&&b&&!details.length)continue
   const kind=cross?'共同对象':!a?'新增':!b?(right.complete?'本版未见':'待核对'):'改动'
   result.push({kind,name:(type==='rows'?'文档条目 · ':'对象 · ')+(b||a).name,id,details,
    files:[...new Set([a,b].flatMap(x=>[...x?.files||[],...x?.rules?.flatMap(r=>r?.bindings?.map(v=>v[0])||[])||[]]))]})
  }
 }
 const linked=(v,other)=>{
  const a=new Set(v.objects.map(x=>x.id)),b=new Set(other.objects.map(x=>x.id))
  return v.edges.filter(e=>a.has(e.from)&&b.has(e.to)||b.has(e.from)&&a.has(e.to))
 }
 const before=cross?linked(left,right):left.edges,after=cross?linked(right,left):right.edges
 if(cross?(before.length||after.length):!same(before,after))result.push({name:'对象关系',kind:cross?'交叉引用':'改动',details:[{label:'关系',a:before,b:after}]})
 return result
}
const note=text=>h('div',{className:'mc-text'},text)
const pair={display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:8}
const cell=(x,side)=>h('div',{className:'mc-version-'+side},h('small',null,side==='old'?'− 基线':'+ 对照'),h('div',null,show(x)))
export function SourceVersions({data}){
 const current=data.currentVersions||[],history=data.sourceHistory?.versions||[]
 const versions=[...current,...history.filter(v=>!current.some(c=>v.id===c.id))]
 const [first,setFirst]=useState(''),[second,setSecond]=useState('')
 const right=versions.find(v=>v.id===second)||versions.find(v=>history.some(o=>o.docId===v.docId&&o.id!==v.id))||versions[0]
 const left=versions.find(v=>v.id===first)||versions.find(v=>v.docId===right.docId&&v.id!==right.id)||versions[1]
 const choose=(label,value,set)=>h('label',null,label,h('select',{className:'mc-control',value:value.id,onChange:e=>set(e.target.value)},
  versions.map(v=>h('option',{key:v.id,value:v.id},v.title+' · '+(v.at?new Date(v.at).toLocaleString():'当前')+' · '+v.id.slice(0,8)))))
 const rows=left&&right?compareSourceVersions(left,right):[]
 return h('div',{className:'mc-box mc-versions',style:{maxHeight:'55vh',overflow:'auto'}},
  note('保存机制库时留存设计条目、字段及绑定关系。最多保留 50 份、合计 2 MiB。仅供对照，不改动工程。'),
  !!data.sourceHistory?.omitted&&note('受容量限制，上次保存未保留 '+data.sourceHistory.omitted+' 份。'),
  versions.length<2?note('暂无第二份版本。修改并保存机制库后可在这里查看差异。'):
   h('div',null,h('div',{style:pair},choose('基线',left,setFirst),choose('对照',right,setSecond)),
    note(left.docId===right.docId?'按稳定标识核对，缺少条目不代表原文已删除。':'独立文档只显示共同对象和交叉引用。'),
    left.id===right.id?note('请选择两个不同版本。'):!rows.length?note('没有可比较的变化。'):
    rows.map((r,i)=>h('div',{className:'mc-card',key:i},
     h('b',{title:r.id||''},r.kind+' · '+r.name),!!r.files?.length&&note('关联实现 · '+r.files.join('、')),
     r.details.map((d,j)=>h('div',{key:j},h('small',null,d.label),h('div',{style:pair},cell(d.a,'old'),cell(d.b,'new'))))))))
}
