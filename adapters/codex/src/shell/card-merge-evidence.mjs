// These are navigation hints, not parser bindings. Match against the
// current file for display only, never as locations for patching.
const hints=[
  [/^ClassName$/,/\bclass\s+/],
  [/^Pool$|^Appearance$/,/\b(?:RegisterCard|Pool|CardPool|PoolType)\b/],
  [/^Starter/,/\b(?:StartingDeck|StartingCards|Starter)\b/],
  [/^Cost|^Type$|^Target$|^Rarity$/,/\b(?:base\s*\(|CardType|EnergyCost|CardRarity|TargetType|HasEnergyCostX|OnUpgrade)/],
  [/Keywords/,/Keywords?|OnUpgrade/],
  [/^HoverTips/,/HoverTip/],
  [/^Portrait|^Frame/,/Portrait|FramePath|AssetProfile/],
  [/^Hits$|^HasAttack$|^Damage$/,/\b(?:Attack|DamageVar|Hits|OnPlay|WithHits|HitCount)\b/],
  [/^HasBlock$|^Block$/,/\b(?:BlockVar|GainBlock|OnPlay)\b/],
  [/^Upgrade/,/OnUpgrade|UpgradeValueBy/],
  [/^Power|^DynamicVars|^Cards$|^Energy$|^SemanticEffects/,/CanonicalVars|DynamicVars|OnPlay|PowerVar/]
]
export function mergeEvidence(file,text,fields,manual){
  const lines=text.split(/\r?\n/)
  const byKey=new Map(fields.map(f=>[f.key,f]))
  return manual.map(item=>{
    const field=byKey.get(item.key)
    const pattern=hints.find(([key])=>key.test(item.key))?.[1]
    const indexes=new Set()
    if(field?.file===file&&field.line>0&&field.line<=lines.length)indexes.add(field.line-1)
    if(pattern)for(let i=0;i<lines.length&&indexes.size<4;i++){
      const line=lines[i].trim()
      if(line&&!line.startsWith('//')&&pattern.test(line))indexes.add(i)
    }
    const evidence=[...indexes].sort((a,b)=>a-b).map(i=>{
      const line=lines[i].trim()
      return (i+1)+'  '+(line.length>260?line.slice(0,260)+'…':line)
    }).join('\n')
    return evidence?{...item,evidence}:item
  })
}
