import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {makeNavigation} from '../src/shell/navigation.mjs'
import {ProtoHeader} from '../src/shell/prototype.mjs'
import {transformClient} from '../src/transform-client.mjs'
import * as editor from '../src/workspace-actions.mjs'
test('local unsaved inputs are scoped to the project and reported, not saved by navigation',()=>{
 const views=new Map()
 const nav=(root,initial)=>makeNavigation(root,initial,()=>{},()=>{},views)
 const n=nav('A','settings')
 n.view.form='memo'
 n.publishSave('manifest','dirty')
 n.publishSave('release','dirty')
 const back=nav('A','settings')
 assert.equal(back.view.form,'memo')
 assert.equal(back.status,'dirty')
 assert.deepEqual(back.dirtyScopes,['manifest','release'])
 assert.equal(nav('B','settings').view.form,undefined)
 assert.equal(nav('B','settings').status,'idle')
 const header=tab=>render(h(ProtoHeader,{state:{project:{modId:'X'}},t:s=>s,tab,scopedDirty:back.dirtyScopes,scopedSave:back.status}))
 assert.match(header('release'),/发布记录未保存/)
 assert.match(header('settings'),/清单未保存/)
 assert.doesNotMatch(header('settings'),/sync.saved/)
 back.publishSave('manifest','idle')
 back.publishSave('release','saved')
 assert.deepEqual(nav('A','settings').dirtyScopes,[])
})
test('diagnostic positions are numeric and only supported editors get arguments',()=>{
 const f='C:/Samples/One File.cs'
 assert.deepEqual(editor.editorArgs('Code.exe',f,8,3),['--goto',f+':8:3'])
 assert.deepEqual(editor.editorArgs('notepad++.exe',f,8,3),['-n8','-c3',f])
 assert.deepEqual(editor.editorArgs('notepad.exe',f,8,3),[f])
 assert.deepEqual(editor.editorArgs('Code.exe',f,'--foo',1),[f])
})
test('unknown cost differs from zero; editor, knowledge, and wizard retain guarded navigation',async()=>{
 const source=transformClient(await readFile(new URL('../../../client.js',import.meta.url),'utf8'),['sts2-index','sts2-t072','sts2-t073'])
 const code=source.match(/function cardDisplayCost[^]*?\n    }/)[0]
 const cost=Function('return '+code)()
 for(const value of [undefined,null,'','   ','abc'])assert.equal(cost({cost:value}),'?')
 assert.equal(cost({cost:0}),'0')
 assert.equal(cost({costX:true}),'X')
 assert.match(source,/请选择父目录/)
 assert.match(source,/返回目录/)
 assert.match(source,/navigation.focus.topic/)
})

test('issues: two panels cannot replace one another after reading the same revision',async()=>{
 const {workflowFixture}=await import('./fixtures.mjs')
 const {host,project}=await workflowFixture()
 const args={projectRoot:project,kind:'design',name:'issues'}
 const first=(await host.dispatch('project-record-read',args)).body
 assert.match(first.revision,/^[0-9a-f]{64}$/)
 const write=id=>editor.saveDesign({root:project},{...args,expectedRevision:first.revision,value:{version:1,issues:[{id}]}})
 const results=await Promise.allSettled([write('first'),write('second')])
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
 await assert.rejects(write('stale'),/已变更/)
 const final=(await host.dispatch('project-record-read',args)).body
 assert.notEqual(final.revision,first.revision)
 assert.notEqual(final.value.issues[0].id,'stale')
})
