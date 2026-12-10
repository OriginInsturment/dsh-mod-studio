import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {ContentDetail} from '../src/shell/content-detail.mjs'

function detail(file,className,tab='relics'){
  const ctx={tab,drafts:{},state:{project:{}},contentTools:{TYPE_LABEL:{},RARITY_LABEL:{},GameCard:()=>null}}
  const item={className,title:'示例',file}
  const row=file?{item,code:item,file,conflict:true}:{item,draft:{...item,uid:'draft'}}
  return renderToStaticMarkup(h(ContentDetail,{ctx,row,keywordIndex:new Map()}))
}
const visible=html=>html.replace(/<[^>]+>/g,' ')

test('detail shows the file once, before its directory, keeping the accessible path and actions',()=>{
  const file='Scripts/Core/Relics/LongExampleRelic.cs'
  const html=detail(file,'LongExampleRelic')
  const text=visible(html)
  assert.equal(text.match(/LongExampleRelic/g)?.length,1)
  assert.match(text,/LongExampleRelic\.cs\s+Scripts\/Core\/Relics/)
  assert.ok(html.includes('title="'+file+'"'))
  assert.ok(html.includes('aria-label="'+file+'"'))
  assert.match(text,/代码 · 冲突.*查看冲突.*打开文件/)
})

test('Windows file paths retain their separators and distinct class names',()=>{
  const file='Scripts\\Cards\\Shared.cs'
  const html=detail(file,'ExampleCard','cards')
  assert.match(visible(html),/Shared\.cs\s+Scripts\\Cards/)
  assert.equal(visible(html).match(/ExampleCard/g)?.length,1)
  assert.ok(html.includes('aria-label="'+file+'"'))
})

test('bare filenames need no directory and draft-only entries keep their class once',()=>{
  assert.equal(visible(detail('Example.cs','Example')).match(/Example/g)?.length,1)
  const draft=visible(detail(null,'DraftRelic'))
  assert.equal(draft.match(/DraftRelic/g)?.length,1)
  assert.match(draft,/预设/)
  assert.doesNotMatch(draft,/打开文件/)
})
