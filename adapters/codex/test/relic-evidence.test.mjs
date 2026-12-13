import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {normalizeAiItems} from '../src/ai-document.mjs'
import {relicEvidence} from '../src/shell/relic-evidence.mjs'
import {acceptInspection,ExtractionReview,reviewSession} from '../src/shell/extraction-review.mjs'
import {reviewRows,resolveRow} from '../src/shell/review-model.mjs'

const text='风铃\n战斗开始获得6层-余音，回合开始时获得1层余音，回合结束前若余音层数为0则归于平静'
test('relic review separates trigger phases, without mistaking a condition for an effect amount',()=>{
  const evidence=relicEvidence({kind:'relics',excerpt:text})
  assert.deepEqual(evidence.parts,[
    {timing:'战斗开始',effect:'获得6层-余音'},
    {timing:'回合开始时',effect:'获得1层余音'},
    {timing:'回合结束前',effect:'若余音层数为0则归于平静'}
  ])
  assert.equal(evidence.hints.value,'6层、1层')
  assert.equal(evidence.hints.powerName,'状态效果，类名待确认')
  assert.equal(relicEvidence({kind:'cards',excerpt:text}),undefined)
  assert.equal(relicEvidence({kind:'relics',excerpt:'古笛\n如果回合开始时已满，则不触发'}),undefined)
  const single=relicEvidence({kind:'relics',excerpt:'铜镜\r\n效果：每个回合开始后，抽2张牌'})
  assert.deepEqual(single.parts,[{timing:'每个回合开始后',effect:'抽2张牌'}])
  assert.equal(single.hints.powerName,undefined)
})

test('old excerpt-only evidence adds review labels, never default choices or a class name, and vanishes on stale text',()=>{
  const doc={id:'d',title:'灯会',category:'设计',content:text}
  const session=reviewSession({},'example')
  session.w={docs:[doc],items:[]}
  const {items}=normalizeAiItems(doc,{items:[{kind:'relics',name:'风铃',line:1,end:2,fields:[],parts:[]}]})
  const batch={source:'model',seq:1,id:'batch',docIds:['d'],items}
  const rows=reviewRows({workspace:session.w,batch})
  const before=structuredClone(rows)
  acceptInspection(session,{batch,rows,token:'test'})
  const panel=()=>render(h(ExtractionReview,{session,ctx:{state:{root:'example'},drafts:{}}}))
  const html=panel()
  assert.match(html,/遗物触发与效果.*战斗开始.*回合开始时.*回合结束前.*预设只能选择一个触发时机/s)
  for(const label of ['触发时机','效果','效果数值','状态类名']){
    const cells=html.split('<tr').find(s=>s.includes('>'+label+'</th>'))
    assert.match(cells,/需复核/)
    assert.doesNotMatch(cells,/未提及/)
  }
  assert.deepEqual(rows,before)
  const result=resolveRow(rows[0])
  assert.equal(result.action,'pending')
  for(const key of ['timing','effect','value','powerName'])assert.equal(result.values[key],'')
  doc.content='风铃\n说明已修改'
  assert.doesNotMatch(panel(),/遗物触发与效果|6层、1层/)
})
