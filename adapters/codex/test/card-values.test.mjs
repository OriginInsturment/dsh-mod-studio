import test from 'node:test'
import assert from 'node:assert/strict'
import {scanSources} from './card-scan-fixture.mjs'
import {cardValues,verifiedVariableKey} from '../src/card-values.mjs'

const card={className:'Demo'}
const variables=[{className:'RuneVar',varKey:'Runes-X',file:'RuneVar.cs'}]
const sample=(vars,upgrade='',other='')=>`namespace Game {
  public class Demo : CardModel {
    ${other}
    protected override IEnumerable<DynamicVar> CanonicalVars => [${vars}];
    ${upgrade===null?'':`protected override void OnUpgrade() {${upgrade}}`}
  }
}`
const read=text=>cardValues(text,card,variables).rows
const edit=(text,...changes)=>cardValues(text,card,variables,changes)
const change=({id},before,after)=>({id,before,after})
const values=rows=>rows.map(({name,before,after})=>[name,before,after])

test('calculated results follow only their base; never edit a multiplier or an unrelated method',async()=>{
  const text=sample(`new CalculationBaseVar(7), new ExtraDamageVar(3m), new CalculationExtraVar(-0.1M),
    new CalculatedDamageVar(ValueProp.Move).WithMultiplier((x,y)=>{var temp=new DamageVar(7,ValueProp.Move);return 12;})`,
    `DynamicVars.CalculationBase.UpgradeValueBy(2);
     DynamicVars.ExtraDamage.UpgradeValueBy(1m);`,
    'void Play(){new CalculationBaseVar(7);} string s="} CanonicalVars => [new CardsVar(5)];";')
  const scan=await scanSources({'Demo.cs':text})
  const {rows}=cardValues(text,scan.items.find(item=>item.kind==='card'),[])
  assert.deepEqual(values(rows),[['CalculationBase',7,9],['ExtraDamage',3,4],['CalculationExtra',-0.1,-0.1],['CalculatedDamage',7,9]])
  const [base,extra,coefficient,result]=rows
  assert.equal(result.derivedFrom,base.id)
  assert.equal(result.derivedKind,'CalculatedDamageVar')
  assert.ok(result.readonly)
  assert.throws(()=>edit(text,change(result,0,1)))
  const out=edit(text,change(base,12,10),change(extra,1,1),change(coefficient,0.2,0.2))
  assert.equal(out.text,text.replace('=> [new CalculationBaseVar(7)','=> [new CalculationBaseVar(12)').replace('ExtraDamageVar(3m)','ExtraDamageVar(1m)').replace('-0.1M','0.2M').replace('UpgradeValueBy(2)','UpgradeValueBy(-2)').replace('UpgradeValueBy(1m)','UpgradeValueBy(0m)'))
  assert.deepEqual(values(read(out.text)).at(-1),['CalculatedDamage',12,10])
  assert.deepEqual(out.additions,[])
})

test('use real variable keys and power types, preserving comments, suffixes and exact decimal arithmetic',()=>{
  const text=sample(`new RuneVar(3), new PowerVar<Game.WeakPower>(1), new DynamicVar("Fire-Damage", /*2*/ 0.1m)`,
    `this.DynamicVars[RuneVar.Key].UpgradeValueBy(-1);
     base.DynamicVars.Power<Game.WeakPower>().UpgradeValueBy(2);
     DynamicVars["Fire-Damage"].UpgradeValueBy(0.2M);`)
  const rows=read(text)
  assert.deepEqual(values(rows),[['Runes-X',3,2],['WeakPower',1,3],['Fire-Damage',0.1,0.3]])
  assert.ok(rows.every(row=>!row.readonly&&row.linked===false&&row.canSplit===false))
  const out=edit(text,change(rows[2],0.3,0.1),change(rows[0],0,0),change(rows[1],3,2))
  assert.match(out.text,/\/\*2\*\/ 0\.3m/)
  assert.match(out.text,/UpgradeValueBy\(-0\.2M\)/)
  assert.deepEqual(values(read(out.text)),[['Runes-X',0,0],['WeakPower',3,2],['Fire-Damage',0.3,0.1]])
})

test('split only changed linked rows in a simple method, preserve BOM, CRLF, trailing comments and cost',()=>{
  const text='\ufeff'+sample('new DamageVar(4,ValueProp.Move), new BlockVar(8,ValueProp.Move), new CardsVar(2), new EnergyVar(1)',
    '\n      base.OnUpgrade();\n      EnergyCost.UpgradeBy(-1); // keep }\n    ').replaceAll('\n','\r\n')
  const rows=read(text)
  assert.ok(rows.every(row=>typeof row.id==='string'&&row.linked===true&&row.canSplit===true))
  const out=edit(text,change(rows[0],5,5),change(rows[1],8,10),change(rows[2],2,1))
  assert.equal(out.additions.length,2)
  assert.ok(out.additions.every(s=>s.endsWith(';')&&out.text.includes('      '+s+'\r\n')))
  assert.equal(out.text,text.replace('DamageVar(4','DamageVar(5').replace('// keep }','// keep }'+out.additions.map(s=>'\r\n      '+s).join('')))
  assert.deepEqual(values(read(out.text)),[['Damage',5,5],['Block',8,10],['Cards',2,1],['Energy',1,1]])
  assert.deepEqual(edit(out.text,change(rows[1],8,11)).additions,[])
})

test('empty method supports multiple precise additions, including custom keys and generic power access',()=>{
  const text=sample('new RuneVar(1), new PowerVar<WeakPower>(3), new DynamicVar("Custom",0.1m)')
  const rows=read(text)
  const out=edit(text,change(rows[0],1,2),change(rows[1],3,0),change(rows[2],0.1,0.3))
  assert.equal(out.additions.length,3)
  assert.deepEqual(out.additions,['DynamicVars["Runes-X"].UpgradeValueBy(1);','DynamicVars["WeakPower"].UpgradeValueBy(-3);','DynamicVars["Custom"].UpgradeValueBy(0.2m);'])
  assert.ok(out.additions.every(s=>out.text.includes(s)))
  assert.deepEqual(values(read(out.text)),[['Runes-X',1,2],['WeakPower',3,0],['Custom',0.1,0.3]])
})

test('named overloads, target typed DynamicVar and Power<T> keyed upgrades stay independent',()=>{
  const text=sample('new CardsVar("SkillCard",1), new EnergyVar("EnergyNextTurn",2), new("SpentRunes",2), new DynamicVar("EmberPower",6)',
    'DynamicVars.Power<EmberPower>().UpgradeValueBy(2); DynamicVars["SkillCard"].UpgradeValueBy(1);')
  const rows=read(text)
  assert.deepEqual(values(rows),[['SkillCard',1,2],['EnergyNextTurn',2,2],['SpentRunes',2,2],['EmberPower',6,8]])
  const out=edit(text,change(rows[3],5,3),change(rows[2],1,0))
  assert.deepEqual(values(out.rows).slice(-2),[['SpentRunes',1,0],['EmberPower',5,3]])
})

test('ignore neighboring or nested power declarations; never select an inner class or cross namespaces',()=>{
  const other=`public class DemoPower : CustomPowerModel {
      protected override IEnumerable<DynamicVar> CanonicalVars => [new CardsVar(77)];
      protected override void OnUpgrade() { DynamicVars.Cards.UpgradeValueBy(50); }
    }`
  for(const text of [sample('new CardsVar(2)','',other),sample('new CardsVar(2)').slice(0,-1)+other+'}']){
    const rows=read(text)
    assert.deepEqual(values(rows),[['Cards',2,2]])
    const out=edit(text,change(rows[0],4,6))
    assert.ok(out.text.includes(other))
    assert.deepEqual(values(out.rows),[['Cards',4,6]])
  }
  const source=sample('new CardsVar(2)')
  for(const text of [source+' namespace Other { class Demo {} }',source.replace('namespace Game','class Outer'),
    source.replace('protected override IEnumerable<DynamicVar>','Func<int,DynamicVar[]> f ='),
    source.replace('new CardsVar(2)','new CardsVar(2),new CalculatedDamageVar(prop) is var a ? new CardsVar(3) : a')]){
    assert.throws(()=>edit(text,change(read(source)[0],4,6)))
  }
})

test('missing OnUpgrade permits linked edits only; comments, strings and unrelated methods cannot supply it',()=>{
  const text=sample('new CardsVar(1)',null,`// void OnUpgrade() { DynamicVars.Cards.UpgradeValueBy(3); }
    string fake = @"void OnUpgrade() {}";
    void Play() { var temp = new CardsVar(1); }`)
  const [row]=read(text)
  assert.equal(row.linked,true)
  assert.equal(row.canSplit,false)
  assert.equal(edit(text,change(row,2,2)).text,text.replace('[new CardsVar(1)]','[new CardsVar(2)]'))
  assert.throws(()=>edit(text,change(row,2,3)))
})

test('never write ambiguous classes, conditionals, aliases, computed amounts or duplicate targets',()=>{
  const vars='new CardsVar(1)'
  const up='DynamicVars.Cards.UpgradeValueBy(2);'
  const source=sample(vars,up)
  const [row]=read(source)
  const scanned={...card,dynamicVars:[{name:'Cards',value:1}]}
  for(const text of [
    source.replace('class Demo','partial class Demo'),source+' class Second {}',source.replace('Demo','Other'),
    source.replace(vars,vars+', '+vars),source.replace(vars,'new CardsVar(1 + x)'),source.replace(vars,'new CardsVar(1_000)'),
    source.replace(vars,'condition ? new CardsVar(1) : new CardsVar(2)'),source.replace(up,up+up),
    source.replace(up,'if (ready) '+up),source.replace(up,'other.'+up),source.replace(up,'var d=DynamicVars; d.Cards.UpgradeValueBy(2);'),
    source.replace(up,'DynamicVars.Cards.UpgradeValueBy(2 * n);'),source.replace(up,'DynamicVars[key].UpgradeValueBy(2);'),
    source.replace(up,'\n#if DEBUG\n'+up+'\n#endif\n'),source.replace(up,'return;'),source.slice(0,-1),
  ]){
    const {rows}=cardValues(text,scanned,[])
    assert.ok(rows.length&&rows.every(r=>typeof r.readonly==='string'&&r.readonly&&!r.canSplit),text)
    assert.throws(()=>cardValues(text,scanned,[],[change(row,4,5)]),text)
  }
})

test('reject forged ids, extra replacement data, duplicates, invalid numeric types, range and precision loss',()=>{
  const text=sample('new CardsVar(1),new CalculationExtraVar(1m)')
  const [a,b]=read(text)
  const ok=change(a,2,3)
  for(const changes of [null,{},[null],[{}],[ok,ok],[{...ok,target:'Damage'}],[{...ok,id:123}],[{...ok,id:'unknown'}],
    [change(a,1.2,2)],[change(a,1,1.2)],[change(b,0.1234567,1)],[change(b,0,1e-10)],[change(b,-2000000000,2000000000)],
    ...[undefined,'',true,null,'2',Infinity,NaN,2147483648].flatMap(v=>[[{...ok,before:v}],[{...ok,after:v}]])]){
    assert.throws(()=>cardValues(text,card,[],changes),JSON.stringify(changes))
  }
})

test('custom metadata must prove a unique key, not merely a matching class suffix',()=>{
  const text=sample('new RuneVar(3)','DynamicVars[RuneVar.Key].UpgradeValueBy(-2);')
  const [row]=read(text)
  assert.deepEqual(values(cardValues(text,card,[{className:'RuneVar',key:'Custom'}]).rows),[['Custom',3,1]])
  for(const vars of [[],[...variables,...variables],[{className:'RuneVar',varKey:'bad"]; other(); //'}]]){
    assert.throws(()=>cardValues(text,card,vars,[change(row,0,0)]))
  }
})

test('calculated hit counts truncate only the result; named lookup and defaultName track the base',()=>{
  const text=sample('new CalculatedHitCountVar("Hits").WithMultiplier(Count), new CalculationBaseVar(1.75m)',
    'DynamicVars[CalculationBaseVar.defaultName].UpgradeValueBy(0.5m);')
  assert.deepEqual(values(read(text)),[['Hits',1,2],['CalculationBase',1.75,2.25]])
})

test('a unique scanned keyless marker permits only existing independent numeric upgrades',()=>{
  const text=sample('new DamageVar(4,ValueProp.Move), new RuneVar(0), new RuneMarkerVar()',
    'DynamicVars.Damage.UpgradeValueBy(2);')
  const marker={className:'RuneMarkerVar',varKey:null,isDynamicVar:true}
  const known=[...variables,marker]
  const {rows}=cardValues(text,card,known)
  assert.deepEqual(values(rows),[['Damage',4,6],['Runes-X',0,0]])
  assert.ok(rows[1].readonly&&!rows[1].canSplit)
  const changes=[change(rows[0],5,4)]
  const out=cardValues(text,card,known,changes)
  assert.deepEqual(out.additions,[])
  assert.equal(out.text,text.replace('DamageVar(4','DamageVar(5').replace('By(2)','By(-1)'))
  for(const after of [1,2])assert.throws(()=>cardValues(text,card,known,[change(rows[1],1,after)]))
  for(const vars of [variables,[...known,marker],[...variables,{...marker,varKey:'Bad Key'}]])assert.throws(()=>cardValues(text,card,vars,changes))
})

test('typeof and generic power names must not resolve a type alias as the runtime key',()=>{
  const plain=sample('new DynamicVar(typeof(EmberPower).Name,9)','DynamicVars[typeof(EmberPower).Name].UpgradeValueBy(3);')
  const [row]=read(plain)
  assert.deepEqual(values(edit(plain,change(row,8,7)).rows),[['EmberPower',8,7]])
  const scanned={...card,dynamicVars:[{name:'Weak',value:2}]}
  const alias='using Weak /* alias */ = Game.WeakPower;'
  for(const text of [
    alias+sample('new DynamicVar(typeof(Weak).Name,2)'),
    sample('new PowerVar<Weak>(2)').replace('namespace Game {','namespace Game { '+alias),
    'global '+alias+sample('new DynamicVar("Weak",2)','DynamicVars[typeof(Weak).Name].UpgradeValueBy(1);'),
  ]){
    const [blocked]=cardValues(text,scanned,[]).rows
    assert.ok(blocked.readonly)
    assert.throws(()=>cardValues(text,scanned,[],[change(blocked,3,5)]))
  }
})

test('prove decimal constructors and literal keys independent of declaration order',()=>{
  for(const [name,key] of [['RuneFireVar','Rune-Fire'],['EmberSparkVar','Ember-Spark']]){
    const source=`using BaseLib.Extensions;
      namespace ExampleMod.DynamicVars {
        public class ${name} : DynamicVar {
          public ${name}(decimal baseValue) : base(Key, baseValue) { this.WithTooltip(LocKey); }
          // public const string Key = "Misleading";
          public const string Key = "${key}";
          public static readonly string LocKey = Key.ToUpperInvariant();
        }
      }`
    assert.equal(verifiedVariableKey(source,name),key)
    assert.equal(verifiedVariableKey(source,'OtherVar'),null)
    assert.equal(verifiedVariableKey(source.replace('WithTooltip(LocKey)','WithTooltip(value)'),name),null)
  }
  assert.equal(verifiedVariableKey(`namespace Demo; public sealed class RuneVar : DynamicVar {
    private const string Key="Runes"; public RuneVar(int n):base(Key, /* original amount */ n){} }`,'RuneVar'),'Runes')
})

test('unverified keys and nontrivial or overloaded constructors cannot authorize a custom variable',()=>{
  const field='public const string Key="Runes";'
  const ctor='public RuneVar(decimal n):base(Key,n) {}'
  const valid=`public class RuneVar : DynamicVar { ${field} ${ctor} }`
  for(const source of [
    valid.replace(field,'/* '+field+' */'),valid.replace(field,'void Fake(){ const string Key="Runes"; }'),
    valid.replace(field,'string s="const string Key";'),valid.replace('"Runes"','"Runes" + "-X"'),
    valid.replace('"Runes"','"invalid\\nkey"'),valid.replace('const','static readonly'),valid.replace('class','partial class'),
    valid.replace('DynamicVar','CalculatedVar'),'using DynamicVar=Other.Type;'+valid,valid+valid,
    valid.replace('Key,n','Key,n*2'),valid.replace('Key,n','OtherKey,n'),valid.replace('Key,n','Key,other'),
    valid.replace('decimal n','decimal n,int m'),valid.replace(ctor,ctor+' public RuneVar(int n):base(Key,n){}'),
    valid.replace('{}','{ BaseValue = n + 1; }'),valid.replace(ctor,'/* '+ctor+' */'),
    valid.replace(ctor,ctor+' public override int IntValue => 1;'),`class Outer { ${valid} }`,
  ])assert.equal(verifiedVariableKey(source,'RuneVar'),null,source)
})
