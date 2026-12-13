import path from 'node:path'
import {lstat,realpath,mkdir,readdir} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {AiRunnerError} from './ai-runner.mjs'

const recognition={name:'识别区',setting:'recognitionArea',prefix:'studio-recognition-'}
const implementation={name:'实现区',setting:'implementationArea',prefix:'studio-implementation-'}
const problem=name=>'无法确认唯一的「'+name+'」项目，请核对同名项目与文件夹，未发送材料。'
const reject=name=>{throw new AiRunnerError(problem(name))}
const within=(root,file)=>{
  const rel=path.relative(root,file)
  return !path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep)
}
const overlaps=(a,b)=>within(a,b)||within(b,a)
const same=(a,b)=>path.relative(a,b)===''

// Project IDs are local to the current Codex service, not Desktop sidebar
// handles. Do not cache the ID across accounts or select by list position.
export const listRecognitionArea=request=>listArea(request,recognition)
async function listArea(request,{name},pinned){
  let cursor,found
  const seen=new Set()
  do{
    if(seen.has(cursor)||seen.size>=100)reject(name)
    seen.add(cursor)
    const page=await request('project/list',{limit:100,cursor},problem(name))
    if(!Array.isArray(page?.data))reject(name)
    for(const p of page.data){
      if(p?.name!==name)continue
      if(pinned&&!p.roots?.some(r=>typeof r.path==='string'&&same(r.path,pinned)))continue
      if(found||typeof p.id!=='string'||!p.id.trim()||p.roots?.length!==1||!path.isAbsolute(p.roots[0]?.path||''))reject(name)
      found=p
    }
    cursor=page.nextCursor
  }while(cursor)
  return found
}

// Use the host's own project. Do not create extra roots outside the configured
// workspace, or turn a mod, a linked directory or plugin data into a chat area.
export const recognitionProject=(request,config,modRoot)=>chatProject(request,config,modRoot,recognition)
export const implementationProject=(request,config,modRoot)=>chatProject(request,config,modRoot,implementation)
async function chatProject(request,config,modRoot,area){
  const {name,setting,prefix}=area
  try{
    const workspace=await realpath(config.workspace)
    const data=await realpath(config.data)
    let project=await listArea(request,area,config[setting])
    // A host may pin a manually created area outside its workspace. Never
    // substitute a different account's folder or create a duplicate there.
    const pinned=config[setting]
    if(pinned&&(!path.isAbsolute(pinned)||!project||!same(project.roots[0].path,pinned)))reject(name)
    const folder=project?project.roots[0].path:path.join(workspace,name)
    if(path.basename(folder)!==name||[modRoot,data,...config.excludedRoots].some(root=>overlaps(root,folder)))reject(name)
    if(area===implementation&&config.recognitionArea&&overlaps(config.recognitionArea,folder))reject(name)
    if(!project){
      try{await mkdir(folder,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}
    }
    const info=await lstat(folder)
    if(!info.isDirectory()||info.isSymbolicLink()||!same(await realpath(folder),folder))reject(name)
    const entries=await readdir(folder)
    if(entries.some(f=>/^(?:\.codex|\.modstudio|project\.godot|.+\.csproj)$/i.test(f))||
       !project&&entries.some(f=>f!=='.git'))reject(name)
    if(!project){
      const key=createHash('sha256').update(folder).digest('hex')
      const result=await request('project/create',{name,roots:[{path:folder}],idempotencyKey:prefix+key},problem(name))
      project=await listArea(request,area)
      if(!project||project.id!==result?.project?.id||!same(project.roots[0].path,folder))reject(name)
    }
    return {projectId:project.id,folder}
  }catch(e){
    if(e instanceof AiRunnerError)throw e
    reject(name)
  }
}
