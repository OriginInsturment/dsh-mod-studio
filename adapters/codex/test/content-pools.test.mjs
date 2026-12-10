import test from 'node:test'
import assert from 'node:assert/strict'
import {moveMembers} from '../src/shell/content-pools.mjs'
for(const kind of ['cards','relics','potions'])test(kind+' 移出只影响选中的预设',()=>{
  const a={uid:'1',pool:'A'},b={uid:'2',pool:'B'},code={file:'a.cs'}
  assert.deepEqual(moveMembers([a,b,code],[a.uid],''),[{...a,pool:''},b,code])
  assert.equal(moveMembers([a,b],[a.uid],'C')[1],b)
})

import {protectedMembers} from '../src/shell/content-pools.mjs'
test('单项与批量操作保护本类带缓冲的成员',()=>{
  const edits={loaded:true,list:()=>[{kind:'cards',value:{uid:'a'}},{kind:'powers',value:{uid:'b'}}]}
  assert.deepEqual([...protectedMembers({tab:'cards',edits})],['a'])
})
