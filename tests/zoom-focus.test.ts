// No browser, Zoom session, network, account data or actual window focus is used.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const zoom = 'https://applications.zoom.us'
const omira = 'https://omiradata.com'
const source = (file: string) => readFileSync(new URL('../phone-controls/' + file, import.meta.url), 'utf8')

test('Zoom focus requests need a matching Omira dial and expire after two seconds', () => {
  const messages: string[] = []
  let time = 0, receive!: (event: object) => void
  const parent = {}
  const port = { postMessage() {}, onmessage: (_: { data: object }) => {} }
  runInNewContext(source('controls.js'), {
    window: { addEventListener: (name: string, listener: typeof receive) => { assert.equal(name, 'message'); receive = listener } },
    parent, top: parent, location: { ancestorOrigins: [omira] },
    performance: { now: () => time },
    chrome: { runtime: { sendMessage: async (message: string) => { messages.push(message) } } },
  })
  const send = (data: object, origin = omira) => receive({ source: parent, origin, data, ports: [port] })
  const control = (action: string, id: string) => port.onmessage({ data: { action, id, number: '2015550102' } })
  const dial = { type: 'zp-make-call', data: { autoDial: true, number: '+12015550102' } }
  send({ type: 'omira-phone-controls-v1' })
  send(dial, 'https://other.invalid')
  control('bind', 'one')
  control('refocus', 'one')
  assert.equal(messages.length, 0)
  send(dial)
  control('bind', 'two')
  control('refocus', 'one')
  assert.equal(messages.length, 0)
  control('refocus', 'two')
  control('refocus', 'two')
  assert.deepEqual(messages, ['outbound-ringing'])
  send(dial)
  control('bind', 'three')
  time = 2000
  control('refocus', 'three')
  assert.equal(messages.length, 1)
})

test('Zoom focus recovery only requests the original active window and respects deliberate browser switches', async () => {
  let handle!: (msg: string, sender: object) => void
  const updates: number[] = []
  const win = { id: 14, focused: false, state: 'normal' }
  const tab = { id: 9, windowId: win.id, active: true }
  const sender = { id: 'test', origin: zoom, frameId: 1, tab: { ...tab } }
  let last = win.id
  runInNewContext(source('focus.js'), { chrome: {
    runtime: { id: 'test', onMessage: { addListener: (listener: typeof handle) => { handle = listener } } },
    windows: {
      get: async () => win, getLastFocused: async () => ({ id: last, focused: false }),
      update: async (id: number, o: { focused: boolean }) => { if (o.focused) updates.push(id) },
    },
    tabs: { get: async () => tab },
  } })
  const request = async (from = sender) => {
    handle('outbound-ringing', from)
    await new Promise<void>(resolve => setImmediate(resolve))
  }
  await request({ ...sender, origin: 'https://other.invalid' })
  await request({ ...sender, frameId: 0 })
  win.focused = true
  await request()
  win.focused = false
  win.state = 'minimized'
  await request()
  win.state = 'normal'
  tab.active = false
  await request()
  tab.active = true
  last = 20
  await request()
  assert.deepEqual(updates, [])
  last = win.id
  await request()
  assert.deepEqual(updates, [win.id])
})
