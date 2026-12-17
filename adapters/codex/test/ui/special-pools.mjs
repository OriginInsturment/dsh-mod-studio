import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import path from 'node:path'
export async function run({page,frame,fixture,nav,shot}){
 await page.setViewportSize({width:1868,height:990})
 const f=await fixture('empty')
 const add=async(file,text)=>{
   const dest=path.join(f.root,'Scripts',file+'.cs')
   await mkdir(path.dirname(dest),{recursive:true})
   await writeFile(dest,text)
 }
 await add('Library',`
public enum SampleEquipmentCardPoolTag { General, Staff, Shield, OneHandStaff }
public enum SampleEquipmentKind { Staff, Shield }
public static class SampleEquipmentRules {
 public static SampleEquipmentCardPoolTag ToPoolTag(this SampleEquipmentKind kind) {
   return kind switch {
    SampleEquipmentKind.Staff => SampleEquipmentCardPoolTag.Staff,
    SampleEquipmentKind.Shield => SampleEquipmentCardPoolTag.Shield,
    _ => SampleEquipmentCardPoolTag.General
   };
 }
}
public static class SampleEquipmentCardCatalog {
 private static readonly Dictionary<SampleEquipmentCardPoolTag, HashSet<Type>> CardTypesByPool = new();
 private static void DiscoverFromAssembly(Assembly assembly) {
  foreach(Type cardType in assembly.GetTypes()) {
   if(!typeof(SampleCard).IsAssignableFrom(cardType))continue;
   SampleCard card=CreateCardForDiscovery(cardType);
   if(!card.IncludeInEquipmentCatalog)continue;
   foreach(SampleEquipmentCardPoolTag pool in ResolvePools(card)) CardTypesByPool[pool].Add(cardType);
  }
 }
 private static HashSet<SampleEquipmentCardPoolTag> ResolvePools(SampleCard card) {
   HashSet<SampleEquipmentCardPoolTag> pools=[];
   if(card is ISampleEquipmentCard equipmentCard) pools.Add(equipmentCard.RequiredEquipmentKind.ToPoolTag());
   foreach(SampleEquipmentCardPoolTag pool in card.SupplementalEquipmentPools) pools.Add(pool);
   return pools;
 }
}
public class HeroPool : CustomCardPoolModel {
 protected override CardModel[] GenerateAllCards() => base.GenerateAllCards().Where(static card=>card is not IExtra).ToArray();
}
public abstract class SampleCard(
 int cost, CardType type, CardRarity rarity, TargetType target)
 : CustomCardModel(cost,type,rarity,target) {
 public virtual IEnumerable<SampleEquipmentCardPoolTag> SupplementalEquipmentPools => Array.Empty<SampleEquipmentCardPoolTag>();
 public virtual bool IncludeInEquipmentCatalog => true;
}
public abstract class FocusCard(
 int cost, CardType type, CardRarity rarity, TargetType target, SampleEquipmentKind requiredEquipmentKind)
 : SampleCard(cost,type,rarity,target), ISampleEquipmentCard {
  public SampleEquipmentKind RequiredEquipmentKind {get;} = requiredEquipmentKind;
}`)
 await add('Cards/Focus',`[Pool(typeof(HeroPool))]
public sealed class Focus : FocusCard {
 public Focus() : base(1,CardType.Skill,CardRarity.Rare,TargetType.Self,SampleEquipmentKind.Staff) {}
 public override IEnumerable<SampleEquipmentCardPoolTag> SupplementalEquipmentPools => [SampleEquipmentCardPoolTag.General];
}`)
 await add('Cards/Echo',`[Pool(typeof(HeroPool))]
public sealed class Echo : FocusCard, IExtra {
 public Echo() : base(1,CardType.Skill,CardRarity.Rare,TargetType.Self,SampleEquipmentKind.Staff) {}
 public override bool IncludeInEquipmentCatalog => false;
}`)
 await add('Core/Relics/WhiteWolfWarDemonRelic','public class WhiteWolfWarDemonRelic : CustomRelicModel {}')
 const result=await f.call('scan')
 assert.equal(result.project.cards.length,2)
 assert.equal(result.project.cards.find(x=>x.className==='Echo').pool,null)
 assert.deepEqual(result.project.cards.find(x=>x.className==='Echo').excludedPools,['HeroPool'])
 assert.equal(result.project.cardBase,null)
 assert.deepEqual(result.project.cards.find(x=>x.className==='Focus').pools.slice().sort(),['HeroPool','SampleEquipmentCardPoolTag.General','SampleEquipmentCardPoolTag.Staff'])
 assert.ok(!result.project.cardPools.some(x=>x.className.includes('Tag.')))
 assert.equal(result.project.cardPools.find(x=>x.className==='HeroPool').count,1)
 const special=result.project.extraCardPools.find(x=>x.className.endsWith('.Staff'))
 assert.equal(special.count,1)
 await page.reload()
 await page.waitForFunction(()=>window.studioReady)
 await frame.locator('.cs-pending:not([data-state=checking])').waitFor()
 await nav('cards')
 const filter=frame.getByLabel('卡池筛选',{exact:true})
 await frame.getByRole('button',{name:'筛选',exact:true}).click()
 await filter.selectOption(':unknown')
 await frame.locator('.ct-evidence').getByText(/从 HeroPool 排除/).waitFor({timeout:3000})
 await filter.selectOption(special.className)
 assert.equal(await frame.locator('.ct-cards .ct-tile').count(),1)
 const detail=frame.locator('.ct-evidence')
 await detail.getByText(/Focus.cs/).waitFor()
 assert.ok((await detail.innerText()).includes(special.label))
 assert.ok(await frame.locator('.ct-library .bar3').evaluate(el=>Math.abs(el.querySelector('.ct-disclosure').getBoundingClientRect().top-el.querySelector('input').getBoundingClientRect().top)<8),'the card library toolbar must fit one row on desktop')
 await shot('equipment-filter')
 await frame.getByRole('button',{name:'卡池',exact:true}).click()
 const poolPage=frame.locator('.ct-pools')
 await poolPage.getByRole('button',{name:new RegExp(special.label)}).first().click()
 assert.equal(await poolPage.locator('.ct-member').count(),1)
 assert.equal(await poolPage.getByRole('button',{name:'移入',exact:true}).count(),0)
 await shot('equipment-pool')
 await poolPage.getByRole('button',{name:/查看卡牌/}).first().click()
 assert.equal(await filter.inputValue(),special.className)
 await nav('relics')
 const filename=detail.locator('.ct-fileName')
 assert.equal(await filename.innerText(),'WhiteWolfWarDemonRelic.cs')
 assert.equal(await detail.locator('.ct-fileDir').innerText(),'Scripts/Core/Relics/')
 assert.ok(await filename.evaluate(el=>el.scrollWidth<=el.clientWidth&&getComputedStyle(el).whiteSpace==='nowrap'))
 await shot('relic-source')
}