import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {collectFields,editFields,inspectCode,patchSelected} from '../src/field-sources.mjs'
import {designDigest} from '../src/shell/design-model.mjs'

const base={uid:'a',className:'Spark',title:'星火',cost:0,damage:8,upgradeDamage:2,hasAttack:true,hasBlock:false,block:0,
  draw:2,upgradeDraw:1,energy:1,upgradeEnergy:0,hits:1,keywords:['test'],logic:{kept:true}}
const source=`namespace Demo;
public class Spark : CustomCardModel {
  public Spark() : base(1, CardType.Attack, CardRarity.Common, TargetType.AnyEnemy) {}
  protected override IEnumerable<DynamicVar> CanonicalVars => [
    new DamageVar(6, ValueProp.Move), new CardsVar(1), new EnergyVar(0)];
  protected override void OnUpgrade(){
    DynamicVars.Damage.UpgradeValueBy(3);
    DynamicVars.Cards.UpgradeValueBy(1);
  }
  // new DamageVar(123)
}`
const ctx=()=>({current:{project:{modId:'Demo'},scan:{items:[]}},drafts:{cards:[structuredClone(base)]},ledger:{},workspace:{}})
const byKey=rows=>Object.fromEntries(rows.map(r=>[r.key,r]))
const edits=(by,changes)=>Object.entries(changes).map(([k,value])=>({id:by[k].id,value}))

async function fixture(t,body=source){
  const result=ctx(),{current}=result
  const root=await mkdtemp(path.join(tmpdir(),'studio-fields-'))
  t.after(()=>rm(root,{force:true,recursive:true}))
  current.root=root
  const file='Scripts/Cards/Spark.cs'
  await mkdir(path.dirname(path.join(root,file)),{recursive:true})
  await writeFile(path.join(root,file),body)
  current.scan.items.push({file,kind:'card',className:'Spark',namespace:'Demo',base:'CustomCardModel'})
  return result
}

test('预设只列有依据的标量，零值、原文、升级最终值与增量分别保存',async()=>{
  const input=ctx(),{drafts}=input
  const rows=await collectFields(input),by=byKey(rows)
  assert.equal(by.cost.form,0)
  assert.equal(by.cost.code,undefined)
  assert.equal(by.upgradeDamage.form,10)
  assert.equal(by.block,undefined)
  assert.equal(by.costUpgrade,undefined)
  const result=editFields(drafts,rows,edits(by,{damage:0,upgradeDraw:4,draw:3}))
  assert.deepEqual(result.cards[0],{...base,damage:0,upgradeDamage:10,draw:3,upgradeDraw:1})
  assert.deepEqual(drafts.cards[0],base)
  for(const fields of [{damage:11},{draw:0},{hits:0},{cost:100},{cost:'2'},{cost:null},{cost:2.1},{cost:-1}]){
    assert.throws(()=>editFields(drafts,rows,edits(by,fields)))
  }
  assert.throws(()=>editFields(drafts,rows,[{id:'__proto__',value:0}]))
  const [one]=edits(by,{damage:2})
  assert.throws(()=>editFields(drafts,rows,[one,one]))
  drafts.cards[0].damage=2
  assert.throws(()=>editFields(drafts,rows,[one]))
})

test('唯一源码按所选项合并差异，保留注释及未选升级最终值，不写磁盘',async t=>{
  const input=await fixture(t)
  const rows=await collectFields(input),by=byKey(rows)
  assert.deepEqual(['cost','damage','upgradeDamage','draw','upgradeDraw','energy'].map(k=>by[k].code),[1,6,9,1,2,0])
  const {changes,exceptions}=await patchSelected(input,rows,[by.cost.id,by.damage.id,by.draw.id,by.upgradeDraw.id])
  assert.deepEqual(exceptions,[])
  assert.equal(changes.length,1)
  const [patch]=changes
  assert.equal(patch.before,source)
  assert.equal(patch.after,source.replace('base(1','base(0').replace('DamageVar(6','DamageVar(8')
    .replace('Damage.UpgradeValueBy(3)','Damage.UpgradeValueBy(1)').replace('CardsVar(1)','CardsVar(2)'))
  assert.equal(await readFile(path.join(input.current.root,patch.file),'utf8'),source)
  await writeFile(path.join(input.current.root,patch.file),source.replace('DamageVar(6','DamageVar(7'))
  await assert.rejects(patchSelected(input,rows,[by.damage.id]))
})

test('重复扫描、跨工程引用、未保存或过期来源不能自动同步',async t=>{
  const input=await fixture(t)
  const {current,ledger,workspace,drafts}=input
  const [card]=drafts.cards
  const get=async()=>byKey(await collectFields(input)).cost
  workspace.docs=[{id:'doc',category:'设计',title:'卡牌',content:'星火 0 费'}]
  workspace.items=[{id:'design',kind:'cards',name:'星火',docId:'doc',excerpt:'星火 0 费',line:1}]
  ledger.bindings=[{uid:'a',className:'Spark',kind:'cards',name:'星火',designId:'design',docId:'doc',seq:1,base:{cost:0}}]
  ledger.requests=[{seq:1,source:'local',requestId:'r',docIds:['doc'],scope:'selected',designDigest:await designDigest(workspace,['doc'])}]
  const first=await get()
  assert.equal(first.doc,0)
  assert.equal(first.baseline,0)
  assert.equal(first.unique,true)
  current.buffers=[{value:{uid:card.uid}}]
  assert.equal((await get()).editable,false)
  current.buffers=[]
  workspace.docs[0].referenceOnly=true
  assert.equal((await get()).external,true)
  workspace.docs[0].referenceOnly=false
  workspace.docs[0].content+='\n其他改动'
  assert.equal((await get()).doc,undefined)
  workspace.docs[0].content='星火 0 费'
  current.scan.items.push({...current.scan.items[0]})
  assert.equal((await get()).writable,false)
  current.scan.items[0].file='../Else.cs'
  current.scan.items.pop()
  const code=await inspectCode(current,'cards',card)
  assert.ok(code.reason)
  assert.deepEqual(code.values,{})
})

test('生成卡牌的单条费用升级只替换字面量，联合修改基础值和最终值',async t=>{
  const body=source.replace('public Spark()', 'public CardAssetProfile AssetProfile => new("image"); public Spark()')
    .replace('base(1,','base(3,').replace('UpgradeValueBy(1);','UpgradeValueBy(1);\n    base.EnergyCost.UpgradeBy(-2);')
  const input=await fixture(t,body)
  Object.assign(input.drafts.cards[0],{cost:2,costUpgrade:-2})
  const rows=await collectFields(input),by=byKey(rows)
  assert.equal(by.damage.code,6)
  assert.equal(by.cost.code,3)
  assert.equal(by.costUpgrade.code,1)
  assert.equal(by.costUpgrade.form,0)
  const {changes,exceptions}=await patchSelected(input,rows,[by.cost.id,by.costUpgrade.id,by.damage.id])
  assert.deepEqual(exceptions,[])
  assert.equal(changes[0].after,body.replace('base(3','base(2').replace('DamageVar(6','DamageVar(8')
    .replace('Damage.UpgradeValueBy(3)','Damage.UpgradeValueBy(1)'))
  const single=await patchSelected(input,rows,[by.costUpgrade.id])
  assert.equal(single.changes[0].after,body.replace('UpgradeBy(-2)','UpgradeBy(-3)'))
})

test('遗物主效果、状态上下限、药水回复与角色初始生命对应各自类型',async t=>{
  const {current}=await fixture(t)
  const drafts={relics:[{uid:'r',className:'Lamp',effect:'draw',value:2}],
    powers:[{uid:'p',className:'Glow',initialStacks:0,maxStacks:5}],
    potions:[{uid:'q',className:'Rain',heal:3}],characters:[{uid:'h',className:'Sol',maxHp:80,startingGold:0}]}
  drafts.character=structuredClone(drafts.characters[0])
  const data=[
    ['relic','Lamp','CustomRelicModel','protected override IEnumerable<DynamicVar> CanonicalVars => [new CardsVar(1)];'],
    ['power','Glow','CustomPowerModel','public override int InitialStacks => 1; public override int MaxStacks => 4;'],
    ['potion','Rain','CustomPotionModel','protected override IEnumerable<DynamicVar> CanonicalVars => [new HealVar(4)];'],
    ['character','Sol','CustomCharacterModel','public override int StartingHp => 64; public override int StartingGold => 15;']
  ]
  for(const [kind,className,base,content] of data){
    const file='Scripts/'+className+'.cs'
    await writeFile(path.join(current.root,file),'namespace Demo; public class '+className+' : '+base+' { '+content+' }')
    current.scan.items.push({kind,className,namespace:'Demo',base,file})
  }
  const rows=await collectFields({current,drafts}),by=byKey(rows)
  assert.deepEqual(['value','initialStacks','maxStacks','heal','maxHp','startingGold'].map(k=>by[k].code),[1,1,4,4,64,15])
  const result=editFields(drafts,rows,edits(by,{startingGold:10,initialStacks:5,maxStacks:7}))
  assert.equal(result.character.startingGold,10)
  assert.deepEqual(result.character,result.characters[0])
  for(const changes of [{maxHp:0},{value:0},{initialStacks:6},{maxStacks:0},{heal:0}]){
    assert.throws(()=>editFields(drafts,rows,edits(by,changes)))
  }
  const patch=await patchSelected({current,drafts},rows,rows.map(r=>r.id))
  assert.deepEqual(patch.exceptions,[])
  assert.equal(patch.changes.length,4)
})

test('拒绝通过命名变量、注释、计算或多条费用语句猜测源码值',async t=>{
  const body=source.replace('new CardsVar(1)','new DynamicVar("Cards", 26)')
    .replace('new EnergyVar(0)','new EnergyVar(Mana())')
    .replace('UpgradeValueBy(1);','UpgradeValueBy(1); base.EnergyCost.UpgradeBy(-1); base.EnergyCost.UpgradeBy(2);')
  const input=await fixture(t,body)
  const result=await inspectCode(input.current,'cards',input.drafts.cards[0])
  assert.deepEqual(result.values,{})
})

test('新识别遗漏的旧字段不算本次证据，先前保留的冲突不滚动成共同基线',async()=>{
  const input=ctx()
  input.workspace={docs:[{id:'doc',category:'设计',title:'卡牌',content:'星火 2 费'}],
    items:[{id:'design',name:'星火',kind:'cards',docId:'doc',excerpt:'星火 2 费',line:1}]}
  input.ledger.bindings=[{uid:'a',className:'Spark',name:'星火',kind:'cards',designId:'design',docId:'doc',seq:1,
    base:{cost:2,damage:7},providedKeys:['cost'],choices:{choices:{cost:'old'}}}]
  input.ledger.requests=[{seq:1,requestId:'r',docIds:['doc'],scope:'selected',designDigest:await designDigest(input.workspace,['doc'])}]
  const by=byKey(await collectFields(input))
  assert.equal(by.damage.doc,undefined)
  assert.equal(by.damage.baseline,undefined)
  assert.equal(by.cost.doc,2)
  assert.equal(by.cost.baseline,undefined)
  assert.equal(by.cost.unique,false)
})

test('双重身份、未提交编辑、外部引用或复杂效果不能借本地平衡改写',async()=>{
  for(const change of [i=>i.drafts.cards.push({...base,uid:'c'}),i=>i.drafts.cards.push({...base,className:'Dusk'}),
    i=>i.current.buffers={records:[{value:{className:'Spark'}}]},i=>i.drafts.cards[0].external=true,
    i=>i.drafts.cards[0].semanticEffects=[{action:'draw',amount:3}],i=>i.ledger.pending=[{id:'a'}]]){
    const input=ctx()
    change(input)
    const rows=await collectFields(input),by=byKey(rows)
    assert.equal(by.damage.editable,false)
    assert.equal(by.damage.unique,false)
    assert.throws(()=>editFields(input.drafts,rows,edits(by,{damage:7})))
  }
})
