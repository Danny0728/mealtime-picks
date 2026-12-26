// Renders the Home screen to HTML. Vite (already a dev dependency) loads the JSX.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { emptyStore } from './store.js'

let vite
let PickScreen

before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL('../..', import.meta.url)),
    configFile: false,
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    oxc: { jsx: { runtime: 'automatic' } },
  })
  PickScreen = (await vite.ssrLoadModule('/src/screens/Pick.jsx')).default
})

after(() => vite?.close())

function home(familySafe) {
  const store = emptyStore()
  store.settings.familySafe = familySafe
  store.lastAsk.who = 'spicy'
  const html = renderToStaticMarkup(createElement(PickScreen, {
    store, go: () => {}, catalog: { status: 'loading' }, byId: new Map(),
    account: { available: false }, vault: {}, onPick: () => {}, onFeedback: () => {},
    nudgeDismissed: true, onDismissNudge: () => {},
  }))
  const chip = (label) => {
    const button = html.match(/<button[^>]*>(?:(?!<\/button>).)*<\/button>/g).find((b) => b.includes(`<span>${label} `))
    const tag = button.slice(0, button.indexOf('>'))
    return { pressed: tag.includes('aria-pressed="true"'), disabled: / disabled=""/.test(tag) }
  }
  return { html, store, chip }
}

test('Home with Family-safe only on shows Sweet and keeps the saved level', () => {
  const { chip, store, html } = home(true)
  assert.deepEqual(chip('Sweet'), { pressed: true, disabled: false })
  for (const label of ['Tangy', 'Masaledar', 'Spicy']) {
    assert.deepEqual(chip(label), { pressed: false, disabled: true }, label)
  }
  assert.match(html, /Family-safe only is on\. <button[^>]*min-h-11[^>]*>Change it in Setup<\/button>\./)
  assert.equal(store.lastAsk.who, 'spicy')
})

test('Home with Family-safe only off shows the saved level', () => {
  const { chip, html } = home(false)
  assert.deepEqual(chip('Spicy'), { pressed: true, disabled: false })
  for (const label of ['Sweet', 'Tangy', 'Masaledar']) {
    assert.deepEqual(chip(label), { pressed: false, disabled: false }, label)
  }
  assert.doesNotMatch(html, /Family-safe only is on/)
})
