// Regenerate from the approved local reference only. Never run or distribute its mock scripts.
import {readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
const input=new URL('../../../../docs/superpowers/specs/2026-12-09-integrated-prototype.html',import.meta.url)
const source=await readFile(input,'utf8'),digest=createHash('sha256').update(source).digest('hex')
if(digest!=='4fa0664c22c1b6b36cfa718683949ad86e526d7f6e7a5845e7f6728be6d08288')throw Error('Review the revised prototype before extracting it.')
const pages=JSON.parse(source.match(/id="pages">([\s\S]*?)<\/script>/)[1])
const shell=source.split('<script')[0],icons={},entries=[]
const nav=shell.match(/<nav>([\s\S]+?)<\/nav>/)[1]
for(const m of nav.matchAll(/<h6>(.*?)<\/h6>|<div class="foot">|<a data-k="([^"]+)" data-l="([^"]+)"[^>]*><svg[^>]*><use href="#([^"]+)"/g)){
 if(m[1]||!m[2])entries.push({label:m[1]||'工程',items:[]})
 else entries.at(-1).items.push({key:m[2],label:m[3],icon:m[4]})
}
if(entries.flatMap(x=>x.items).length!==21)throw Error('Unexpected navigation')
const notice='Generated from 2026-12-09-integrated-prototype.html · '+digest
const css=['/* '+notice+' */']
for(const [name,page] of Object.entries({shell,...pages})){
 if(['src','kb'].includes(name))continue
 for(const [,id,content] of page.matchAll(/<symbol id="([^"]+)"[^>]*>([\s\S]*?)<\/symbol>/g)){
   const parts=[...content.matchAll(/<(path|rect|circle|polyline|line|ellipse|polygon)\b([^>]*)>/g)].map(([,tag,attrs])=>[tag,Object.fromEntries([...attrs.matchAll(/\b(d|x|y|width|height|rx|ry|cx|cy|r|points|x1|x2|y1|y2)="([^"]+)"/g)].map(x=>[x[1],x[2]]))])
   if(parts.length&&!icons[id])icons[id]=parts
 }
 // The second stylesheet in the combined demo only hides embedded navigation.
 let style=page.match(/<style>([\s\S]*?)<\/style>/)[1].replaceAll('\r','').trim()
 if(/@import|url\s*\(|<\/style/i.test(style))throw Error('Unexpected external style')
 if(name==='shell'){
   style=style.slice(0,style.indexOf('main{overflow')).replace(':root',':scope').replace('body{',':scope{')
   css.push('@scope (.prototype-shell) to (.ms2-main,.ms2-modalBackdrop) {\n'+style+'\n}')
 }else{
   style=style.replace(':root',':scope').replace(/(^|[}\n])body\{/g,'$1:scope{').replace(/(^|[}\n])main\{/g,'$1:scope{')
   css.push('@scope ([data-proto="'+name+'"]) to (.ms2-modalBackdrop,[data-proto]) {\n'+style+'\n}')
 }
}
const emit=(file,body)=>writeFile(new URL('./src/shell/'+file,import.meta.url),body+'\n')
await emit('prototype-source.css',css.join('\n').replace(/[ \t]+$/gm,''))
await emit('prototype-source.mjs','// '+notice+'\nexport const menu='+JSON.stringify(entries,null,2)+'\nexport const icons='+JSON.stringify(icons,null,2))
console.log(entries.length+' groups, '+Object.keys(icons).length+' original icons, '+css.length+' style blocks')
