// Adapt the two upstream read-only views without changing the upstream package.
export function readerBindings(body,replaceOne,catalog){
 const chapters=[]
 let group='教程'
 for(const line of catalog.split(/\r?\n/)){
   if(line.startsWith('## '))group=line.slice(3).trim()
   const m=line.match(/^- \[(T\d{3} .+?)\]\((sts2-t\d{3})\.md\)/)
   if(m)chapters.push({id:m[2],label:m[1],group,icon:'book'})
 }
 if(catalog&&chapters.length!==83)throw Error('Review the knowledge chapter index')
 body=replaceOne(body,/function KnowledgePage\(\{ t, initialTopic \}\)/g,'function KnowledgePage({ t, initialTopic, onReturn })','reading back link')
 body=replaceOne(body,/const groups = \[\.\.\.new Set\(topics\.map\(\(entry\) => entry.group\)\)\]/g,`const [filter,filterBy]=useState('')
      const chapters=${JSON.stringify(chapters)}
      const query=filter.trim().toLowerCase()
      const visible=query?[...topics,...chapters].filter(x=>(x.label+' '+x.id+' '+x.group).toLowerCase().includes(query)):topics
      const groups=[...new Set(visible.map(x=>x.group))]`,'chapter filter')
 body=replaceOne(body,/const current = topics\.find\(\(entry\) => entry.id === topic\)/g,'const current = [...topics,...chapters].find(entry=>entry.id===topic)','chapter label')
 body=replaceOne(body,/h\('aside', \{ className: 'ms2-knowledgeNav' \},/g,match=>match+`
            h('div',{className:'reader-filter'},
              onReturn&&h('button',{type:'button',className:'ms2-btn tiny',onClick:onReturn},'← 返回上一页'),
              h('input',{className:'ms2-input',type:'search','aria-label':'筛选知识库',placeholder:'章节编号、标题或分类',value:filter,onChange:e=>filterBy(e.target.value)})),
            !visible.length&&h('p',{className:'ms2-hint'},'没有匹配的章节'),`,'knowledge search')
 body=replaceOne(body,/topics\.filter\(\(entry\) => entry.group === group\)/g,'visible.filter(entry=>entry.group===group)','filtered groups')
 body=replaceOne(body,/const sourceRequests = useRef\(/g,`const locationRef=useRef(null),treeScroll=useRef(0)
      useLayoutEffect(()=>{
        const panel=locationRef.current
        if(!panel)return
        const target=panel.querySelector('mark')
        if(target)panel.scrollTop+=target.getBoundingClientRect().top-panel.getBoundingClientRect().top-panel.clientHeight/3
        else panel.scrollTop=0
      },[doc?.path,doc?.hit])
      const sourceRequests = useRef(`,'source line anchor')
 body=replaceOne(body,/if \(currentRequest\(scope, 'doc', id\)\) setDoc\(result\)/g,"if (currentRequest(scope,'doc',id)) setDoc({...result,hit:line})",'source hit')
 body=replaceOne(body,/setDoc\(\{ \.\.\.result, offset: doc.offset/g,"setDoc({ ...result, hit:doc.hit, offset: doc.offset",'keep source anchor')
 body=replaceOne(body,/disabled: !treePath \|\| Boolean\(searchResult\), onClick: \(\) => loadTree\(parent\), title: t\('source.back'\)/g,`disabled: !treePath && !searchResult, onClick: () => {
                if(!searchResult)return loadTree(parent)
                ++sourceRequests.current.search
                setSearching(false);setSearchResult(null)
                requestAnimationFrame(()=>{const tree=document.querySelector('.ms2-sourceTree');if(tree)tree.scrollTop=treeScroll.current})
              }, title:searchResult?'返回目录':t('source.back'),'aria-label':searchResult?'返回目录':t('source.back')`,'source return')
 body=replaceOne(body,/const runSearch = async \(\) => \{\n        if \(!searchQuery\.trim\(\)\) return/g,m=>m+"\n        if(!searchResult)treeScroll.current=document.querySelector('.ms2-sourceTree')?.scrollTop||0",'record directory scroll')
 body=replaceOne(body,/h\('pre', \{ className: 'ms2-pre ms2-sourceCode' \}, doc.text.split[^\n]+/g,
   "h('pre',{ref:locationRef,className:'ms2-pre ms2-sourceCode'},doc.text.split('\\n').map((line,i)=>h(doc.offset+i===Number(doc.hit)?'mark':'span',{key:i},(doc.offset+i)+': '+line+'\\n'))),",'source highlight')
 return body
}