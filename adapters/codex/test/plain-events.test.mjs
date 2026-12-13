import test from 'node:test'
import assert from 'node:assert/strict'
import {eventChoiceStart,eventSections} from '../src/shell/plain-events.mjs'

const text=['星河事件链：','第一层 ？ // 第一个营地','相遇：','遇到旅人。','分支一： A.留宿一晚 花费100金','B.赶时间 退出','//休息','A继续：','半夜遇见商人。','对话：获得遗物：信物(回合开始时生效)','',
  '第二层：？','邀请：','分支一： A.加入','B.推辞','A继续：','奖励：船票','火堆','闲聊：','获得遗物：帆布','第三层： ？','誓约','分支一： A.归还','B.就此略过','奖励：宝石','',
  '98','山间小屋','第二次 ？','分支1： A.直闯 减少8点生命值','B.绕路 无','分支2： A=） a.获得一张牌','b.获得两瓶药水']
test('free-form chain keeps phases nested and stand-alone event separate',()=>{
  const rows=eventSections(text)
  assert.deepEqual(rows.map(r=>[r.kind,r.name,r.from,r.to]),[['events','星河事件链',0,24],['events','山间小屋',27,32]])
  const [chain,single]=rows
  assert.deepEqual(chain.parts.map(p=>[p.name,p.from,p.to]),[['相遇',2,9],['邀请',12,16],['闲聊',18,19],['誓约',21,24]])
  assert.equal(chain.fields.description,'遇到旅人。')
  assert.deepEqual(chain.parts[0].choices.map(c=>c.text),['留宿一晚 花费100金','赶时间 退出'])
  assert.match(chain.parts[0].choices[0].detail,/半夜遇见商人/)
  assert.doesNotMatch(chain.parts[0].choices[1].detail,/半夜/)
  assert.equal(single.parts.length,1)
  assert.equal(single.fields.description,'')
  assert.equal(single.parts[0].choices.length,2)
  assert.match(single.parts[0].choices[0].detail,/获得一张牌.*\n.*获得两瓶药水/s)
})
test('titles, not project names or magic line numbers, identify event records',()=>{
  const content=['事件链：旅途','第1层：？','抵达','分支1: A.探索','B.返回','第2层','启程：','A)离开','B)休息','','旧港','第一次？','分支：A、接受','B、拒绝']
  const rows=eventSections(content)
  assert.deepEqual(rows.map(r=>r.name),['旅途','旧港'])
  assert.deepEqual(rows[0].parts.map(p=>p.name),['抵达','启程'])
  assert.deepEqual(rows[1].parts[0].choices.map(c=>c.text),['接受','拒绝'])
})
test('do not import mentions, orphan branches, inline rewards, comments, notes or prose as events',()=>{
  for(const lines of [['这是一个关于星河事件链的设想。','第一层','成功'],['奖励：钥匙','分支一：A.abc','B.def'],['//星河事件链：','相遇：','分支：A.abc','B.def'],['A继续：','A.abc','B.def'],['测试事项','A.abc','B.def'],['星河事件链：',null,'相遇：','A.abc','B.def']])
    assert.deepEqual(eventSections(lines),[],JSON.stringify(lines))
})
test('adjacent explicit chains stay separate, there are no unbounded backreferences',()=>{
  const body=['第一层 ？','会面：','分支：A.留','B.走']
  const rows=eventSections(['春天事件链：',...body,'夏天事件链：',...body,null,'奖励：遗物'])
  assert.deepEqual(rows.map(r=>[r.name,r.from,r.to]),[['春天事件链',0,4],['夏天事件链',5,9]])
})

test('skip blank lines and comments in visit headers but do not copy notes to fields or drop a URL',()=>{
  const records=eventSections(['夏天事件链：','第一层？','到达：','A.留 // 作者','B.走','A继续：查看 https://example.invalid/ // 注释',
    '','古井','','// 记录','第二次？','','分支：A.停留','B.离开'])
  assert.deepEqual(records.map(r=>r.name),['夏天事件链','古井'])
  const {text,detail}=records[0].parts[0].choices[0]
  assert.deepEqual([text,detail],['留','查看 https://example.invalid/'])
})

test('numbered events between lettered events have their own anchors, audience and rewards',()=>{
  const rows=eventSections(['事件：潮头','分支一： A.探路','B.返回','奖励：旧票',
    '二层-渡口','选项1-接受：扣费','奖励：船票','选项2-拒绝：无','其他玩家：','选项3-旁观：观看','奖励：海螺','',
    '客栈','第１次？','分支一：Ａ．入住','Ｂ．离开'])
  assert.deepEqual(rows.map(r=>[r.name,r.from,r.to]),[['潮头',0,3],['渡口',4,10],['客栈',12,15]])
  assert.equal(rows[0].parts[0].choices[1].detail,'奖励：旧票')
  const [p]=rows[1].parts
  assert.deepEqual([p.name,p.scene,p.description,p.from,p.to],['渡口','二层','',4,10])
  assert.deepEqual(p.choices,[
    {key:'1',text:'接受',detail:'扣费\n奖励：船票'},
    {key:'2',text:'拒绝',detail:'无'},
    {key:'3',text:'旁观',detail:'其他玩家：观看\n奖励：海螺'}
  ])
})

test('a numbered chain stage stays in the chain; a following independent event does not',()=>{
  const rows=eventSections(['事件链：向海','第１层 ？','出发：','选项 １ － 同意 ： 支付１００金','选项２）离开：结束',
    '第 ２ 层：？','海面','分支一：','（ Ａ ） 看看','Ｂ 、 返航','Ａ 后续 ：检查','奖励：珍珠',
    '灯塔','选项1-敲门：等待','选项2-回头：无'])
  assert.deepEqual(rows.map(r=>[r.name,r.chain,r.from,r.to]),[['向海',true,0,11],['灯塔',false,12,14]])
  const [first,last]=rows[0].parts
  assert.deepEqual(rows[0].parts.map(p=>[p.name,p.from,p.to]),[['出发',2,4],['海面',6,11]])
  assert.deepEqual(first.choices,[{key:'1',text:'同意',detail:'支付１００金'},{key:'2',text:'离开',detail:'结束'}])
  assert.deepEqual(last.choices,[{key:'A',text:'看看',detail:'检查\n奖励：珍珠'},{key:'B',text:'返航',detail:''}])
  assert.equal(last.description,'')
})

test('unnamed-as-event titles need strong structural evidence, nested children stay with their parent',()=>{
  const lines=['桥头：','  ','// 说明','分支一： Ａ ． 询问','Ｂ. 离开','分支２：Ａ ＝ ） ａ．打听旧事','ｂ．另寻他路',
    '奖励：船票','Ｂ 结果：回城','奖励：门票','', '林中','分支1：A.前行','B.后退','奖励：干粮',null,'奖励：不是干粮']
  const rows=eventSections(lines)
  assert.deepEqual(rows.map(r=>[r.name,r.from,r.to]),[['桥头',0,9],['林中',11,14]])
  const [part]=rows[0].parts
  assert.equal(part.description,'')
  assert.deepEqual(part.choices,[
    {key:'A',text:'询问',detail:'ａ．打听旧事\nｂ．另寻他路\n奖励：船票'},
    {key:'B',text:'离开',detail:'回城\n奖励：门票'}
  ])
  assert.equal(rows[1].parts[0].choices[1].detail,'奖励：干粮')
})

test('an explicit declaration or visit can introduce an A/B pair without a branch label',()=>{
  const rows=eventSections(['事件：竹屋','','// 备注','A.进入','B.离开','渡口','第二次 ？','（Ａ）前行','（Ｂ）退回'])
  assert.deepEqual(rows.map(r=>[r.name,r.from,r.to,r.parts[0].choices.length]),[['竹屋',0,4,2],['渡口',5,8,2]])
  assert.equal(rows[1].parts[0].scene,'第二次 ？')
})

test('examples, branch notes, orphan choices and prose do not turn into events or extend valid ones',()=>{
  const body=['分支一：A.保留','B.放弃']
  for(const lines of [['写作安排','A.修改','B.讨论'],['测试事项',...body],['支线一：',...body],['奖励：海螺',...body],
    ['外出','分支一：A.保留',null,'B.放弃'],['示例：','事件：试写',...body],['样例：','旅店','选项1-住宿：扣费','选项2-离开：不扣费']])
    assert.deepEqual(eventSections(lines),[],JSON.stringify(lines))
  const rows=eventSections(['事件：河流',...body,'支线：','只是说明','示例：','事件：试写',...body,'','事件：水井',...body])
  assert.deepEqual(rows.map(r=>[r.name,r.from,r.to]),[['河流',0,2],['水井',10,12]])
})

test('the outline handoff only accepts actual choice syntax, not structured option prose',()=>{
  for(const s of ['选项 １－接受：扣费','分支一： Ａ ． 继续','分支一：','（Ｂ） 离开'])
    assert.equal(eventChoiceStart(s),true,s)
  for(const s of [null,'','说明','选项：阅读：获得3金币','选项：花费三枚金币；离开','选项1-接受','分支2：A=） a.继续'])
    assert.equal(eventChoiceStart(s),false,String(s))
})

test('an unpunctuated sentence before a branch does not steal its stage or split the chain',()=>{
  const body=['分支一：A.看看','B.离开']
  const [row,...rest]=eventSections(['航行事件链','第一层','登船：','遇到旅人',...body,
    '第２层－下船',...body,'第三层：回家',...body,'奖励：明信片'])
  assert.deepEqual(rest,[])
  assert.equal(row.name,'航行事件链')
  assert.deepEqual(row.parts.map(p=>[p.name,p.from,p.to,p.description]),[
    ['登船',2,5,'遇到旅人'],['下船',6,8,''],['回家',9,12,'']
  ])
  assert.equal(row.parts[2].choices[1].detail,'奖励：明信片')
})

test('a trailing checklist, floor or side story is not an option outcome',()=>{
  const body=['分支一：A.看看','B.离开']
  for(const tail of [['','写作安排','A.修改','B.讨论'],['支线事件：灵感','A.查看','B.放弃'],['第二层','某句记录。']]){
    const rows=eventSections(['事件：海风',...body,...tail])
    assert.deepEqual(rows.map(r=>[r.name,r.from,r.to]),[['海风',0,2]])
    assert.equal(rows[0].parts[0].choices[1].detail,'')
  }
  for(const title of ['待办列表','测试事项','设计说明','举例','备忘录'])
    assert.deepEqual(eventSections([title,...body]),[],title)
  assert.deepEqual(eventSections(['事件：空白','分支一：','只是普通说明。']),[])
})

test('unresolved or ambiguous parent references do not create top-level choices or links',()=>{
  for(const lines of [['分支二：Ｃ＝） ａ．看看','ｂ．返回'],['A.另一项','A继续：奖励：明信片']]){
    const [row]=eventSections(['事件：小屋','分支一：A.留宿','B.退出',...lines])
    const [part]=row.parts
    assert.deepEqual(part.choices.map(c=>c.key),lines[0].startsWith('A.')?['A','B','A']:['A','B'])
    assert.ok(part.choices.every(c=>!c.detail&&!('target' in c)))
    assert.match(part.description,/奖励：明信片|ａ．看看\nｂ．返回/)
  }
})

test('a lower-case sublist after a sentence is not a checklist, and branch two is not a new event',()=>{
  const rows=eventSections(['事件：海风','分支一：A.看看','B.离开','分支二：A=）','两种道路','a.走','b.停','奖励：海螺',
    '渡口','分支：A.过河','B.原路返回','A继续：坐船'])
  assert.deepEqual(rows.map(r=>[r.name,r.from,r.to]),[['海风',0,7],['渡口',8,11]])
  assert.equal(rows[0].parts[0].choices[0].detail,'两种道路\na.走\nb.停\n奖励：海螺')
  assert.equal(rows[1].parts[0].choices[0].detail,'坐船')
  assert.deepEqual(eventSections(['两种道路','分支二：A.先走','B.后走']),[])
})
