import assert from 'node:assert/strict'
export const sizes=['1440x1000','2508x1302','1440x600','440x620']
export const contents={cards:['','卡牌'],powers:['pw','状态'],relics:['rl','遗物'],potions:['pt','药水'],events:['ev','事件'],enchantments:['en','附魔']}
export function referenceCases(){
 const rows=[]
 function group(key,tab,label,suite,states,sub=''){
  for(const [state,expected,control,source,fixture='mixed'] of states){
   const id=tab+'-'+state
   const referenceMode=['src','kb'].includes(key)?'t7':control.startsWith('~')?'nearest':'exact'
   const sample=key==='verify'?'empty':key==='set'||id==='ai-form'||id==='ai-logs'?'code':['git','rel'].includes(key)||id==='ai-result'?'design':fixture
   rows.push({id,key,tab,label,sub,state,expected,fixture:sample,referenceMode,control:control.replace(/^~/,''),source:source||id,suite:source==='self'?'acceptance':suite,action:label+' → '+expected})
  }
 }
 group('start','start','启动','acceptance',[['first','首次打开','~start','self','empty'],['invalid','失效工程','start','self','empty'],['new','新建工程','new','self','empty']])
 group('overview','overview','概览','project',[['mixed','已有工程','keep'],['empty','空工程','new',null,'empty'],['migration','切换基础库','open'],['cancel','取消切换','cancel','self'],['confirm','确认切换','confirm','self'],['return','返回概览','return','self']])
 group('character','character','角色','project',[['code','已有角色','has',null,'code'],['empty','无角色','none',null,'empty'],['mixed','混合来源','~has','self']])
 for(const [tab,[sub,label]] of Object.entries(contents)){
  const states=[['library','内容库','lib','self','code'],['detail','代码只读详情',sub?'~lib':'code','self','code'],['edit','编辑预设','edit',tab+'-import','code'],['conflict','文件冲突','~lib',tab+'-1440x1000'],['empty','空库','~lib',null,'empty']]
  if(['cards','relics','potions'].includes(tab))states.push(['pool',label+'池','~lib'])
  group(sub?'content':'cards',tab,label,'content',states,sub)
 }
 for(const [tab,label,ids] of [['ancients','先古',['a1','a2']],['monsters','怪物',['m3','m1','m2','m4']],['orbs','充能球',['o1','o2']]]){
  group('list',tab,label,'design',ids.map((id,i)=>[id,i===0?'具体条目':id.startsWith('m')&&i<3?'规则 '+id:'另一条目 '+id,id,i===0?'list-'+tab:id==='m1'?'list-rule':'self','design']),label)
 }
 group('doc','doc','设计文档','design',[['writing','写作','doc',null,'design'],['review','提取复核','rev',null,'design'],['empty','空文档','~doc',null,'empty'],['concept','概念','~doc',null,'empty']])
 group('code','code','代码结构','design',[['files','机制与代码','code','self','design'],['flow','流程图','flow',null,'design'],['unclassified','未归类','~code',null,'code'],['empty','空流程图','~flow','flow-empty','empty']])
 group('kw','kw','词条','design',[['keywords','关键词','kw','self','design'],['protected','引用保护','~kw'],['tips','提示','tp'],['values','动态数值','dv']])
 group('verify','verify','验证','workflows',[['fail','编译失败','no'],['idle','未编译','idle'],['running','编译中','run'],['pass','编译通过','ok'],['cancelled','已取消','~idle']])
 group('ai','ai','AI 分析','workflows',[['form','新问题','new'],['result','分析结果','res'],['logs','操作记录','~new']])
 group('git','git','Git 仓库','workflows',[['remote','已关联远端','remote'],['none','无仓库','none'],['local','仅本地','local']])
 group('rel','rel','发布','workflows',[['after','切换后','sw'],['before','切换前','same']])
 group('preview','preview','预览并写入','workflows',[['conflict','冲突预览','~pre'],['before','写入前','pre'],['report','写入后','post']])
 group('set','set','工程设置','workflows',['manifest','dependencies','languages','game','remove','editor'].map((id,i)=>[id,['清单','依赖','语言','游戏','移除','编辑器'][i],i?'~':'']))
 for(const [tab,label,state,title] of [['src','源码区','search','搜索'],['kb','知识库','chapter','章节']])group(tab,tab,label,'baseline',[['home','首页','',tab,'code'],[state,title,'',tab+'-'+state,'code']])
 return rows
}
export function matrixCompleteness(rows){
 const ids=new Set(),required=new Map(referenceCases().map(r=>[r.id,r]))
 for(const row of rows){
  assert(!ids.has(row.id),'重复 '+row.id)
  assert.deepEqual(row,required.get(row.id),'未知或不匹配 '+row.id)
  ids.add(row.id)
 }
 for(const id of required.keys())assert(ids.has(id),'缺失 '+id)
}
