// The three places for companies that want remote help: what the internet search found, what our own sheets say, and the sheet we work from.
import { REMOTE_NAME, REMOTE_SHEET } from '../../shared/schema.ts'
import { can } from './lib.ts'
import { Tabs } from './ui.tsx'
const AT: Record<string, string> = { '': '/sales/hiring', sheets: '/sales/hiring?on=sheets', far: `/data/${REMOTE_SHEET}` }
export function HiringTabs({ at }: { at: '' | 'sheets' | 'far' }) {
  const L: [string, string][] = [...(can('hiring_now', 2) ? [[AT['']!, 'From the internet'], [AT.sheets!, 'On your data sheets']] as [string, string][] : []), ...(can('sheets', 2) ? [[AT.far!, REMOTE_NAME]] as [string, string][] : [])]
  return L.length > 1 ? <Tabs tabs={L} at={AT[at]!} /> : null
}
