import assert from 'node:assert/strict'
import test from 'node:test'
import {readEvidence} from '../src/shell/entity-evidence.mjs'
test('preserves design, missing files and conflicting code, discards stale requests',async()=>{
  const state={root:'r',designFiles:[{path:'A.cs'}]},design={hp:4}
  const ctx={state,api:async(_,p)=>({path:p.path,text:'hp=7'})}
  const row={files:['A.cs','gone.cs'],design}
  assert.deepEqual(await readEvidence(ctx,row),{design,files:[{path:'A.cs',text:'hp=7'}],missing:['gone.cs']})
  ctx.api=async()=>{state.root='other';return {text:'late'}}
  assert.equal(await readEvidence(ctx,row),null)
})
test('compares code and design, limits channel evidence to explicit calls',async()=>{
 const state={root:'r',designFiles:['Ice.cs','Scripts/Cards/A.cs','Scripts/.old/B.cs','bin/Cards/C.cs'].map(path=>({path}))}
 const ctx={state,api:async(_,p)=>({path:p.path,text:p.path==='Ice.cs'?'const int BaseVal = 5;\npublic override int PassiveVal => BaseVal;':'// OrbCmd.Channel<Ice>(p);\nOrbCmd.Channel<Ice>(p);'})}
 const e=await readEvidence(ctx,{kind:'orb',className:'Ice',files:['Ice.cs'],design:{details:{passive:{value:2}}}})
 assert.deepEqual(e.references.map(f=>f.path),['Scripts/Cards/A.cs'])
 const {orbDetail}=await import('../src/shell/orbs.mjs')
 const d=orbDetail(e)
 assert.match(d.passive.value,/2.*5.*Ice.cs:2/)
 assert.equal(d.channels.length,1)
})
test('dialogue uses exact identity and monster source keeps locations',async()=>{
 const {ancientDetail}=await import('../src/shell/ancients.mjs')
 const d=ancientDetail({className:'OldOne',files:[{path:'localization/zhs/ancients.json',text:'{"MOD-OLD_ONE.dialogue.ALL.first.1":"hi","MOD-OLD_ONE_2.dialogue.ALL.first.1":"no"}'}]})
 assert.equal(d.dialogues.length,1)
 assert.equal(d.dialogues[0].lines,1)
 const {monsterDetail}=await import('../src/shell/monsters.mjs')
 const m=monsterDetail({design:{details:{tiers:[{hp:5}]}},files:[{path:'M.cs',text:'MinInitialHp => 10;\na.FollowUpState = b;'}]})
 assert.match(m.tiers[1].name,/M.cs:1/)
 assert.match(m.moves[0].next,/b/)
})
