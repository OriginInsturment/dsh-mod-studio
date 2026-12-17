import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'

const keep=7*86400_000
const terminal=['applied','undone','cancelled','closed','failed','stale','review']
export function openStore(root,clock=Date.now){
  const db=new DatabaseSync(join(root,'studio-v3.sqlite'))
  db.exec('PRAGMA busy_timeout=3000; PRAGMA secure_delete=ON; PRAGMA synchronous=FULL;')
  db.exec('CREATE TABLE IF NOT EXISTS members(project TEXT, host TEXT, PRIMARY KEY(project,host));'+
    'CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,project TEXT,revision TEXT, data TEXT NOT NULL);'+
    'CREATE INDEX IF NOT EXISTS tasks_project ON tasks(project)')
  db.exec('CREATE TABLE IF NOT EXISTS model_profiles(scope TEXT PRIMARY KEY, data TEXT NOT NULL)')
  const readProfile=scope=>JSON.parse(db.prepare('SELECT data FROM model_profiles WHERE scope=?').get(scope)?.data||'{}')
  const saveProfile=(scope,value)=>db.prepare('INSERT OR REPLACE INTO model_profiles VALUES(?,?)').run(scope,JSON.stringify(value))
  const exec=(sql,...args)=>db.prepare(sql).run(...args)
  const rows=(project)=>db.prepare('SELECT data FROM tasks'+(project?' WHERE project=?':'')+' ORDER BY rowid')
    .all(...(project?[project]:[])).map(r=>JSON.parse(r.data))
  function get(project,id){
    const row=db.prepare('SELECT data FROM tasks WHERE id=? AND project=?').get(id,project)
    if(!row)throw Error('任务不属于此工程或已移除')
    return JSON.parse(row.data)
  }
  function transaction(fn){
    db.exec('BEGIN IMMEDIATE')
    try{const data=fn();db.exec('COMMIT');return data}
    catch(e){db.exec('ROLLBACK');throw e}
  }
  function create(spec){
    const task={...spec,createdAt:clock(),revision:randomUUID()}
    exec('INSERT INTO tasks VALUES(?,?,?,?)',task.id,task.project,task.revision,JSON.stringify(task))
    return task
  }
  function transition(id,revision,from,to,patch={}){
    const row=db.prepare('SELECT data FROM tasks WHERE id=? AND revision=?').get(id,revision)
    if(!row)throw Error('任务已由另一端更新，请刷新')
    const task=JSON.parse(row.data)
    if(task.status!==from||task.purged)throw Error('任务状态已变化，请刷新')
    const next={...task,...patch,id,project:task.project,revision:randomUUID(),updatedAt:clock(),status:to}
    if(!exec('UPDATE tasks SET data=?,revision=? WHERE id=? AND revision=?',JSON.stringify(next),next.revision,id,revision).changes)
      throw Error('任务已被更新')
    return next
  }
  function reconcile(){
    transaction(()=>{
      for(const r of rows())if(['running','cancelling','applying'].includes(r.status))
        transition(r.id,r.revision,r.status,'unknown',{error:'服务中断，须核对原执行回执或磁盘状态，不会自动重发。'})
    })
  }
  function purge(now=clock(),id){
    const all=rows()
    for(const t of all){
      if(t.purged||!terminal.includes(t.status)||(!id&&t.status==='review')||
        (id?t.id!==id:(t.updatedAt??t.createdAt)+keep>now))continue
      if(all.some(x=>!x.purged&&x.dependsOn.includes(t.id)&&
        (!terminal.includes(x.status)||['failed','review','applied'].includes(x.status)&&x.kind!=='audit')))continue
      const {project,batchId,status,createdAt,to,kind,modId}=t
      const record={id:t.id,project,batchId,status,createdAt,to,kind,modId,revision:randomUUID(),purged:true,
        dependsOn:status==='applied'?t.dependsOn:[],title:'已清除内容'}
      exec('UPDATE tasks SET data=?,revision=? WHERE id=? AND revision=?',JSON.stringify(record),record.revision,t.id,t.revision)
    }
  }
  return {create,transition,rows,get,transaction,purge,reconcile,readProfile,saveProfile,
    bind:(project,host)=>exec('INSERT OR IGNORE INTO members VALUES(?,?)',project,host),
    bound:(project,host)=>!!db.prepare('SELECT 1 FROM members WHERE project=? AND host=?').get(project,host),
    close:()=>db.close()}
}
