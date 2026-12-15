import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {home} from './client.mjs'
import {start} from './server.mjs'

export function startDaemon(options={}){
  return start(undefined,{...options,independent:true})
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const service=await startDaemon()
    console.log('AI Bridge 已启动。请打开',join(home(),'panel.html'),'管理任务。按 Ctrl+C 停止。')
    const stop=()=>service.close().catch(()=>{
      console.error('AI Bridge 关闭失败，请核对未结束任务。')
      process.exitCode=1
    })
    process.once('SIGINT',stop)
    process.once('SIGTERM',stop)
  }catch(error){
    console.error('AI Bridge 启动失败。',error.message)
    process.exitCode=1
  }
}
