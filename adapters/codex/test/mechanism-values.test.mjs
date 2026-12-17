import test from 'node:test'
import assert from 'node:assert/strict'
import {fieldProblem,valueProblem,displayValue,resolvedValue,updateValue} from '../src/shell/mechanism-values.mjs'

test('defaults leave zero, false and explicit blank intact until the user restores inheritance',()=>{
 const x={values:{}},f={id:'field',kind:'数字',defaultValue:3}
 assert.equal(resolvedValue(f,x),3)
 x.values=updateValue(x,f,0)
 f.defaultValue=6
 assert.equal(resolvedValue(f,x),0)
 x.values=updateValue(x,f,'')
 assert.equal(resolvedValue(f,x),'')
 x.values=updateValue(x,f,null,true)
 assert.equal(resolvedValue(f,x),6)
 f.kind='是非'
 x.values=updateValue(x,f,false)
 assert.equal(displayValue(f,resolvedValue(f,x),[]),'否')
 assert.equal(valueProblem(f,false),'')
})
test('field constraints cover bounds, enum, reference and multiline',()=>{
 const f={kind:'数字',min:'0',max:'10',integer:true,defaultValue:'0'}
 assert.equal(fieldProblem(f),'')
 for(const value of ['01','1.5','-1','11','Infinity','-0'])assert.ok(valueProblem(f,value))
 assert.ok(fieldProblem({...f,min:'11'}))
 assert.ok(fieldProblem({kind:'枚举',options:'A，B,A'}))
 assert.equal(fieldProblem({kind:'枚举',options:'A，B',defaultValue:'B'}),'')
 assert.ok(valueProblem({kind:'对象引用'},'absent',[]))
 assert.equal(displayValue({kind:'对象引用'},'a',[{id:'a',name:'长剑'}]),'长剑')
 assert.equal(valueProblem({kind:'多行文本'},'甲\n乙'),'')
 assert.ok(valueProblem({kind:'文本'},'甲\n乙'))
 const formula='throw new Error()'
 assert.equal(displayValue({kind:'公式'},formula,[]),formula)
})
