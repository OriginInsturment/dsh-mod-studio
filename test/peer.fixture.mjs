import {createInterface} from 'node:readline'
for await (const line of createInterface({input:process.stdin})){
  const {id,method,params}=JSON.parse(line)
  if(id===undefined)continue
  const result=method==='initialize'?{protocolVersion:'2025-06-18',capabilities:{tools:{}}}:
    method==='tools/list'?(params.cursor?{tools:[{name:'echo'}]}:
      {tools:[{name:process.argv.includes('--duplicate')?'echo':'other'}],nextCursor:'next'}):
    {content:[{type:'text',text:params.arguments.payload}]}
  console.log(JSON.stringify({jsonrpc:'2.0',id,result}))
}
