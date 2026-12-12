import test from 'node:test'
import assert from 'node:assert/strict'
import {operationRows,buildRows,visibleRows} from '../src/shell/studio-console.mjs'

test('console scopes operations before formatting and detects unsuccessful build envelopes',()=>{
  const ctx={consoleActionLabel:(_,v)=>v,consoleSummary:(_,e)=>e.id,consoleDetail:()=>''}
  const entry={action:'compile-project',level:'success',projectRoot:'P'}
  const rows=operationRows([
    {...entry,id:'other',projectRoot:'Q'},null,{action:'legacy'},
    {...entry,id:'failed',data:{passed:false}}, {...entry,id:'warn',data:{passed:true,warningCount:2}},
    {...entry,id:'ok',data:{passed:true}},
  ],'P',ctx)
  assert.deepEqual(rows.map(r=>[r.text,r.level]),[['ok','success'],['warn','warning'],['failed','error']])
})

test('structured and raw diagnostics are separately searchable with source positions and severity',()=>{
  const record={projectRoot:'P',compileId:'1',passed:false,
    errors:[{file:'Test.cs',line:42,column:9,code:'CS0103',message:'缺少标识符'}],
    warnings:[{code:'NU0001',message:'包版本'}],tail:['\x1b[31mTest.cs(42,9): error CS0103: 缺少标识符\x1b[0m','0 个警告']}
  const rows=buildRows({root:'P',record,attempt:'1'})
  assert.equal(visibleRows(rows,'all','error','cs0103')[0].origin,'Test.cs(42,9)')
  assert.equal(visibleRows(rows,'all','all','缺少标识符').length,1)
  assert.equal(visibleRows(rows,'build','warning','包版本').length,1)
  assert.equal(visibleRows(rows,'raw','warning','').length,0)
  assert.equal(visibleRows(rows,'raw','error','')[0].text,record.tail[0].slice(5,-4))
  for(const overrides of [{root:'Q'},{attempt:'2'},{compiling:true}]){
    const stale=buildRows({root:'P',record,...overrides})
    assert.equal(stale.length,1)
    assert.equal(stale[0].level,'info')
    assert.doesNotMatch(JSON.stringify(stale),/CS0103/)
  }
})

test('cancelled builds and read failures have distinct messages',()=>{
  const record={projectRoot:'P',error:{code:'mod-studio/compile-cancelled'}}
  assert.equal(buildRows({root:'P',record})[0].level,'warning')
  assert.match(buildRows({root:'P',error:'拒绝读取'})[0].text,/拒绝读取/)
})
