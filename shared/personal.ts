export const accents = { Standard: '#ff8692', 'Champagne gold': '#eac683', Emerald: '#66dfaf', Lavender: '#c7abff', Rose: '#ff92b7', 'Midnight blue': '#769bff', Silver: '#d2dbe6' }
export const tones = ['Silent', 'Chime', 'Glass', 'Ripple', 'Soft bell']
const art = ['Lagos bridge', 'Waves', 'Woven', 'Mountains', 'Architecture']
export const options = {
  accent: Object.keys(accents),
  executiveAccent: Object.keys(accents).filter(name => name !== 'Standard'),
  frame: ['Standard','Minimal', 'Metallic', 'Gradient', 'Glow'],
  art: ['Original', ...art],
  cover: ['None', ...art],
  motion: ['Standard','Minimal','Smooth','Expressive'],
  ambient: ['Off','Particles','Reflections','Rain','Stars'],
  collection: ['Standard','Off','Motivational','Business','Inspirational','Faith-based','My own'],
  messages: tones, appointments: tones, tasks: tones
}
const flags = { executive: false, lighting: false, welcome: false, birthday: false, anniversary: false, victories: false }
const limits = { name: 32, motto: 110, quote: 220, birthdayDate: 5, started: 10 }
export type Personal = typeof flags & Record<keyof typeof limits | keyof typeof options, string>
export function personal(input?: unknown, executive = false): Personal {
  const p = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const result: any = {}
  for (const [k, choices] of Object.entries(options)) result[k] = choices.includes(p[k] as string) ? p[k] : choices[0]
  for (const k in flags) result[k] = p[k] === true
  for (const [k,n] of Object.entries(limits)) {
    const value = p[k]
    result[k] = typeof value === 'string' ? value.trim().slice(0,n) : ''
  }
  const valid = (s: string) => /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s
  if (!valid('2000-' + result.birthdayDate)) result.birthdayDate = ''
  if (!valid(result.started)) result.started = ''
  if (!executive) result.executive = false
  return result
}

export function occasions(p: Personal, day: string, dates?: { birthday?: string; start_date?: string }) {
  const year = Number(day.slice(0,4)), md = day.slice(5)
  const matches = (date?: string) => date === md || (date === '02-29' && md === '02-28' && new Date(Date.UTC(year,1,29)).getUTCMonth() !== 1)
  const since = p.started || dates?.start_date || '', years = year - Number(since.slice(0,4))
  return { birthday: p.birthday && matches(p.birthdayDate || dates?.birthday),
    years: p.anniversary && years > 0 && matches(since.slice(5)) ? years : 0 }
}
