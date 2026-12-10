import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, realpath } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createHost } from '../src/host.mjs'

export async function workflowFixture(library = 'ritsu', externalProject = false) {
  const home = await mkdtemp(path.join(os.tmpdir(), 'studio-workflow-'))
  const workspace = path.join(home, 'workspace')
  const project = path.join(externalProject ? home : workspace, 'ExampleMod')
  await mkdir(workspace, { recursive: true })
  const source = path.join(home, 'GameSource')
  await mkdir(path.join(project, 'Scripts'), { recursive: true })
  await mkdir(source)
  await writeFile(path.join(source, 'project.godot'), 'config_version=5\n')
  await writeFile(path.join(project, 'project.godot'), 'config_version=5\n')
  await writeFile(path.join(project, 'ExampleMod.csproj'), '<Project Sdk="Godot.NET.Sdk/4.5.1"><PropertyGroup><TargetFramework>net9.0</TargetFramework><RootNamespace>ExampleMod.Scripts</RootNamespace></PropertyGroup><ItemGroup><PackageReference Include="' + (library === 'base' ? 'Alchyr.Sts2.BaseLib' : 'STS2.RitsuLib') + '" Version="1.0.0" /></ItemGroup></Project>')
  await writeFile(path.join(project, 'ExampleMod.json'), JSON.stringify({ id: 'ExampleMod', name: 'Example', dependencies: [{ id: library === 'base' ? 'BaseLib' : 'STS2-RitsuLib' }] }))
  const config = { workspace, data: path.join(workspace, 'data') }
  const load = () => import(new URL('../../../index.js?workflow=' + crypto.randomUUID(), import.meta.url))
  const host = await createHost(config, load)
  assert.equal((await host.dispatch('source-configure', { path: source })).body.ok, true)
  await host.agent({ action: 'open', project })
  return { home, workspace, project: await realpath(project), source, config, load, host }
}
