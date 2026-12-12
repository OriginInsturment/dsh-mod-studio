import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {transformServer} from '../src/transform-server.mjs'

// Only the pinned JavaScript scanner runs. C# is always inert in-memory text.
export async function scanSources(sources){
 const code=transformServer(await readFile(new URL('../../../index.js',import.meta.url),'utf8'))
 const section=(a,b)=>code.slice(code.indexOf(a),code.indexOf(b))
 const fs={stat:async()=>({isFile:()=>true,size:1000}),readFile:async f=>sources[f]}
 const scan=Function('fs','path','isGeneratedSource','CODE_KINDS','walkFiles','hashOf',[
   section('function stripResPath(', 'function localizationNamespacePrefix('),
   section('function classify(', 'function field('),'return scanProject'
 ].join('\n'))(fs,path.posix,()=>false,[],async (root,relative,depth,files)=>files.push(...Object.keys(sources)),s=>createHash('sha256').update(s).digest('hex'))
 return scan('','Demo')
}
