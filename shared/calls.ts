// The names of the two sides of a call, as people see them in the transcript.
export const PROSPECT = 'Prospect', RECORDED = 'Recorded message'
/** Who said a line: our side, the prospect, or a recording. Older calls say "Customer" for the prospect. */
export function sideOf(s: { speaker?: string; guess?: boolean }, c: { user?: string | null; direction?: string; setter?: boolean }): { side: 'ours' | 'theirs' | 'auto' | 'none'; label: string; name?: string } {
  const w = s.speaker ?? ''; if (!w) return { side: 'none', label: '' }
  if (c.direction === 'Meeting') return { side: w === c.user ? 'ours' : 'theirs', label: w }
  if (w === PROSPECT || w === 'Customer') return { side: 'theirs', label: PROSPECT }
  if (w === RECORDED) return { side: 'auto', label: RECORDED }
  if (s.guess || w === c.user || w === 'Our caller') return { side: 'ours', label: c.setter ? 'Appointment setter' : 'Our caller', name: w === 'Our caller' ? undefined : w }
  return { side: 'none', label: w }
}
