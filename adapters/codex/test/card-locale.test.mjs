import test from 'node:test'
import assert from 'node:assert/strict'
import {cardLocale} from '../src/card-locale.mjs'

const file='Demo/localization/zhs/cards.json'
const prefixes=['PACK-ICE_FALL','DEMO-ICE_FALL','DEMO_CARD_ICE_FALL','DEMO_ICE_FALL','ICE_FALL']
const key='ICE_FALL.description'
const simple='{"ICE_FALL.description":"旧"}'
const limit=4*1024*1024

function locate(source=simple,{description='旧',localizedDescription,others=[],ownership={},modId='Demo',reads,localizationPrefixes}={}){
  const card={className:'IceFall',localizationKey:'PACK-ICE_FALL',description,localizedDescription}
  const project={modId,namespace:'Pack.Items',cards:[card,...others]}
  return cardLocale({project,card,prefixes,localizationPrefixes,ownership:{files:{},localization:{},...ownership},
    reads:reads??{async bytes(name,max){
      assert.equal(name,file)
      assert.equal(max,limit)
      return Buffer.from(source)
    }}})
}

test('only the top-level decoded key’s string changes; preserve BOM, CRLF, escapes and nested lookalikes',async()=>{
  const before='\uFEFF{\r\n\t"PACK-ICE_FALL.title":"雪❄️",\r\n'+
    String.raw`  "meta":[{"ICE_FALL.description":"旧"},"\"ICE_FALL.description\": \"旧\""],`+'\r\n'+
    String.raw`  "ICE_\u0046ALL.description"  : `+'\t'
  const old=String.raw`"旧\"词\"\n[gold]{Damage:diff()}[\/gold]\\"`
  const after=' ,\r\n  "extra":{"ICE_FALL.description":false},"copy":'+old+'\r\n}\r\n'
  const original=before+old+after
  const description='旧"词"\n[gold]{Damage:diff()}[/gold]\\'
  const result=await locate(original,{description})
  assert.equal(result.file,file)
  assert.equal(result.key,key)
  assert.equal(result.description,description)
  const replacement='新"词"\r\n\\[blue]{Block:diff()}[/blue]💧'
  const expected=String.raw`"新\"词\"\r\n\\[blue]{Block:diff()}[/blue]💧"`
  assert.deepEqual(result.replace(replacement),Buffer.from(before+expected+after))
  assert.deepEqual(result.replace(description),Buffer.from(original))
  assert.deepEqual(result.original,Buffer.from(original))
  assert.throws(()=>result.replace(null),/字符串/)
})

test('accept each unique engine spelling, never infer from title, text, casing or a nested property',async()=>{
  for(const prefix of prefixes){
    const name=prefix+'.description'
    assert.equal((await locate(`{"${name}":"旧"}`)).key,name)
  }
  for(const data of [{},{'ICE_FALL.title':'旧'},{'ice_fall.description':'旧'},
    {'OTHER.description':'旧'},{ICE_FALL:{description:'旧'}},{meta:{[key]:'旧'}}]){
    await assert.rejects(locate(JSON.stringify(data)),/找不到|未找到|没有/)
  }
})

test('reject changed source and multiple prefix hits even if the texts match or one value is empty',async()=>{
  await assert.rejects(locate(simple,{description:'已变'}),/扫描|变化/)
  await assert.rejects(locate(simple,{description:'已变',localizedDescription:'旧'}),/扫描|变化/)
  for(const other of ['旧','',null]){
    await assert.rejects(locate(JSON.stringify({[key]:'旧','PACK-ICE_FALL.description':other})),/多个|不唯一|歧义/)
  }
})

test('do not attach a card from another scan to this project',async()=>{
  const card={className:'IceFall',description:'旧'}
  const reads={bytes:async()=>Buffer.from(simple)}
  await assert.rejects(cardLocale({project:{modId:'Demo',cards:[]},card,reads,prefixes,
    ownership:{files:{},localization:{}}}),/扫描/)
})

test('an empty source edits the actual empty string, not the generated card text or a stale scan',async()=>{
  const empty='{"ICE_FALL.description":""}'
  const result=await locate(empty,{description:'造成{Damage:diff()}点伤害。',localizedDescription:''})
  assert.equal(result.description,'')
  assert.deepEqual(result.replace('旧'),Buffer.from(simple))
  await assert.rejects(locate(empty,{localizedDescription:'旧'}),/扫描|变化/)
  await assert.rejects(locate(simple,{localizedDescription:''}),/扫描|变化/)
  await assert.rejects(locate(empty),/扫描|变化/)
})

test('reject a key shared by multiple scanned cards, including overlapping alias forms',async()=>{
  await assert.rejects(locate(simple,{others:[{className:'Ice_Fall',localizationKey:'PACK-ICE_FALL'}]}),/多张|不唯一|歧义/)
  const localizationPrefixes=(category,name)=>name==='DemoCardIceFall'?['PACK-DEMO_CARD_ICE_FALL','DEMO_CARD_ICE_FALL']:prefixes
  for(const className of ['IceFall','Ice_Fall','DemoCardIceFall']){
    const others=[{className}]
    await assert.rejects(locate('{"DEMO_CARD_ICE_FALL.description":"旧"}',{others,localizationPrefixes}),/多张|不唯一|歧义/)
  }
  assert.equal((await locate(simple,{others:[{className:'DemoCardIceFall'}],localizationPrefixes})).key,key)
})

test('reject duplicate decoded names, including unrelated keys and duplicates inside one nested object',async()=>{
  for(const data of [String.raw`"ICE_FALL.descrip\u0074ion":"旧"`, '"title":1,"title":2',
    String.raw`"extra":[{"a":0,"\u0061":1}]`]){
    await assert.rejects(locate(`{${data},"ICE_FALL.description":"旧"}`),/重复/)
  }
})

test('reject malformed input, invalid UTF-8 even outside the target, and non-string values',async()=>{
  const corrupt=Buffer.concat([Buffer.from('{"other":"'),Buffer.from([0xff]),Buffer.from('","ICE_FALL.description":"旧"}')])
  await assert.rejects(locate(corrupt),/UTF-?8/)
  for(const source of ['[]','null','"abc"',simple+'x',simple.replace('}',',}')])await assert.rejects(locate(source),/JSON|键值/)
  for(const value of [null,{},[],0,false])await assert.rejects(locate(JSON.stringify({[key]:value})),/字符串/)
})

test('honor whole-file, recovery and per-key ownership, including legacy records and Windows paths',async()=>{
  const path='DEMO\\Localization\\zhs\\cards.JSON'
  for(const ownership of [{files:{[path]:'hash'}},{recoveryConflicts:{[path]:{before:null,after:'hash'}}},
    ...[[key],{[key]:null},{[key]:{hash:'a'}}].map(entry=>({localization:{[path]:entry}}))]){
    await assert.rejects(locate(simple,{ownership}),/创作台|恢复冲突/)
  }
  const ownership={localization:{[file]:['ICE_FALL.title'],'Demo/localization/en/cards.json':[key]}}
  assert.equal((await locate(simple,{ownership})).key,key)
})

test('limit both source and replacement by encoded bytes, accepting exactly 4 MiB',async()=>{
  const full=simple.padEnd(limit-2)
  const result=await locate(full)
  assert.equal(result.replace('新').length,limit)
  assert.throws(()=>result.replace('💧'),/过大|超出|超过/)
  await assert.rejects(locate(full+' '),/过大|超出|超过/)
})

test('reject unsafe mod paths and surface a Chinese read-only reason when protected reads fail',async()=>{
  for(const modId of ['','../Demo','C:tmp','Other\\Demo','Folder/Demo']){
    await assert.rejects(locate(simple,{modId,reads:{bytes:async()=>Buffer.from(simple)}}),/路径|工程/)
  }
  const reads={async bytes(){throw Object.assign(Error('not found'),{code:'ENOENT'})}}
  await assert.rejects(locate(simple,{reads}),/读取|不存在|找不到/)
})
