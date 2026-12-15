import test from 'node:test'
import assert from 'node:assert/strict'
import {englishClassName,isLegacyClass,isPlaceholderClass} from '../src/shell/english-name.mjs'

const types={character:'Character',cards:'Card',relics:'Relic',powers:'Power',potions:'Potion',events:'Event',enchantments:'Enchantment'}

test('通用词组、游戏术语和七种类型后缀',()=>{
  for(const [kind,name,expected] of [
    ['character','暗夜骑士','NightKnightCharacter'],['cards','打击','StrikeCard'],
    ['cards','基础防御','BasicDefendCard'],['cards','引力冲击','GravityImpactCard'],
    ['cards','铸造','ForgeCard'],['cards','初始打击','StarterStrikeCard'],
    ['relics','冰霜之心','FrostHeartRelic'],['powers','易伤','VulnerablePower'],
    ['potions','力量药水','StrengthPotion'],['events','神秘商人','MysteriousMerchantEvent'],
    ['enchantments','荆棘','ThornsEnchantment'],['relics','灯盏','LampRelic']
  ])assert.equal(englishClassName(kind,name),expected)
})

test('有效英文优先。允许短词组及 PascalCase，保留类型后缀且不重复',()=>{
  assert.equal(englishClassName('cards','星火','  solar  rain  '),'SolarRainCard')
  assert.equal(englishClassName('cards','星火','SolarRainCard'),'SolarRainCard')
  assert.equal(englishClassName('cards','星火','StarLight'),'StarLightCard')
  assert.equal(englishClassName('cards','Sun Rise CARD'),'SunRiseCard')
  assert.equal(englishClassName('powers','storm-shield'),'StormShieldPower')
  assert.equal(englishClassName('cards','Discard'),'DiscardCard')
  for(const [kind,type] of Object.entries(types)){
    assert.equal(englishClassName(kind,'星火','Flame '+type),'Flame'+type)
    assert.equal(englishClassName(kind,'星火'),'Starfire'+type)
  }
})

test('原名标点和数字不混入英文，复合词组中的 Base 得以保留',()=>{
  for(const title of ['夜色，降临（第2幕）','引力(初始)3','星、月【３】']){
    assert.equal(englishClassName('cards',title,'nightfall'),'NightfallCard')
    assert.equal(englishClassName('cards',title,'Base Gravity'),'BaseGravityCard')
    assert.equal(englishClassName('cards',title,'StarterGravityCard'),'StarterGravityCard')
    assert.equal(englishClassName('cards',title),'CustomCard')
  }
  assert.equal(englishClassName('cards','星火','base'),'StarfireCard')
  assert.equal(englishClassName('cards','夜幕降临'),'NightfallCard')
})

test('英文提示只接受完整词组，拒绝代码、路径、保留字、数字堆砌与过长内容后回退本地',()=>{
  for(const hint of [null,{},42,'中文','../Moon','Moon.cs','C:\\test','System.IO','bad\n','\tFire',
    'Moon-Blade','Hello_World','A1','Card661F706B','class','PublicClass','using System','namespace',
    'void Main','return','constructor','__proto__','Fire;Run()', '<script>','AAAABBBBB','x'.repeat(24),
    'one two three four five six seven eight nine']){
    assert.equal(englishClassName('cards','微光',hint),'GlimmerCard',String(hint))
  }
})

test('未知中文名不猜局部译名、不转数字，空标题、非法标题和无效类型不生成',()=>{
  for(const [kind,type] of Object.entries(types)){
    for(const name of ['斑斓砚台','打击砚台','砚台123','123砚台','A砚台'])assert.equal(englishClassName(kind,name),'Custom'+type)
  }
  for(const name of [null,{},123,'','   ','!?','123','🌱','星'.repeat(81),'../Leaf','Moon;foo()','x\nY'])
    assert.equal(englishClassName('cards',name,'Leaf'),'')
  for(const kind of [undefined,'deck','constructor','__proto__',[]]){
    assert.equal(englishClassName(kind,'星火'),'')
    assert.equal(isPlaceholderClass(kind,'NewCard','星火'),false)
  }
})

test('默认及旧编码名必须匹配类型，旧编码名另须匹配原文和 t18 编号',()=>{
  for(const [kind,type] of Object.entries(types)){
    for(const base of ['New'+type,'Custom'+type,type+'661F706B']){
      for(const suffix of ['','2','12'])assert.equal(isPlaceholderClass(kind,base+suffix,'星火'),true)
    }
  }
  assert.equal(isPlaceholderClass('character','MyCharacter2'),true)
  assert.equal(isPlaceholderClass('cards','NewPowerCard'),true)
  assert.equal(isPlaceholderClass('cards','  '),true)
  assert.equal(isPlaceholderClass('cards','Card661F706B','灯盏'),false)
  assert.equal(isPlaceholderClass('cards','Card661F706B','星火'),true)
  assert.equal(isPlaceholderClass('cards','Card20000','𠀀'),true)
  for(const value of ['Relic661F706B','CardBEEFCAFE','Card661F706B1','Card661F706B02','Card661F706BPlus',
    'NewCardDraft','NewCardinal','StarfireCard','MyCharacter','NewRelic','MyCard'])
    assert.equal(isPlaceholderClass('cards',value,'星火'),false,value)
})

test('待补全只识别真实旧编码，排除默认英文名和 t18 不会编码的标题',()=>{
  for(const value of ['','NewCard','CustomCard2','StarfireCard','Card661F706BExtra'])
    assert.equal(isLegacyClass('cards',value,'星火'),false)
  assert.equal(isLegacyClass('cards','Card661F706B12','星火'),true)
  assert.equal(isLegacyClass('cards','Card661F706B','灯盏'),false)
  assert.equal(isLegacyClass('cards','Card661F41','星A'),false)
  assert.equal(isLegacyClass('cards','Card661F3141','星1A'),true)
  assert.equal(isLegacyClass('cards','Card'+'661F'.repeat(17),'星'.repeat(17)),false)
})
