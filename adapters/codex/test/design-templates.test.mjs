import test from 'node:test'
import assert from 'node:assert/strict'
import {parseDesignText} from '../../../design.js'
import {templates,fromRules,canImport,reviewable} from '../src/shell/design-model.mjs'
import {insertTemplate,ruleTemplates} from '../src/shell/design-templates.mjs'

test('eleven distinct blocks never invent a named entry; insertion preserves selected writing',()=>{
 const layouts=new Set()
 for(const kind of templates){
  const {text,caret}=insertTemplate('原有文字\n保留这一段',4,kind)
  assert.ok(text.startsWith('原有文字\n'))
  assert.ok(text.endsWith('保留这一段'))
  assert.ok(text.slice(0,caret).endsWith('## '+kind+'\n### '))
  assert.equal(parseDesignText(text).candidates.length,0,kind)
  layouts.add(text.slice(caret))
 }
 assert.equal(layouts.size,11)
 assert.equal(ruleTemplates.length,7)
})
test('seven filled templates can pass real rules and preset review in a single document',()=>{
 const fields={最大生命:70,初始金币:99,费用:1,类型:'攻击',稀有度:'普通',描述:'获得 3 点格挡。',效果:'造成 6 点伤害。'}
 const content=ruleTemplates.map((kind,i)=>{
   const {text,caret}=insertTemplate('',0,kind)
   return (text.slice(0,caret)+'Example'+i+text.slice(caret)).replace(/^([^\n：]+)：$/gm,(line,k)=>line+(fields[k]??''))
 }).join('\n')
 const items=fromRules({id:'doc',content},parseDesignText(content).candidates)
 assert.equal(items.length,7)
 assert.deepEqual(reviewable({docs:[{id:'doc',category:'设计',content}]},items),items)
 assert.equal(new Set(items.map(i=>i.kind)).size,7)
 for(const i of items)assert.ok(canImport(i),i.kind+' '+JSON.stringify(i.candidate.fields))
})

test('a template does not turn existing notes into a card or its effect',()=>{
 const blank=insertTemplate('- 备忘：再看',0,'卡牌').text
 assert.equal(parseDesignText(blank).candidates.length,0)
 const {text,caret}=insertTemplate('以后再讨论',0,'卡牌')
 const filled=(text.slice(0,caret)+'Test'+text.slice(caret)).replace('费用：','费用：1').replace('类型：','类型：攻击')
 const rows=parseDesignText(filled).candidates
 assert.equal(rows.length,1)
 assert.doesNotMatch(JSON.stringify(rows[0]),/以后再讨论/)
 assert.ok(filled.endsWith('以后再讨论'))
 assert.doesNotMatch(insertTemplate('## 状态',0,'卡牌').text,/## 备注/)
})

test('formatted rule headings still reference their exact source lines',()=>{
 for(const heading of ['张**三**','Ice**Storm**','张*三*']){
  const doc={id:'a',category:'设计',content:'## 卡牌\n### '+heading+'\n费用：1\n类型：攻击\n效果：造成6点伤害'}
  const items=fromRules(doc,parseDesignText(doc.content).candidates)
  assert.equal(reviewable({docs:[doc],items:[]},items).length,1)
 }
})
