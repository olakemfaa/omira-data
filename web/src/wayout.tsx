// Pages that sit outside the app: the page a client gets, a proposal, a form. An installed app on a phone has no browser bar, so our own team gets a bar with a way back.
import { ArrowLeft } from 'lucide-react'
import { installed } from './install.ts'
import { deep, go, useApp } from './lib.ts'

const WHERE: Record<string, [string, string]> = { shortlist: ['/team/shortlists', 'What the client sees'], quote: ['/', 'What the client sees'], stop: ['/', ''], skills: ['/r/applicants', 'What the applicant sees'], form: ['/forms', 'What people see'] }
/** Back to the screen it was opened from. A tab of its own closes, and when that is not possible the app opens at the right place. */
function leave(kind: string) { if (deep()) return history.back(); window.close(); setTimeout(() => go((WHERE[kind] ?? WHERE.quote!)[0], { replace: true }), 250) }
/** Clients and applicants never see it, unless they too opened the page as an installed app. */
export function WayOut({ kind }: { kind: string }) {
  const user = useApp((x) => x.session?.user); if (!user && !(installed() && deep())) return null; const text = user ? WHERE[kind]?.[1] : ''
  return <div className="way-out"><button type="button" onClick={() => leave(kind)}><ArrowLeft size={20} aria-hidden />Back</button>{text && <span>{text}</span>}</div>
}
