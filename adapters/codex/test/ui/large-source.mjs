import {createLocalData} from '../../src/local-data.mjs'
import assert from 'node:assert/strict'
import {writeFile,readFile} from 'node:fs/promises'
import {join} from 'node:path'

export async function run({frame,page,nav,shot,fixture}){
 const {root,data}=await fixture('code')
 const start='首行\n'+'a'.repeat(131072-8)+'中\r\n'
 const full=start+'b'.repeat(524289-Buffer.byteLength(start+'\n末行'))+'\n末行'
 await writeFile(join(root,'Scripts/LongFile.cs'),full)
 await page.setViewportSize({width:1500,height:960})
 await nav('code')
 const files=frame.locator('.files'),read=frame.locator('.reader')
 await files.getByText('LongFile.cs',{exact:true}).click({timeout:8000})
 await read.locator('pre').filter({hasText:'末行'}).waitFor({timeout:8000})
 const query=read.getByPlaceholder('查找或 #行号')
 for(const [term,want] of [['#4','末行'],['首行','首行']]){
  await query.fill(term)
  await query.press('Enter')
  await read.locator('.studio-selected-line').filter({hasText:want}).waitFor({timeout:4000})
 }
 assert.equal(await read.getByText('文件操作',{exact:true}).count(),0)
 await shot('long-source')
 const file=join(root,'Scripts/Extra.cs'),original=await readFile(file,'utf8')
 const click=text=>frame.getByRole('button',{name:text,exact:true}).first().click({timeout:4000})
 await files.getByText('Extra.cs',{exact:true}).click()
 await click('文件操作')
 const input=frame.getByLabel('源码草稿',{exact:true})
 await input.fill(original+' test',{timeout:4000})
 await click('暂存草稿')
 await click('文件操作')
 await input.waitFor({timeout:4000})
 assert.equal(await input.inputValue(),original+' test')
 await click('比较后保存')
 await click('确认保存到工程')
 await input.waitFor({state:'hidden'})

 await frame.locator('.source-edits').waitFor({state:'hidden',timeout:5000})
 assert.equal(await readFile(file,'utf8'),original+' test')
 await click('文件操作')
 await click('恢复')
 await click('确认恢复上次保存前版本')
 await frame.locator('.source-edits').waitFor({state:'hidden',timeout:5000})
 assert.equal(await readFile(file,'utf8'),original)
 const local=createLocalData(data,async()=>{}),relative='Scripts/Extra.cs'
 const pending={id:'test',identity:relative,changes:[{file:relative,before:original,after:original+' interrupted'}]}
 await local.sourceDraft.save(root,'journal:Demo:'+relative,{version:1,root,modId:'Demo',history:[],pending})
 await click('文件操作')
 await input.fill(original+' unsaved',{timeout:4000})
 await click('恢复')
 const recover=frame.getByRole('button',{name:'恢复中断修改',exact:true})
 await recover.waitFor({timeout:4000})
 assert.ok(await recover.isDisabled())
 await click('草稿')
 await input.fill(original)
 await click('恢复')
 await recover.click({timeout:4000})
 await frame.locator('.source-edits').waitFor({state:'hidden',timeout:5000})
 assert.equal(await readFile(file,'utf8'),original)
}
