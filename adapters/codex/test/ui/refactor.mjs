import assert from 'node:assert/strict'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {join} from 'node:path'
export async function run({frame,page,nav,shot,fixture}){
 const {root}=await fixture('empty')
 const click=name=>frame.getByRole('button',{name,exact:true}).first().click()
 const path=join(root,'Scripts/Equipment.cs')
 const text='namespace Night.Gear;\npublic class Equipment { public int Value; }\n'
 await mkdir(join(root,'Scripts/Core'),{recursive:true})
 await writeFile(path,text)
 await writeFile(join(root,'Scripts/Use.cs'),'using Night.Gear;\nclass Use { Equipment gear; }')
 await nav('code')
 await frame.locator('.files').getByText('Equipment.cs',{exact:true}).click({button:'right'})
 await click('移动与命名空间')
 await frame.getByLabel('目标路径',{exact:true}).fill('Scripts/Core/Equipment.cs')
 await frame.getByLabel('目标命名空间',{exact:true}).fill('Night.Core')
 await click('检查引用')
 await frame.getByText('确认重构并备份',{exact:true}).waitFor()
 await frame.locator('.source-edits details summary').last().click()
 await shot('refactor')
 await click('确认重构并备份')
 await frame.locator('.source-edits').waitFor({state:'hidden'})
 assert.equal(await readFile(join(root,'Scripts/Core/Equipment.cs'),'utf8'),text.replace('Night.Gear','Night.Core'))
 await click('撤销上次重构')
 await click('确认恢复整组')
 await frame.getByText('确认恢复整组',{exact:true}).waitFor({state:'hidden'})
 assert.equal(await readFile(path,'utf8'),text)
 await frame.getByText('资源',{exact:true}).first().click()
 const picker=frame.locator('.b2-resource input[type=file]:enabled').first()
 await picker.setInputFiles({name:'bad.webp',mimeType:'image/webp',buffer:Buffer.alloc(26)})
 await frame.getByText('不能解码图片 · bad.webp').waitFor()
 const images=await page.evaluate(()=>['image/png','image/webp','image/jpeg'].map(type=>{
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=32
  return canvas.toDataURL(type).split(',')[1]
 }))
 await picker.setInputFiles(images.map((data,i)=>({name:'test.'+['png','webp','jpeg'][i],mimeType:'image/'+['png','webp','jpeg'][i],buffer:Buffer.from(data,'base64')})))
 await click('确认复制，不覆盖')
 await frame.getByText('确认复制，不覆盖',{exact:true}).waitFor({state:'hidden'})
 for(const [i,ext] of ['png','webp','jpeg'].entries())assert.equal((await readFile(join(root,'Demo/images/test.'+ext))).toString('base64'),images[i])
}
