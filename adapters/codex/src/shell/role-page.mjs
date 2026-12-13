import {useLayoutEffect,useRef,useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {PI,ProtoPage} from './prototype.mjs'
import {titles} from './content-model.mjs'
import {field,select} from './content-ui.mjs'

const info=(label,value)=>h('div',{className:'role-fact'},h('span',null,label),h('strong',null,value==null||value===''?'—':value))
const genders={Neutral:'中性',Masculine:'男',Feminine:'女'}
export function RolePage({ctx,kind,mode,value:x,status,actions,disabled,diff,children,language}){
  const title=titles[kind]||'角色'
  const character=kind==='character'
  const name=(character?x.title:x.label)||x.className||x.key||'未命名'
  const verb=mode==='copy'?'以此新建':mode==='new'?'新建':'编辑'
  const anchor=useRef(null)
  useLayoutEffect(()=>{anchor.current?.closest('main')?.scrollTo(0,0)},[diff])
  return h(ProtoPage,{page:character?'content':'kw',className:'ct-page ct-editor ct-full ct-rolePage','data-role-kind':kind,'data-role-mode':mode},
    h('section',{className:'hero'},h('h2',null,title),h('p',null,ctx.state.project.modId)),
    h('div',{className:'bar3 ct-editActions',ref:anchor},
      h('b',{className:'ct-editTitle',title:name},verb+title+' · '+name),h('span',{className:'ct-spacer'}),actions),
    h('div',{className:'ms2-presetGrid'},
      h('div',{className:'ms2-presetMain'},
        status&&h('div',{className:'ms2-card role-status'},status),
        !diff&&h('fieldset',{disabled,className:'entry-stack role-fields'},
          h('div',{className:'ms2-card ms2-form'},
            h('div',{className:'ms2-cardTitle'},h(PI,{name:character?'user':'scroll',size:16}),title+(mode==='source'?'原文件':'预设')),children))),
      h('aside',{className:'ms2-presetSide ct-rolePreview','aria-label':title+'实时预览'},
       h('div',{className:'ms2-liveCard'},h('div',{className:'ms2-liveBody'},
        h('small',null,title+' · 实时预览'),language,
        h('h3',null,character&&/^#[a-f0-9]{6}$/i.test(x.color)&&h('i',{style:{backgroundColor:x.color}}),name),
        h('code',null,character?x.className:x.locKey||x.key),
        h('p',{className:'ms2-liveText'},x.description||'暂无说明'),
        character&&info('最大生命',x.maxHp),character&&info('初始金币',x.startingGold),
        character&&x.maxEnergy!=null&&info('最大能量',x.maxEnergy),
        character&&info('性别',genders[x.gender]||x.gender),
        character&&info('卡池',x.cardPool),character&&info('遗物池',x.relicPool),character&&info('药水池',x.potionPool),
        kind==='variables'&&info('默认数值',x.value),
        kind==='keywords'&&info('位置',x.position==='after'?'描述后':x.position==='before'?'描述前':'—'),
        kind==='keywords'&&info('行为',x.behavior==='display'?'只做显示':mode==='source'?'代码登记':'行为要手写'),
        kind==='keywords'&&x.levelVariableUid&&info('等级','可带等级'),
        kind==='tips'&&info('提示类型',x.mechanism?'机制提示':'概念提示'),
        x.mechanism&&info('关联机制',x.mechanism),
        mode!=='source'&&info('状态',x.enabled===false?'未启用':'启用'))))))
}
export const roleSection=(title,...contents)=>h('section',{className:'ms2-section'},
  h('div',{className:'ms2-sectionTitle'},title),h('div',{className:'ms2-fields'},...contents))

// Scanner fields are context, never write targets. Only entry-read can grant a control.
export function RoleSource({source,entry,fields,values,update,...props}){
  const kind=entry.kind,hero=kind==='character'
  const [selected,choose]=useState('')
  const locales=fields.filter(f=>f.key.startsWith('locale:'))
  const langs=[...new Set(locales.map(f=>f.key.split(':')[1]))]
  const lang=langs.includes(selected)?selected:langs.includes('zhs')?'zhs':langs[0]
  const current=f=>!f.readOnly&&Object.hasOwn(values,f.key)?values[f.key]:f.value
  // The project summary substitutes 80/99 for missing character properties.
  // The original-file preview must not present those placeholders as facts.
  const x=hero?{...source,maxHp:null,startingGold:null}:{...source}
  const numeric={StartingHp:'maxHp',StartingGold:'startingGold',MaxEnergy:'maxEnergy',DefaultValue:'value'}
  for(const f of fields){
    if(numeric[f.key])x[numeric[f.key]]=current(f)
    if(f.key.startsWith('locale:'+lang+':'))x[f.key.endsWith('.title')?hero?'title':'label':'description']=current(f)
  }
  const fixed=(label,value)=>field(label,h('input',{readOnly:true,value:value??'未识别',className:'ms2-input in2'}))
  const control=f=>{
    const props={value:current(f)??'',className:'ms2-input'+(f.type==='textarea'?' ms2-textarea':' in2'),'aria-label':f.label,'data-entry-field':f.key,
      onChange:e=>update(f.key,e.target.value)}
    const origin=[f.file,f.line&&'第 '+f.line+' 行'].filter(Boolean).join(' · ')
    return h('label',{key:f.key,className:'ct-field ms2-field'+(f.type==='textarea'?' s4 ms2-full':'')},
      h('span',{className:'ms2-label'},f.label),f.readOnly?h('span',null,(f.value??'未知')+' · 只读'):
        f.type==='textarea'?h('textarea',{...props,rows:4}):h('input',{...props,type:f.type}),
      h('small',{title:origin},f.reason||origin))
  }
  return h(RolePage,{...props,kind,mode:'source',value:x,
    status:h('div',null,h('b',null,'编辑原文件 · '+(entry.file||entry.key)),props.status),
    language:langs.length>1&&field('预览语言',select('预览语言',lang,langs,choose))},
    roleSection('基本信息',
      kind!=='tips'&&fixed('类名',x.className||x.holder),
      kind==='keywords'&&fixed('字段名',x.fieldName||x.field||x.code),
      !hero&&fixed('键名',x.key||entry.key),
      kind==='keywords'&&fixed('本地化键',x.locKey),
      kind==='keywords'&&fixed('位置',x.position==='after'?'描述后':x.position==='before'?'描述前':null),
      kind==='tips'&&fixed('提示类型',x.mechanism?'机制提示':'概念提示'),
      hero&&fixed('性别',genders[x.gender]||x.gender),hero&&fixed('主题色',x.color),
      ...fields.filter(f=>!locales.includes(f)).map(control)),
    hero&&roleSection('资源池与起始配置',fixed('卡池',x.cardPool),fixed('遗物池',x.relicPool),fixed('药水池',x.potionPool),
      fixed('起始牌',x.startingCards?.join('、')),fixed('初始遗物',x.startingRelics?.join('、'))),
    roleSection('名称与说明',...locales.map(control),
      !locales.some(f=>f.key.endsWith('.title'))&&fixed('名称',hero?x.title:x.label),
      !locales.some(f=>f.key.endsWith('.description'))&&fixed('说明',x.description)))
}
