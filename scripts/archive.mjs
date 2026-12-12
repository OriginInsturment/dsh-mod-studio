import {execFileSync} from 'node:child_process'
import {readFileSync, readdirSync, lstatSync, writeFileSync} from 'node:fs'
import {crc32,deflateRawSync} from 'node:zlib'
import {mkdir, mkdtemp, writeFile} from 'node:fs/promises'
import {isDeepStrictEqual} from 'node:util'
import path from 'node:path'
import {root, sha} from '../shared/checks.mjs'

export async function outputFolder(label) {
  const dir=path.join(root,'studio-out')
  await mkdir(dir,{recursive:true})
  if(lstatSync(dir).isSymbolicLink()) throw Error('Refusing linked output directory')
  return mkdtemp(path.join(dir,label+'-'))
}

function members(folder) {
  const result={}
  for(const entry of readdirSync(folder,{recursive:true,withFileTypes:true})) {
    const file=path.join(entry.parentPath,entry.name)
    if(entry.isDirectory()) continue
    const name=path.relative(folder,file).split(path.sep).join('/')
    if(!entry.isFile() || /[\r\n]/.test(name) || /^[-@]/.test(name)) throw Error('Unexpected package member: '+name)
    result[name]=sha(readFileSync(file))
  }
  return result
}

export function zip(folder,archive) {
  // ZIP32, deflate, UTF-8. bsdtar records private access/creation times in
  // extended fields even with --mtime, so emit only deterministic headers.
  const parts=[], directory=[]
  let offset=0
  for(const relative of Object.keys(members(folder)).sort()) {
    const name=Buffer.from(relative)
    const bytes=readFileSync(path.join(folder,relative))
    const data=deflateRawSync(bytes)
    if(name.length>65535 || bytes.length>=0xffffffff || offset+data.length>=0xffffffff)
      throw Error('ZIP64 not supported')
    const header=Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50)
    header.writeUInt16LE(20,4)
    header.writeUInt16LE(0x800,6)
    header.writeUInt16LE(8,8)
    header.writeUInt16LE(0x2821,12) // 2000-01-01
    header.writeUInt32LE(crc32(bytes),14)
    header.writeUInt32LE(data.length,18)
    header.writeUInt32LE(bytes.length,22)
    header.writeUInt16LE(name.length,26)
    const record=Buffer.alloc(46)
    record.writeUInt32LE(0x02014b50)
    record.writeUInt16LE(20,4)
    header.copy(record,6,4)
    record.writeUInt32LE(offset,42)
    parts.push(header,name,data)
    directory.push(record,name)
    offset+=header.length+name.length+data.length
  }
  const count=directory.length/2, central=Buffer.concat(directory)
  if(!count || count>=65535 || offset+central.length>=0xffffffff) throw Error('Unsupported ZIP size')
  const end=Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(count,8)
  end.writeUInt16LE(count,10)
  end.writeUInt32LE(central.length,12)
  end.writeUInt32LE(offset,16)
  writeFileSync(archive,Buffer.concat([...parts,central,end]),{flag:'wx'})
}

// Only reopen archives we just produced. A failed check never produces a
// success report. Keep the extracted copy for optional desktop testing.
export async function verifyArchive(archive,original,check) {
  const folder=path.join(path.dirname(archive),'unpacked')
  await mkdir(folder)
  const bsd=/bsdtar/i.test(execFileSync('tar',['--version'],{encoding:'utf8',windowsHide:true}))
  const tgz=archive.endsWith('.tgz')
  if(tgz||bsd)execFileSync('tar',['-xf',archive,'-C',folder],{windowsHide:true})
  else execFileSync('unzip',['-q',archive,'-d',folder])
  const extracted=tgz?path.join(folder,'package'):folder
  const actual=members(extracted)
  if(!isDeepStrictEqual(actual,members(original)))throw Error('Archive differs from staged output: '+archive)
  const hash=sha(readFileSync(archive))
  const smoke=await check(extracted)
  if(hash!==sha(readFileSync(archive)))throw Error('Archive changed during verification')
  await writeFile(archive+'.sha256',hash+'  '+path.basename(archive)+'\n',{flag:'wx'})
  return {archive:path.basename(archive),sha256:hash,files:Object.keys(actual).length,smoke}
}
