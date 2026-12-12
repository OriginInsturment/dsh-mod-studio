// Write a whole grid's candidates before reading any layout. Eight bisections
// give sub-pixel precision even on the largest preview, without a pixel floor.
function fitCardBatch(cards) {
  const minimum = 0.4 // relative to the card, never a fixed pixel threshold
  for (const card of cards) card.apply(1)
  const search = cards.filter(card => !card.fits()).map(card => ({card, low:minimum, high:1}))
  if (!search.length) return
  for (let pass = 0; pass < 8; pass++) {
    for (const row of search) row.card.apply((row.low + row.high) / 2)
    for (const row of search) {
      const scale = (row.low + row.high) / 2
      if (row.card.fits()) row.low = scale
      else row.high = scale
    }
  }
  for (const {card, low} of search) card.apply(low)
  // Only the lower bound may not have passed a measurement. If even that
  // fails, retain normal readable text and allow scrolling instead of clipping.
  const overflow = search.filter(({card, low}) => low === minimum && !card.fits())
  for (const {card} of overflow) card.apply(1, true)
}

function watchCardFit(box) {
  // DSH mounts the panel inside another window. Use the element's own realm
  // and scale its CSS container-relative size, not a computed pixel snapshot.
  const view = box?.ownerDocument.defaultView
  if (!view) return
  const content = box.firstElementChild
  const card = {
    apply(scale, scroll = false) {
      box.toggleAttribute('data-fit-scroll', scroll)
      if (scale === 1) box.style.removeProperty('--ms2-card-scale')
      else box.style.setProperty('--ms2-card-scale', String(scale))
    },
    fits() {
      const frame = box.getBoundingClientRect()
      return !frame.width || !frame.height || (content.getBoundingClientRect().height <= frame.height &&
        content.scrollWidth <= content.clientWidth)
    }
  }
  let queue = cardFitQueues.get(view)
  if (!queue) {
    queue = {pending:new Set(), frame:null}
    cardFitQueues.set(view, queue)
  }
  const schedule = () => {
    queue.pending.add(card)
    if (queue.frame !== null) return
    queue.frame = view.requestAnimationFrame(() => {
      queue.frame = null
      const cards = Array.from(queue.pending)
      queue.pending.clear()
      fitCardBatch(cards)
    })
  }
  // Only observe the fixed box: changing the text size must not trigger another fit.
  const observer = view.ResizeObserver && new view.ResizeObserver(schedule)
  if (observer) observer.observe(box, {box:'border-box'}) // ignore fallback scrollbar width
  else view.addEventListener('resize', schedule)
  box.addEventListener('load', schedule, true)
  box.addEventListener('error', schedule, true)
  box.ownerDocument.fonts?.addEventListener('loadingdone', schedule)
  schedule()
  return () => {
    observer?.disconnect()
    if (!observer) view.removeEventListener('resize', schedule)
    box.removeEventListener('load', schedule, true)
    box.removeEventListener('error', schedule, true)
    box.ownerDocument.fonts?.removeEventListener('loadingdone', schedule)
    queue.pending.delete(card)
    if (!queue.pending.size && queue.frame !== null) {
      view.cancelAnimationFrame(queue.frame)
      queue.frame = null
    }
  }
}

export function transformCardFit(body) {
  const anchor = '    function GameCard({'
  const start = body.indexOf(anchor)
  const end = body.indexOf('    function CardTile(', start)
  const gameCard = body.slice(start, end)
  const effect = /      const descriptionRef = useRef\(null\)\n      useLayoutEffect\(\(\) => \{[\s\S]*?\n      \}, \[card, upgraded, size, body, prefix, suffix\]\)/
  const lines = /(^        h\('div', \{ className: 'ms2-gameDescription', ref: descriptionRef,.*\n)([\s\S]*?)(?=^        \),)/m
  if (start < 0 || end < 0 || start !== body.lastIndexOf(anchor) || !effect.test(gameCard) || !lines.test(gameCard)) {
    throw Error('Unsupported upstream client anchor: GameCard description')
  }
  const fitted = gameCard
    .replace(effect, `      const descriptionRef = useRef(null)
      useLayoutEffect(() => watchCardFit(descriptionRef.current), [body, prefix, suffix, upgraded, size])`)
    .replace(lines, (_, box, children) => `${box}          h('div', { className: 'ms2-gameDescriptionContent' },
${children}          ),
`)
  return body.slice(0, start) + `    const cardFitQueues = new WeakMap()
    ${fitCardBatch}
    ${watchCardFit}
` + fitted + body.slice(end)
}
