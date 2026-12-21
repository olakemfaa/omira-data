// Presentation only. Mask the rendered view without changing records, permissions or exports.
import { useSyncExternalStore } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import './privacy.css'

const key = 'omira.hideSensitive'
const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
const enabled = () => document.documentElement.hasAttribute('data-private')
export const usePrivacy = () => useSyncExternalStore(subscribe, enabled)
export const sensitiveLabel = /\b(address|location|state|city|town|zip|postcode|country|birthday|birth|phone|mobile|whatsapp|telegram|contact|e-?mail|ip|salary|salaries|pay|payroll|paid|amount|income|revenue|profit|cost|price|fees?|rate|balance|commission|commissions|expense|expenses|tax|bonus|bank|account (number|name)|routing|recipient|beneficiary|sort code|coordinates|birthplace|secret|password|credentials|token|jwt|client id|api key|recovery|emergency|transcript|notes?|recording|earnings|earned|owed|unpaid|wages?|deductions?)\b|[₦$]/i

// Bespoke pages, tooltips, and live updates can also contain formatted values outside
// the shared field components. Check changed subtrees before the next browser paint.
const valuePattern = /(?:[₦$€£]\s*\d|\b(?:NGN|USD)\s*\d|[\w.+-]+@[\w.-]+\.\w+|\b\d{1,3}(?:\.\d{1,3}){3}\b|(?:\+?\d[ ().-]*){7,}|\b\d+\s+[\w .'-]+\s+(?:road|street|avenue|drive|lane|blvd|way|rd|st|ave)\b)/i
function inspect(el: Element) {
  if (el.matches('script,style,option,svg,path,body,html,#root,.privacy-toggle')) return
  const text = Array.from(el.childNodes).filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join(' ')
  el.toggleAttribute('data-value-mask', valuePattern.test(text) || valuePattern.test(el.getAttribute('title') ?? ''))
  if (el.matches('dt')) el.nextElementSibling?.toggleAttribute('data-field-mask', sensitiveLabel.test(el.textContent ?? ''))
  if (el.matches('.fig')) {
    const label = el.querySelector('span')?.textContent ?? ''
    el.toggleAttribute('data-money-mask', sensitiveLabel.test(label) && label !== 'Emergency contact')
  }
  if (el.matches('select')) el.toggleAttribute('data-input-mask', sensitiveLabel.test(el.getAttribute('aria-label') ?? '') || valuePattern.test(el.textContent ?? ''))
  if (el.matches('.field')) el.toggleAttribute('data-input-mask', sensitiveLabel.test(el.querySelector('label,.lab')?.textContent ?? ''))
}
function columns(table: HTMLTableElement) {
  const head = table.tHead?.rows[0]
  if (!head) return
  const mask = Array.from(head.cells, c => sensitiveLabel.test(c.textContent ?? ''))
  for (const row of table.rows) {
    if (row.parentElement === table.tHead) continue
    let i = 0
    for (const cell of row.cells) {
      cell.toggleAttribute('data-column-mask', !!cell.textContent?.trim() && mask.slice(i, i + cell.colSpan).some(Boolean))
      i += cell.colSpan
    }
  }
}
function scan(roots: Set<Element>) {
  const tables = new Set<HTMLTableElement>()
  for (const root of roots) {
    const table = root.closest('table')
    if (table) tables.add(table)
    root.querySelectorAll('table').forEach(t => tables.add(t))
    inspect(root)
    root.querySelectorAll('*').forEach(inspect)
    const parent = root.closest('.fig,.field,dt')
    if (parent && parent !== root) inspect(parent)
  }
  tables.forEach(columns)
}
const changes = new MutationObserver(records => {
  const roots = new Set<Element>()
  for (const r of records) {
    const el = r.target instanceof Element ? r.target : r.target.parentElement
    if (!el?.isConnected) continue
    if (r.type === 'childList') {
      inspect(el)
      for (const n of r.addedNodes) if (n instanceof Element) roots.add(n)
    } else roots.add(el)
  }
  scan(roots)
})
function apply(value: boolean) {
  document.documentElement.toggleAttribute('data-private', value)
  changes.disconnect()
  if (value && document.body) {
    scan(new Set([document.body]))
    changes.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['title', 'aria-label'] })
  }
  listeners.forEach(fn => fn())
}
apply(localStorage.getItem(key) === '1')
window.addEventListener('storage', e => { if (e.key === key) apply(e.newValue === '1') })

export function PrivacyButton() {
  const hidden = usePrivacy(), Icon = hidden ? EyeOff : Eye
  const label = hidden ? 'Show sensitive information' : 'Hide sensitive information'
  return <button type="button" className="icon box privacy-toggle" aria-pressed={hidden} title={label} aria-label={label}
    onClick={() => { localStorage.setItem(key, hidden ? '0' : '1'); apply(!hidden) }}>
    <Icon size={18} aria-hidden />
  </button>
}
