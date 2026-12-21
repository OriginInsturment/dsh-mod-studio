import {maskCSharp} from './card-scan.mjs'
import {fingerprint} from './entry-transaction.mjs'

const bases=new Set([
 'PowerModel','MegaCrit.Sts2.Core.Models.PowerModel',
 'CustomPowerModel','BaseLib.Abstracts.CustomPowerModel',
 'ModPowerTemplate','STS2RitsuLib.Scaffolding.Content.ModPowerTemplate'
])
const reserved=new Set(('abstract as base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object operator out override params private protected public readonly ref return sbyte sealed short sizeof stackalloc static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using virtual void volatile while global dynamic var record required file scoped nint nuint __arglist __makeref __reftype __refvalue').split(' '))
const identifier=s=>typeof s==='string'&&/^[A-Za-z_]\w*$/.test(s)&&!reserved.has(s)
const validPath=s=>typeof s==='string'&&/^Scripts\/.+\.cs$/i.test(s)&&!/[\\:\x00-\x1f]/.test(s)&&s.split('/').every(p=>p&&!/[. ]$/.test(p))

// A closed header grammar keeps aliases, conditionals, partial declarations,
// primary constructors and lookalikes such as Other.PowerModel out of the list.
const header=/^\s*(?:using\s+(?:global::)?[\w.]+\s*;\s*)*namespace\s+([\w.]+)\s*[;{]\s*(?:\[\s*RegisterPower\s*\]\s*)?(?:(?:public|internal)\s+)?(?:sealed\s+)?class\s+(\w+)\s*:\s*((?:global::)?[\w.]+)\s*\{/d
const rules=[
 ['StackType',/\bpublic\s+override\s+PowerStackType\s+StackType\s*=>\s*PowerStackType\s*\.\s*Counter\s*;/,true],
 ['InstanceType',/\bpublic\s+override\s+PowerInstanceType\s+InstanceType\s*=>\s*PowerInstanceType\s*\.\s*None\s*;/,false],
 ['AllowNegative',/\bpublic\s+override\s+bool\s+AllowNegative\s*=>\s*false\s*;/,false]
]
function matchesPower(text,d,names){
 // Interpolated/raw strings and unusual newlines may disagree with a lexical
 // mask. Skip them instead of letting embedded C# stand in for a declaration.
 if(/"""|[\u0085\u2028\u2029]/.test(text))return
 const code=maskCSharp(text.replace(/^\uFEFF/,''))
 if(/[#@$\\\p{Cf}]|\bdelegate\b/u.test(code))return
 const h=header.exec(code)
 if(!h||h[1]!==d.namespace||h[2]!==d.className)return
 const model=h[3].replace(/^global::/,'')
 if(!bases.has(model)||!model.includes('.')&&names.has(model.toLowerCase()))return
 const line=h[0].slice(0,h.indices[2][0]).split(/\r\n?|\n/).length
 if(d.line!=null&&d.line!==line)return
 const body=code.slice(h[0].length)
 for(const [name,pattern,required] of rules){
  const occurrences=body.match(new RegExp('\\b'+name+'\\b','g'))?.length||0
  const members=d.members?.filter(m=>m.name===name)
  if(members&&(members.length!==occurrences||members.some(m=>m.kind!=='属性')))return
  if(!occurrences&&!required)continue
  if(occurrences!==1||!pattern.test(body))return
 }
 return line
}

// Only return references. Generated files can supply a power but acquire no
// write permission. Re-read through projectReads and bind to its Roslyn digest.
export async function flowCatalog(listing,reads){
 const names=new Map(),result=[]
 for(const file of listing.files)for(const d of file.declarations||[]){
  const name=d.className.toLowerCase()
  names.set(name,(names.get(name)||0)+1)
 }
 for(const file of listing.files){
  if(!validPath(file.path)||file.large||file.parseFailed||file.declarations?.length!==1)continue
  const [d]=file.declarations
  if(d.kind!=='ClassDeclaration'||d.partial||!identifier(d.className)||names.get(d.className.toLowerCase())!==1||
     !d.namespace?.split('.').every(identifier)||/^(?:MegaCrit|BaseLib|STS2RitsuLib|Godot|System)(?:\.|$)/i.test(d.namespace))continue
  if(d.members&&!d.members.some(m=>m.name==='StackType'&&m.kind==='属性'))continue
  let text
  try{text=(await reads.text(file.path)).text}catch{continue}
  if(typeof text!=='string'||fingerprint(text)!==file.fingerprint)continue
  const line=matchesPower(text,d,names)
  if(line){
   const powerType=maskCSharp(text).match(/\bpublic\s+override\s+PowerType\s+Type\s*=>\s*PowerType\.(Buff|Debuff|None)\s*;/)?.[1]
   if(powerType&&d.namespace.length+d.className.length<180)result.push({type:d.namespace+'.'+d.className,file:file.path,line,powerType})
  }
 }
 return result.sort((a,b)=>a.type.localeCompare(b.type,'en'))
}
