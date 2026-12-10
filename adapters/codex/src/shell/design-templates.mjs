import {names,templates} from './design-model.mjs'
import {KIND_REQUIREMENTS} from '../../../../design.js'

const fields={
  角色:['类名','最大生命','初始金币','性别','颜色','描述'],
  卡牌:['类名','费用','类型','稀有度','目标','效果','升级','关键词','卡池'],
  状态:['类名','状态类型','叠层方式','实例类型','描述'],
  遗物:['类名','稀有度','效果','风味'],
  药水:['类名','稀有度','使用方式','目标','效果'],
  事件:['类名','幕','描述','选项'],
  附魔:['类名','描述','额外文本','显示数值'],
  机制:['触发条件','执行时机','规则','影响对象','例外与限制','关联内容'],
  先古:['出现条件','出现率与次数','选项池与权重','遗物奖励','首次对话','再次对话','角色专属对话'],
  怪物:['遭遇与章节','生命与进阶','招式与伤害','行动循环','关联规则'],
  充能球:['被动时机','被动效果与数值','激发效果与数值','集中影响','引导来源','加入随机球池']
}
export const ruleTemplates=templates.filter(k=>Object.keys(KIND_REQUIREMENTS).some(kind=>names[kind]===k))
export const aiTemplates=templates.filter(k=>!ruleTemplates.includes(k))
export function insertTemplate(text,offset,kind){
  if(!Object.hasOwn(fields,kind))throw Error('未知模板类型')
  const left=text.slice(0,offset),right=text.slice(offset)
  const gap=!left||left.endsWith('\n\n')?'':left.endsWith('\n')?'\n':'\n\n'
  const start=left+gap+'## '+kind+'\n### '
  const block=fields[kind].map(label=>label+'：').join('\n')
  // The rule parser treats plain paragraphs below a heading as part of that entry.
  const needsBoundary=right.trim()&&!/^#{1,2}\s+\S/.test(right.trimStart())
  const end=needsBoundary?'\n\n## 备注\n':right&&!right.startsWith('\n')?'\n\n':'\n'
  return {text:start+'\n'+block+end+right,caret:start.length}
}
