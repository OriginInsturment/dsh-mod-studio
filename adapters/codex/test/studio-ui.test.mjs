import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp, mkdir, writeFile, readFile, rm} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {changedItems} from '../src/project-reads.mjs'
import {createLocalData} from '../src/local-data.mjs'
import {projectStamp} from '../src/host.mjs'

test('generated code changes map to one content item each', () => {
  const items = changedItems([
    {path: 'Scripts/Cards/NewCard.cs', type: 'create'},
    {path: 'Scripts/Cards/NewCard.cs', type: 'update'},
    {path: 'Scripts/Relics/OldRelic.cs', type: 'remove'},
    {path: 'Scripts/ModStudio/Generated/Powers/Storm.cs', type: 'update'},
    {path: 'Scripts/Characters/Hero.cs', type: 'create'},
    {path: 'Scripts/Potions/Elixir.cs', type: 'update'},
    {path: 'Scripts/Events/Festival.cs', type: 'update'},
    {path: 'Scripts/Enchantments/Sharp.cs', type: 'update'},
    {path: 'Scripts/Keywords/storm.cs', type: 'update'},
    {path: 'ExampleMod/localization/zhs/cards.json', type: 'update'},
    {path: 'Scripts/Pools/SharedCardPool.cs', type: 'update'},
    {path: 'README.md', type: 'update'},
  ])
  assert.deepEqual(items, [
    {kind: 'cards', className: 'NewCard', type: 'create'},
    {kind: 'relics', className: 'OldRelic', type: 'remove'},
    {kind: 'powers', className: 'Storm', type: 'update'},
    {kind: 'character', className: 'Hero', type: 'create'},
    {kind: 'potions', className: 'Elixir', type: 'update'},
    {kind: 'events', className: 'Festival', type: 'update'},
    {kind: 'enchantments', className: 'Sharp', type: 'update'},
    {kind: 'tips', className: 'storm', type: 'update'},
  ])
})

test('remembered page is stored per project', async () => {
  const data = await mkdtemp(path.join(os.tmpdir(), 'studio-ui-'))
  try {
    const store = createLocalData(data, async file => file)
    assert.equal(await store.ui.get('C:\\Mods\\One'), null)
    await store.ui.save('C:\\Mods\\One', {tab: 'cards', at: '2026-12-10T00:00:00.000Z'})
    await store.ui.save('C:\\Mods\\Two', {tab: 'relics', at: '2026-12-10T00:00:00.000Z'})
    assert.equal((await store.ui.get('C:\\Mods\\One')).tab, 'cards')
    assert.equal((await store.ui.get('C:\\Mods\\Two')).tab, 'relics')
  } finally {
    await rm(data, {recursive: true, force: true})
  }
})

test('inspection stamp changes when a project file is written', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'studio-stamp-'))
  try {
    await mkdir(path.join(root, 'Scripts', 'Cards'), {recursive: true})
    await writeFile(path.join(root, 'Scripts', 'Cards', 'A.cs'), 'class A {}')
    const first = await projectStamp(root, 'ExampleMod')
    assert.equal(await projectStamp(root, 'ExampleMod'), first)
    await writeFile(path.join(root, 'Scripts', 'Cards', 'A.cs'), 'class A { int value; }')
    assert.notEqual(await projectStamp(root, 'ExampleMod'), first)
    await mkdir(path.join(root, 'Scripts', 'ModStudio', 'Generated', 'Cards'), {recursive: true})
    await writeFile(path.join(root, 'Scripts', 'ModStudio', 'Generated', 'Cards', 'Legacy.cs'), 'class Legacy {}')
    const withLegacy = await projectStamp(root, 'ExampleMod')
    await writeFile(path.join(root, 'Scripts', 'ModStudio', 'Generated', 'Cards', 'Legacy.cs'), 'class Legacy { int value; }')
    assert.notEqual(await projectStamp(root, 'ExampleMod'), withLegacy)
  } finally {
    await rm(root, {recursive: true, force: true})
  }
})

test('dot style carries its colours outside the library page', async () => {
  const css = await readFile(new URL('../src/shell/proto-content.css', import.meta.url), 'utf8')
  assert.match(css, /\.ct-dirty-dot\{[^}]*background:#ffca28/)
  assert.match(css, /\.cs-character[^{]*\.ct-dirty-dot\{[^}]*position:static/)
})