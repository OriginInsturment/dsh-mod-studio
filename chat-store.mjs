import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {existsSync,readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'

const retention=7*86400000
const content=['request','result','scope','preview','error']
const pick=(task,fields)=>Object.fromEntries(fields.map(key=>[key,task[key]]))
const historical=['id','from','to','layer','mode','display','target','project','status','session','applied','createdAt','owner','hash']
const finished=task=>['completed','unknown','failed','cancelled','rejected'].includes(task.status)

// The daemon holds the single-instance lock for this directory. The broker
// persists an admission before invoking either host, never by replaying a job.
export function openChatStore(root,clock=Date.now){
  const db=new DatabaseSync(join(root,'chat.sqlite'))
  function transaction(fn){
    db.exec('BEGIN IMMEDIATE')
    try{
      const result=fn()
      db.exec('COMMIT')
      return result
    }catch(error){db.exec('ROLLBACK');throw error}
  }
  try{
    if(db.prepare('PRAGMA user_version').get().user_version>1)throw Error('聊天记录版本过新，请更新 AI Bridge。')
    db.exec(`
      PRAGMA secure_delete=ON;
      PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS preferences (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, metadata TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS bodies (id TEXT PRIMARY KEY REFERENCES tasks(id), data TEXT NOT NULL, expires INTEGER);
      CREATE INDEX IF NOT EXISTS expiry ON bodies(expires);
      PRAGMA user_version=1;
    `)
  }catch(error){db.close();throw error}
  const settingsRow=db.prepare('INSERT OR REPLACE INTO preferences VALUES(1,?)')
  const metaRow=db.prepare('INSERT INTO tasks VALUES(?,?) ON CONFLICT(id) DO UPDATE SET metadata=excluded.metadata')
  const bodyRow=db.prepare('INSERT OR REPLACE INTO bodies VALUES(?,?,?)')
  const remove=db.prepare('DELETE FROM bodies WHERE id=?')
  const due=db.prepare('SELECT id FROM bodies WHERE expires<=?')
  function put(task){
    const data=pick(task,content)
    const meta={...task}
    for(const key of content)delete meta[key]
    if(!task.legacy&&finished(task))meta.expiresAt??=clock()+retention
    metaRow.run(task.id,JSON.stringify(meta))
    if(task.purged||task.legacy)remove.run(task.id)
    else bodyRow.run(task.id,JSON.stringify(data),meta.expiresAt??null)
    if(meta.expiresAt)task.expiresAt=meta.expiresAt
  }
  function restore(file,defaults){
    return transaction(()=>{
      const current=db.prepare('SELECT data FROM preferences WHERE id=1').get()
      if(!current){
        // Import once. Do not trust historical files to contain recoverable
        // content, approval tokens or serialized write operations.
        const old=file&&existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{}
        const settings={...defaults}
        for(const key of Object.keys(defaults)){
          if(typeof old.settings?.[key]==='boolean')settings[key]=old.settings[key]
        }
        settingsRow.run(JSON.stringify(settings))
        for(const row of old.tasks??[]){
          const meta=pick(row,historical)
          if(!finished(meta))meta.status=['pending','preview'].includes(meta.status)?'cancelled':'unknown'
          put({...meta,legacy:true})
        }
      }
      const tasks=[]
      for(const row of db.prepare('SELECT metadata,data FROM tasks LEFT JOIN bodies USING(id) ORDER BY tasks.rowid').all()){
        const task={...JSON.parse(row.metadata),...JSON.parse(row.data)}
        if(!task.legacy&&!finished(task)&&task.status!=='pending'){
          // A file proposal contains an in-memory closure bound to its original
          // baseline. Keep its preview, but never reconstruct write authority.
          task.error=task.status==='preview'?'服务已重启，原写入授权已失效。':'服务中断，执行结果待核实，未重发。'
          if(task.waiting){
            task.status='cancelled'
            task.waiting=false
            task.error='服务中断，执行端尚未领取，已取消。'
          }else{
            if((task.status==='applying'||task.layer==='tool')&&task.locks?.length)task.blocked=true
            task.status='unknown'
          }
          task.revision=randomUUID()
          put(task)
        }
        tasks.push(task)
      }
      return {tasks,settings:JSON.parse((current??db.prepare('SELECT data FROM preferences WHERE id=1').get()).data)}
    })
  }
  function purge(tasks,selected){
    const ids=selected?[selected.id]:due.all(clock()).map(row=>row.id)
    if(!ids.length)return
    const updates=ids.map(id=>{
      const task=tasks.get(id)
      if(!task||task.legacy||task.purged||!finished(task))throw Error('只能清除已结束任务的正文。')
      const next={...task,purged:true,revision:randomUUID()}
      for(const field of content)delete next[field]
      return next
    })
    transaction(()=>updates.forEach(put))
    for(const next of updates){
      const task=tasks.get(next.id)
      for(const field of content)delete task[field]
      Object.assign(task,next)
    }
  }
  return {restore,purge,save(settings,task){
    transaction(()=>{
      settingsRow.run(JSON.stringify(settings))
      if(task)put(task)
    })
  },close:()=>db.close()}
}
