import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {viewport} from './reference.mjs'

export function pairEvidence(left,right){
 for(const frame of [left,right]){
  assert(frame?.stable && frame.viewport?.width>0 && frame.viewport.height>0,'缺失或不稳定')
  assert(!frame.failed?.length && !frame.errors?.length && frame.text!=='','图片、脚本或正文异常')
 }
 assert.deepEqual(left.viewport,right.viewport)
 return {left,right}
}

const modes={exact:'原型同态',nearest:'最近参照',t7:'t7 存档'}
async function inspect(page,file,size){
 const data=await readFile(file)
 const result=await page.evaluate(async base64=>{
  const img=new Image()
  img.src='data:image/png;base64,'+base64
  await img.decode()
  const canvas=document.createElement('canvas')
  canvas.width=128;canvas.height=96
  const ctx=canvas.getContext('2d')
  ctx.drawImage(img,0,0,128,96)
  const pixels=new Uint32Array(ctx.getImageData(0,0,128,96).data.buffer)
  return {width:img.width,height:img.height,colors:new Set(pixels).size}
 },data.toString('base64'))
 const {colors,...dimensions}=result
 assert(colors>8,'空白截图 '+file)
 assert.deepEqual(dimensions,viewport(size),file)
 return dimensions
}

function geometryNotes(row,left,right){
 const notes=[]
 if(row.referenceMode==='nearest')notes.push('原型无此状态，左图为'+row.label+'（'+(row.control||'默认页')+'），不比较「'+row.expected+'」特有内容。')
 if(row.referenceMode==='t7')notes.push('左图仅有历史 PNG，无法复核当时的加载与逐帧布局。')
 if(right.viewport.width<900)notes.push('窄屏：保留原型溢出，实测按可用宽度适配。')
 if(right.scroll?.length)notes.push('实测有滚动偏移，详见记录。')
 if(right.overflow>1)notes.push('实测页面横向溢出 '+right.overflow+' px。')
 if(right.viewport.width>=1440){
  for(const [label,value,target] of [['顶栏',right.header?.[3],73],['导航',right.nav?.[2],232]]){
   if(value!=null&&Math.abs(value-target)>1)notes.push(label+'实测 '+value+' px，目标 '+target+' px。')
  }
  const limit=({preview:1180,doc:1500})[row.key]||1040
  if(!['start','code','src','kb'].includes(row.key)&&right.contentWidth>limit+1)notes.push('主区 '+right.contentWidth+' px，目标上限 '+limit+' px。')
 }
 if(left.header&&right.header&&Math.abs(left.header[3]-right.header[3])>1)notes.push('顶栏高（左 / 右）'+left.header[3]+' / '+right.header[3]+' px。')
 if(left.offset)notes.push('原型已隐藏演示条（高 '+left.offset.toFixed(1)+' px）。')
 return notes
}

async function capturePair(root,{row,size,id},refs,meta,page){
 const t7=row.referenceMode==='t7'
 const leftFile=t7?path.join(root,'..','reference-t7','baseline',row.source+'-'+size+'.png'):path.join(root,'reference',id+'.png')
 const rightFile=path.join(root,'acceptance',id+'.png')
 const dimensions=await inspect(page,leftFile,size)
 await inspect(page,rightFile,size)
 const left=t7?{viewport:dimensions,stable:null}:refs[id],right=meta[id]
 const issue=right.failed.length>0
 if(issue){
  assert(right.stable&&right.text&&left?.stable,id)
  assert.deepEqual(left.viewport,right.viewport)
 }else if(t7){pairEvidence(right,right);assert.deepEqual(dimensions,right.viewport)}
 else {pairEvidence(left,right);assert(left.inner.stable&&left.inner.text&&!left.inner.failed.length,id)}
 assert.deepEqual(right.viewport,dimensions)
 const reference=(t7?'archive-t7/':'reference/')+id+'.png',actual='acceptance/'+id+'.png'
 if(t7)await copyFile(leftFile,path.join(root,reference))
 const notes=geometryNotes(row,left,right)
 if(issue)notes.push('实测有 '+right.failed.length+' 张图片解码失败，需核对回退。')
 return {id,row,size,reference,actual,pair:'index.html#'+id,geometry:{left,right},notes,conclusion:issue?'图片异常，未通过':row.referenceMode==='nearest'?'非同态，仅供参照':'待人工核对'}
}
function gallery(records,run,light){
 const links=new Map()
 const cards=records.map(({id,row,size,reference,actual,notes,conclusion,geometry})=>{
  if(!links.has(row.label))links.set(row.label,id)
  const {width,height}=geometry.right.viewport
  const figure=(file,label)=>`<a href="${file}" target="_blank" rel="noopener">${label} ↗<img loading="lazy" width="${width}" height="${height}" src="${file}" alt="${row.action} · ${label}"></a>`
  return `<section id="${id}"><h2><a href="#${id}">${row.action}</a>　<small>${size} · ${modes[row.referenceMode]} · ${conclusion}</small></h2>
  <div>${figure(reference,row.referenceMode==='t7'?'旧版 t7':'整合原型')}${figure(actual,'实测 '+run)}</div>
  <p>${light[row.tab].id===id?'<a href="'+light[row.tab].actual+'" target="_blank" rel="noopener">浅色实测 ↗</a>　':''}${notes.join(' ')} 实测主区净宽：${geometry.right.contentWidth??'未取值'} px。</p></section>`
 })
 return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>创作台 · 逐页对照</title>
 <style>body{margin:auto;max-width:1720px;background:#10131b;color:#edf0f7;font:15px/1.65 system-ui;padding:2vw}a{color:#aad3ff;text-decoration:none}a:hover{text-decoration:underline}nav{position:sticky;top:0;background:#181e2b;padding:10px;display:flex;flex-wrap:wrap;gap:4px 16px;border-radius:8px}section{scroll-margin-top:155px;border-top:1px solid #343d52;margin:24px 0}section:target h2 a{color:#ffce76}small,p{color:#b8c5da;font-size:14px;font-weight:400}div{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}img{display:block;width:100%;height:auto;margin-top:8px}h2{font-size:19px}@media(max-width:760px){nav{overflow:auto;flex-wrap:nowrap;white-space:nowrap}section{scroll-margin-top:60px}}</style>
 <h1>创作台 · ${run} 逐页对照</h1><p>${records.length} 组深色截图，左侧参考，右侧为隔离样例的 AppBridge 浏览器实测。点图查看原尺寸，点标题定位。候选使用模拟编译及远端，不代表原生窗口或游戏验收。原型同态指状态对应，不表示视觉通过。</p>
 <nav><a href="report.json">记录 JSON ↗</a>${[...links].map(([label,id])=>`<a href="#${id}">${label}</a>`).join('')}</nav>${cards.join('')}</html>`
}

export async function publish(root,cases,refs,meta,browser,light){
 const run=path.basename(root)
 assert(/^[\w.-]+$/.test(run))
 const dest=fileURLToPath(new URL('../../../../../../deliverables/studio-'+run+'-review/',import.meta.url))
 for(const folder of ['reference','archive-t7','acceptance'])await mkdir(path.join(dest,folder),{recursive:true})
 await mkdir(path.join(root,'archive-t7'),{recursive:true})
 const records=[],page=await browser.newPage()
 try{
  for(const item of Object.values(light)){
   await inspect(page,path.join(root,item.actual),'1440x1000')
   await copyFile(path.join(root,item.actual),path.join(dest,item.actual))
  }
  for(const target of cases)records.push(await capturePair(root,target,refs,meta,page))
 }finally{await page.close()}
 for(const {reference,actual} of records){
  for(const name of [reference,actual])await copyFile(path.join(root,name),path.join(dest,name))
 }
 for(const directory of [root,dest]){
  await writeFile(path.join(directory,'report.json'),JSON.stringify({run,records,light},null,2))
  await writeFile(path.join(directory,'index.html'),gallery(records,run,light))
 }
 const check=await browser.newPage()
 try{
  await check.goto(pathToFileURL(path.join(dest,'index.html')).href)
  assert.equal(await check.locator('section').count(),cases.length)
  assert.equal(await check.locator('section img').count(),cases.length*2)
  await check.locator('nav a').filter({hasText:'卡牌'}).click()
  assert(check.url().endsWith('#cards-library-1440x1000'))
  const card=check.locator('section:target img')
  const widths=await card.evaluateAll(async imgs=>Promise.all(imgs.map(async img=>{await img.decode();return img.clientWidth})))
  assert(widths[0]>0 && widths[0]===widths[1])
  const opened=check.waitForEvent('popup')
  await card.last().click()
  const popup=await opened
  await popup.waitForLoadState()
  assert(popup.url().endsWith('/acceptance/cards-library-1440x1000.png'))
  await popup.close()
 }finally{await check.close()}
 assert.deepEqual(records.filter(r=>r.geometry.right.failed.length).map(r=>r.id),[],'实测存在解码失败')
 console.log('画册',records.length,path.join(dest,'index.html'))
}
