// Test-only host. Replays a structured response against real review storage
// and AppBridge; no credentials or model call are needed by this suite.
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js'
import {existsSync} from 'node:fs'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {readConfig} from '../../src/config.mjs'
import {createHost} from '../../src/host.mjs'
import {createServer} from '../../src/server.mjs'
import {recognitionModels} from '../../src/shell/recognition-options.mjs'
const config=await readConfig()
const aiRunner=async({prompt,signal})=>{
  if(prompt.includes('不应发送'))throw Error('unexpected selection')
  await delay(700,null,{signal})
  const data=JSON.parse(prompt.split('\n').at(-1))
  if(data.title==='暮色'){
    // Keep the second request in flight until the UI suite has inspected the first.
    const gate=path.join(config.data,'dusk.ready')
    for(let i=0;!existsSync(gate);i++){
      if(i>=300)throw Error('Dusk fixture was not released')
      await delay(100,null,{signal})
    }
  }
  if(data.materials){
    const [src,design]=data.materials
    if(src.role!=='source'||!src.text.includes('class Scout')||design&&design.role!=='design'||data.materials.length>2)
      throw Error('Unexpected materials')
    const origin={id:src.id,line:src.line,quote:'class Scout'}
    return {effects:[{text:'费用 1，基础伤害 6，升级后伤害 9。',evidence:[origin]}],
      comparison:design?[{name:'基础伤害',design:design.text,actual:'初始值 6',status:'一致',evidence:[origin,{id:design.id,line:design.line,quote:design.text}]}]:[],
      related:[]}
  }
  if(data.documents)return {documents:data.documents.map(doc=>({number:doc.number,...answer(doc)}))}
  return answer(data)
}
function answer({title,lines}){
  if(title==='虚构空答样稿')return {items:[]}
  if(title==='晴岚')return {items:[
    {kind:'character',name:'云游者',line:1,end:3,parts:[],fields:[{key:'maxHp',value:'72',line:2},{key:'startingGold',value:'99',line:2}]},
    {kind:'mechanism',name:'风息',line:5,end:6,parts:[],fields:[]},
    {kind:'cards',name:'穿林',line:9,end:10,parts:[],fields:[{key:'cost',value:'1',line:9},{key:'damage',value:'7',line:10}]},
    {kind:'cards',name:'听雨',line:12,end:13,parts:[],fields:[{key:'cost',value:'1',line:12},{key:'block',value:'6',line:13}]},
    // These two claims have no literal support. Let the real evidence checks reject them.
    {kind:'cards',name:'借风',line:15,end:16,parts:[],fields:[{key:'rarity',value:'金',line:15}]},
    {kind:'cards',name:'雾隐',line:18,end:19,parts:[],fields:[{key:'keywords',value:'消耗',line:18}]},
    {kind:'cards',name:'踏云',line:21,end:22,parts:[],fields:[{key:'cost',value:'2',line:21},{key:'damage',value:'14',line:22}]},
    {kind:'relics',name:'引风铃',line:24,end:25,parts:[],fields:[{key:'timing',value:'回合开始',line:25}]}
  ]}
  if(title==='暮色')return {items:[
    {kind:'cards',name:'归舟',line:2,end:3,parts:[],fields:[{key:'cost',value:'1',line:2},{key:'block',value:'8',line:3}]},
    {kind:'cards',name:'点灯',line:5,end:6,parts:[],fields:[{key:'cost',value:'0',line:5},{key:'draw',value:'1',line:6}]}
  ]}
  if(title==='晨光机制'){
    const items=lines.filter(([,line])=>line.startsWith('段落')||line==='定位词。').map(([line,name])=>
      ({kind:'mechanism',name,line,end:line,parts:[],fields:[]}))
    return {items}
  }
  if(title==='测试角色')return {items:[
    {kind:'character',name:'旅人',line:1,end:3,parts:[],fields:[]},
    {kind:'mechanism',name:'装备机制',line:4,end:5,parts:[],fields:[]}
  ]}
  if(title==='测试卡组')return {items:[
    {kind:'cards',name:'星火',line:2,end:3,fields:[{key:'cost',value:'0',line:3},{key:'rarity',value:'白',line:1}],parts:[]},
    {kind:'cards',name:'望月',line:5,end:6,fields:[{key:'cost',value:'X',line:6},{key:'rarity',value:'蓝',line:4}],parts:[]}
  ]}
  if(title==='测试事件')return {items:[
    {kind:'events',name:'星河事件链',line:1,end:5,fields:[],parts:['相遇','邀请','闲聊','誓约'].map((name,i)=>({name,line:i+2}))},
    {kind:'events',name:'落日教堂',line:6,end:7,fields:[],parts:[]}
  ]}
  if(title!=='纸城手札')throw Error('unexpected selection')
  // Recorded output from one real CLI call on a fictional, 57-character manuscript.
  return {
  "items": [
    {
      "kind": "cards",
      "name": "墨羽",
      "line": 2,
      "end": 4,
      "fields": [
        {
          "key": "rarity",
          "value": "蓝",
          "line": 1
        },
        {
          "key": "cost",
          "value": "1",
          "line": 3
        },
        {
          "key": "type",
          "value": "技能",
          "line": 3
        },
        {
          "key": "block",
          "value": "5",
          "line": 4
        },
        {
          "key": "description",
          "value": "获得5点格挡。",
          "line": 4
        }
      ],
      "parts": []
    },
    {
      "kind": "events",
      "name": "晨钟事件链",
      "line": 6,
      "end": 10,
      "fields": [
        {
          "key": "stageText",
          "value": "遇见钟匠。",
          "line": 7
        },
        {
          "key": "option",
          "value": "等待",
          "line": 8
        },
        {
          "key": "stageText",
          "value": "收到请柬。",
          "line": 9
        },
        {
          "key": "option",
          "value": "离开",
          "line": 10
        }
      ],
      "parts": [
        {
          "name": "相遇",
          "line": 7
        },
        {
          "name": "邀约",
          "line": 9
        }
      ]
    }
  ]
}
}
// Keep persistent project chats on the same local replay as the other model calls.
const receiptRunner=async args=>{
  const id=args.threadId||'mock-thread-1'
  if(!args.threadId)await args.onThread(id)
  await args.onStarted(id)
  return args.link
}
const entryReplay=process.env.STUDIO_ENTRY_REPLAY==='1'
if(entryReplay)aiRunner.desktop=true
const studio=await createHost({...config,aiRunner,chatRunner:aiRunner,receiptRunner,
  ...(entryReplay?{desktopTasks:{next:async()=>({id:'entry-replay',automatic:true,launchMode:'dispatch',requested:true,released:true,threadId:'replay'})}}:{})},()=>import('../../../../index.js'))
await createServer({studio,html:'',modelCatalog:async()=>recognitionModels}).connect(new StdioServerTransport())
