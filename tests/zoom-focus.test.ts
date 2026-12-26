// No browser, Zoom session, network, account data or actual window focus is used.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const zoom = 'https://applications.zoom.us'
const omira = 'https://omiradata.com'
const source = (file: string) => readFileSync(new URL('../phone-controls/' + file, import.meta.url), 'utf8')

test('The extension never pulls focus back, including when a legacy client requests it', () => {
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
  assert.equal(messages.length,0)
  assert.equal(JSON.parse(source('manifest.json')).background,undefined)
  assert.doesNotMatch(source('controls.js'),/chrome\.windows|\.focus\(|sendMessage\(/)
})

test('No topmost pin or typed input is used by the launch helper',()=>{
  const helper=readFileSync(new URL('../scripts/dialer-helper/Focus.cs',import.meta.url),'utf8')
  assert.doesNotMatch(helper,/SetWindowPos|TOPMOST|GetLastInputInfo|SendInput|SetWindowsHookEx/)
  assert.deepEqual([...helper.matchAll(/GetAsyncKeyState\((0x\w+)\)/g)].map(x=>x[1]),['0x12','0x5B','0x5C'])
  assert.match(helper,/page=1, usage=2,/) // mouse only
})
