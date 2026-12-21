import test from 'node:test'
import assert from 'node:assert/strict'
import {powerProfile} from '../src/vanilla-power.mjs'

const model=(name,body,bodyLine=1)=>({name,path:'code/'+name+'.cs',bodyLine,raw:'{\n'+body+'\n}'})
const values=p=>Object.fromEntries(p.facts.map(f=>[f.label,f.value]))

test('power properties and callbacks use the nearest source, keeping conditional branches',()=>{
  const declaration=model('MistPower',`
    public override PowerType Type => PowerType.Debuff;
    public override PowerStackType StackType {
      get { if (!IsInfinite) { return PowerStackType.Counter; } return PowerStackType.Single; }
    }
    public override bool AllowNegative => CanGoBelowZero;
    public override int DisplayAmount => DynamicVars["Left"].IntValue;
    public override async Task AfterSideTurnEnd(CombatSide side) {
      if (side == CombatSide.Enemy) {
        await PowerCmd.TickDownDuration(this);
      }
    }`,20)
  const bases=[model('TimedPower',`
    public override PowerType Type => PowerType.Buff;
    public override Task AfterSideTurnEnd(CombatSide side) => PowerCmd.Remove(this);
    public override Task AfterApplied() => Task.CompletedTask;`),model('PowerModel',`
    public virtual bool AllowNegative => false;
    public virtual PowerInstanceType InstanceType => PowerInstanceType.None;
    protected override void DeepCloneFields() { }`)]
  const p=powerProfile({declaration,bases})
  const f=values(p)
  assert.match(f['能力类别'],/Debuff/)
  assert.match(f['叠层方式'],/!IsInfinite.*Counter.*Single/)
  assert.match(f['允许负层数'],/待核对/)
  assert.match(f['实例合并'],/None/)
  assert.equal(f['计数显示值'],'DynamicVars["Left"].IntValue')
  assert.match(f['自身递减调用'],/AfterSideTurnEnd.*Enemy.*TickDownDuration.*跳过/)
  assert.equal(p.facts.find(x=>x.label==='自身递减调用').line,30)
  assert.equal(f['自身移除调用'],undefined)
  assert.deepEqual(p.callbacks,[{name:'AfterSideTurnEnd',path:declaration.path,line:28},
    {name:'AfterApplied',path:bases[0].path,line:5}])
})

test('icons follow declared paths, retaining line and checking precise file existence',()=>{
  const base=model('PowerModel',`public string PackedIconPath => ImageHelper.GetImagePath("atlases/power_atlas.sprites/" + Id.Entry.ToLowerInvariant() + ".tres");
    private string BigIconPath => ImageHelper.GetImagePath("powers/" + Id.Entry.ToLowerInvariant() + ".png");
    private string BigBetaIconPath => ImageHelper.GetImagePath(CustomPath);
    private static string MissingIconPath => ImageHelper.GetImagePath("powers/missing_power.png");`,50)
  const path='project/images/atlases/power_atlas.sprites/ice_mist_power.tres'
  const p=powerProfile({declaration:model('IceMistPower',''),bases:[base],paths:new Set([path])})
  assert.deepEqual(p.assets.map(a=>[a.key,a.path,a.exists,a.source,a.line]),[
    ['PackedIconPath',path,true,base.path,51],
    ['BigIconPath','project/images/powers/ice_mist_power.png',false,base.path,52],
    ['MissingIconPath','project/images/powers/missing_power.png',false,base.path,54]])
  assert.match(p.facts[0].value,/待核对/)
})

test('no synthetic defaults, nested members, foreign targets or comment evidence',()=>{
  const declaration=model('MistPower',`
    // public override PowerType Type => PowerType.Buff;
    private class Data { public override Task BeforeTurn() => PowerCmd.Decrement(this); }
    public override Task OnEvent() {
      string s = "PowerCmd.Remove(this)";
      /* PowerCmd.Decrement(this); */
      return PowerCmd.Decrement(other);
    }`)
  const p=powerProfile({declaration,bases:[]})
  assert.deepEqual(p.facts,[])
  assert.deepEqual(p.assets,[])
  assert.deepEqual(p.callbacks.map(c=>c.name),['OnEvent'])
})

test('helper calls do not turn into override declarations or unconditional ticks',()=>{
  const declaration=model('MistPower',`
    public override async Task AfterSideTurnStart() { if (Active) { await Trigger(); } }
    public async Task Trigger() {
      if (!Active) return;
      await PowerCmd.Decrement(this);
    }`)
  const p=powerProfile({declaration})
  assert.deepEqual(p.callbacks.map(c=>c.name),['AfterSideTurnStart'])
  assert.match(values(p)['自身递减调用'],/Trigger.*待核对.*Decrement/)
  assert.match(values(p)['辅助方法调用'],/AfterSideTurnStart.*Active.*Trigger/)
})
