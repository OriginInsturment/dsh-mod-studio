import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import path from 'node:path'

export async function run({frame,page,nav,shot,fixture}){
 const f=await fixture('empty')
 const src=[
  'public class Scout : CustomCardModel {',
  '    public Scout() : base(1, CardType.Attack, CardRarity.Common, TargetType.AnyEnemy) {}',
  '    protected override IEnumerable<DynamicVar> CanonicalVars => [new DamageVar(5, ValueProp.Move), new CardsVar(1)];',
  '    private int Scale(int n) => n > 0 ? n * 2 : 0;',
  '    protected override void OnUpgrade() {',
  '        DynamicVars.Damage.UpgradeValueBy(2);',
  '    }',
  '    protected override async Task OnPlay() {',
  '        if (Ready) await Draw(Scale(2));',
  '    }','}',''].join('\r\n')
 const file=path.join(f.root,'Scripts/Scout.cs'),locale=path.join(f.root,'Demo/localization/zhs/cards.json')
 const words=JSON.stringify({'DEMO-SCOUT.title':'前哨','DEMO-SCOUT.description':'造成{Damage:diff()}点伤害。抽{Cards:diff()}张牌。'})
 const read=file=>readFile(file,'utf8')
 const unchanged=async()=>{assert.equal(await read(file),src);assert.equal(await read(locale),words)}
 for(const [p,s] of [[file,src],[locale,words]]){
   await mkdir(path.dirname(p),{recursive:true})
   await writeFile(p,s)
 }
 await f.call('scan')
 await page.setViewportSize({width:1650,height:1080})
 await page.reload()
 await page.waitForFunction(()=>window.studioReady)
 await nav('cards')
 const btn=name=>frame.getByRole('button',{name,exact:true})
 const quick=frame.locator('.ct-evidence .ct-values')
 await quick.locator('summary').click()
 const box=frame.locator('.ct-evidence .ms2-gameDescription').first()
 const describe=async text=>{
   await quick.locator('.ct-description textarea').fill(text)
   await box.getByText(text.slice(0,10),{exact:false}).first().waitFor()
   await box.evaluate(async b=>{
     const w=b.ownerDocument.defaultView
     await b.ownerDocument.fonts.ready
     await new Promise(done=>w.requestAnimationFrame(()=>w.requestAnimationFrame(done)))
   })
   return box.evaluate(b=>[Number(b.style.getPropertyValue('--ms2-card-scale')||1),
     b.scrollHeight>b.clientHeight+1,b.hasAttribute('data-fit-scroll'),getComputedStyle(b).overflowY])
 }
 const medium=await describe('每当你获得格挡，抽一张牌，然后将一张手牌放到抽牌堆顶。'.repeat(4))
 assert.ok(medium[0]<1&&!medium[1]&&!medium[2],JSON.stringify(medium))
 await box.scrollIntoViewIfNeeded()
 await shot('00-long-description')
 const veryLong=await describe('每回合开始时，选择一张手牌。'.repeat(80))
 assert.deepEqual(veryLong,[1,true,true,'auto'])
 const short=await describe('回合结束时抽一张牌。')
 assert.deepEqual(short.slice(0,3),[1,false,false])
 await unchanged()
 await quick.getByLabel('Cards · 升级后',{exact:true}).fill('2')
 await quick.getByLabel('Damage · 升级后',{exact:true}).fill('10')
 await quick.locator('.ct-description textarea').fill('抽{Cards:diff()}张牌。造成{Damage:diff()}点伤害。')
 await btn('预览本卡修改').click()
 await btn('确认写回原卡').waitFor()
 const diff=await quick.locator('.ct-valueDiff').innerText()
 assert.match(diff,/新增升级语句/)
 assert.match(diff,/UpgradeValueBy\(1/)
 await unchanged()
 await btn('确认写回原卡').scrollIntoViewIfNeeded()
 await shot('01-confirm-addition')
 await btn('确认写回原卡').click()
 await btn('撤回上次写入').waitFor()
 const saved=await read(file)
 assert.match(saved,/UpgradeValueBy\(1/)
 assert.match(saved,/UpgradeValueBy\(5/)
 assert.equal(JSON.parse(await read(locale))['DEMO-SCOUT.description'],'抽{Cards:diff()}张牌。造成{Damage:diff()}点伤害。')
 await btn('撤回上次写入').click()
 await btn('确认撤回').click()
 await quick.getByText('已撤回上次写入。',{exact:true}).waitFor()
 await unchanged()
 await btn('编辑卡牌').click()
 await btn('内嵌源码').click()
 const editor=frame.locator('.entry-logic')
 const input=editor.getByLabel('C# 源码')
 await input.waitFor({timeout:25000})
 await input.fill((await input.inputValue()).replace('Scale(2)','Scale(4)'))
 await editor.locator('nav button').filter({hasText:'Scale(int n)'}).click()
 assert.equal(await input.inputValue(),'n > 0 ? n * 2 : 0')
 await input.fill('n > 0 ? n * 3 : 0')
 await btn('可视化编辑').click()
 await frame.locator('.ct-sourceCard [data-entry-field="Damage"]').waitFor()
 await btn('内嵌源码').click()
 await input.waitFor()
 assert.match(await input.inputValue(),/Scale\(4\)/)
 await shot('02-callback')
 await btn('预览本卡修改').click()
 await btn('确认修改本卡').waitFor()
 await unchanged()
 await shot('03-code-diff')
 await btn('确认修改本卡').click()
 await btn('撤销上次修改').waitFor()
 assert.equal(await read(file),src.replace('Scale(2)','Scale(4)').replace('n * 2','n * 3'))
 await btn('撤销上次修改').click()
 await btn('确认撤销').click()
 await editor.getByText('已撤销上次修改。',{exact:true}).waitFor()
 await unchanged()
 assert.equal((await f.call('state')).drafts.cards.length,0)
}
