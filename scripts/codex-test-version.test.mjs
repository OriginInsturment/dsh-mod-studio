import test from 'node:test'
import assert from 'node:assert/strict'
import {verifyCodexVersion} from '../shared/checks.mjs'

test('a Codex-only release can have its own test base without advancing DSH',()=>{
  const check=codex=>verifyCodexVersion({codex,sourceRelease:'1.1.6',dsh:'1.1.10',codexBase:'1.1.11'})
  assert.doesNotThrow(()=>check('1.1.11-codex-t1'))
  assert.throws(()=>check('1.1.10-codex-t1'))
  assert.throws(()=>check('1.1.12-codex-t1'))
})

test('Codex test suffix follows the shared release or the pinned legacy core, never an unrelated version',()=>{
  const validate=codex=>verifyCodexVersion({codex,sourceRelease:'1.1.6',dsh:'1.1.9'})
  for(const v of ['1.1.9','1.1.6-codex-t14','1.1.9-codex-t1','1.1.9-codex-t10'])assert.doesNotThrow(()=>validate(v))
  for(const v of ['1.1.9-test','1.1.9-t1','1.1.9-codex-t0','1.1.9-codex-t01','1.1.8-codex-t1','1.1.9-alpha-codex-t2'])
    assert.throws(()=>validate(v))
})
