import {mkdtemp,mkdir,writeFile,realpath} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'

export async function freshFixture(name){
 if(!['empty','code','mixed','design'].includes(name))throw Error('Unknown scenario '+name)
 const base=await realpath(await mkdtemp(path.join(tmpdir(),'studio-case-')))
 const root=path.join(base,'Demo'),source=path.join(base,'Reference'),data=path.join(base,'Profile')
 const add=async(file,value)=>{const p=path.join(root,file);await mkdir(path.dirname(p),{recursive:true});await writeFile(p,typeof value==='string'?value:JSON.stringify(value))}
 await mkdir(source)
 await writeFile(path.join(source,'project.godot'),'config_version=5\n')
 await writeFile(path.join(source,'DemoReference.cs'),'public class DemoReference { }')
 await add('project.godot','config_version=5\n')
 await add('Demo.csproj','<Project><PropertyGroup><RootNamespace>Demo</RootNamespace></PropertyGroup></Project>')
 await add('Demo.json',{name:'晨光行者',id:'Demo',version:'0.1.0',dependencies:[{id:'STS2-RitsuLib'}]})
 const docs=[],drafts={}
 if(name==='empty')return {root,source,data,docs,drafts}
 const files={
  Hero:'public class Hero : ModCharacterTemplate<HeroCardPool,HeroRelicPool,HeroPotionPool> { public override int StartingHp => 70; public override int StartingGold => 99; public override CardModel[] StartingDeck => [ModelDb.Card<Scout>(),ModelDb.Card<Scout>()]; public override RelicModel[] StartingRelics => [ModelDb.Relic<Seal>()]; }',
  Extra:'// Utility without class declarations',
  Traveler:'public class Traveler : CustomAncientModel {}', Wolf:'public class Wolf : CustomMonsterModel {}',DawnOrb:'public class DawnOrb : CustomOrbModel {}',
  TrailKeyword:'public class TrailKeyword { [CustomEnum("Mark")] public static CardKeyword Mark; }'
 }
 const kinds={cards:['Scout','前哨','CustomCardModel','public override IEnumerable<CardKeyword> CanonicalKeywords => [TrailKeyword.Mark]; protected override IEnumerable<IHoverTip> ExtraHoverTips => [HoverTipFactory.FromPower<SparkPower>()];'],
  powers:['SparkPower','星火','CustomPowerModel','public override PowerType Type => PowerType.Buff;'],
  relics:['Seal','晨光印记','CustomRelicModel','public override RelicRarity Rarity => RelicRarity.Starter; public override Task BeforeCombatStart() => Task.CompletedTask;'],
  potions:['Dew','凝露','CustomPotionModel','public override PotionUsage Usage => PotionUsage.CombatOnly; public override TargetType Target => TargetType.Self;'],
  events:['PathEvent','岔路','CustomEventModel','public override Act Act => Act.Glory;'],enchantments:['Glow','微光','CustomEnchantmentModel','public override bool ShowAmount => true;']}
 for(const [kind,[className,title,model,body]] of Object.entries(kinds)){
   files[className]='public class '+className+' : '+model+' { '+body+' }'
   const key='DEMO-'+className.replace(/([a-z])([A-Z])/g,'$1_$2').toUpperCase()
   const desc=kind==='cards'?'造成 6 点伤害。':'来自旅途的回忆。'
   await add('Demo/localization/zhs/'+kind+'.json',{[key+'.title']:title,[key+'.description']:desc})
   await add('Demo/localization/en/'+kind+'.json',{[key+'.title']:className})
   if(name!=='code'){
     const item={className,title,description:desc,uid:'draft-'+kind,enabled:true,descriptionManual:true}
     const extra={cards:{type:'Attack',rarity:'Common',cost:1,target:'AnyEnemy',damage:6,hasAttack:true,upgradeDamage:3,pool:'HeroCardPool',keywords:['TrailKeyword.Mark'],starter:true,starterCount:2,starterFor:'Hero'},powers:{powerType:'Buff',stackType:'Counter'},relics:{rarity:'Starter',timing:'turn-start',effect:'draw',value:1,starter:true,pool:'HeroRelicPool'},potions:{usage:'CombatOnly',target:'Self',rarity:'Common',pool:'HeroPotionPool'},events:{act:'Glory',stages:[{id:'INITIAL',title:'路口',options:[{title:'结束',target:'END'}]},{id:'END',terminal:true,title:'结束',options:[]}]},enchantments:{showAmount:true}}
     drafts[kind]=[{...item,...extra[kind]}]
     await add('Scripts/'+kind[0].toUpperCase()+kind.slice(1)+'/'+className+'.cs','// authored outside the studio, keep this file')
   }
 }
 for(const [k,v] of Object.entries(files))await add('Scripts/'+k+'.cs',v)
 await add('Demo/localization/zhs/card_keywords.json',{'DEMO-MARK.title':'标记','DEMO-MARK.description':'标记当前目标。'})
 if(name!=='code'){
   drafts.tips=[{uid:'tip',key:'LIGHT',label:'光线',description:'照亮道路。'}]
   drafts.variables=[{uid:'v',key:'Count',className:'CountVar',label:'次数',value:1}]
   drafts.cards[0].hoverTips=['custom:LIGHT']
 }
 if(name==='design'){
   const {designDigest}=await import('../../src/shell/design-model.mjs')
   const excerpts=['第二幕遇到行商，每次从旅途池抽一个晨光印记，权重为 2，首次对话共 2 行。','巡林狼是精英，普通生命 42，扑击造成 7 点伤害，之后休息，受韧性规则影响。','晨光球回合结束时提供 3 点格挡，激发时提供 6 点格挡。','韧性规则只适用于巡林狼，提供 2 点护甲。']
   // One local design definition and one card conflicting with the Scout preset.
   const local='## 机制\n### 旅途池\n每次旅行只抽取一件遗物。\n\n## 卡牌\n### 占用类名\n类名：Scout\n类型：攻击\n费用：1\n效果：造成 5 点伤害。'
   docs.push({id:'main',title:'晨光机制',content:excerpts.join('\n')+'\n\n'+local,category:'设计',status:'定稿'})
   const items=[['ancient1','ancient','行商','Traveler'],['monster1','monster','巡林狼','Wolf'],['orb1','orb','晨光球','DawnOrb'],['rule1','monsterRule','韧性规则'],['old','ancient','已失效']].map(([id,kind,name,file])=>({id,kind,name,docId:id==='old'?'old':'main',files:file?['Scripts/'+file+'.cs']:[],rules:id==='monster1'?['rule1']:[]}))
   const details=[
     {acts:[2],pools:[{name:'旅途池',weight:2,relics:['Seal'],drawRule:'每池抽一个'}],dialogues:[{group:'首次',lines:2}]},
     {tiers:[{name:'普通',hp:42,damage:7,hits:1}],moves:[{name:'扑击',next:'休息'}]},
     {passive:{timing:'回合结束',effect:'格挡',value:3},evoke:{effect:'格挡',value:6}},
     {appliesTo:['monster1'],values:{护甲:2}}
   ]
   details.forEach((value,i)=>Object.assign(items[i],{line:i+1,excerpt:excerpts[i],details:value}))
   const digest=await designDigest({docs})
   const flow={nodes:[{id:'a',label:'遇到行商',file:'Scripts/Traveler.cs',x:24,y:24}],edges:[]}
   const proposals=['one','two'].map(id=>({id,kind:'mechanism',name:'旅途池',line:1,docId:'main',excerpt:excerpts[0],status:'人工实现'}))
   const unrelated={...proposals[0],id:'wrong',name:'冰晶球',kind:'orb'}
   await add('.modstudio/design/ai-history.json',{version:1,batches:[{id:'trial',createdAt:'2026-12-10T03:40:00',items:[...proposals,unrelated],flow,designDigest:digest},{id:'obsolete',items:proposals,designDigest:'0'.repeat(64)}]})
   await add('.modstudio/design/workspace.json',{version:1,docs,items,flow:{nodes:[],edges:[]}})
 }
 return {root,source,data,docs,drafts}
}
