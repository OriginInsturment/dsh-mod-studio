import {KEYWORD_ALIASES,POWER_ALIASES} from '../../../../semantic.js'

const types={character:'Character',cards:'Card',relics:'Relic',powers:'Power',potions:'Potion',events:'Event',enchantments:'Enchantment'}
const typeOf=kind=>typeof kind==='string'&&Object.hasOwn(types,kind)?types[kind]:''

// Keep the vocabulary generic. A partially recognized title is not a translation.
const terms=new Map(Object.entries({
  ...KEYWORD_ALIASES,...POWER_ALIASES,
  打击:'Strike',防御:'Defend',攻击:'Attack',格挡:'Block',重击:'HeavyBlow',多段攻击:'MultiStrike',冲击:'Impact',
  抽牌:'Draw',能量:'Energy',护甲:'Armor',护盾:'Shield',生命:'Life',治疗:'Healing',恢复:'Recovery',伤害:'Damage',
  召唤:'Summon',锻造:'Forge',铸造:'Forge',充能:'Charge',引力:'Gravity',反击:'Counter',强化:'Enhanced',专注:'Focus',
  斩击:'Slash',挥砍:'Cleave',突刺:'Thrust',连击:'Combo',猛击:'Smash',穿刺:'Pierce',守护:'Guard',爆发:'Burst',
  初始:'Starter',基础:'Basic',普通:'Common',稀有:'Rare',快速:'Quick',双重:'Double',强力:'Heavy',神秘:'Mysterious',
  角色:'Character',卡牌:'Card',遗物:'Relic',状态:'Power',药水:'Potion',事件:'Event',附魔:'Enchantment',
  战士:'Warrior',骑士:'Knight',法师:'Mage',猎人:'Hunter',旅人:'Traveler',商人:'Merchant',守卫:'Guardian',刺客:'Assassin',
  星火:'Starfire',灯盏:'Lamp',微光:'Glimmer',火焰:'Flame',烈焰:'Flame',火球:'Fireball',冰霜:'Frost',寒冰:'Ice',
  雷霆:'Thunder',闪电:'Lightning',风暴:'Storm',暗夜:'Night',黑暗:'Dark',暗影:'Shadow',光明:'Light',月光:'Moonlight',
  黎明:'Dawn',黄昏:'Dusk',星辰:'Star',星星:'Star',灵魂:'Soul',鲜血:'Blood',毒素:'Poison',剧毒:'Venom',
  夜幕:'Nightfall',夜幕降临:'Nightfall',暗黑:'Dark',漆黑:'Dark',深渊:'Abyss',虚空:'Void',混沌:'Chaos',深夜:'Midnight',
  星光:'Starlight',星空:'StarrySky',星陨:'Starfall',太阳:'Sun',月亮:'Moon',晨曦:'Dawn',日蚀:'Eclipse',流星:'Meteor',
  引力场:'GravityField',重力:'Gravity',坠落:'Fall',陨落:'Fall',吸引:'Pull',奇点:'Singularity',爆炸:'Explosion',
  铁匠:'Smith',熔炉:'Furnace',熔岩:'Lava',熔炼:'Smelt',淬火:'Quench',锤炼:'Temper',打造:'Forge',铸:'Forge',
  魔法:'Magic',魔力:'Mana',灼热:'Searing',烈火:'Flame',寒霜:'Frost',暴风雪:'Blizzard',暴风:'Storm',
  怒火:'Fury',愤怒:'Anger',狂怒:'Rage',狂暴:'Frenzy',战斗:'Battle',战吼:'WarCry',反射:'Reflect',屏障:'Barrier',
  护符:'Amulet',护身符:'Talisman',徽章:'Emblem',宝珠:'Orb',戒指:'Ring',项链:'Necklace',斗篷:'Cloak',面具:'Mask',
  祝福:'Blessing',诅咒:'Curse',仪式:'Ritual',神殿:'Temple',祭坛:'Altar',遗迹:'Ruins',宝箱:'Chest',命运:'Fate',
  初级:'Basic',高级:'Advanced',特殊:'Special',升级:'Upgraded',普通攻击:'BasicAttack',魔法师:'Mage',勇者:'Hero',
  水晶:'Crystal',宝石:'Gem',金币:'Gold',黄金:'Gold',钢铁:'Steel',火花:'Spark',余烬:'Ember',符文:'Rune',
  剑:'Sword',盾:'Shield',刃:'Blade',刀:'Blade',弓:'Bow',箭:'Arrow',斩:'Slash',击:'Strike',印:'Seal',心:'Heart',
  夜:'Night',暗:'Dark',影:'Shadow',光:'Light',雷:'Thunder',电:'Lightning',冰:'Ice',霜:'Frost',火:'Fire',水:'Water',
  法:'Art',术:'Spell',法力:'Mana',阵:'Array',咒:'Curse',聚:'Gather',器:'Artifact',聚集:'Gather',破毁:'Shatter',
  麻痹:'Paralysis',侵蚀:'Erosion',神威:'DivineMight',伤痕:'Scar',尖刺:'Spikes',重压:'Pressure',钝伤:'BluntTrauma',
  一闪:'Flash',投掷:'Throw',贯穿:'Pierce',帝王:'Emperor',威严:'Majesty',魔王:'DemonKing',余恨:'Resentment',
  加护:'Blessing',团结:'Unity',魔术:'Sorcery',恶意:'Malice',觉悟:'Resolve',畏惧:'Fear',憎恶:'Hatred',恶咒:'Hex',
  技艺:'Craft',学习:'Learn',吸收:'Absorb',紧追:'Pursuit',阻遏:'Hinder',消解:'Dissolve',浪涛:'Surge',天雷:'Thunderbolt',
  重构:'Rebuild',大师:'Master',针:'Needle',摒弃:'Reject',隔绝:'Isolation',空无:'Void',超越:'Transcendence',震击:'Shock',
  召回:'Recall',障壁:'Barrier',无垠:'Boundless',回归:'Return',業火:'Hellfire',业火:'Hellfire',至高:'Supreme',形态:'Form',
  大力:'Might',极力:'Force',灵动:'Agility',护体:'Protection',雪:'Snow',完全性:'Integrity',神枪:'DivineSpear',招来:'Summon',
  星:'Star',月:'Moon',日:'Sun',风:'Wind',雨:'Rain',血:'Blood',铁:'Iron',龙:'Dragon',魂:'Soul',毒:'Poison'
}))
const longest=Math.max(...Array.from(terms.keys(),key=>key.length))

function translate(title){
  const words=[]
  let rest=title.replace(/[ ·-]/g,'')
  while(rest&&words.length<6){
    let token=rest.slice(0,longest)
    while(token&&!terms.has(token))token=token.slice(0,-1)
    if(!token)return ''
    words.push(terms.get(token))
    rest=rest.slice(token.length).replace(/^[之的](?=.)/,'')
  }
  return rest?'':words.join('')
}

const reserved=new Set((
  'abstract as base bool break byte case catch char checked class const continue decimal default delegate do double '+
  'else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal '+
  'is lock long namespace new null object operator out override params private protected public readonly ref return '+
  'sbyte sealed short sizeof stackalloc static string struct switch this throw true try typeof uint ulong unchecked '+
  'unsafe ushort using virtual void volatile while async await dynamic record var yield constructor prototype'
).split(' '))

// A hint is a phrase, never a filename or a source fragment. Reject it as
// a whole instead of extracting apparently safe substrings.
function phrase(value,type){
  if(typeof value!=='string'||value.length>64||!/^[a-zA-Z ]+$/.test(value))return ''
  const words=value.trim().replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().split(/ +/)
  if(words.length>6)return ''
  if(words.at(-1)===type.toLowerCase())words.pop()
  if(words.some(word=>word.length<2||word.length>20||/(.)\1\1/.test(word)||
    reserved.has(word)&&!(word==='base'&&words.length>1)))return ''
  return words.map(word=>word[0].toUpperCase()+word.slice(1)).join('')
}

export function englishClassName(kind,name,english=''){
  const type=typeOf(kind),title=typeof name==='string'?name.trim():''
  if(!type||title.length>80||!/[A-Za-z\p{Script=Han}]/u.test(title)||
    /[^\p{Script=Han}A-Za-z0-9０-９ _·+!！?？,，、()（）【】「」《》－—-]/u.test(title))return ''
  const chinese=/\p{Script=Han}/u.test(title)
  const stem=phrase(english,type)||(chinese?translate(title)||'Custom':phrase(title.replace(/[_-]/g,' '),type))
  if(!stem)return ''
  if(stem===type)return 'Custom'+type
  return stem.endsWith(type)?stem:stem+type
}

// uniqueClassName appends decimal numbers starting at 2.
function numbered(current,base){
  return current.startsWith(base)&&/^(?:[2-9]|[1-9]\d+)?$/.test(current.slice(base.length))
}

export function isLegacyClass(kind,value,name){
  // Reproduce the t18 path only for its original title, never by shape alone.
  const type=typeOf(kind),title=typeof name==='string'?name.trim():''
  if(!type||typeof value!=='string'||!value.trim().startsWith(type)||title.length>80||!/\p{L}/u.test(title))return false
  const firstAscii=title.match(/[a-z0-9]/i)?.[0]
  if(firstAscii&&/[a-z]/i.test(firstAscii))return false
  const hex=Array.from(title,c=>c.codePointAt(0).toString(16).toUpperCase()).join('')
  return hex.length<=64&&numbered(value.trim(),type+hex)
}

export function isPlaceholderClass(kind,value,name){
  const type=typeOf(kind)
  if(!type||typeof value!=='string')return false
  const current=value.trim()
  return !current||numbered(current,'New'+type)||numbered(current,'Custom'+type)||
    kind==='character'&&numbered(current,'MyCharacter')||kind==='cards'&&numbered(current,'NewPowerCard')||
    isLegacyClass(kind,current,name)
}
