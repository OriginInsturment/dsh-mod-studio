import test from 'node:test'
import assert from 'node:assert/strict'
import {characterProfile} from '../src/vanilla-character.mjs'

function profile(raw){
  const declaration={name:'TestHero',raw,path:'code/Hero.cs',bodyLine:9}
  const base={path:'code/Base.cs',bodyLine:20,raw:`{
    public virtual bool IsPlayable => true;
    public virtual int MaxEnergy => 3;
    public virtual float PowerUpAnimDelay => CastAnimDelay;
    public virtual Color DialogueColor { get; } = new Color("abcDEF");
    private string VisualsPath => SceneHelper.GetScenePath("visuals/" + Id.Entry.ToLowerInvariant());
    protected virtual string IconPath => SceneHelper.GetScenePath("icons/base");
    public string CharacterSelectTransitionPath => "res://materials/" + Id.Entry.ToLowerInvariant() + ".tres";
  }`}
  const colors={path:'code/StsColors.cs',bodyLine:1,raw:`public static class StsColors {
    // public static readonly Color red = new Color("000000");
    public static readonly Color red = new Color("aa007F");
  }`}
  const paths=new Set(['project/scenes/visuals/test_hero.tscn','project/images/pick/random.png'])
  return characterProfile({declaration,base,colors,paths})
}

test('reports exact base, override and palette lines, preserving alpha and a zero value',()=>{
  const {facts,colors}=profile(`{
    public override int StartingHp => 80;
    public override int StartingGold => 0;
    public override Color NameColor => StsColors.red;
    public override Color MapDrawingColor => new Color("A00B00ef");
    public override float CastAnimDelay => 0.3f;
    protected override CharacterModel UnlocksAfterRunAs => ModelDb.Character<FirstHero>();
  }`)
  assert.deepEqual(facts.find(x=>x.label==='最大能量'),{label:'最大能量',value:'3',path:'code/Base.cs',line:22})
  assert.deepEqual(facts.filter(x=>x.path==='code/Hero.cs').map(x=>x.value),['80','0','FirstHero','0.3'])
  assert.equal(facts.find(x=>x.label.startsWith('能力延迟')).value,'0.3')
  assert.deepEqual(colors.map(x=>[x.value,x.path,x.line]),[
    ['#AA007F','code/StsColors.cs',3],['#ABCDEF','code/Base.cs',24],['#A00B00EF','code/Hero.cs',13]
  ])
})

test('resolves only declared resource expressions, including overrides and additional scenes',()=>{
  const {assets}=profile(`{
    protected override string IconPath => SceneHelper.GetScenePath("icons/alternate");
    protected override string CharacterSelectIconPath => ImageHelper.GetImagePath("/pick/random.png");
    protected override IEnumerable<string> ExtraAssetPaths => new _003C_003Ez__ReadOnlyArray<string>(new string[2] {
      SceneHelper.GetScenePath("effects/glow"),
      SceneHelper.GetScenePath("visuals/companion")
    });
  }`)
  assert.deepEqual(assets.map(x=>[x.path,x.exists,x.source,x.line]),[
    ['project/scenes/visuals/test_hero.tscn',true,'code/Base.cs',25],
    ['project/scenes/icons/alternate.tscn',false,'code/Hero.cs',10],
    ['project/images/pick/random.png',true,'code/Hero.cs',11],
    ['project/materials/test_hero.tres',false,'code/Base.cs',27],
    ['project/scenes/effects/glow.tscn',false,'code/Hero.cs',13],
    ['project/scenes/visuals/companion.tscn',false,'code/Hero.cs',14]
  ])
})

test('counts only starting members and preserves the first reference line',()=>{
  const {starting}=profile(`{
    public override CardPoolModel CardPool => ModelDb.CardPool<BluePool>();
    public override IEnumerable<CardModel> StartingDeck => new _003C_003Ez__ReadOnlyArray<CardModel>(new CardModel[3] {
      ModelDb.Card<A>(),
      ModelDb.Card<B>(),
      ModelDb.Card<A>()
    });
    public override IReadOnlyList<RelicModel> StartingRelics => new _003C_003Ez__ReadOnlySingleElementList<RelicModel>(ModelDb.Relic<R>());
    public override IReadOnlyList<PotionModel> StartingPotions => [ModelDb.Potion<P>()];
    public void Other(){ ModelDb.Card<B>(); }
  }`)
  assert.deepEqual(starting.map(x=>[x.group,x.name,x.count,x.line]),[
    ['卡牌池','BluePool',1,10],['卡牌','A',2,12],['卡牌','B',1,13],['遗物','R',1,16],['药水','P',1,17]
  ])
})

test('skips conditional lists and pools, unknown overrides, comments and nested types',()=>{
  const {facts,starting,assets,colors}=profile(`{
    public override bool IsPlayable => false;
    public override int MaxEnergy { get { return Compute(); } }
    public override CardPoolModel CardPool => cached ?? ModelDb.CardPool<Fallback>();
    public override IEnumerable<CardModel> StartingDeck => [ModelDb.Card<A>(), flag ? ModelDb.Card<B>() : ModelDb.Card<C>()];
    public override Color DialogueColor => StsColors.missing;
    protected override string IconPath => SceneHelper.GetScenePath(GetIcon());
    protected override string MapMarkerPath => ImageHelper.GetImagePath("../outside.png");
    // public override bool IsPlayable => true;
    class Inner { public override int MaxEnergy => 100; }
  }`)
  assert.deepEqual(facts.map(x=>x.value),['否'])
  assert.deepEqual(starting,[])
  assert.deepEqual(colors,[])
  assert.deepEqual(assets.map(x=>x.key),['VisualsPath','CharacterSelectTransitionPath'])
})
