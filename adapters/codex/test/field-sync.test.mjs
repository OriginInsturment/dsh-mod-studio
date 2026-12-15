import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveField,balanceValue} from '../src/field-sync.mjs'

test('双改冲突与零值',()=>{
  const x={base:10,doc:10,form:8,code:12,unique:true,auto:true}
  assert.equal(resolveField(x).action,'conflict')
  assert.deepEqual(resolveField({...x,code:10,form:0}),{action:'draft',value:0})
})

test('确认过的基线支持缺项和多个来源的同值改动',()=>{
  const opts={base:0,unique:true,auto:true}
  assert.equal(resolveField({...opts,doc:0}).action,'same')
  assert.equal(resolveField(opts).action,'same')
  for(const key of ['doc','form','code'])
    assert.deepEqual(resolveField({...opts,[key]:3}),{action:'draft',value:3})
  assert.deepEqual(resolveField({...opts,form:3,code:3}),{action:'draft',value:3})
  assert.equal(resolveField({...opts,doc:2,form:2,code:3}).action,'conflict')
  assert.equal(resolveField({...opts,base:undefined,doc:0,form:3}).action,'conflict')
})

test('无基线、非唯一、外部、复杂或未启用自动的字段仅建议',()=>{
  const x={base:3,form:3,doc:0,unique:true,auto:true}
  for(const changes of [{base:undefined,form:undefined},{unique:false},{external:true},{auto:false},
    {doc:'0'},{doc:'造成 3 点伤害'},{doc:[{damage:0}]},{doc:3.1},{doc:Infinity},{doc:NaN},{doc:null},{base:'X',form:'X'}]){
    const input={...x,...changes}
    assert.deepEqual(resolveField(input),{action:'suggest',value:input.doc})
  }
})

test('平衡保留零值，支持加减、倍率、指定值及取整',()=>{
  assert.equal(balanceValue(2,{operation:'add',amount:-2}),0)
  assert.equal(balanceValue(3,{operation:'multiply',amount:1.5,rounding:'round'}),5)
  assert.equal(balanceValue(3,{operation:'multiply',amount:1.5,rounding:'floor'}),4)
  assert.equal(balanceValue(3,{operation:'set',amount:0.1,rounding:'ceil'}),1)
  assert.equal(balanceValue(3,{operation:'set',amount:0}),0)
})

test('平衡拒绝缺失或无效数值、未知操作和越界结果',()=>{
  const opts={operation:'multiply',amount:2}
  for(const value of ['1',null,undefined,true,NaN,Infinity]){
    assert.throws(()=>balanceValue(value,opts))
    assert.throws(()=>balanceValue(3,{...opts,amount:value}))
  }
  assert.throws(()=>balanceValue(Number.MAX_SAFE_INTEGER,opts))
  assert.throws(()=>balanceValue(3,{...opts,operation:'other'}))
  assert.throws(()=>balanceValue(3,{...opts,rounding:'toString'}))
})

test('倍率按输入的十进制数取整，避免浮点误差跨过整数或半整数',()=>{
  const scale=(value,amount,rounding)=>balanceValue(value,{operation:'multiply',amount,rounding})
  assert.equal(scale(100,1.15,'floor'),115)
  assert.equal(scale(50,1.15,'round'),58)
  assert.equal(scale(100,1.1,'ceil'),110)
  assert.equal(scale(1,1e-7,'ceil'),1)
  assert.equal(scale(1,-1.5,'round'),-1)
  assert.equal(scale(4,-1.1,'floor'),-5)
  assert.equal(scale(2,0.9999999999999999,'floor'),1)
})
