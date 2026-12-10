import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,mkdtemp,mkdir,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {transformServer} from '../src/transform-server.mjs'
import {termIndex} from '../src/shell/term-index.mjs'
import {importPreset,effectRows} from '../src/shell/content-model.mjs'

const source=transformServer(await readFile(new URL('../../../index.js',import.meta.url),'utf8'))
const read=source.slice(source.indexOf('function keywordName('),source.indexOf('function readUpgradeKeywordRefs('))
const scan=Function(read+';return studioTermRefs')()
test('card scans match complete upgrade keys and import only native rows alongside custom variables',()=>{
  const body=source.slice(source.indexOf('function readUpgrade('),source.indexOf('function parsePoolFields('))
  const parse=Function('firstNumber','uniquePowerVars','readPathProperty','studioTermRefs',body+';return parseCardFields')(
    (s,patterns,fallback)=>{for(const p of patterns){const m=p.exec(s);if(m)return Number(m[1])}return fallback},()=>[],()=>'',scan)
  const custom=['BonusDamage','ExtraBlock','CardsPlayed','RemainingEnergy'].map(key=>'new DynamicVar("'+key+'", 5); DynamicVars["'+key+'"].UpgradeValueBy(2);').join('\n')
  const scanned=parse(custom,{}, {})
  assert.deepEqual([scanned.upgradeDamage,scanned.upgradeBlock,scanned.upgradeCards,scanned.upgradeEnergy],[0,0,0,0])
  assert.deepEqual(effectRows(importPreset('cards',scanned,{})),[])
  const mixed=parse(custom+' new DamageVar(6); DynamicVars["Damage"].UpgradeValueBy(3); new BlockVar(0); DynamicVars.Block.UpgradeValueBy(4);',{}, {})
  assert.equal(mixed.upgradeDamage,3)
  const card=importPreset('cards',{...mixed,upgradeDamage:2},{},[{key:'BonusDamage',className:'BonusDamageVar'}])
  assert.deepEqual(effectRows(card).map(r=>[r.field,r.value,r.after]),[['damage',6,9],['block',0,4]])
  assert.deepEqual(card.dynamicVars,[{key:'BonusDamage',className:'BonusDamageVar',value:5,upgrade:2}])
})
test('only declared card keywords belong to the card, separate direct tips and upgrade effects',()=>{
  const item=scan('class Sample { protected override IEnumerable<IHoverTip> ExtraHoverTips => [HoverTipFactory.FromKeyword(ExampleKeyword.A), HoverTipFactory.FromPower<FooPower>(), HoverTipFactory.FromCard<Other>(IsUpgraded)]; void Play(){other.AddKeyword(CardKeyword.Retain);} protected override void OnUpgrade(){ AddKeyword(CardKeyword.Innate); other.RemoveKeyword(ExampleKeyword.B); } public override IEnumerable<CardKeyword> CanonicalKeywords => [CardKeyword.Exhaust, ExampleKeyword.B]; }')
  assert.deepEqual(item.keywords,['Exhaust','ExampleKeyword.B'])
  assert.deepEqual(item.upgradeKeywordsAdded,['Innate'])
  assert.deepEqual(item.upgradeKeywordsRemoved,[])
  assert.deepEqual(item.codeTips,['keyword:ExampleKeyword.A','power:FooPower','card:Other'])
})
test('ignore comments, string examples, keywords on other cards, and methods after upgrade',()=>{
  const item=scan('class Sample { string s="CanonicalKeywords => [CardKeyword.Sly];"; /* ExtraHoverTips => [HoverTipFactory.FromPower<Ghost>()]; */ protected override void OnUpgrade() {this.RemoveKeyword(CardKeyword.Innate);} void Other(){ AddKeyword(CardKeyword.Sly); } }')
  assert.deepEqual(item.keywords,[])
  assert.deepEqual(item.upgradeKeywordsRemoved,['Innate'])
  assert.deepEqual(item.upgradeKeywordsAdded,[])
  assert.deepEqual(item.codeTips,[])
})
test('block getters, brace arrays, extra tips and energy work without promotion',()=>{
  const x=scan('public override CardKeyword[] CanonicalKeywords { get { return new[] { CardKeyword.Innate }; } } protected override IEnumerable<IHoverTip> AdditionalHoverTips => [HoverTipFactory.FromKeyword(CardKeyword.Exhaust),HoverTipFactory.ForEnergy(this),HoverTipFactory.FromPower<MyPower>()];')
  assert.deepEqual(x.keywords,['Innate'])
  assert.deepEqual(x.codeTips,['keyword:Exhaust','energy','power:MyPower'])
})
test('scanned references remain visible alongside a draft, without duplicate counts or keyword collisions',()=>{
  const project={cards:[{className:'Demo',keywords:['OneKeyword.A'],codeTips:['keyword:TwoKeyword.A','power:SpeedPower']}]}
  const drafts={cards:[{className:'Demo',keywords:['OneKeyword.A']}]}
  const users=termIndex(drafts,project)
  assert.equal(users('keywords',{holder:'OneKeyword',field:'A'}).length,1)
  assert.equal(users('keywords',{holder:'TwoKeyword',field:'A'}).length,0)
  assert.equal(users('tips',{ref:'keyword:TwoKeyword.A'}).length,1)
  assert.equal(users('tips',{ref:'power:SpeedPower'}).length,1)
})
test('unrelated mod static tips remain tips, linked hyphenated dynamic variables keep their label',async()=>{
  const root=await mkdtemp(path.join(tmpdir(),'term-library-'))
  const dir=path.join(root,'Demo','localization','zhs')
  await mkdir(dir,{recursive:true})
  await writeFile(path.join(dir,'static_hover_tips.json'),JSON.stringify({'CONCEPT.title':'示意','FIRE-COUNT.title':'次数'}))
  const body=source.slice(source.indexOf('async function loadKeywordLibrary('),source.indexOf('function buildKeywordMap('))
  const library=Function('path','readJsonFile','keywordLocKeyEntries','KEYWORD_ORDER','humanizeVariable',body+';return loadKeywordLibrary')(path,async(file)=>file.endsWith('tips.json')?JSON.parse(await readFile(file)): {},obj=>Object.entries(obj).map(([k,title])=>[k.split('.')[0],{title}]),{},x=>x)
  const result=await library({root,modId:'Demo'},[{isDynamicVar:true,varKey:'Fire-Count',className:'CountVar'}])
  assert.deepEqual(result.tips.map(x=>x.label),['示意'])
  assert.deepEqual(result.variables.map(x=>x.label),['次数'])
})

test('arbitrary holders and namespaces work without treating filters and comparisons as declarations',()=>{
  const filter=scan('CanonicalKeywords => base.CanonicalKeywords.Where(k=>k != CardKeyword.Exhaust);')
  assert.deepEqual(filter.keywords,[])
  const x=scan('CanonicalKeywords => [MyTerms.Focus, Example.MoreTerms.Step]; OnUpgrade() => AddKeyword(MyTerms.Focus); ExtraHoverTips => [HoverTipFactory.FromKeyword(Example.MoreTerms.Step)];')
  assert.deepEqual(x.keywords,['MyTerms.Focus','MoreTerms.Step'])
  assert.deepEqual(x.upgradeKeywordsAdded,['MyTerms.Focus'])
  assert.deepEqual(x.codeTips,['keyword:MoreTerms.Step'])
})
test('tooltip-only dependencies protect keyword identity without inflating gameplay count',()=>{
  const keyword={className:'MyTerms',fieldName:'Focus'}
  for(const key of ['codeTips','hoverTips']){
    const index=termIndex({},{cards:[{className:'Card', [key]:['keyword:MyTerms.Focus']}]})
    assert.equal(index('keywords',keyword).length,0)
    assert.equal(index('keywords',keyword,true).length,1)
  }
})
test('term groups and guarded identity',async()=>{
  const {termUsage,termGroup}=await import('../src/shell/term-index.mjs')
  const k={className:'T',fieldName:'K'},p={cards:[{className:'A',codeTips:['keyword:T.K']}]}
  assert.deepEqual(termUsage({},p,k),{actual:[],tipOnly:p.cards})
  assert.equal(termIndex({},p)('keywords',k,true).length,1)
  assert.equal(termGroup({ref:'power:P'}),'引用提示')
  assert.equal(termGroup({source:'unknown',ref:'static:U'}),'仅发现代码引用')
  const drafts={cards:[{className:'A',uid:'u',upgradeKeywordsAdded:['T.K']}]}
  assert.deepEqual(termUsage(drafts,p,k),{actual:drafts.cards,tipOnly:[]})
})
test('term coverage uses exact files, title and description keys',async()=>{
  const {languageSummary}=await import('../src/shell/content-terms.mjs')
  const languages=[{code:'en',keys:['card_keywords.json#DEMO-MARK.title','other.json#DEMO-MARK.description','card_keywords.json#OTHER-MARK.description']}]
  assert.equal(languageSummary(languages,'keywords',{key:'Mark'},'Demo'),'语言 · en 缺说明')
})
test('term pages open on the first displayed source, even if game terms scanned first',async()=>{
  const {Terms}=await import('../src/shell/content-terms.mjs')
  const {createElement}=await import('react')
  const {renderToStaticMarkup}=await import('react-dom/server')
  const keywords=[{source:'game',code:'Game',label:'原版词'},{holder:'Demo',field:'A',source:'mod',label:'工程词'}]
  const html=renderToStaticMarkup(createElement(Terms,{drafts:{},state:{project:{modId:'Demo',keywordLibrary:{keywords}}}}))
  assert.match(html,/<aside[^>]*><div class="tip"><b>工程词<\/b>/)
})
