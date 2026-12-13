import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {scanSources} from './card-scan-fixture.mjs'
import {sourceBinding} from '../src/entry-identity.mjs'
import {inspectFields} from '../src/entry-fields.mjs'

const file='Scripts/Common/Leaf.cs',base='Scripts/DeckBase.cs'
const parent='namespace Demo.Cards;\npublic abstract class DeckBase : CustomCardModel { protected DeckBase(int cost, CardType type, CardRarity rank, TargetType target) : base(cost, type, rank, target) {} }'
const child='namespace Demo.Cards;\npublic class Leaf : DeckBase {public Leaf():base(1, CardType.Skill, CardRarity.Rare, TargetType.Self){} }'
async function fixture(other={}){
  const root=await mkdtemp(path.join(tmpdir(),'card-binding-'))
  const scripts={[file]:child,[base]:parent,...other}
  for(const [file,body] of Object.entries(scripts)){
    await mkdir(path.dirname(path.join(root,file)),{recursive:true})
    await writeFile(path.join(root,file),body)
  }
  const scan=await scanSources(scripts)
  const project={modId:'Demo',namespace:'Demo',library:'base',localizationFiles:[]}
  const ref={file,kind:'cards',className:'Leaf',namespace:'Demo.Cards',baseFiles:['Scripts/Unrelated.cs']}
  const reads={fileList:async()=>({files:Object.keys(scripts).map(path=>({path}))})}
  return sourceBinding({scan,root,project},ref,reads,async target=>target)
}
test('only the host-selected ancestor reaches Roslyn; it is evidence and not an editable target',async()=>{
  const {actual,files}=await fixture({'Scripts/Unrelated.cs':'namespace Demo.Cards;\npublic class Unrelated {}'})
  assert.deepEqual(actual.baseFiles,[base])
  assert.deepEqual(Object.keys(files).sort(),[file,base])
  const {fields}=await inspectFields({ref:actual,files,modId:'Demo'})
  assert.equal(fields.find(f=>f.key==='Cost')?.value,1)
  assert.ok(fields.every(f=>f.file===file))
})
test('a source-defined shadow of the terminal framework class cannot enable code writes',async()=>{
  const {actual,files}=await fixture({'Scripts/Other.cs':'namespace Demo.Cards;\npublic class CustomCardModel {}'})
  assert.equal(actual.unverifiedParent,true)
  const {fields}=await inspectFields({ref:actual,files,modId:'Demo'})
  assert.equal(fields.some(f=>f.file===file&&!f.readOnly),false)
})
