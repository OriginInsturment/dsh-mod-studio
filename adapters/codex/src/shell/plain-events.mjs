/** Free-form event notes. All indices address the original physical lines.
 * null is an opaque boundary (fenced code, other document entries, etc.). */
const floor=/^第\s*[\d０-９一二三四五六七八九十百]+\s*(?:层|幕|章|关)(?:[\s:：?？·－-].*)?$/
const visit=/^第\s*[\d０-９一二三四五六七八九十百]+\s*次(?:[\s:：?？].*)?$/
const scene=/^(?:营地|火堆|篝火|休息处|商店|驿站|战斗后|路口)\s*[:：]?$/
const branch=/^(分支|选项)\s*(?:([\d０-９一二三四五六七八九十]+)\s*)?[:：]\s*/
const continuation=/^([A-Za-zＡ-Ｚａ-ｚ])\s*(?:继续|后续|结果)\s*[:：]\s*(.*)$/
const choice=/^[（(]?\s*([A-Za-zＡ-Ｚａ-ｚ])\s*[.．、)）：:]\s*(.+)$/
const nested=/^([A-ZＡ-Ｚ])\s*(?:[=＝]\s*[>＞）)]|→|⇒)\s*(.*)$/
const numbered=/^选项\s*([\d０-９]+)\s*[-－—–.．、)）]\s*([^：:\n]{1,64})[:：]\s*(.+)$/
const audience=/^(?:其他玩家|当前玩家|队友|多人)\s*[:：]$/
const outcome=/^(?:奖励|结果|后续|效果|对话|获得|失去|消耗|扣除)\s*[:：]/
const example=/^(?:示例|样例|范例|示范|例子|例如|举例|代码示例|examples?)\s*(?:[:：]|$)/i
const annotation=/^(?:对话|奖励|获得|任务|描述|效果|说明|注意|备注|要求|事件链|分支|支线|选项|结局|后续|结果|条件|触发|示例|样例|范例|待办|设计说明|备忘|测试(?:事项|计划|用例)|第\s*[\d０-９一二三四五六七八九十]+\s*[次层幕]|[A-Za-zＡ-Ｚａ-ｚ]\s*(?:继续|后续|结果))/
const title=s=>!!s&&!annotation.test(s)&&!/^(?:(?:普通|特殊)?事件|其他玩家|当前玩家|队友|多人)$/.test(s)&&/^\p{L}[\p{L}\p{N} ·・'’－-]{0,39}$/u.test(s)
const clean=s=>s.replace(/[:：]$/,'').trim()
const caption=s=>s.replace(/(?:^|\s)\/\/.*$/,'').trim()
const join=(a,b)=>a?a+'\n'+b:b

// Only normalize structural keys. Fullwidth characters in authored text
// and all physical line offsets must survive a round trip through review.
const key=s=>s.normalize('NFKC')
export function eventChoiceStart(line){
  if(typeof line!=='string')return false
  const s=caption(line)
  const m=branch.exec(s)
  if(m?.[0]===s)return m[1]==='分支'||!!m[2]
  return choice.test(s.replace(branch,''))||key(numbered.exec(s)?.[1]||'')==='1'
}
function chainName(s){
  const head=clean(s)
  const name=/^事件链\s*[:：]\s*(.+)$/.exec(head)?.[1]||(/事件链$/.test(head)?head:'')
  return title(name)?name:''
}
function parsePart(lines,part){
  const choices=[],byKey=new Map()
  let description='',owner,sub=false,who=''
  for(let i=part.from+1;i<=part.to;i++){
    const line=lines[i]
    if(!line||visit.test(line))continue
    const s=line.replace(branch,'')
    if(!s)continue
    if(audience.test(line)){who=line;continue}
    const after=nested.exec(s)||continuation.exec(s)
    if(after){
      owner=byKey.get(key(after[1]))
      sub=nested.test(s)
      if(!owner)description=join(description,line)
      else if(after[2])owner.detail=join(owner.detail,after[2])
      continue
    }
    const option=numbered.exec(line)||choice.exec(s)
    if(option&&!(sub&&/[a-z]/.test(key(option[1])))){
      const id=key(option[1])
      owner={key:id,text:option[2].trim(),detail:option[3]?who+option[3].trim():''}
      choices.push(owner)
      // An explicit continuation must identify exactly one parent.
      byKey.set(id,byKey.has(id)?null:owner)
      sub=false
    }else if(owner)owner.detail=join(owner.detail,line)
    else description=join(description,line)
  }
  return {...part,description,choices}
}

// Numbered notes end at the last consecutive choice or its labelled reward.
// Do not sweep up unrelated prose after the last option.
function numberedEnd(lines,first){
  let count=0,to
  for(let n=first;n<lines.length&&lines[n]!=null;n++){
    if(!lines[n])continue
    if(count&&audience.test(lines[n]))continue
    if(count&&outcome.test(lines[n])){to=n;continue}
    const m=numbered.exec(lines[n])
    if(!m||key(m[1])!==String(count+1)||!m[2].trim())break
    count++
    to=n
  }
  if(count>=2)return to
}

export function eventSections(lines){
  let sample=false
  const text=lines.map(s=>{
    const line=s==null?null:caption(s)
    if(!s?.trim()||/^#/.test(line))sample=false
    if(line&&example.test(line))sample=true
    return sample?null:line
  })
  const entries=[]
  // Skip spaces and comment-only lines in lookahead, never jump across
  // a protected block. Precompute once even on large pasted documents.
  const nextLine=[...text.keys()]
  for(let i=text.length-1;i>=0;i--)if(text[i]==='')nextLine[i]=nextLine[i+1]
  function letterPair(first){
    const line=text[first]||''
    if(branch.test(line)&&!line.replace(branch,''))first=nextLine[first+1]
    const a=choice.exec((text[first]||'').replace(branch,''))
    if(!a||key(a[1]).toUpperCase()!=='A')return
    let second=nextLine[first+1]
    while(outcome.test(text[second]))second=nextLine[second+1]
    const b=choice.exec((text[second]||'').replace(branch,''))
    const upper=key(a[1])==='A'
    if(!b||key(b[1])!==(upper?'B':'b'))return
    const after=(text[nextLine[second+1]]||'').replace(branch,'')
    return {upper,follow:continuation.test(after)||nested.test(after)}
  }
  let active,part,location,lastChoice=-1
  function finishPart(end){
    if(!part)return
    while(end>part.from&&!text[end])end--
    active.parts.push(parsePart(text,{...part,to:end}))
    part=null
  }
  function finish(end){
    if(!active)return
    finishPart(end)
    if(active.parts.length&&active.parts.some(p=>p.choices.length||p.description)){
      active.to=active.parts.at(-1).to
      const {name,parts}=active
      active.fields={name,description:parts[0].description}
      entries.push(active)
    }
    active=part=location=null
  }
  for(let i=0;i<text.length;i++){
    const s=text[i]
    if(s==null||/^[\d０-９]+$/.test(s)||/^#{1,6}\s/.test(s)||
       /^(?:下一篇|作者|版本|参考|附录|支线(?:事件)?\s*[\d０-９一二三四五六七八九十]*|(?:特殊|普通)事件)(?:\s|[:：]|$)/.test(s)){finish(i-1);continue}
    if(!s)continue
    const chain=chainName(s)
    if(chain){
      finish(i-1)
      active={kind:'events',name:chain,from:i,parts:[],chain:true}
      continue
    }
    const label=clean(s),n=nextLine[i+1],next=text[n]||''
    if(part&&eventChoiceStart(s))lastChoice=i
    const explicit=/^事件\s*[:：]\s*(.+)$/.exec(label)?.[1]
    const head=explicit||label
    const place=/^(第?\s*[\d０-９一二三四五六七八九十]+\s*[层幕])\s*[-－—–:：]\s*/.exec(head)
    const name=head.slice(place?.[0].length||0)
    if(active&&(floor.test(s)&&!(place&&title(name))||scene.test(s)&&!eventChoiceStart(next))){
      if(active.chain){finishPart(i-1);location=s}
      else finish(i-1)
      continue
    }
    if(!title(name))continue
    const visited=visit.test(next),first=visited?nextLine[n+1]:n
    const line=text[first]||'',marker=branch.exec(line)
    const end=numbered.test(line)?numberedEnd(text,first):undefined
    const stage=active?.chain&&!explicit&&!visited&&
      (location||place||!part&&!active.parts.length||/[:：]$/.test(s)&&marker)
    if(stage){
      finishPart(i-1)
      part={from:i,name,scene:location||place?.[1]||''}
      location=null
    }else{
      // Bare A/B lists are common in prose. An unlabelled title must
      // introduce the first branch, or have a branch and a continuation.
      const declared=explicit||visited
      const pair=(declared||marker||part)&&letterPair(first)
      if(!declared&&part){
        // A stage's own introduction may be a short unpunctuated sentence.
        if(lastChoice<part.from)continue
        if(!marker&&pair?.upper){finish(i-1);continue}
      }
      const labelled=declared&&marker&&choice.test(line.slice(marker[0].length))
      const strong=marker&&(marker[2]?/^[1１一]$/.test(marker[2]):pair?.follow)
      if(end==null&&!labelled&&!(pair&&(declared||strong)))continue
      finish(i-1)
      active={kind:'events',name,from:i,parts:[],chain:false}
      part={name,from:i,scene:visited?next:place?.[1]||''}
    }
    if(end!=null){
      if(stage)finishPart(end)
      else finish(end)
      i=end
    }else if(visited)i=n
  }
  finish(text.length-1)
  return entries
}
