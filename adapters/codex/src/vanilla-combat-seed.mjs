// Only direct, unconditional command chains. A computed hit count, extra
// command, other target or conditional branch must not become a one-hit card.
export function sourceTrial(declaration,values,upgrades){
 const body=declaration.body
 const methods=[...body.matchAll(/\boverride\s+(?:async\s+)?Task\s+OnPlay\s*\([^{};]*\)\s*\{([^{}]*)\}/g)]
 if(methods.length!==1)return
 const action=methods[0][1].replace(/\s+/g,'').replace(/^ArgumentNullException\.ThrowIfNull\(cardPlay\.Target(?:,"cardPlay\.Target"|,)?\);/,'')
 let field,hits=1
 const attack=action.match(/^awaitDamageCmd\.Attack\(DynamicVars\.Damage\.BaseValue\)(?:\.WithHitCount\((\d+)\))?\.FromCard\(this,cardPlay\)\.Targeting\(cardPlay\.Target\)(?:\.WithHitFx\((?:"[\w/.-]+")?\))?\.Execute\(choiceContext\);$/)
 if(attack){
  field='Damage'
  if(attack[1])hits=Number(attack[1])
 }else if(action==='awaitCreatureCmd.GainBlock(Owner.Creature,DynamicVars.Block,cardPlay);'&&/\bnew\s+BlockVar\(\s*\d+m?\s*,\s*ValueProp\.Move\s*\)/.test(body)){
  field='Block'
 }else return
 if(!Number.isInteger(values[field])||values[field]<0||values[field]>99999||hits<1||hits>30)return
 const upgraded=upgrades[field]
 const result={field,base:values[field],hits,path:declaration.path,line:declaration.bodyLine+body.slice(0,methods[0].index).split('\n').length-1}
 if(Number.isInteger(upgraded)&&upgraded>=0&&upgraded<=99999)result.upgraded=upgraded
 return result
}
