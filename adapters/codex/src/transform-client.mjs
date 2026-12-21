import {fullForms} from './full-forms.mjs'
import {transformCardFit} from './card-fit.mjs'
import {transformVanillaCard} from './vanilla-card.mjs'
import {readerBindings} from './reader-bindings.mjs'
import {withRelicTiming} from './relic-scan.mjs'
import { studioName, studioVersion } from './branding.mjs'

function replaceOne(source, pattern, replacement, label) {
  let count = 0
  const output = source.replace(pattern, (...args) => { count++; return typeof replacement === 'function' ? replacement(...args) : replacement })
  if (count !== 1) throw new Error('Unsupported upstream client anchor: ' + label + ' (' + count + ')')
  return output
}

export function transformClient(input, topics = [],catalog='', version = studioVersion) {
  const source = input.replace(/\r\n/g, '\n')
  const start = source.indexOf("    const NS = 'modStudio'")
  const end = source.lastIndexOf("    return {\n      inject: ['slots', 'locale'],")
  if (start < 0 || end <= start || !source.includes('function assetUrl(relative)')) throw new Error('Unsupported upstream client wrapper anchor.')
  let body = withRelicTiming(source.slice(start,end),'function generateRelicDescription(', 'function resolveLocalConditional(', 'relic')
  body=replaceOne(body,/disabled: !isValidClass\(draft.className\)(?=, onClick: onSave [^\n]+relic\.saveToLibrary)/g,
    "disabled: !isValidClass(draft.className)||!draft.rarity||!['turn-start','combat-victory','pickup'].includes(draft.timing)",'relic required choices')
  body=replaceOne(body,/options: RELIC_RARITIES, labels: RARITY_LABEL,/g,
    "options: draft.rarity ? RELIC_RARITIES : ['', ...RELIC_RARITIES], labels: {...RARITY_LABEL,'':'选择稀有度'},",'relic rarity selection')
  body=replaceOne(body,/options: \['turn-start', 'combat-victory', 'pickup'\], labels: TIMING_LABEL,/g,
    "options: [...(draft.timing?[]:['']),'turn-start','combat-victory','pickup'], labels: {...TIMING_LABEL,'':'选择触发时机','combat-victory':'战斗胜利'},",'relic timing selection')
  for(const field of ['descriptionPlain','descriptionRich']){
    body=replaceOne(body,`String(card.uid || '').startsWith('impl:') && (card.${field}`,
      `(String(card.uid || '').startsWith('impl:') || (card.file && !card.uid)) && (card.${field}`,'localized card preview '+field)
  }
  body=replaceOne(body,'    function richCardText(card, upgraded) {',
    match=>match+"\n      if (card.studioPreview === true || (card.file && !card.uid && typeof card.descriptionRich === 'string')) return (upgraded ? card.descriptionUpgradedRich : card.descriptionRich) || ''",'card detail preview')
  body=replaceOne(body,/text = resolveLocalConditional\(text, '\{InCombat:', false\)/g,
    match=>match+"\n      text = resolveLocalConditional(text, '{IsTargeting:', false)",'untargeted card preview')
  // In-memory image supplied by the crop dialog only. Never interpret an
  // arbitrary preset path as a URL or register the canvas in the asset cache.
  body=replaceOne(body,'function GameCard({ t, card, size', 'function GameCard({ t, card, croppedArt, size','card art preview prop')
  body=replaceOne(body,'const artSrc = art ? assetUrl(art) : defaultCardArtUrl()', "const artSrc = typeof croppedArt==='string'&&croppedArt.startsWith('data:image/png;base64,') ? croppedArt : art ? assetUrl(art) : defaultCardArtUrl()", 'card art preview window')
  // inverseDiff changes the comparison direction, not the number's sign.
  body=replaceOne(body,/      if \(\/inverseDiff\/i.test\(modifier\)\) return paint\(-value\)\n/g,'','inverseDiff sign')
  body = replaceOne(body,/h\('span', \{ className: 'ms2-gameArtLetter'[^\n]+/g,
    "(!art || /(?:^|[\\\\/])(?:testcard|placeholder|card[-_]default)\\.(?:png|jpe?g|webp|svg)$/i.test(art)) && h('span',{className:'ms2-placeholder',title:art||'未设置插画'},art?'占位图':'缺少插画'),",'placeholder')
  body = replaceOne(body,/h\('span', \{ className: 'ms2-gameCost'[^\n]+\n[^\n]+ms2-gameRarityDot[^\n]+/g,
    `!customFrame && card.rarity!=='Ancient' && h('img',{className:'ms2-portraitBorder',src:imageToken('frame','border-'+(type==='Attack'?'attack':type==='Power'?'power':'skill')),alt:''}),
        h('span',{className:'ms2-gameCost'},h('img',{className:'ms2-energyArt',src:card.bigEnergy?assetUrl(card.bigEnergy):imageToken('frame','energy'),alt:''}),h('b',null,cost)),`,'game textures')
  body = replaceOne(body,/h\('div', \{ className: 'ms2-gameBanner' \}, h\('span', \{ title \}, title\)\)/g,
    "h('div',{className:'ms2-gameBanner'},h('img',{src:frameUrl(card.rarity==='Ancient'?'ancient-banner':'banner'),alt:''}),h('span',{title,style:{fontSize:Math.min(8.6,69/(title.length+Number(upgraded)))+'cqw'}},title+(upgraded?'+':'')))",'game title')
  body = replaceOne(body,/h\('span', \{ className: 'ms2-gameTypeTag' \}, typeLabel\(type\)\)/g,
    "h('span',{className:'ms2-gameTypeTag'},h('img',{src:imageToken('frame','plaque'),alt:''}),h('b',null,typeLabel(type)))",'game type')
  body=replaceOne(body,/function cardDisplayCost\(card, upgraded\) \{\n      if \(card.costX\) return 'X'/g,
    match=>match+"\n      if (card.cost == null || String(card.cost).trim() === '' || !Number.isFinite(Number(card.cost))) return '?'",'unknown cost')
  body=replaceOne(body,/value: draft\.cost, onChange: \(event\) => set\(\{ cost: Number\(event\.target\.value\) \}\)/g,
    "value: draft.cost ?? '', onChange: (event) => set({ cost: event.target.value === '' ? null : Number(event.target.value) })",'full form cost')
  if (topics.length) {
    body = replaceOne(body, /function KnowledgePage\(\{ t \}\) \{\s*const topics = \[/g,
      match => match + "\n        { id: 'sts2-index', label: '教程目录', icon: 'book', group: 'STS2 Mod 基本知识库' },\n        { id: 'sts2-guide', label: '新手导读与速查', icon: 'book', group: 'STS2 Mod 基本知识库' },", 'tutorial navigation')
    body = replaceOne(body, /const \[topic, setTopic\] = useState\('basics'\)/g,
      "const [topic, setTopic] = useState('sts2-index')", 'knowledge start')
    body = replaceOne(body, /if \(topics\.some\(\(entry\) => entry\.id === id\)\) setTopic\(id\)/g,
      'if (' + JSON.stringify(topics) + '.includes(id) || topics.some(entry => entry.id === id)) setTopic(id)', 'chapter links')
    body = replaceOne(body, /className: 'ms2-knowledgeBody'/g,
      "key: topic, className: 'ms2-knowledgeBody'", 'chapter scroll reset')
  }
  body = replaceOne(body, /const picked = await pickDirectory\(\)\n          if \(picked\) await mount\(picked\)/g,
    "const picked = await pickDirectory('source')\n          if (picked) await mount(picked)", 'source picker purpose')
  body = replaceOne(body, /const pickDirectory = \(\) => \{/g,
    "const pickDirectory = (purpose = 'project') => {", 'picker request purpose')
  body = replaceOne(body, /if \(kind === 'browse'\) \{ setBrowsing\(true\); return \}/g,
    "if (kind === 'browse') { setBrowsing(purpose); return }", 'picker active purpose')
  body = replaceOne(body, /listDirectory: props\.listDirectory/g,
    'listDirectory: (target, signal) => props.listDirectory(target, signal, browsing)', 'picker directory scope')
  body = replaceOne(body, /return h\(Modal, \{ title: t\('directory.title'\), onClose \},/g,
    "return h(Modal, { title: t('directory.title'), onClose },\n        h('nav', { className: 'ms2-actionsRow', 'aria-label': t('directory.roots') }, (listing?.roots || []).map(entry => h('button', { type: 'button', className: 'ms2-btn tiny', key: entry.path, onClick: () => load(entry.path) }, entry.name))),", 'source drive navigation')
  body = replaceOne(body, /className: 'ms2-input', value: path, 'aria-label': t\('source.path'\)/g,
    "className: 'ms2-input', style: { flex: '1 1 18rem', minWidth: 0 }, value: path, 'aria-label': t('directory.path')", 'picker path input')
  body = replaceOne(body, /h\('button', \{ className: 'ms2-btn', type: 'submit' \}, t\('source.browse'\)\)/g,
    "h('button', { className: 'ms2-btn', type: 'submit' }, t('directory.go'))", 'picker navigate label')
  body = replaceOne(body, /const PROJECT_ACTIONS = new Set\(\[/g,
    "const PROJECT_ACTIONS = new Set(['entry-impl-batch-retry','entry-impl-batch-apply','entry-impl-batch-undo','entry-impl-batch-recover','entry-impl-batch-history','entry-fields-read','entry-fields-settings','entry-fields-preview','entry-fields-apply','entry-fields-auto','entry-fields-undo','entry-fields-notes','entry-fields-code-preview','entry-fields-code-apply','entry-test-read','entry-test-preview','entry-test-deploy','entry-test-restore','entry-test-log','entry-test-save','entry-test-fixed','entry-test-close','entry-test-reopen','entry-test-repair','entry-test-ai-plan','entry-test-ai-start','entry-test-ai-read','entry-test-ai-cancel','entry-impl-batch-plan','entry-impl-batch-start','entry-impl-batch-read','entry-impl-batch-resume','entry-impl-batch-repair','entry-impl-batch-cancel','entry-impl-plan','entry-impl-start','entry-impl-read','entry-impl-cancel','entry-impl-apply','entry-impl-undo','card-values-read','card-values-render','card-values-render-preset','card-values-preview','card-values-apply','card-values-undo','card-values-preset','entry-read','entry-preview','entry-apply','entry-design-copy','entry-undo','entry-recover','entry-ai-plan','entry-ai-start','entry-ai-read','entry-ai-cancel','review-ai-plan','review-ai-start','review-ai-read','review-ai-cancel','review-ai-pause','review-ai-resume','review-recognition','review-request','review-inspect','review-state','review-apply','review-recover','review-progress','review-complete','edit-buffer-read','edit-buffer-put','edit-buffer-remove','project-file-list','locale-fill','locale-coverage','sync-inspect','sync-apply','project-file-open','project-design-save','studio-settings','studio-manifest','compile-record', 'cancel-compile', 'project-file-read', 'project-record-read', 'project-record-append', 'pending-summary', 'ui-state', 'delete-character', 'delete-character-preset', 'replace-character', 'delete-card', 'parse-mechanisms', 'mechanism-plan', 'mechanism-write', 'pools', 'create-pool', 'delete-pool', 'compile-project', 'concept', 'concept-text', 'parse-concept', 'save-concept', 'clear-concept', 'project-settings', ", 'scoped actions')
  body = replaceOne(body, /api\('project-settings', settings\)/g,
    "api('project-settings', { ...settings, projectRoot: state.project.root })", 'settings project identity')
  body = replaceOne(body, /return new URL\(\x60api\/mod-studio\/asset\?path=\$\{encodeURIComponent\(clean\)\}\x60, document.baseURI\).href/g,
    "return imageToken('asset', clean, ACTIVE_PROJECT_ROOT)", 'asset')
  body = replaceOne(body, /return new URL\(\x60api\/mod-studio\/frame\?type=\$\{encodeURIComponent\(frame\)\}\x60, document.baseURI\).href/g,
    "return imageToken('frame', frame)", 'frame')
  body = replaceOne(body, /await fetch\(new URL\(API, document.baseURI\).href, \{[\s\S]*?\n        \}\)/g,
    'await callStudio(action, { ...(PROJECT_ACTIONS.has(action) ? { projectRoot: ACTIVE_PROJECT_ROOT } : {}), ...(payload || {}) })', 'api')
  body = replaceOne(body, /const NAV_GROUPS = \[[\s\S]*?\n    \]/g, 'const NAV_GROUPS = SHELL_NAV_GROUPS', 'shell navigation')
  body = replaceOne(body, /const renderTab = \(\) => \{/g, [
    'const editor = useLocalEditor(api,state?.root)',
    'const [inspectionRevision,refreshPending] = useState(0)',
    'const pending = usePending(api, state?.root, state?.scan?.scannedAt, state?.lastSync, dirty, saveState, drafts, state?.project?.library, inspectionRevision)',
    'const [transfer,setTransfer] = useState(null)',
    'const [focusFile,setFocusFile] = useState(null)',
    'const [previewKey,reloadPreview] = useState(0)',
    'const navigation=useNavigation(state?.root,tab,setTab)',
    'const reviewWarnings=useRef(new Set())',
    'useEffect(()=>{const warn=e=>{if(reviewWarnings.current.size){e.preventDefault();e.returnValue=true}};window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn)},[])',
    'useStudioTab(api,state,tab,navigation)',
    'const directory=useDesignFiles(api,state?.root,state?.scan?.scannedAt)',
    'const pageState=useMemo(()=>({...state,designFiles:directory.files}),[state,directory.files])',
    'const isCurrentProject=()=>renderedEpoch===projectEpoch.current && projectRoot.current===state?.root',
    'const beforeChange=async()=>{await navigation.flush();await flushDrafts()}',
    'const edits=useEditBuffer({api,state:pageState,renderedEpoch,isCurrentProject,navigate:navigation.navigate,publishSave:navigation.publishSave,beforeProjectChange:navigation.beforeProjectChange})',
    `const commitReview=async(action,payload)=>{
      if(operation.current||!isCurrentProject())throw Error('工程正在切换或保存，请稍后重试。')
      operation.current=true
      setBusy(true)
      try{
        await beforeChange()
        if(!isCurrentProject())throw Error('工程已切换。')
        const result=await api(action,{...payload,projectRoot:state.root})
        if(!mounted.current||!isCurrentProject()||result.root!==state.root)throw Error('工程已切换，请重新核对。')
        const loaded={...emptyDrafts(),...result.drafts}
        latestDrafts.current=loaded
        REVIEW_EPOCH=result.reviewEpoch
        revision.current+=1
        setDrafts(loaded)
        setState(result)
        refreshPending(x=>x+1)
        return result
      }finally{
        operation.current=false
        if(mounted.current)setBusy(false)
      }
    }`,
    "const openPreview=focus=>{if(tab==='preview')reloadPreview(x=>x+1);return edits.requestPreview(focus?.nativeEvent?undefined:focus)}",
    "const openAI = (text,images=[]) => setTransfer({root:state.root,images,text:'工程 '+state.project.modId+' · '+state.root+'\\n'+String(text)})",
    "const openFile = async (path,line,column) => { try { await api('project-file-open',{projectRoot:state.root,path,line,column}) } catch { setTransfer({root:state.root,text:state.root+'/'+path+(line?':'+line+':'+(column||1):''),path:true}) } }",
    // 删除卡牌：预设、代码或两者一起；宿主返回完整快照，按 acceptProject 重建状态。
    "const deleteCard = async (className, options = {}) => { const result = await runHostAction('delete-card', { className, confirm:true, preset: options.preset !== false, code: options.code !== false, drafts: latestDrafts.current }, '删除卡牌：' + className); if (!result) return null; if (result.project) acceptProject(result, { ...emptyDrafts(), ...(result.drafts || {}) }); else await loadState(); return result }",
    'const focusContent = (key,path) => {navigation.navigate(key,{file:path})}',
    'const designStats = useDesignCounts(api,pageState,tab)',
    'const shellContext = () => ({ dshRecognition:typeof __STUDIO_DSH_RECOGNITION__!=="undefined"&&__STUDIO_DSH_RECOGNITION__, cliRecognition:typeof __STUDIO_CLI_RECOGNITION__!=="undefined"&&__STUDIO_CLI_RECOGNITION__, desktopAI:typeof __STUDIO_DESKTOP_AI__!=="undefined"&&__STUDIO_DESKTOP_AI__, ruleReview:true, fieldSync:true, classSuggestions:true, testWorkflow:true, implementationEnabled:typeof __STUDIO_IMPLEMENTATION__!=="undefined"&&__STUDIO_IMPLEMENTATION__, commitReview, reviewWarnings:reviewWarnings.current, editor, Icon, api, Markdown, updateDrafts, images, acceptProject, loadImages, openAI, openFile, openPreview, previewKey, refreshPending, focusContent, focusFile:navigation.focus.file, importDesignPresets, designStats, designDocs:designStats.docs||drafts.design, legacy:()=>renderTab(true), readConsoleLogs:()=>readConsoleLogs().filter(x=>x?.projectRoot===state.root), useConsoleLogs, consoleActionLabel, consoleSummary, consoleDetail, contentTools: { CardPresetForm, PowerPresetForm, RelicPresetForm, PotionPresetForm, EventPresetForm, EnchantmentPresetForm, PoolsAndBatchPage, GameCard, keywordLibraryIndex, newSimple, newKeywordDraft, newVariableDraft, newTipDraft, newPower, newCard, newCharacter, defaultStarterCards, saveCharacterPreset, newRelic, derivedPools, normalizeEventDraft, normalizeCard, uid, uniqueClassName, generateCardDescription, generateRelicDescription, generatePotionDescription, generateEnchantmentDescription, plainCardText, KEYWORD_LABELS, RARITY_LABEL, TYPE_LABEL, CARD_TYPES, CARD_RARITIES, CARD_TARGETS, TARGET_LABEL_KEY, COMMON_POWERS, HOVER_TIP_OPTIONS, assetUrl }, ProjectSettingsCard, NewProjectModal, Modal, SourceAreaPage, STYLES, source, setSource, loadState, pickDirectory, error, setError, drafts, pending, changedItems:pending?.changedItems||[], state:pageState, setState, tab, setTab:navigation.navigate, navigate:navigation.navigate, back:navigation.back, canReturn:navigation.canReturn, focus:navigation.focus, view:navigation.view, beforeProjectChange:navigation.beforeProjectChange, publishSave:navigation.publishSave, scopedSave:navigation.status, scopedDirty:navigation.dirtyScopes, isCurrentProject, renderedEpoch, edits, retryDesignFiles:directory.retry, beforeChange, setProject, choose, rescan, compileProject, compiling, busy, dirty, saveState, setConfirmSync, setConfirmRemove, newProjectOpen, setNewProjectOpen, handleProjectCreated, t, projectRoot, compileId, lastAttempt, flushDrafts, setBusy, runHostAction, deleteCard })',

    'const renderTab = (legacy=false) => {',
    '  const shellPage = !legacy && renderShellPage(tab, shellContext()); if (shellPage) return shellPage',
  ].join('\n      '), 'shell dispatch')
  body = replaceOne(body, /if \(!state\.project\) \{\n        const sourceReady[\s\S]*?\n      \}\n\n      return h\('section'/g,
    "if (!state.project) { return h(StartScreen, shellContext()) }\n\n      return h('section'", 'start screen')
  body = replaceOne(body, /h\('div', \{ className: 'ms2-headerActions' \},[\s\S]*?\n          \),/g,
    'h(ShellHeaderActions, shellContext()),', 'header menu')
  body = replaceOne(body, /const compileProject = async \(\) => \{/g,
    "const compileId = useRef(null), lastAttempt = useRef(null)\n      const compileProject = async () => {\n        if (compileId.current) return\n        compileId.current = crypto.randomUUID(); lastAttempt.current = compileId.current", 'compile identity')
  body = replaceOne(body, /api\('compile-project', \{ projectRoot: projectRoot.current \}\)/g,
    "api('compile-project', { projectRoot: projectRoot.current, compileId: compileId.current })", 'compile request')
  body = replaceOne(body, /if \(mounted.current\) setCompiling\(false\)/g,
    'compileId.current = null; if (mounted.current) setCompiling(false)', 'compile cleanup')
  body = replaceOne(body, /key, type: 'button', className: .ms2-navItem/g,
    "key, title: t('tab.' + key), 'aria-label': t('tab.' + key), type: 'button', className: " + String.fromCharCode(96) + 'ms2-navItem', 'navigation label')
  body = replaceOne(body, /h\('span', null, t\(.tab\.\$\{key\}.\)\)\)\),/g,
    "h('span', null, t('tab.' + key)), group.label === 'nav.content' ? h('small', null, shellCount(state, drafts, key, designStats)) : null)),", 'navigation counts')
  body = replaceOne(body, /function ProjectSettingsCard\(\{ t, project, onSave \}\)/g,
    'function ProjectSettingsCard({ t, project, onSave, onLibraryChange })', 'settings migration')
  body = replaceOne(body, /onChange: \(event\) => changeLibrary\(event.target.value\)/g,
    'onChange: (event) => (onLibraryChange || changeLibrary)(event.target.value)', 'settings change')
  body = replaceOne(body, /function KnowledgePage\(\{ t \}\)/g,'function KnowledgePage({ t, initialTopic })','knowledge target')
  if (topics.length) body = replaceOne(body, /const \[topic, setTopic\] = useState\('sts2-index'\)/g,
    "const [topic, setTopic] = useState(initialTopic || 'sts2-index')", 'knowledge initial topic')
  body = replaceOne(body, /if \(tab === 'knowledge'\) return h\(KnowledgePage, \{ t \}\)/g,
    "if (tab === 'knowledge' || tab === 'migration-guide') return h(KnowledgePage, { t, key:tab, initialTopic: tab === 'migration-guide' ? (navigation.focus.topic==='sts2-t072'?'sts2-t072':'sts2-t073') : null, onReturn:tab==='migration-guide'?navigation.back:null })", 'migration guide')
  body = replaceOne(body, /function NewProjectModal\(\{ t, onClose, pickDirectory, onCreated \}\)/g,
    'function NewProjectModal({ t, onClose, pickDirectory, onCreated, beforeCreate, openCreated })','new project save hook')
  body = replaceOne(body, /const result = await api\('create-project', \{/g,
    "await beforeCreate?.()\n          const result = await api('create-project', {",'save before create')
  body = replaceOne(body, /return h\(Modal, \{ title: t\('project.newTitle'\), onClose, wide: true \},\n        h\('div', \{ className: 'ms2-form' \},/g,
    `const wizard = useRef(null)
      useLayoutEffect(() => {
        if (!busy) return
        const locked = []
        let node = wizard.current.closest('.ms2-modalBackdrop')
        while (node && !node.classList.contains('ms2-root')) {
          for (const sibling of node.parentElement.children) {
            if (sibling !== node && !sibling.inert) { sibling.inert = true; locked.push(sibling) }
          }
          node = node.parentElement
        }
        return () => { for (const sibling of locked) sibling.inert = false }
      }, [busy])
      return h(Modal, { title: t('project.newTitle'), onClose: busy ? () => {} : onClose, wide: true },
        h('div', { className: 'ms2-form', ref: wizard, inert: busy },`,'lock project during creation')
  body = replaceOne(body, /onCreated: handleProjectCreated,/g,
    'beforeCreate: beforeChange, openCreated: setProject, onCreated: handleProjectCreated,','creation guard')
  body = replaceOne(body, /projectRoot.current = result.project\?\.root \|\| null/g,
    'if (projectRoot.current !== (result.project?.root || null)) { setConfirmSync(false); setConfirmRemove(false); setTransfer(null); setFocusFile(null); lastAttempt.current = null }\n        projectRoot.current = result.project?.root || null','reset project confirmations')
  body=replaceOne(body,/h\(Icon, \{ name: icon, size: 16 \}\), h\('span', null, t\('tab.' \+ key\)\)/g, "h(PanelGlyph,{name:key}), h('span',null,t('tab.'+key))",'studio navigation icons')
  for(const action of ['set-project','clear-project']){
    const marker="await flushDrafts()\n          const result = await api('"+action+"'"
    if(body.split(marker).length!==2)throw Error('project switch anchor: '+action)
    body=body.replace(marker,marker.replace('flushDrafts','beforeChange'))
  }
  body=replaceOne(body,/onClick: \(\) => setTab\(key\)/g,"onClick: () => navigation.navigate(key)",'route navigation')
  body=replaceOne(body,/const terminalIds = new Set\(stages\.filter[\s\S]*?\n      return \{\n        \.\.\.event,/g,"return {\n        ...event,",'retain broken event references')
  body=replaceOne(body,/h\('span', \{ className: 'ms2-brandMark' \}, h\(Icon, \{ name: 'wand', size: 20 \}\)\)/g,"h('span',{className:'ms2-brandMark'},h(PanelGlyph,{name:'cards',size:22}))",'card logo')
  body = replaceOne(body, /runHostAction\('delete-character', \{ className, drafts:/g,
    "runHostAction('delete-character', { className, confirm: true, drafts:", 'confirmed character deletion')
  // Keep the original project actions and confirmation modal, hand presentation to the reference view.
  body=replaceOne(body,/function CharacterPage\(\{ t, character,/g,'function CharacterPage({ t, contentExtra, character,','character controller')
  const cardStart=body.indexOf('      const colorStyle = projectCharacter?.nameColor')
  const cardEnd=body.indexOf("        deleteResult ? h('section'",cardStart)
  if(cardStart<0||cardEnd<0)throw Error('Unsupported character controller')
  body=body.slice(0,cardStart)+
    "      return h(React.Fragment,null, React.cloneElement(contentExtra,{update,applyProject,onCreate,expanded,setExpanded,openDelete:()=>{setDeleteResult(null);setConfirmDelete(true)}}),\n"+
    body.slice(cardEnd)
  body = replaceOne(body, /const result = await api\('sync'\)[\s\S]*?\n      \}/g,
    "openPreview()\n      }",'preview before single generation')
  // Capture the caller before awaiting the host. A late reply must not be attributed to a new project.
  body = replaceOne(body, /function consoleDetail\(entry\)/g, 'function consoleDetail(entry, t = key => zh[key] || key)', 'log detail locale')
  body = replaceOne(body, /if \(!action \|\| CONSOLE_IGNORED_ACTIONS\.has\(action\)\) return/g,
    "if (!action || (level !== 'error' && CONSOLE_IGNORED_ACTIONS.has(action))) return",'include failed background operations')
  body = replaceOne(body, /function appendConsoleLog\(action, level, data\) \{/g,
    "function logForProject(projectRoot, action, level, data) {\n      if (level === 'success' && ['entry-impl-batch-retry','entry-impl-batch-apply','entry-impl-batch-undo','entry-impl-batch-recover','entry-impl-batch-history','entry-fields-read','entry-fields-settings','entry-fields-preview','entry-fields-apply','entry-fields-auto','entry-fields-undo','entry-fields-notes','entry-fields-code-preview','entry-fields-code-apply','entry-test-read','entry-test-preview','entry-test-deploy','entry-test-restore','entry-test-log','entry-test-save','entry-test-fixed','entry-test-close','entry-test-reopen','entry-test-repair','entry-test-ai-plan','entry-test-ai-start','entry-test-ai-read','entry-test-ai-cancel','entry-impl-batch-plan','entry-impl-batch-start','entry-impl-batch-read','entry-impl-batch-resume','entry-impl-batch-repair','entry-impl-batch-cancel','entry-impl-plan','entry-impl-start','entry-impl-read','entry-impl-cancel','entry-impl-apply','entry-impl-undo','card-values-read','card-values-render','card-values-render-preset','card-values-preview','review-ai-start','review-ai-pause','review-ai-resume','entry-ai-read','entry-ai-plan','entry-preview','entry-read','review-ai-plan','review-ai-read','review-recognition','review-state','compile-record','project-record-read','pending-summary','ui-state','edit-buffer-read'].includes(action)) return",'omit routine reads')
  // Keep the revision of the library actually displayed, not a revision
  // from an unrelated read or scan. Queued snapshots retain their own.
  body = replaceOne(body, /let ACTIVE_PROJECT_ROOT = null/g,
    'let ACTIVE_PROJECT_ROOT = null, REVIEW_EPOCH', 'review library revision')
  body = replaceOne(body, /latestDrafts.current = loaded/g,
    'latestDrafts.current = loaded\n        REVIEW_EPOCH = result.reviewEpoch', 'accept library revision')
  body = replaceOne(body, /saveQueue.current\(\{ drafts: latestDrafts.current,/g,
    'saveQueue.current({ reviewEpoch: REVIEW_EPOCH, drafts: latestDrafts.current,', 'snapshot revision')
  body = replaceOne(body, /drafts: snapshot.drafts, projectRoot: snapshot.root/g,
    'drafts: snapshot.drafts, projectRoot: snapshot.root, reviewEpoch: snapshot.reviewEpoch', 'submit revision')
  body = replaceOne(body, /async function api\(action, payload\) \{/g,
    match=>match+"\n      if(payload?.drafts)payload={reviewEpoch:REVIEW_EPOCH,...payload}",'bind library writes')
  body = replaceOne(body, /async function api\(action, payload\) \{/g,
    match=>match+"\n      const appendConsoleLog = action.startsWith('collab-') || action.startsWith('b2-art-') ? ()=>{} : logForProject.bind(null, payload?.projectRoot || ACTIVE_PROJECT_ROOT)",'capture log project')
  body = replaceOne(body, /persistConsoleLogs\(\[entry, \.\.\.readConsoleLogs\(\)\]\)/g,
    "persistConsoleLogs([{...entry,projectRoot}, ...readConsoleLogs()])",'project log identity')
  body = replaceOne(body, /h\('fieldset', \{ className: 'ms2-body'/g,
    "transfer && h(Transfer,{Modal,api,request:transfer,root:state.root,onClose:()=>setTransfer(null)}),\n            h('fieldset', { className: 'ms2-body'",'AI consent')
  body = replaceOne(body, /h\('div', \{ className: 'ms2-fields' \},\n            h\(FieldRow, \{ label: t\('project.name'\)[\s\S]+?(?=          error \? h\('p', \{ className: 'ms2-errorText')/g,
    fields=>{
      const index=name=>fields.indexOf("            h(FieldRow, { label: t('project."+name+"')")
      const marks=['namespace','parentDir','gameInstall','library','gameVersion'].map(index)
      if(marks.some((n,i)=>n<0||i>0&&marks[i-1]>=n))throw Error('Unsupported new project fields')
      const [ns,dir,game,lib,version]=marks
      const target=fields.lastIndexOf("          h('p', { className: 'ms2-hint' }, ")
      if(target<version)throw Error('Unsupported target path')
      return fields.slice(0,ns)+fields.slice(dir,game)+fields.slice(lib,version)+'          ),\n'+fields.slice(target).replace("'ms2-hint' }, ","'ms2-hint' }, !form.parentDir.trim() ? '请选择父目录，创建后将自动打开工程。' : !validModId ? '请填写有效的 Mod ID。' : !validNamespace ? '请在更多选项中检查命名空间。' : form.library !== 'none' && !form.gameVersion ? '请在更多选项中选择游戏版本。' : ")+
        "          h('details',{className:'wf-more'},h('summary',null,'更多选项'),h('div',{className:'ms2-fields'},\n"+
        fields.slice(ns,dir)+fields.slice(game,lib)+fields.slice(version,target)+'          ),\n'
    },'new project groups')
  body=replaceOne(body,/setNotice\(result.passed \? t\('overview.compileOk'\) : t\('overview.compileFail'\)\)/g,"setNotice(result.passed ? t('overview.compileOk') : null)",'success notice')
  // The upstream store and dialog controllers remain mounted. Use the reference shell once.
  body=replaceOne(body,/return h\('section', \{ className: 'ms2-root' \},\n        h\('style', null, STYLES\),\n        h\('header', \{ className: 'ms2-header' \},[\s\S]*?h\('main', \{ className: 'ms2-main' \},/g,
    "return h('section',{className:'ms2-root prototype-shell'},\n        h('style',null,STYLES), h(ProtoHeader,shellContext()),\n        h('div',{className:'shell ms2-shell'},h(ProtoNav,{ctx:shellContext(),count:key=>shellCount(state,drafts,key,designStats)}),h('div',{className:'ms2-main mainf'},",'prototype shell')
  body=replaceOne(body,/const setProject = async \(root\) => \{/g,'const setProject = async (root, relocateFrom) => {','relocation argument')
  body=replaceOne(body,/await api\('set-project', \{ root \}\)/g,"await api('set-project', { root, ...(relocateFrom ? { relocateFrom } : {}) })",'relocation request')
  body=replaceOne(body,/setManualOpen\(false\); setManual\(''\)\n          if \(result.project\?\.root\) loadImages\(\)\n        \} catch/g,"setManualOpen(false); setManual('')\n          if (result.project?.root) loadImages()\n          return true\n        } catch",'successful open')
  body=replaceOne(body,/openAfterCreate: true,\n          \}\)\n          onCreated/g,
    "layout:form.layout || layoutDefaults(), openAfterCreate: form.openAfterCreate !== false,\n          })\n          if (!result.opened && result.root) { setCreated(result); return }\n          onCreated",'create without switching')
  body=replaceOne(body,/const wizard = useRef\(null\)/g,
    "const [created,setCreated] = useState(null)\n      const wizard = useRef(null)",'creation receipt')
  body=replaceOne(body,/return h\(Modal, \{ title: t\('project.newTitle'\), onClose: busy/g,
    `if (created) return h(Modal,{title:'工程已创建',onClose:busy?()=>{}:onClose},
        h('div',{className:'ms2-form',ref:wizard},
          h('p',{style:{overflowWrap:'anywhere'}},created.root),
          h('p',{className:'ms2-hint'},'当前工程未切换。可稍后从最近工程打开。'),
          (error||created.openError)&&h('p',{className:'ms2-errorText'},error||created.openError),
          h('div',{className:'ms2-modalActions'},
            h('button',{type:'button',className:'ms2-btn',disabled:busy,onClick:onClose},'完成'),
            h('button',{type:'button',className:'ms2-btn accent',disabled:busy,onClick:async()=>{
              setBusy(true)
              try{if(await openCreated(created.root))onClose();else setError('打开失败，请确认目录可用后重试。')}
              finally{setBusy(false)}
            }},'立即打开'))))
      return h(Modal, { title: t('project.newTitle'), onClose: busy`,'creation receipt dialog')
  body=replaceOne(body,/h\('p', \{ className: 'ms2-hint' \}, !form.parentDir.trim\(\) \? [^\n]+/g,
    `h(LayoutPicker,{form,set,busy}),h('div',{className:'ms2-actionsRow'},
            h(Check,{label:'创建后打开工程',checked:form.openAfterCreate!==false,onChange:value=>set({openAfterCreate:value})}),
            h('button',{type:'button',className:'ms2-btn tiny',disabled:!defaults?.defaultParent,onClick:()=>set({parentDir:defaults.defaultParent})},'使用工作区')),
          h('p',{className:'ms2-hint',style:{overflowWrap:'anywhere'}},
            !form.parentDir.trim()?'请选择父目录，可使用工作区以外的位置。':!validModId?'请填写有效的 Mod ID。':!validNamespace?'请在更多选项中检查命名空间。':form.library!=='none'&&!form.gameVersion?'请在更多选项中选择游戏版本。':
            '工程路径 · '+form.parentDir.trim().replace(/[\\\\/]+$/,'')+(form.parentDir.includes('\\\\')?'\\\\':'/')+(form.folderName.trim()||form.modId.trim())),
          h('p',{className:'ms2-hint'},'可直接输入其他磁盘的父目录，工作区保持不变。'),`,'creation path')
  body=replaceOne(body,/busy \? t\('project.creating'\) : t\('project.create'\)/g,"busy ? t('project.creating') : form.openAfterCreate===false?'仅创建':t('project.create')",'create only label')
  body=replaceOne(body,/t\('project.newHint'\)/g,"'创建基础工程、清单、入口类、目录与图标。'","creation hint")
  body=transformVanillaCard(body,replaceOne)
  body=fullForms(transformCardFit(body),replaceOne)
  body=readerBindings(body,replaceOne,catalog)
  body=body.replace('const STYLES = '+String.fromCharCode(96),'const LEGACY_STYLES = '+String.fromCharCode(96))
  return [
    "import {layoutDefaults} from './project-layout.mjs'", "import {LayoutPicker} from './shell/project-layout.mjs'",
    "import {ProtoNav,ProtoHeader} from './shell/prototype.mjs'",
    "import {StudioIcon as PanelGlyph} from './shell/studio-icons.mjs'",
    "import {useNavigation,useDesignFiles,useStudioTab} from './shell/navigation.mjs'",
    "import {useEditBuffer} from './shell/edit-buffer.mjs'",
    "import {useLocalEditor} from './shell/local-editor.mjs'",
    "import { useDesignCounts, Transfer, renderShellPage, StartScreen, usePending, shellCount, shellLabels } from './shell/pages.mjs'",
    "import { SHELL_NAV_GROUPS, startingCount } from './shell/model.mjs'",
    "import * as React from 'react'",
    "import { studioElement as h, callStudio, imageToken } from './client-bridge.mjs'",
    'const { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } = React',
    body,
    "const STYLES = '@layer dsh{'+LEGACY_STYLES+'}'",
    "Object.assign(zh, shellLabels); Object.assign(en, shellLabels)",
    `zh.title = ${JSON.stringify(studioName)}; en.title = 'Slay the Spire 2 Creation Studio'`,
    `zh.subtitle = ${JSON.stringify('杀戮尖塔 2 mod 工作区 · v' + version)}; en.subtitle = ${JSON.stringify('Slay the Spire 2 mod workspace · v' + version)}`,
    "Object.assign(zh, { 'directory.path': '目录路径', 'directory.go': '前往', 'directory.roots': '磁盘' })",
    "Object.assign(en, { 'directory.path': 'Directory path', 'directory.go': 'Go', 'directory.roots': 'Drives' })",
    "zh['noProject.body'] = '选择包含 project.godot 和 .csproj 的文件夹。草稿保存在当前工作区；按下「同步到代码」后才写入工程。'",
    "en['noProject.body'] = 'Choose the folder containing project.godot and .csproj. Drafts are saved in this workspace; explicit Sync writes code to the project.'",
    'export { StudioDirectoryPanel, zh, en }',
  ].join('\n')
}
