import assert from 'node:assert/strict'
import {writeFile,readFile,mkdir} from 'node:fs/promises'
import path from 'node:path'

export async function run({fixture,nav,shot,frame,page}){
 const demo=await fixture('empty')
 const root=demo.root
 const file='Scripts/Glimmer.cs'
 const base='Scripts/DayBase.cs'
 const parent='namespace Demo.Cards;\npublic abstract class DayBase : CustomCardModel { protected DayBase(int cost, CardType type, CardRarity rarity, TargetType target, bool show=true, bool add=true):base(cost,type,rarity,target,show,add){} }'
 const card=[
   'namespace Demo.Cards;',
   'public class Glimmer : DayBase {',
   ' private const int energyCost = 2;',
   ' private const CardType kind = CardType.Attack;',
   ' private const CardRarity quality = CardRarity.Common;',
   ' private const TargetType aim = TargetType.AnyEnemy;',
   ' public Glimmer() : base(energyCost,kind,quality,aim,true) {}',
   ' protected override IEnumerable<DynamicVar> CanonicalVars => [new DamageVar(16, ValueProp.Move), new PowerVar<SparkPower>(15)];',
   ' protected override void OnUpgrade(){ base.OnUpgrade(); DynamicVars.Damage.UpgradeValueBy(4); DynamicVars.Power<SparkPower>().UpgradeValueBy(5); }',
   ' private int UserLogic() => 16 + 15;',
   '}'
 ].join('\n')
 const read=file=>readFile(path.join(root,file),'utf8')
 await mkdir(path.join(root,'Scripts'),{recursive:true})
 await writeFile(path.join(root,base),parent)
 await writeFile(path.join(root,file),card)
 await writeFile(path.join(root,'Scripts/SparkPower.cs'),'public class SparkPower : CustomPowerModel {}')
 for(const rank of ['Basic','Uncommon','Rare','Ancient'])
   await writeFile(path.join(root,'Scripts/'+rank+'.cs'),'namespace Demo.Cards;\npublic class '+rank+'Paper : DayBase { private const CardRarity rarity = CardRarity.'+rank+'; public '+rank+'Paper():base(1, CardType.Skill, rarity, TargetType.Self){} }')
 await mkdir(path.join(root,'Demo/localization/zhs'),{recursive:true})
 const words={'DEMO-GLIMMER.title':'星光','DEMO-GLIMMER.description':'获得{SparkPower:diff()}层星火，造成{Damage:diff()}点伤害。'}
 for(const [rank,title] of Object.entries({Basic:'起步',Uncommon:'暮光',Rare:'日冕',Ancient:'星海'}))
   Object.assign(words,{['DEMO-'+rank.toUpperCase()+'_PAPER.title']:title,['DEMO-'+rank.toUpperCase()+'_PAPER.description']:'抽一张牌。'})
 await writeFile(path.join(root,'Demo/localization/zhs/powers.json'),JSON.stringify({'DEMO-SPARK_POWER.title':'星火'}))
 await writeFile(path.join(root,'Demo/localization/zhs/cards.json'),JSON.stringify(words))
 const current=await demo.call('scan')
 await demo.call('save-drafts',{drafts:{...current.drafts,cards:[{uid:'separate',title:'星光',className:'SeparateDraft',enabled:true,type:'Attack',rarity:'Common',target:'AnyEnemy',cost:0}]}})
 const drafts=(await demo.call('state')).drafts.cards
 await page.reload()
 await page.waitForFunction(()=>window.studioReady)
 await nav('cards')
 const btn=name=>frame.getByRole('button',{name,exact:true})
 const rail=frame.locator('.ct-evidence')
 const tiles=frame.locator('.ct-cards .ct-tile')
 const rank=frame.getByLabel('稀有度',{exact:true})
 await btn('稀有度升序').waitFor()
 const ranks=['Basic','Common','Uncommon','Rare','Ancient']
 assert.deepEqual(await rank.locator('option').evaluateAll(opts=>opts.map(o=>o.value)),['',...ranks])
 const ids=()=>tiles.evaluateAll(list=>list.map(b=>b.dataset.id))
 const asc=await ids()
 assert.equal(asc.length,6)
 assert.match(asc[0],/Basic.cs/)
 assert.match(asc.at(-1),/Ancient.cs/)
 await frame.locator('.ct-cards [data-id="code:Scripts/Glimmer.cs"]').click()
 await btn('稀有度升序').click()
 await btn('稀有度降序').waitFor()
 assert.match((await ids())[0],/Ancient.cs/)
 assert.equal(await frame.locator('.ct-cards [aria-pressed=true]').getAttribute('data-id'),'code:'+file)
 await btn('稀有度降序').click()
 assert.deepEqual(await ids(),asc)
 await btn('筛选').click()
 await rank.selectOption('Common')
 assert.equal((await ids()).length,2)
 await rank.selectOption('')
 await btn('筛选').click()
 await page.setViewportSize({width:1536,height:1020})
 await page.waitForFunction(()=>!!window.studioReady)
 await frame.locator('.ct-evidence .ms2-gameFrame').evaluate(img=>new Promise((resolve,reject)=>{
   const end=performance.now()+7000
   const check=()=>img.complete&&img.naturalWidth>1?resolve():performance.now()>end?reject(Error('frame')):requestAnimationFrame(check)
   check()
 }))
 await shot('01-rarity')
 await rail.getByRole('button',{name:'编辑卡牌',exact:true}).click()
 const editor=frame.locator('.ct-sourceCard')
 const input=k=>editor.locator('[data-entry-field="'+k+'"]')
 await input('Cost').waitFor({timeout:18000})
 assert.equal(await frame.getByRole('dialog').count(),0)
 assert.equal(await input('Cost').inputValue(),'2')
 assert.equal(await input('Damage').inputValue(),'16')
 assert.equal(await input('UpgradeDamage').inputValue(),'20')
 assert.equal(await input('Power.SparkPower').inputValue(),'15')
 assert.equal(await input('UpgradePower.SparkPower').inputValue(),'20')
 await page.setViewportSize({width:1740,height:1340})
 await shot('02-editor')
 await input('Damage').fill('18')
 assert.equal(await input('UpgradeDamage').inputValue(),'22')
 await input('UpgradePower.SparkPower').fill('23')
 await editor.locator('.ms2-presetMain .ms2-form').waitFor()
 await editor.getByRole('checkbox',{name:'显示升级后预览'}).check()
 await shot('03-effects')
 await btn('预览本卡修改').click()
 await btn('确认修改本卡').waitFor()
 assert.equal(await read(file),card)
 await shot('04-diff')
 await btn('确认修改本卡').click()
 await btn('撤销上次修改').waitFor({timeout:17000})
 assert.equal(await read(file),card.replace('DamageVar(16','DamageVar(18').replace('By(5);','By(8);'))
 assert.equal(await read(base),parent)
 assert.deepEqual((await demo.call('state')).drafts.cards,drafts)
 await btn('撤销上次修改').click()
 await btn('确认撤销').click()
 await editor.getByText('已撤销上次修改。',{exact:true}).waitFor()
 assert.equal(await read(file),card)
 await btn('← 返回库').click()
 assert.equal((await ids()).length,6)
 await btn('筛选').click()
 await rank.selectOption('Common')
 await btn('稀有度升序').click()
 await btn('编辑卡牌').click()
 await input('Rarity').selectOption('Rare')
 await btn('预览本卡修改').click()
 await btn('确认修改本卡').click()
 await editor.getByText('已修改原文件。',{exact:true}).waitFor()
 await btn('← 返回库').click()
 await btn('稀有度降序').waitFor()
 assert.equal(await frame.locator('.ct-cards [aria-pressed=true]').getAttribute('data-id'),'code:'+file)
 assert.equal(await rank.inputValue(),'')
 await btn('编辑卡牌').click()
 await btn('撤销上次修改').click()
 await btn('确认撤销').click()
 await editor.getByText('已撤销上次修改。',{exact:true}).waitFor()
 await btn('← 返回库').click()
 await btn('以此新建').click()
 await frame.locator('.ct-editor:not(.ct-sourceCard)').waitFor()
 assert.equal(await read(file),card)
 assert.equal(await page.evaluate(()=>window.messages||0),0)
}
