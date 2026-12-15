import test from 'node:test'
import assert from 'node:assert/strict'
import {formulaPreview} from '../src/shell/insight-formula.mjs'

test('动态倍率、升级、括号和百分比按数值试算',()=>{
  for(const op of ['×','*','x','X']){
    const normal=formulaPreview('伤害 = 12 + (实际消耗'+op+'2)')
    const upgraded=formulaPreview('升级后伤害＝12＋实际消耗'+op+'3')
    assert.deepEqual(normal.variables,['实际消耗'])
    for(const [v,n,u] of [[0,12,12],[6,24,30],[10,32,42]]){
      assert.equal(normal.calculate({实际消耗:v}),n)
      assert.equal(upgraded.calculate({实际消耗:v}),u)
    }
  }
  const power=formulaPreview('E = M / C_base × 100%')
  assert.deepEqual(power.variables,['M','C_base'])
  assert.equal(power.calculate({M:2,C_base:4}),0.5)
  assert.equal(power.calculate({M:12,C_base:4}),3)
  assert.equal(power.calculate({M:2,C_base:0}),null)
  assert.equal(formulaPreview('（X + 2）× (1-25%)').calculate({X:2}),3)
  assert.equal(formulaPreview('12÷-2 + 3 × 4').calculate({}),6)
})

test('不执行表达式文本，拒绝不支持的语法、部分求值和空缺输入',()=>{
  for(const text of ['','3','造成12点伤害','a +','E=3=4','p.q+2','12+(2','2(3)','2 + 2 // 3','1e9+1',
    '(() => 1)()', '1;1', 'a[0]+1','4 ** 2','2 % 3','10%%+4','Math.max(1,2)','x + constructor','x + __proto__',
    '变量+变量=内容+2','x ** 1','-'.repeat(500)+'5','('.repeat(50)+'2+3'+')'.repeat(50)])
    assert.equal(formulaPreview(text),null,text)
  const x=formulaPreview('x + x/2')
  assert.deepEqual(x.variables,['x'])
  for(const args of [{},{x:''},{x:null},{x:'6'},{x:true},{x:Infinity},{x:NaN},null,Object.create({x:2})])
    assert.equal(x.calculate(args),null)
  assert.equal(x.calculate({x:8}),12)
})
