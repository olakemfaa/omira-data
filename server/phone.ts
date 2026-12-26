import { z } from 'zod'
import { grantsFor, type Actor } from './auth.ts'
import { AppError } from './config.ts'
import { all, saveSetting, setting } from './db.ts'
import { canListen } from './engines.ts'
import type { Route } from './http.ts'

const Phone = z.object({
  enabled: z.boolean(),
  clientId: z.string().trim().max(200).regex(/^[a-zA-Z0-9_-]*$/),
  users: z.array(z.string().min(1).max(100)).max(1000)
})
const config = () => setting<z.infer<typeof Phone>>('rc_phone', { enabled: false, clientId: '', users: [] })
const callers = () => all("SELECT id, name, email, role, grants FROM users WHERE status='active' ORDER BY name")
  .filter(u => grantsFor(u).dialer >= 3).map(({ id, name, email }) => ({ id, name, email }))

export function phoneRoutes(route: Route) {
  const read = () => ({ ...config(), callers: callers() })
  route('GET', '/api/ringcentral/phone', { admin: true, needs: ['connections', 4] }, read)
  route('PUT', '/api/ringcentral/phone', { admin: true, needs: ['connections', 4], kind: 'admin', about: 'Changed RingCentral phone access', body: Phone }, (_a, q) => {
    const { enabled, clientId, users } = q.body
    const eligible = new Set(callers().map(c => c.id))
    if (enabled && (!users.length || users.some((id: string) => !eligible.has(id))))
      throw new AppError(422, 'callers', 'Choose active team members with permission to call.')
    if (clientId && clientId === setting<any>('ringcentral', null)?.client)
      throw new AppError(422, 'client', 'Use the public client ID for RingCentral Embeddable. The recording app has a separate ID.')
    saveSetting('rc_phone', { enabled, clientId, users: [...new Set(users)] })
    return read()
  })
}

/** `ai`: the recording arrives and an AI can read it. Without both, the caller says how it went, so no call is left without a result. */
const heard = (x: { provider: string; rcClient?: string; records: boolean }) => ({ ...x, ai: x.records && canListen() })
export function phoneFor(a: Actor) {
  const rc = config()
  if (rc.enabled && a.grants.dialer >= 3 && rc.users.includes(a.userId))
    return heard({ provider: 'ringcentral', rcClient: rc.clientId, records: !!setting<any>('ringcentral', null)?.jwt })
  return heard({ provider: setting('zoom_embed', false) ? 'zoom' : 'click', records: !!setting<any>('zoom', null)?.client })
}

// Only open a call record once the selected agent's browser phone is available.
// The recording sync owns provider_id. A web phone session ID isn't a recording ID.
export function dialProvider(a: Actor, readyClient?: string) {
  const phone = phoneFor(a)
  if (phone.provider === 'ringcentral') {
    if (readyClient !== phone.rcClient) throw new AppError(409, 'rc_phone', 'Open RingCentral, sign in and wait for the phone to be ready. Then press Call again.')
    return { provider: 'ringcentral' }
  }
  if (readyClient !== undefined) throw new AppError(409, 'rc_phone', 'Your phone settings changed. Check your phone before calling again.')
  return phone.provider === 'zoom' ? { provider: 'zoom' } : {}
}
