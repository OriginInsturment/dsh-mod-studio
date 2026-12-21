import assert from 'node:assert/strict'
import test from 'node:test'
import {combatSeed,initialCombat,simulateCombat,checkedCases,normalizeCombat} from '../src/shell/combat-model.mjs'
import {validateVanilla,defaults} from '../src/shell/vanilla-prefs.mjs'
import {sourceTrial} from '../src/vanilla-combat-seed.mjs'
const run=delta=>simulateCombat({...initialCombat(),...delta})
test('9 伤先扣 3 挡，等额抵挡同时判定破防与完全格挡',()=>{
 const a=run({})
 assert.equal(a.blocked,3)
 assert.equal(a.lost,6)
 assert.equal(a.hp,24)
 assert.ok(!a.rows[0].full&&a.rows[0].broken)
 const b=run({block:9}).rows[0]
 assert.ok(b.full&&b.broken)
 assert.equal(b.hp,30)
 const c=run({damage:0,block:0}).rows[0]
 assert.ok(!c.full&&!c.broken)
})
test('多段逐次扣挡、逐次截断，忽略强化与无视格挡独立',()=>{
 const a=run({hits:3,damage:5,block:7,strength:2,weak:true,vulnerable:true})
 assert.deepEqual(a.rows.map(x=>[x.modified,x.lost]),[[7.875,0],[7.875,7],[7.875,7]])
 assert.equal(a.lost,14)
 assert.equal(run({unpowered:true,weak:true,strength:9,vulnerable:true}).lost,6)
 assert.equal(run({unblockable:true,strength:9}).lost,18)
 assert.equal(run({mode:'loss',strength:9,osty:4}).lost,9)
 assert.equal(run({damage:7,weak:true,block:8}).block,3)
 assert.equal(run({strength:-10}).lost,0)
})
test('无实体先限幅，格挡后缓冲仅对整数损血生效',()=>{
 assert.equal(run({intangible:true}).block,2)
 const a=run({damage:3,block:3,buffer:1,hits:3})
 assert.deepEqual(a.rows.map(x=>[x.buffer,x.lost]),[[1,0],[0,0],[0,3]])
 assert.equal(run({damage:1,block:0,weak:true,buffer:1}).buffer,1)
 assert.equal(run({block:0,cap:3,vulnerable:true}).lost,3)
})
test('转移在格挡之后，溢出再转回，缓冲只保护原主，后续命中不再转移',()=>{
 const a=run({damage:14,block:3,osty:6,buffer:1,hits:2})
 assert.deepEqual(a.rows.map(x=>[x.petLost,x.overflow,x.lost]),[[6,5,0],[0,0,14]])
 assert.equal(a.rows[0].full,false)
 assert.equal(a.rows[1].redirect,false)
 assert.equal(run({damage:14,block:3,osty:6}).lost,5)
 assert.equal(run({damage:14,block:3,osty:6,unpowered:true}).lost,11)
})
test('免死消耗一次并继续，死亡则停击，恢复和超杀单独统计',()=>{
 const a=run({damage:10,hp:5,maxHp:33,block:0,hits:4,fairy:true})
 assert.deepEqual(a.rows.map(x=>[x.hp,x.lost,x.restored,x.excess]),[[9,5,9,5],[0,9,0,1]])
 assert.equal(a.skipped,2)
 assert.equal(a.lost,14)
 assert.equal(run({hp:1,maxHp:1,fairy:true}).hp,1)
})
test('格挡按敏捷、脆弱、最低零、取整顺序结算，单独获得格挡不触发攻击',()=>{
 const a=run({mode:'block',gain:5,dex:2,frail:true})
 assert.deepEqual([a.rawBlock,a.gain,a.block,a.rows.length],[5.25,5,8,0])
 assert.equal(run({gain:3,dex:-8,mode:'block'}).gain,0)
})
test('参数与工程样例拒绝无效值、重复名、超量和隐藏参数，兼容旧设置',()=>{
 const params=initialCombat()
 for(const delta of [{hp:0},{maxHp:1},{damage:1.4},{weak:1},{hits:31},{mode:'code'},{gain:'1e3'},{cap:-1},{block:''}])
  assert.throws(()=>normalizeCombat({...params,...delta}))
 const x={name:'Case',params}
 assert.throws(()=>checkedCases([x,{...x,name:' case '}]))
 assert.throws(()=>checkedCases(Array.from({length:13},(_,n)=>({...x,name:String(n)}))))
 assert.deepEqual(checkedCases([{...x,params:{...params,extra:1}}]),[x])
 const old=defaults()
 delete old.cases
 assert.deepEqual(validateVanilla(old).cases,[])
})
test('只从明确的直接命令提取伤害与次数，拒绝分支、动态次数与附加效果',()=>{
 const base='await DamageCmd.Attack(DynamicVars.Damage.BaseValue).WithHitCount(2).FromCard(this,cardPlay).Targeting(cardPlay.Target).Execute(choiceContext);'
 const load=s=>sourceTrial({body:'{ override async Task OnPlay(C c){'+s+'} }',path:'a.cs',bodyLine:2},{Damage:5},{Damage:7})
 assert.equal(load(base).hits,2)
 assert.equal(load(base).upgraded,7)
 assert.equal(load(base.replace('(2)','(n)')),undefined)
 assert.equal(load('if (flag) '+base),undefined)
 assert.equal(load(base+'Extra();'),undefined)
 const seed=combatSeed({damage:5,hits:2,hasAttack:true,upgradeDamage:2},true)
 assert.equal(seed[0].params.damage,7)
 assert.equal(combatSeed({damage:4,hasAttack:true}).length,0)
})
