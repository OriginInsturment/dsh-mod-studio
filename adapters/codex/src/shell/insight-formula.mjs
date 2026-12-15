// Arithmetic preview only. The grammar has no calls, member access, strings,
// implicit multiplication, dynamic identifiers or access to the global scope.
const label=/^[A-Za-z][A-Za-z_0-9]*$|^\p{Script=Han}+$/u
const operators={'+':(a,b)=>a+b,'-':(a,b)=>a-b,'*':(a,b)=>a*b,'/':(a,b)=>b===0?NaN:a/b}
export function formulaPreview(text){
  if(typeof text!=='string'||text.length>256||/[\r\n]/.test(text))return null
  const normalized=text.trim().replace(/[（）：＝＋％＊／－]/g,s=>String.fromCharCode(s.charCodeAt(0)-0xfee0))
    .replace(/[×·]/g,'*').replace(/÷/g,'/').replace(/−/g,'-')
    .replace(/([\p{Script=Han}\d)])\s*[xX](?=\s*[\d(])/gu,'$1*')
  const parts=normalized.split(/[:=]/)
  if(parts.length>2||parts.length===2&&!label.test(parts[0].trim()))return null
  const expression=parts.at(-1).trim()
  const tokens=expression.match(/\d+(?:\.\d+)?|[A-Za-z][A-Za-z_0-9]*|\p{Script=Han}+|\S/gu)
  if(!tokens||tokens.length>80)return null
  const names=new Set()
  let pos=0,operations=0
  function atom(depth){
    if(depth>16)return null
    const t=tokens[pos++]
    let fn
    if(t==='('){
      fn=parse(depth+1,0)
      if(tokens[pos++]!==')')return null
    }else if(t==='-'){
      const child=atom(depth+1)
      if(!child)return null
      return args=>-child(args)
    }else if(!t||t.length>32)return null
    else if(/^\d/.test(t))fn=()=>Number(t)
    else if(label.test(t)&&!Object.hasOwn(Object.prototype,t)&&t!=='prototype'){
      names.add(t)
      fn=args=>args[t]
    }else return null
    if(fn&&tokens[pos]==='%'){
      operations++
      pos++
      return args=>fn(args)/100
    }
    return fn
  }
  function parse(depth,min){
    let left=atom(depth)
    if(!left)return null
    while(Object.hasOwn(operators,tokens[pos])){
      const t=tokens[pos],precedence=t==='*'||t==='/'?2:1
      if(precedence<min)break
      pos++
      operations++
      const right=parse(depth,precedence+1),before=left
      if(!right)return null
      left=args=>{
        const a=before(args),b=right(args)
        return Number.isFinite(a)&&Number.isFinite(b)?operators[t](a,b):NaN
      }
    }
    return left
  }
  const evaluate=parse(0,0)
  if(!evaluate||pos!==tokens.length||!operations||names.size>8)return null
  return {expression,variables:[...names],calculate(values){
    if(!values||typeof values!=='object')return null
    for(const name of names)if(!Object.hasOwn(values,name)||!Number.isFinite(values[name]))return null
    const result=evaluate(values)
    return Number.isFinite(result)?result:null
  }}
}
