import test from 'node:test'
import assert from 'node:assert/strict'
import {nightResource} from '../src/shell/resource-model.mjs'
import {resourceCode} from '../src/resource-code.mjs'

test('BaseLib resource starts with no switches, restores fixed slot, follows owner and checks combat identity',()=>{
 const raw=nightResource({namespace:'Demo.Resources'})
 const code=resourceCode({...raw,initial:2,slots:raw.slots.map((s,i)=>({...s,cap:i+8,start:i+1}))},'base')
 assert.match(code,/namespace Demo\.Resources;/)
 assert.match(code,/global::BaseLib\.Utils\.Pool\(typeof\(global::MegaCrit\.Sts2\.Core\.Models\.RelicPools\.SharedRelicPool\)/)
 assert.match(code,/class ManaDial : global::BaseLib\.Abstracts\.CustomRelicModel/)
 assert.match(code,/BeforeCombatStart\(\)[\s\S]*CurrentCombatId;[\s\S]*new int\[\] \{ 1, 2, 3 \};\s+_active = 2;\s+_remaining = 0;/)
 assert.match(code,/AfterPlayerTurnStartEarly\([\s\S]*!IsLive \|\| player != Owner[\s\S]*_remaining = 1;\s+int index = 0;/)
 assert.match(code,/IsCurrentLiveCombat\(_combat\)/)
 assert.match(code,/AfterCombatEnd\([\s\S]*_combat = null;[\s\S]*_remaining = 0;/)
 assert.match(code,/_amounts = \(int\[\]\)_amounts.Clone\(\)/)
 assert.doesNotMatch(code,/static (?:int\[\]|Dictionary)/)
})
test('RitsuLib resource caps gains, validates spending and refreshes the active amount',()=>{
 const code=resourceCode(nightResource({},true),'ritsu')
 assert.match(code,/global::STS2RitsuLib\.Interop\.AutoRegistration\.RegisterRelic\(typeof\(/)
 assert.match(code,/class ManaDialPlus : global::STS2RitsuLib\.Scaffolding\.Content\.ModRelicTemplate/)
 assert.match(code,/int index = _active;\s+_amounts\[index\] = global::System.Math.Min\(Capacity\(index\), _amounts\[index\] \+ 7\)/)
 assert.match(code,/if \(slot == -1\) return _active;/)
 assert.match(code,/Capacity\(index\) - _amounts\[index\]/)
 assert.match(code,/index < 0 \|\| amount <= 0 \|\| _amounts\[index\] < amount\) return false;/)
 assert.match(code,/slot != _active;/)
 assert.match(code,/if \(!CanSwitch\(slot\)\) return false;\s+_active = slot;\s+_remaining--;\s+InvokeDisplayAmountChanged\(\)/)
 assert.match(code,/ShowCounter => IsLive;/)
 assert.match(code,/DisplayAmount => Read\(-1\);/)
})
test('resource source uses validated integers and identifiers only',()=>{
 const raw=nightResource()
 const label='"; Drop(); //'
 const code=resourceCode({...raw,title:label,slots:[{...raw.slots[0],label,cap:'0015'}]},'base')
 assert.match(code,/0 => 15,/)
 assert.doesNotMatch(code,/Drop|699BFF|法力/)
 assert.throws(()=>resourceCode(raw,'unknown'))
 for(const change of [{name:'TrySpend'},{namespace:'X;using A'},{regen:'7;Drop()'},{slots:[]},{initial:3},{regenTarget:-1},{switches:-1}]){
  assert.throws(()=>resourceCode({...raw,...change},'base'))
 }
})
