import assert from 'node:assert/strict'
export async function run({page,frame,fixture,shot,nav}){
 await fixture('code')
 for(const [width,height] of [[1440,1000],[2508,1302],[1440,600],[440,620]]){
   await page.setViewportSize({width,height})
   if(height>=1000){
     const hidden=await frame.locator('.ms2-nav').evaluate(nav=>{
       nav.scrollTop=0
       return [...nav.querySelectorAll('a')].filter(a=>{
         const b=a.getBoundingClientRect()
         return !a.contains(document.elementFromPoint(b.x+8,b.y+b.height/2))
       }).map(a=>a.getAttribute('aria-label'))
     })
     assert.deepEqual(hidden,[],'desktop navigation obscured')
   }
   let first
   for(const tab of ['overview','cards','knowledge','overview']){
     await nav(tab)
     const layout=await frame.locator('.ms2-root').evaluate(el=>{
       const head=el.querySelector('.ms2-header').getBoundingClientRect()
       const p=el.querySelector('.ms2-body>.ms2-page'),cs=getComputedStyle(p)
       return {w:el.clientWidth,wide:document.documentElement.scrollWidth,h:head.height,nav:el.querySelector('.ms2-nav').getBoundingClientRect().width,body:p.querySelector(':scope > .wrap')?.getBoundingClientRect().width ?? p.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight),status:el.querySelector('.ms2-saveState').offsetHeight}
     })
     first??=layout.h
     assert.ok(Math.abs(first-layout.h)<2&&layout.wide<=width&&layout.status>0,JSON.stringify(layout))
     if(width>1100){
       assert.ok(Math.abs(layout.h-73)<=1&&Math.abs(layout.nav-232)<=1,JSON.stringify(layout))
       if(tab!=='knowledge')assert.ok(Math.abs(layout.body-1040)<=2,JSON.stringify(layout))
     }
   }
   await shot('shell-'+width+'x'+height)
 }
}
