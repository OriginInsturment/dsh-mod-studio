import test from 'node:test'
import assert from 'node:assert/strict'
import {instantItems} from '../src/shell/instant-items.mjs'
import {reviewRows,resolveRow} from '../src/shell/review-model.mjs'
import {sourceRange} from '../src/shell/design-model.mjs'
import {workflowFixture} from './fixtures.mjs'
import {designDigest} from '../src/shell/design-model.mjs'

const doc=content=>({id:'one',title:'稿',content,category:'设计'})
function inspect(body,meta='1费 攻击',title='穿云'){
  const input=doc([title,meta,body].join('\n').replaceAll('\n','\r\n'))
  const batch={...instantItems([input]),source:'local',seq:1,docIds:['one']}
  const [row]=reviewRows({workspace:{docs:[input],items:[]},batch})
  assert.equal(row?.status,'pending',body)
  for(const e of row.evidence||[]){
    const location=sourceRange(input,{...e,name:e.excerpt.trim()})
    assert.ok(location,body)
    assert.equal(location.start,input.content.split('\r\n').slice(0,e.line-1).join('\n').length+1)
  }
  return {row,...resolveRow(row)}
}

test('standalone modifiers no longer suppress a separate, explicit action; per-hit damage and count stay distinct',()=>{
  for(const [effect,hit] of [['加速\n穿刺\n造成3点伤害3次',3],['霸体，厚重Ⅲ，冲击Ⅳ\n造成３ × ２点伤害',2],['术式\n造成3点伤害2次',2]]){
    const result=inspect(effect)
    assert.equal(result.values.damage,3)
    assert.equal(result.values.hits,hit)
    assert.ok(result.row.evidence.some(e=>e.summary.includes('3 点')))
    assert.equal(result.values.description,effect)
    assert.equal(result.values.className,'')
    assert.equal(result.action,'pending')
  }
})

test('explicit all-enemy damage distinguishes an enemy group from random, friendly, or self targets',()=>{
  for(const target of ['所有敌人','全体敌人']){
    const {values}=inspect('厚重2，冲击2\n对'+target+'造成5点伤害（＋：５→８）。')
    assert.deepEqual([values.target,values.damage,values.upgradeDamage],['AllEnemies',5,8])
  }
  const {values}=inspect('对所有敌人造成5点伤害')
  assert.deepEqual([values.target,values.damage],['AllEnemies',5])
  for(const t of ['自己','队友','敌人以外的目标','所有目标','随机敌人']){
    const sample=inspect('加速\n对'+t+'造成5点伤害')
    assert.equal(sample.values.damage,'')
  }
})

test('single subject parallel actions bind their own upgrade, never overwrite another line',()=>{
  const result=inspect('获得７点格挡（＋：７→９），并抽1张卡(+:1->2)','0费 技能')
  assert.deepEqual([result.values.block,result.values.upgradeBlock,result.values.draw,result.values.upgradeDraw],[7,9,1,2])
  const next=inspect('造成7伤害并获得4格挡')
  assert.deepEqual([next.values.damage,next.values.block],[7,4])
  const different=inspect('造成8点伤害和30点削韧')
  assert.equal(different.values.damage,'')
  assert.match(different.row.evidence[0].summary,/削韧/)
})

test('custom powers, conditional or alternative effects are evidence only, never standalone numbers',()=>{
  const body='加速\n给予3-烧伤\n造成4点伤害2次'
  const {values,row}=inspect(body)
  assert.equal(values.damage,'')
  assert.equal(values.hits,'')
  assert.equal(values.description,body)
  assert.ok(row.evidence.some(e=>e.summary.includes('烧伤')&&e.summary.includes('3')))
  assert.ok(row.evidence.some(e=>e.summary.includes('4 点')&&e.summary.includes('2 次')))
  assert.ok(!values.powers)
  for(const line of [
    '当回合开始时\n造成3点伤害','如果命中，造成3点伤害','造成3点伤害\n若命中，再次触发',
    '选择：\n造成3点伤害\n或者\n获得6格挡','造成3点伤害，或获得4点格挡','造成3点伤害并失去2点生命',
    '造成3.5点伤害','造成3+魔力点伤害','造成3点伤害\n造成2点伤害','造成3点伤害，',
    '造成3点伤害\n//或抽一张牌','所有敌人获得5格挡','造成4点伤害2次(+:2->3)',
    '造成4点伤害2次(+:4->6)\n//升级 4=>8','造成4点伤害(+:7->8)','消耗1FP后\n造成9点伤害'
  ]){
    const result=inspect('穿刺\n'+line)
    for(const k of ['damage','block','hits','upgradeDamage','draw'])assert.equal(result.values[k],'',line+' / '+k)
  }
})

test('upgrade-only headings and duplicate card costs cannot fill the baseline',()=>{
  for(const title of ['霜迹（升级后）','霜迹(升级时)','霜迹（升级版）']){
    const {values,row}=inspect('造成9点伤害','2费 攻击',title)
    assert.equal(values.damage,'')
    assert.equal(values.cost,'')
    assert.ok(row.checks.some(t=>t.includes('升级')))
  }
  const x=inspect('加速\n造成2点伤害','1费 攻击（+:1->0） //升级 1=>2')
  assert.equal(x.values.costUpgrade,'')
})

test('batch confirmation uses verified rows, never the displayed evidence as fields',async()=>{
  const f=await workflowFixture()
  async function ok(action,args){
    const {body}=await f.host.dispatch(action,{...args,projectRoot:f.project})
    assert.equal(body.ok,true,body.error?.message)
    return body
  }
  const content='星阵\n2费 攻击\n对所有敌人造成5点伤害\n\n余火\n1费 攻击\n加速\n给予3-烧伤\n造成4点伤害2次'
  const value={version:1,docs:[doc(content)],items:[]}
  await ok('project-design-save',{kind:'design',name:'workspace',value})
  const req={local:true,docIds:['one'],designDigest:await designDigest(value,['one'])}
  const {token,rows}=await ok('review-inspect',req)
  assert.equal(rows.length,2)
  rows[1].evidence[0].summary='伤害999'
  assert.deepEqual((await ok('review-state')).pending,[])
  const out=await ok('review-apply',{token,decisions:rows.map(r=>({id:r.id})),confirm:true})
  assert.deepEqual(out.pending.map(p=>[p.name,p.values.target,p.values.damage]),[['星阵','AllEnemies',5],['余火','','']])
  assert.deepEqual(out.workspace.docs,value.docs)
  assert.deepEqual(out.drafts.cards,[])
})

test('bind a detached change only to a unique compatible value, not to a count or modifier',()=>{
  for(const arrow of ['=>','→','->','⇒']){
    const {values}=inspect('获得12格挡，\n//升级：12 '+arrow+' 16','2费 技能')
    assert.deepEqual([values.block,values.upgradeBlock],[12,16])
  }
  const line=inspect('霸体，厚重1，冲击2\n对所有敌人造成5点伤害\n//升级：5 => 8点')
  assert.deepEqual([line.values.target,line.values.damage,line.values.upgradeDamage],['AllEnemies',5,8])
  const echo=inspect('锋利2，冲击1\n造成11点伤害\n//')
  assert.equal(echo.values.damage,11)
  for(const incomplete of ['获得12格挡，','获得12格挡，\n//升级：30=>40','获得12格挡，\n//升级：12=>15或18']){
    assert.equal(inspect(incomplete,'2费 技能').values.block,'')
  }
  for(const body of ['厚重2\n造成2点伤害3次\n//升级2=>4','厚重Ⅲ\n造成3点伤害\n//升级3=>4','厚重III\n造成3点伤害\n//升级3=>4','加速\n造成2点伤害3次\n//升级3=>5','加速\n造成2点伤害\n//升级2=>4\n//升级2=>5']){
    assert.equal(inspect(body).values.upgradeDamage,'')
  }
})

test('fixed custom resource markers never become base cost, an energy gain, or a target',()=>{
  const {values}=inspect('术式\n耗力6\n获得6点格挡(+:6->9)\n抽2张牌','0费 技能')
  assert.deepEqual([values.cost,values.energy,values.block,values.upgradeBlock,values.draw],[0,'',6,9,2])
  const skill=inspect('获得7点格挡(+:7->9)\n引力4(+:4->5)','1费 技能')
  assert.deepEqual([skill.values.block,skill.values.upgradeBlock,skill.values.energy],[7,9,''])
  assert.match(skill.values.description,/引力4/)
  for(const body of ['耗力不足时\n造成6点伤害','若支付耗力5\n造成6点伤害','耗力5或6\n造成6点伤害','耗力5\n造成6+X点伤害'])assert.equal(inspect(body).values.damage,'')
})

test('stage, timing and upgrade-only conditions are not stripped as named mechanics',()=>{
  for(const heading of ['触发（每回合结束时）','被动（每回合结束时）','阶段一（每回合结束时）','条件（每回合结束时）','下回合（回合开始时）']){
    const {values,row}=inspect(heading+'\n造成6点伤害')
    assert.equal(values.damage,'',heading)
    assert.ok(values.description.includes(heading))
    assert.equal(row.item.mechanisms?.length||0,0)
  }
  for(const body of ['造成3点伤害 //升级后才生效','造成3点伤害\n//升级后才生效','造成3点伤害 ／／升级时有效']){
    assert.equal(inspect(body).values.damage,'',body)
  }
  for(const title of ['霜迹（升级）','霜迹（升级后）','霜迹（升级后效果）','霜迹（升级后：伤害）']){
    const {values}=inspect('对一个敌人造成6点伤害','2费 攻击',title)
    assert.deepEqual([values.cost,values.damage,values.target],['','',''])
  }
})

test('examples, stage titles and conflicting duplicate headers cannot create trusted entries',()=>{
  for(const lead of ['示例卡牌：星火','阶段一','当回合开始时','第一阶段']){
    assert.equal(instantItems([doc(lead+'\n1费 攻击\n造成6点伤害')]).items.length,0,lead)
  }
  for(const marker of ['## 示例卡牌','举例如下：','// 例如如下：']){
    const content=marker+'\n星火\n1费 攻击\n造成6点伤害\n\n## 正文\n星雨\n0费 技能\n抽1张牌'
    assert.deepEqual(instantItems([doc(content)]).items.map(i=>i.name),['星雨'])
  }
  assert.equal(instantItems([doc('光焰\n1费 攻击\n1费 技能\n造成6点伤害')]).items.length,0)
  assert.equal(instantItems([doc('焰心\n1费0FP 攻击\n1费1FP 攻击\n造成6点伤害')]).items.length,0)
})

test('unfinished adjacency and option letters cannot donate identifiers or become extra cards',()=>{
  const first='星火\n1费 攻击\n造成3点伤害'
  for(const piece of ['技能\n1FP','普通 攻击\n抽1张牌','普通·技能','技能\n描述：尚未完成']){
    const [row]=instantItems([doc(first+'\n夏至\n'+piece+'\n类名：Summer')]).items
    assert.equal(row.excerpt,first,piece)
    assert.equal(row.candidate.fields.className,undefined)
  }
  for(const [a,b] of [['甲','乙'],['A','B'],['Ａ','Ｂ']]){
    const text='星火\n1费 技能\n选择：\n'+a+'\n1费 攻击\n造成3点伤害\n'+b+'\n1费 攻击\n造成5点伤害'
    const rows=instantItems([doc(text)]).items
    assert.deepEqual(rows.map(r=>r.name),['星火'])
    assert.equal(rows[0].excerpt,text)
  }
})

test('a detached upgrade is independent of tag layout and must not silently bind FP or price',()=>{
  for(const prefix of ['','加速\n']){
    for(const end of ['5⇒8点','5=>8点','5→8']){
      const {values}=inspect(prefix+'造成5点伤害\n//升级：'+end)
      assert.equal(values.upgradeDamage,8,end)
    }
    for(const meta of ['1费2FP 攻击','2费 攻击']){
      const {values}=inspect(prefix+'造成2点伤害\n//升级：2=>3',meta)
      assert.equal(values.upgradeDamage,'')
      assert.equal(values.costUpgrade,'')
    }
  }
  assert.equal(inspect('抽2张牌\n//升级：2=>3点','1费 技能').values.upgradeDraw,'')
})
