import test from 'node:test'
import assert from 'node:assert/strict'
import {scores} from '../src/shell/group-progress.mjs'

test('夜暗 · 返还的奇数和偶数独立记分，变更前置层同时使两组玩法过期',()=>{
 const cases=[{id:'even',name:'偶数',steps:'铸器并损毁',input:'消耗 4',expected:'返还 2'},{id:'odd',name:'奇数',steps:'铸器并损毁',input:'消耗 5',expected:'返还 2'}]
 const rule={id:'r',name:'损毁返还',state:'已实现',text:'返还一半',test:'向下取整',file:'A.cs',method:'Restore',evidenceKey:'a',cases}
 const events=[1,2,3,4,5].map(layer=>({itemId:'x',ruleId:'r',layer,outcome:'通过',evidenceKey:'a',...(layer===5?{caseId:'even'}:{})})).reverse()
 const summary=()=>scores([{id:'x',name:'器具',rules:[rule],sources:[]}],events)
 assert.equal(summary().verified,0)
 events.unshift({...events[0],caseId:'odd'})
 assert.equal(summary().verified,1)
 events.unshift({...events[0],caseId:'even',outcome:'失败'})
 assert.equal(summary().verified,0)
 events.shift()
 events.find(e=>e.layer===4).stale=true
 assert.equal(summary().verified,0)
})
