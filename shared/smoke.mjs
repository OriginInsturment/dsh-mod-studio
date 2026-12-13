import assert from 'node:assert/strict'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import path from 'node:path'

async function project(workspace, name) {
  const root = path.join(workspace, name)
  await mkdir(root)
  await writeFile(path.join(root, 'project.godot'), 'config_version=5\n')
  await writeFile(path.join(root, name + '.csproj'),
    `<Project><PropertyGroup><TargetFramework>net9.0</TargetFramework><RootNamespace>${name}</RootNamespace></PropertyGroup></Project>`)
  await writeFile(path.join(root, name + '.json'), JSON.stringify({ id: name, name, dependencies: [{ id: 'STS2-RitsuLib' }] }))
  return root
}

const hero = className => ({ uid: 'hero', className, title: className, enabled: true })
const card = className => ({ uid: className, className, title: className, pool: 'ColorlessCardPool', cost: 1, enabled: true })
const drafts = (character, cards = []) => ({ version: 2, character, characters: [character], cards })
const missing = file => assert.rejects(readFile(file), { code: 'ENOENT' })

// Run the same project protocol through each packaged host, never a source-level store.
// The caller owns a fresh temporary workspace and its cleanup.
export async function smokeStudio(workspace, dispatch, agent) {
  async function call(action, payload = {}) {
    const { status, body } = await dispatch(action, payload)
    assert.equal(status, 200, action + ': ' + (body?.error?.message || status))
    assert.equal(body.ok, true, action)
    return body
  }
  const scoped = (projectRoot, action, payload) => call(action, { projectRoot, ...payload })
  const inspect = root => scoped(root, 'sync-inspect')
  const apply = async root => {
    const plan = await inspect(root)
    assert.deepEqual(plan.conflicts, [])
    assert.ok(plan.token)
    const { report } = await scoped(root, 'sync-apply', { token: plan.token })
    assert.deepEqual(report.conflicts, [])
  }
  const select = async (root, tab) => {
    const opened = await call('set-project', { root })
    assert.equal(opened.root, root)
    assert.equal(opened.lastTab, tab)
    return opened
  }

  assert.equal((await call('state')).root, null)
  const base = await realpath(workspace)
  const source = path.join(base, 'GameSource')
  await mkdir(source)
  await writeFile(path.join(source, 'project.godot'), 'config_version=5\n')
  await call('source-configure', { path: source })
  const a = await project(base, 'SmokeA')
  const b = await project(base, 'SmokeB')
  await select(a)
  await scoped(a, 'ui-state', { tab: 'cards' })
  await select(b)
  await scoped(b, 'ui-state', { tab: 'design' })
  assert.equal((await dispatch('save-drafts', { projectRoot: a, drafts: {} })).status, 409)
  await select(a, 'cards')

  // Preview is read-only. An obsolete token must not apply a newer draft.
  const original = 'Scripts/Characters/Original.cs'
  const file = path.join(a, original)
  await scoped(a, 'save-drafts', { drafts: drafts(hero('Original')) })
  const preview = await inspect(a)
  assert.ok(preview.token && preview.changes.some(c => c.path === original && c.type === 'create'))
  await missing(file)
  const revised = drafts({ ...hero('Original'), title: 'Updated' })
  await scoped(a, 'save-drafts', { drafts: revised })
  const stale = await dispatch('sync-apply', { projectRoot: a, token: preview.token })
  assert.equal(stale.body.error?.code, 'mod-studio/stale-preview')
  await missing(file)
  await apply(a)
  const before = await readFile(file, 'utf8')
  assert.match(before, /class Original\b/)

  // Renaming and saving must not lose the association with previously generated code.
  await scoped(a, 'save-drafts', { drafts: drafts(hero('Renamed')) })
  await select(b, 'design')
  assert.equal((await select(a, 'cards')).drafts.character.className, 'Renamed')
  const { removed } = await scoped(a, 'delete-character-preset', { uid: 'hero', className: 'Renamed', confirm: true })
  assert.ok(removed.files.includes(original))
  await apply(a)
  const saved = (await call('state')).drafts
  assert.equal(saved.character, null)
  assert.deepEqual(saved.characters, [])
  assert.equal(await readFile(file, 'utf8'), before)

  // Deleting a character is not approval to publish other pending card changes.
  await select(b, 'design')
  const owner = hero('Second')
  await scoped(b, 'save-drafts', { drafts: drafts(owner, [card('Existing')]) })
  await apply(b)
  const second = path.join(b, 'Scripts/Characters/Second.cs')
  const existing = path.join(b, 'Scripts/Cards/Existing.cs')
  const oldCard = await readFile(existing)
  assert.match(await readFile(second, 'utf8'), /class Second\b/)
  const pending = drafts(owner, [{ ...card('Existing'), cost: 3 }, card('Pending')])
  await scoped(b, 'delete-character', { className: owner.className, drafts: pending, confirm: true })
  await missing(second)
  await missing(path.join(b, 'Scripts/Cards/Pending.cs'))
  assert.deepEqual(await readFile(existing), oldCard)
  const remaining = (await inspect(b)).changes
  assert.ok(remaining.some(c => c.path === 'Scripts/Cards/Pending.cs' && c.type === 'create'))
  assert.ok(remaining.some(c => c.path === 'Scripts/Cards/Existing.cs' && c.type === 'update'))
  await select(a, 'cards')
  const review = await project(base, 'Review')
  await select(review)
  const record = { kind:'design', name:'workspace' }
  const content = '## 卡牌\n### 晨光一击\n类名：Dawn\n类型：攻击\n费用：1\n效果：造成 6 点伤害。\n### 星火\n类名：Spark\n类型：攻击\n效果：造成 3 点伤害。'
  const value = { version:1, items:[], docs:[{ id:'demo', title:'草稿', category:'设计', content }] }
  const request = (action, payload) => scoped(review, action, payload)
  await request('project-design-save', { ...record, value })
  const view = await request('review-inspect', { docIds:['demo'] })
  assert.equal(view.rows.length, 2)
  assert.deepEqual((await call('state')).drafts.cards, [])
  const choice = { token:view.token, decisions:view.rows.map(({id})=>({id})), confirm:true }
  const result = await request('review-apply', choice)
  assert.deepEqual(result.drafts.cards.map(c=>c.className), ['Dawn'])
  assert.equal(result.pending.length, 1)
  assert.equal(result.pending[0].values.cost, '')
  assert.equal((await dispatch('review-apply', { projectRoot:review, ...choice })).status, 409)
  assert.ok(!(await inspect(review)).changes.some(c=>c.path.includes('Spark')))
  await select(a, 'cards')
  assert.deepEqual((await scoped(a, 'review-state')).pending, [])
  await select(review)
  const [entry] = (await request('review-state')).pending
  const completed = await request('review-complete', { pendingId:entry.id, revision:entry.revision, patch:{cost:'0'}, confirm:true })
  assert.deepEqual(completed.drafts.cards.map(c=>c.cost), [1,0])
  assert.equal(completed.drafts.cards[1].uid, entry.id)
  assert.equal(completed.pending.length, 0)
  const { requestId, designDigest } = await request('review-request', { docIds:['demo'] })
  const batch = { id:'ai-review', requestId, designDigest, items:[
    { id:'ai-spark', kind:'cards', docId:'demo', name:'星火', status:'待确认',
      line:7, excerpt:content.slice(content.indexOf('### 星火')), generated:true },
    { id:'ai-rule', kind:'mechanism', docId:'demo', name:'晨光一击', status:'人工实现',
      line:2, excerpt:'### 晨光一击' },
  ] }
  const response = { action:'ai-result', projectRoot:review, batch }
  const ai = await agent(response)
  assert.ok(ai.token)
  assert.ok(!(await request('review-state')).batches.some(b=>b.id===batch.id))
  await agent({ ...response, token:ai.token, write:true })
  const check = await request('review-inspect', { batchId:batch.id })
  assert.equal(check.rows[0].status, 'blocked')
  assert.equal(check.rows[1].status, 'design')
  const imported = await request('review-apply', { token:check.token, decisions:[{ id:'ai-rule' }], confirm:true })
  assert.ok(imported.workspace.items.some(item=>item.kind==='mechanism'))
  assert.deepEqual(imported.drafts, completed.drafts)
  // AI can propose a partial card, but a plausible preset default is
  // not evidence that the document specified a cost.
  const excerpt = '### 余晖\n类名：Afterglow\n类型：攻击\n效果：造成 5 点伤害。'
  await request('project-design-save',{...record,revision:imported.revision,value:{...imported.workspace,
    docs:[...value.docs,{id:'extra',title:'新卡',category:'设计',content:'## 卡牌\n'+excerpt}]}})
  const extra = await request('review-request',{docIds:['extra']})
  const partial = {action:'ai-result',projectRoot:review,batch:{
    id:'ai-partial',requestId:extra.requestId,designDigest:extra.designDigest,
    items:[{id:'new-card',kind:'cards',name:'余晖',docId:'extra',line:2,excerpt,status:'缺数值',
      candidate:{kind:'cards',name:'余晖',ready:false,preset:{className:'Afterglow',cost:1},
        fields:{className:'Afterglow',type:'攻击',effect:'造成 5 点伤害。'}}}]
  }}
  await agent({...partial,write:true,token:(await agent(partial)).token})
  const previewAI = await request('review-inspect',{batchId:'ai-partial'})
  const partialResult = await request('review-apply',{token:previewAI.token,confirm:true,decisions:[{id:'new-card'}]})
  assert.equal(partialResult.pending[0].values.cost,'')
  assert.equal(partialResult.pending[0].values.damage,5)
  assert.deepEqual(partialResult.drafts, completed.drafts)
  await missing(path.join(review, 'Scripts/Cards/Dawn.cs'))
  await missing(path.join(review, 'Scripts/Cards/Spark.cs'))
  await select(a, 'cards')
  // Exercise the confirmation boundary through both packaged transports.
  const manual={modId:'SmokeA',file:'Scripts/Cards/Manual.cs',className:'Manual'}
  const manualPath=path.join(a,manual.file)
  await mkdir(path.dirname(manualPath),{recursive:true})
  const initial='public class Manual : CardModel { protected override IEnumerable<DynamicVar> CanonicalVars => [new CardsVar(1)]; protected override void OnUpgrade() {} }'
  await writeFile(manualPath,initial)
  const locale=path.join(a,'SmokeA/localization/zhs/cards.json')
  await mkdir(path.dirname(locale),{recursive:true})
  const entries=await readFile(locale,'utf8').then(JSON.parse,e=>{if(e.code!=='ENOENT')throw e;return {}})
  const text=JSON.stringify({...entries,'MANUAL.description':'抽{Cards:diff()}张。'},null,2)
  await writeFile(locale,text)
  await scoped(a,'scan')
  const values=await scoped(a,'card-values-read',manual)
  assert.equal(values.localeKey,'MANUAL.description')
  const change={...manual,revision:values.revision,changes:[{id:values.rows[0].id,before:2,after:4}],description:'抽取{Cards:diff()}张牌。'}
  const rich=await scoped(a,'card-values-render',change)
  assert.match(rich.descriptionRich,/抽取.*2/)
  assert.match(rich.descriptionUpgradedRich,/抽取.*4/)
  const edit=await scoped(a,'card-values-preview',change)
  assert.equal(edit.additions.length,1)
  assert.equal(await readFile(manualPath,'utf8'),initial)
  assert.equal(await readFile(locale,'utf8'),text)
  const {backup,backups,undoToken}=await scoped(a,'card-values-apply',{...change,token:edit.token,confirm:true})
  assert.equal(await readFile(backup,'utf8'),initial)
  assert.equal(await readFile(backups[1],'utf8'),text)
  const updated=await scoped(a,'scan')
  const edited=updated.project.cards.find(c=>c.className==='Manual')
  assert.equal(edited.cards+edited.varUpgrades.Cards,4)
  assert.equal(edited.descriptionUpgradedRich,rich.descriptionUpgradedRich)
  await scoped(a,'card-values-undo',{...manual,undoToken,confirm:true})
  assert.equal(await readFile(manualPath,'utf8'),initial)
  assert.equal(await readFile(locale,'utf8'),text)
  return { restore: true, preview: true, renamedPreset: true, isolatedDelete: true, review:true, aiReview:true, cardValues:true, cardDescription:true, cardUndo:true }
}
