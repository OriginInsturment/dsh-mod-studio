import { readFile } from 'node:fs/promises'
import path from 'node:path'

export async function readConfig({ env = process.env, argv = process.argv.slice(2) } = {}) {
  const stored = env.STUDIO_CODEX_CONFIG
    ? JSON.parse((await readFile(env.STUDIO_CODEX_CONFIG, 'utf8')).replace(/^\uFEFF/, '')) : {}
  const args = {}
  for (let i = 0; i < argv.length; i += 2) {
    if (!['--workspace', '--data'].includes(argv[i]) || !argv[i + 1]) throw new Error('Expected --workspace or --data with an absolute path.')
    args[argv[i].slice(2)] = argv[i + 1]
  }
  const workspace = args.workspace || env.STUDIO_WORKSPACE || stored.workspace
  if (typeof workspace !== 'string' || !path.isAbsolute(workspace)) throw new Error('Set STUDIO_WORKSPACE or --workspace to an absolute authorized workspace path.')
  const data = args.data || env.STUDIO_DATA || stored.data || path.join(workspace, 'studio-data')
  if (typeof data !== 'string' || !path.isAbsolute(data)) throw new Error('Studio data must use an absolute path.')
  const excludedRoots = env.STUDIO_EXCLUDED_ROOTS ? JSON.parse(env.STUDIO_EXCLUDED_ROOTS) : (stored.excludedRoots || [])
  if (!Array.isArray(excludedRoots) || excludedRoots.some(value => typeof value !== 'string' || !path.isAbsolute(value))) throw new Error('STUDIO_EXCLUDED_ROOTS must be a JSON array of absolute paths.')
  const recognitionArea=env.STUDIO_RECOGNITION_AREA
  const implementationArea=env.STUDIO_IMPLEMENTATION_AREA
  function pin(id,folder,name){
    if(id===undefined)return
    if(typeof id!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)||
      !folder||!path.isAbsolute(folder)||path.basename(folder)!==name)
      throw Error('请核对'+name+'的桌面项目 ID 与绝对路径。')
    return id.toLowerCase()
  }
  const recognitionProjectId=pin(env.STUDIO_RECOGNITION_PROJECT_ID,recognitionArea,'识别区')
  const implementationProjectId=pin(env.STUDIO_IMPLEMENTATION_PROJECT_ID,implementationArea,'实现区')
  if(recognitionProjectId&&recognitionProjectId===implementationProjectId)throw Error('识别区和实现区的项目 ID 重复。')
  return { workspace, data, excludedRoots, ...(recognitionArea?{recognitionArea}:{}), ...(implementationArea?{implementationArea}:{}),
    ...(recognitionProjectId?{recognitionProjectId}:{}),...(implementationProjectId?{implementationProjectId}:{}) }
}
