import {studioElement as h} from '../client-bridge.mjs'
export function StudioPage({variant='standard',children,className='',...props}){
 return h('div',{...props,'data-variant':variant,className:'ms2-page ms2-scroll '+className},children)
}
