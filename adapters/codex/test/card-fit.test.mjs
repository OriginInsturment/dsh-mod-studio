import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {imageToken} from '../src/client-bridge.mjs'
import {transformClient} from '../src/transform-client.mjs'

const source = await readFile(new URL('../../../client.js', import.meta.url), 'utf8')
const panel = transformClient(source)
const part = (from, to) => panel.slice(panel.indexOf(from), panel.indexOf(to, panel.indexOf(from)))
// Real React server rendering checks the shared markup, not browser layout.
const {GameCard, fit} = Function('React', 'imageToken', [
  'const {createElement:h, useMemo, useLayoutEffect, useRef} = React; const ACTIVE_PROJECT_ROOT = null',
  part('const TYPE_LABEL =', 'const KEYWORD_RAIL ='),
  part('function assetUrl(', 'function defaultPowerIconUrl('),
  part('function RichText(', 'function useCardView('),
  part('function richCardText(', 'function plainRelicText('),
  part('function cardDisplayCost(', 'function CardTile('),
  'return {GameCard, fit: fitCardBatch}'
].join('\n'))(React, imageToken)

test('the measured content includes all three rich lines, icons and both keyword rails after upgrades', () => {
  const text = '回合开始时，把一张风筝放入手牌。\n每当你抽到纸鸢，获得⟦IMG:icons/cloud.png⟧。\n如果手牌没有其他纸鸢，额外抽一张牌。'
  const card = {title:'晴空', file:'Kite.cs', descriptionRich:text, descriptionUpgradedRich:text,
    keywords:['Exhaust'], upgradeKeywordsAdded:['Innate']}
  for (const size of ['small', 'medium', 'large']) {
    const render = upgraded => renderToStaticMarkup(React.createElement(GameCard, {card, size, upgraded, t:key=>key}))
    assert.doesNotMatch(render(false), /固有/)
    const content = render(true).match(/class="ms2-gameDescriptionContent">(.*?)<\/div>/s)?.[1]
    assert.ok(content, 'missing natural-height description layer')
    assert.match(content, /ms2-rt-diffup">固有.*回合开始时.*\n每当你.*ms2-rt-img.*\n如果手牌.*消耗/s)
  }
})

test('batch search keeps short descriptions at 100%, fits below 8px, then grows back when space returns', () => {
  const log = []
  function sample(limit) {
    return {limit, apply(scale) { this.scale = scale; log.push('write') },
      fits() { log.push('read'); return this.scale <= this.limit }}
  }
  const short = sample(1), long = sample(0.56), icon = sample(0.42)
  fit([short, long, icon])
  assert.equal(short.scale, 1)
  assert.ok(long.scale <= 0.56 && long.scale > 0.55) // 10px base, less than 5.6px available
  assert.ok(icon.scale <= 0.42 && icon.scale > 0.41)
  assert.ok(log.join(' ').match(/write read/g).length <= 10, 'bound layout passes across cards')
  short.limit = 0.68 // an icon loaded after the initial fit
  fit([short])
  assert.ok(short.scale <= 0.68 && short.scale > 0.67)
  long.limit = 1
  fit([long])
  assert.equal(long.scale, 1)
})

test('unfit or microscopic multiline descriptions use readable scrolling until they fit again', () => {
  const card = {limit:0, apply(scale, scroll = false) { this.scale = scale; this.scroll = scroll },
    fits() { return this.scale <= this.limit }}
  for (const limit of [0, 0.07]) {
    card.limit = limit
    fit([card])
    assert.equal(card.scroll, true)
    assert.equal(card.scale, 1)
  }
  card.limit = 0.4
  fit([card])
  assert.equal(card.scroll, false)
  assert.equal(card.scale, 0.4)
})

test('reject an upstream description with a missing measurement ref rather than silently shipping clipping', () => {
  assert.throws(() => transformClient(source.replace('ref: descriptionRef,', '')), /GameCard description/)
})
