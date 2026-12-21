// Keep the six upstream forms authoritative. Extra controls belong inside
// their form and preview rather than in a second editor with a second draft.
export function fullForms(input,replaceOne){
  let body=input
  for(const type of ['Card','Power','Relic','Potion','Enchantment','Event']){
    const start=body.indexOf('    function '+type+'PresetForm({ ')
    const end=body.indexOf('\n    function ',start+1)
    if(start<0||end<0)throw Error('Missing full form: '+type)
    let form=body.slice(start,end)
    const inject=(key,find,replace)=>{form=replaceOne(form,find,replace,type+' form '+key)}
    form=form.replace(/h\(FieldRow, \{ label: (t\('[^']+'\)) \}, h\(SelectInput, \{ /g,
      (match,label)=>match.replace('h(SelectInput,','h(studio?.select || SelectInput,')+"'aria-label': "+label+", ")
    inject('slots','PresetForm({ ','PresetForm({ studio, ')
    // Only localized copy is eligible. Semantic JSON, identifiers and other
    // textareas must continue to use their original controls unchanged.
    const labels={Card:['field.customText'],Power:['field.description','power.smartDescription','power.remoteDescription'],
      Relic:['field.flavor'],Potion:[],Enchantment:['enchant.extraCardText'],Event:['event.pageDescription','event.optionDescription']}
    for(const label of labels[type])inject(label,"h(FieldRow, { label: t('"+label+"')",
      "h(studio?.formatField || FieldRow, { label: t('"+label+"')")
    if(['Card','Relic','Potion','Enchantment'].includes(type))
      inject('formatted description',/h\('textarea', (?=\{\s*className: 'ms2-input ms2-textarea ms2-descText', rows: \d+, value: (?:draft\.)?description \|\| '')/g,
        "h(studio?.formatArea || 'textarea', ")
    inject('controls',"h('div', { className: 'ms2-formActions' },",
      "studio ? studio.extra : h('div', { className: 'ms2-formActions' },")
    inject('preview',"h('aside', { className: 'ms2-presetSide' },",
      m=>m+'\n          studio?.preview,')
    if(type==='Power')inject('duration',"h(ImageInput, { label: t('power.icon'),",
      m=>'studio?.duration,\n            '+m)
    if(type==='Event'){
      // Do not normalize on each keystroke: that can silently move dangling
      // references to END and strip the original option effects.
      inject('graph','const event = normalizeEventDraft(draft)',
        'const event = studio && draft.stages?.length ? draft : normalizeEventDraft(draft)')
      inject('reserved targets','while (event.stages.some((stage) => stage.id === id))',
        'while (event.stages.some(stage => stage.id === id || stage.options?.some(option => option.target === id)))')
      inject('stage id',"className: 'ms2-eventStage'","className: 'ms2-eventStage', id: studio && 'ct-stage-'+stageIndex")
      inject('option id',"className: 'ms2-eventOptionRow'","className: 'ms2-eventOptionRow', id: studio && 'ct-option-'+stageIndex+'-'+optionIndex")
      inject('remove option','onClick: () => setStage(stageIndex, { options: stage.options.filter',
        "'aria-label': '删除选项', onClick: () => studio ? studio.removeOption(stage,option) : setStage(stageIndex, { options: stage.options.filter")
      inject('target',"value: option.target || 'END', options: event.stages.map((entry) => entry.id)",
        "value: studio ? option.target || '' : option.target || 'END', options: [...(studio && !event.stages.some(s=>s.id===option.target) ? [option.target || ''] : []),...event.stages.map((entry) => entry.id)]")
      inject('missing target',"labels: Object.fromEntries(event.stages.map","labels: { [option.target || '']: '失效 · '+(option.target || '未指定'), ...Object.fromEntries(event.stages.map")
      inject('target labels','entry.id])), onChange: (change) => setOption','entry.id])) }, onChange: (change) => setOption')
    }
    if(type==='Potion'){
      inject('live description','(draft.description || generated)',"(generated || draft.description || '')")
      inject('usage',"value: draft.usage || 'CombatOnly'","value: draft.usage")
      inject('target',"value: draft.target || 'Self'","value: draft.target")
    }
    if(type==='Card'||type==='Relic')inject('references',"h('p', { className: 'ms2-hint' }, t('card.hoverTipsHint')),",
      m=>m+'\n              studio?.tips,')
    if(type==='Card')inject('referenced power',"h(SelectInput, { value: power.name || ''",
      "h(studio?.select || SelectInput, { 'aria-label': t('card.powerName'), value: power.name || ''")
    if(type==='Relic'){
      inject('powers','return [...names].sort()',
        'for(const p of studio?.powers || [])if(p.className)names.add(p.className)\n        return [...names].sort()')
      inject('power changes','}, [project.powers])','}, [project.powers, studio?.powers])')
    }
    body=body.slice(0,start)+form+body.slice(end)
  }
  return body
}
