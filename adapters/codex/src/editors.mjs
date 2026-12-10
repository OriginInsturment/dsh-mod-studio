import path from 'node:path'
import {stat,readdir} from 'node:fs/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createHash} from 'node:crypto'

const run=promisify(execFile)
let inventory
async function discover(){
  if(process.platform!=='win32')return []
  const env=process.env, system=path.join(env.SystemRoot,'System32')
  const programs=[env.ProgramFiles,env['ProgramFiles(x86)'],path.join(env.LOCALAPPDATA,'Programs')].filter(Boolean)
  const candidates=new Map()
  function add(name,dir,file){
    const exe=path.resolve(dir,file)
    candidates.set(exe.toLowerCase(),{name,exe,id:createHash('sha256').update(exe.toLowerCase()).digest('hex').slice(0,20)})
  }
  add('记事本',system,'notepad.exe')
  const apps=[['VS Code','Microsoft VS Code','Code.exe'],['Cursor','Cursor','Cursor.exe'],['Notepad++','Notepad++','notepad++.exe'],['Sublime Text','Sublime Text','sublime_text.exe'],['VSCodium','VSCodium','VSCodium.exe'],['Windsurf','Windsurf','Windsurf.exe'],['Rider','Rider/bin','rider64.exe'],['Visual Studio','Common7/IDE','devenv.exe']]
  for(const [name,folder,file] of apps){
    for(const base of programs)add(name,path.join(base,folder),file)
    for(const dir of (env.PATH||'').split(';').map(x=>x.replaceAll('"','')).filter(x=>path.isAbsolute(x)&&!x.startsWith('\\\\'))){
      add(name,dir,file)
      if(path.basename(dir).toLowerCase()==='bin')add(name,path.dirname(dir),file)
    }
  }
  for(const base of programs){
    const jet=path.join(base,'JetBrains')
    for(const dir of await readdir(jet).catch(()=>[]))if(/Rider/i.test(dir))add('Rider',path.join(jet,dir,'bin'),'rider64.exe')
    const vs=path.join(base,'Microsoft Visual Studio')
    for(const version of await readdir(vs).catch(()=>[]))
      for(const edition of ['Community','Professional','Enterprise','Preview'])add('Visual Studio',path.join(vs,version,edition,'Common7/IDE'),'devenv.exe')
  }
  const found=(await Promise.all([...candidates.values()].map(async x=>(await stat(x.exe).catch(()=>null))?.isFile()?x:null))).filter(Boolean)
  // Extract native application icons without running any editor or interpolating paths into commands.
  const script="Add-Type -AssemblyName System.Drawing\n$icons = @(foreach($file in (ConvertFrom-Json $env:STUDIO_ICON_FILES)){\n try {\n $icon=[Drawing.Icon]::ExtractAssociatedIcon($file)\n $bitmap=$icon.ToBitmap()\n $stream=New-Object IO.MemoryStream\n $bitmap.Save($stream,[Drawing.Imaging.ImageFormat]::Png)\n [Convert]::ToBase64String($stream.ToArray())\n $stream.Dispose()\n $bitmap.Dispose()\n $icon.Dispose()\n } catch { '' }\n})\nConvertTo-Json -Compress -InputObject $icons"
  try{
    const result=await run(path.join(system,'WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:8000,env:{...env,STUDIO_ICON_FILES:JSON.stringify(found.map(x=>x.exe))}})
    const icons=JSON.parse(result.stdout)
    found.forEach((item,i)=>{if(icons[i])item.icon='data:image/png;base64,'+icons[i]})
  }catch{}
  return found
}
export async function editorState(local,root,id,refresh=false){
  if(!inventory||refresh)inventory=discover()
  const editors=await inventory
  if(id!==undefined){
    if(!editors.some(x=>x.id===id))throw Error('请选择本机已检测到的编辑器。')
    await local.editor.save(root,id)
  }
  const saved=await local.editor.get(root)
  const active=editors.find(x=>x.id===saved)||editors[0]
  return {editors,selected:active?.id||'',missing:!!saved&&saved!==active?.id}
}
