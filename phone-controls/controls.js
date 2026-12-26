// Runs only in Zoom Phone Smart Embed. No storage or network access.
(() => {
  'use strict'
  const origin = 'https://omiradata.com'
  if (window === parent || parent !== top || location.ancestorOrigins[0] !== origin) return
  const normalize = value => String(value || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
  let attempt, channel
  const visible = el => el instanceof HTMLElement && el.getClientRects().length &&
    getComputedStyle(el).visibility === 'visible' && !el.closest('[hidden],[aria-hidden="true"],[disabled],[aria-disabled="true"]')
  const controls = scope => [...scope.querySelectorAll('button,[role="button"],[title],[aria-label],[data-testid],a,li,[class*="btn"],[class*="key"]')].filter(visible)
  function matches(el, re) {
    const labels = ['aria-label','title','data-testid','data-original-title','data-tooltip','data-tip'].map(k => el.getAttribute(k))
    labels.push(el.querySelector('svg title')?.textContent, el.innerText, ...el.classList)
    return labels.some(text => text && re.test(text.trim().replace(/[-_ ]+/g, ' ')))
  }
  function unique(list, re) {
    const hits = list.filter(el => matches(el, re))
    const outer = hits.filter(el => !hits.some(other => other !== el && other.contains(el)))
    return outer.length === 1 ? outer[0] : null
  }
  // Require a unique, visible end control next to the actual outbound number.
  // Never operate on the dial form, a held second line, history, or a transfer.
  function panel(call) {
    if (attempt !== call || !call.id) return
    const all = controls(document)
    if (all.some(el => matches(el, /^(accept|decline|resume|swap|merge|answer)( call)?$/i))) return
    const end = unique(all, /^(?:(?:btn|icon|phone|call) )?(?:hang ?up|end|disconnect)(?: call)?(?: button| btn| icon)?$/i)
    if (!end) return
    for (let p = end.parentElement; p && p !== document.body; p = p.parentElement) {
      const numbers = (p.innerText.match(/\+?\d[\d() .-]{5,}\d|\(\d{3}\) [\d -]{7,}/g) || []).map(normalize)
      if (!numbers.includes(call.number)) continue
      if (numbers.some(n => n.length >= 10 && n !== call.number)) return
      if ([...p.querySelectorAll('input,textarea,[contenteditable=true]')].some(visible)) return
      return { end, buttons: controls(p) }
    }
  }
  function key(buttons, digit) {
    const found = buttons.filter(el => {
      const text = (el.getAttribute('aria-label') || el.innerText).trim()
      const value = text.replace(',', '').replace(/^(?:digit|key|press)\s+/i,'').replace(/\s*(?:ABC|DEF|GHI|JKL|MNO|PQRS|TUV|WXYZ|\+)$/i,'')
      return value === digit || (digit === '*' && /^(star|asterisk)$/i.test(value)) || (digit === '#' && /^(pound|hash)$/i.test(value))
    })
    const items = found.filter(el => !found.some(other => other !== el && el.contains(other)))
    return items.length === 1 ? items[0] : null
  }
  async function press(call, digit, expires) {
    const valid = () => attempt === call && !call.ending && call.connected && performance.now() < expires
    if (!valid()) return false
    let active = panel(call)
    if (!active || call.ending || !call.connected) return false
    if (!key(active.buttons, '1')) {
      const show = unique(active.buttons, /^(?:show |open |in call )?(?:key ?pad|dial ?pad|dtmf)(?: button| btn)?$/i)
      if (!show || show.getAttribute('role') === 'tab') return false
      show.click()
      for (let n = 0; n < 12; n++) {
        await new Promise(resolve => setTimeout(resolve, 40))
        if (!valid()) return false
        active = panel(call)
        if (active && key(active.buttons, '1')) break
      }
    }
    if (!active || !['1','5','9','0'].every(n => key(active.buttons, n))) return false
    const target = key(active.buttons, digit)
    if (!target || !valid()) return false
    target.click()
    return true
  }
  function receive(port, data) {
    if (channel !== port || !data) return
    const call = attempt
    if (!call) return
    if (data.action === 'bind' && data.id && !call.id && call.number === normalize(data.number)) {
      call.id = data.id
    }
    if (data.id !== call.id || !call.id) return
    if (data.action === 'clear') { attempt = null; return }
    if (data.action === 'reset-keypad') { call.failed = false; return }
    if (data.action === 'connected') { call.connected = true; return }
    if (!Number.isSafeInteger(data.seq) || data.seq <= call.seq) return
    call.seq = data.seq
    const reply = ok => port.postMessage({ id: call.id, seq: data.seq, ok })
    if (data.action === 'end') {
      const active = panel(call)
      if (!active || call.ending) return reply(false)
      call.ending = true
      active.end.click()
      reply(true)
      return
    }
    if (data.action !== 'tone' || typeof data.digit !== 'string' || !/^[0-9*#]$/.test(data.digit)) return reply(false)
    // Port messages arrive in separate tasks. Even after the queue drains,
    // discard the suffix until the caller explicitly resets the keypad.
    const expires = performance.now() + 1500
    const queued = (call.queue || Promise.resolve(true))
      .then(ok => ok && !call.failed && press(call, data.digit, expires)).catch(() => false)
    call.queue = queued
    queued.then(ok => {
      if (!ok) call.failed=true
      if (call.queue === queued) call.queue = null
      reply(ok)
    })
  }
  window.addEventListener('message', event => {
    if (event.origin !== origin || event.source !== parent) return
    if (event.data?.type === 'omira-phone-controls-v1' && event.ports.length === 1) {
      channel?.close()
      const port = channel = event.ports[0]
      port.onmessage = e => receive(port, e.data)
      port.postMessage({ ready: true, version: '1.0.2' })
    } else if (channel && event.data?.type === 'zp-make-call' && event.data.data?.autoDial === true) {
      const number = normalize(event.data.data.number)
      attempt = /^\d{7,15}$/.test(number) ? { number, seq: 0 } : null
    }
  })
})()
