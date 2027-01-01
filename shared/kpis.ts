// How every call is graded: Ola's Cold Call Grading System. Six KPIs, 0 to 3 points each, 18 in all. Zero is Ola's own addition to the guide (January 1, 2027): not done at all, or done horribly.
// The score of a call is kept as a percentage, so a call where no objection came up (15 points to get) can still be averaged with the rest.
export type Kpi = { id: string; name: string; about: string }
export const MOST = 3, OUT_OF = 18
/** From Ola's Cold Call Grading System: the question first, then what to look for, one on each line. */
export const KPIS: Kpi[] = [
  { id: 'tonality', name: 'Tonality', about: `How does the setter come across throughout the call, especially when the prospect pushes back?
Speaks with confidence and authority
Friendly, approachable and professional
Natural and conversational
Energy and enthusiasm that fit the conversation
Never nervous, desperate, aggressive or uninterested
Adjusts the tone as the conversation changes
Stays composed when the prospect resists the offer or says no, as composed after a difficult question as during the greeting` },
  { id: 'first15', name: 'First 15 Seconds', about: `Does the opening capture attention and give a reason to keep listening?
Begins with a confident, professional greeting
Introduces themselves clearly
Confirms they are speaking with the right person
Gets to the purpose of the call quickly
Sparks curiosity about the offer
Explains early how the offer could benefit the prospect
No unnecessary small talk, hesitation or lengthy introduction
By the end of the opening the prospect knows who is calling, why it matters and why it is worth continuing` },
  { id: 'delivery', name: 'Delivery', about: `How clearly and smoothly does the setter communicate the message?
A clear pace the prospect can comfortably follow
Pronounces words correctly and makes each point clearly
Few filler words such as "um", "uh", "like" and "you know"
No unnecessary pauses, stumbling or repetition
Natural pauses and emphasis on important information
Moves smoothly from one part of the conversation to the next
Knows the script well enough to adjust the wording without losing the main point, never rehearsed or robotic
Explanations are concise and easy to understand` },
  { id: 'listening', name: 'Listening', about: `Does the setter understand what the prospect says and use it to guide the conversation?
Lets the prospect finish without interrupting
Pays attention to responses, questions and concerns
Responds directly to what the prospect actually says
Recognizes interest, hesitation, confusion or resistance
Asks relevant follow-up questions, each one reflecting what the prospect just said
Does not ask for information the prospect already gave
Picks up useful details and opportunities as they come up
Adapts the conversation to the prospect's responses` },
  { id: 'objections', name: 'Objection Handling', about: `How well does the setter address concerns and keep the conversation moving?
Stays calm, confident and professional
Acknowledges the concern before responding
Asks questions to understand the reason behind it
Gives a clear, relevant and convincing response
Uses the objection handling from training and the script
Connects the benefits of the offer to the concern
Never argues, gets defensive or applies unnecessary pressure
Persistent without being pushy
Returns to the appointment request when appropriate
Respects a firm refusal and any request to stop contact` },
  { id: 'last15', name: 'Last 15 Seconds', about: `Does the setter make the most of the opportunity and end the call professionally?
When a meeting is possible: asks for it clearly and confidently, suggests a specific date and time, confirms they are available, collects and verifies contact information, explains what happens next, and does a live transfer when appropriate
When no meeting is booked: asks for the decision maker's full name and position, a direct number or extension and a valid email, the best day and time to call back, why they are not interested if appropriate, current needs, and permission to follow up
On every call: agrees on a clear next step whenever possible, thanks the prospect, closes politely and respects a request to stop contact
When the call ends abruptly before the setter could close it: 0, or 1 at most when they had already collected something useful, such as an email, a name or a time to call back` },
]
/** What the points mean, for the AI and for people. */
export const MEANS: [number, string, string][] = [
  [3, 'Good', 'Meets or exceeds expectations. Applies the skill consistently and needs little or no correction.'],
  [2, 'Needs improvement', 'Understands the skill but makes noticeable mistakes or misses opportunities to improve the call.'],
  [1, 'Poor', 'Falls well below expectations. Tries the skill but struggles with it, or hardly uses it when needed.'],
  [0, 'Not done', 'Did not do it at all when the call needed it, or did it horribly.'],
]
/** How to grade fairly, from the same guide. */
export const FAIR = [
  'Apply the same standards to every call. Base each score on what happened on the call and what the setter could control.',
  'A booked appointment does not guarantee a high score. A call without a booking can still earn a high score.',
  'Do not penalize the setter for a skill they had no reasonable opportunity to demonstrate.',
  'For every deduction, identify the specific moment, explain what went wrong and describe what the setter could do differently.',
  'Highlight strengths as well as weaknesses, so the setter knows what to repeat and what to change.',
]
export type Mark = { id: string; name: string; points: number | null; did: string; improve: string; quote?: string; at?: number | null }
/** Points that did not apply are left out of both numbers. Too little to judge gives no score. */
export function tally(marks: Pick<Mark, 'points'>[]) { const L = marks.filter((m) => m.points !== null && m.points !== undefined); if (L.length < 3) return { total: null, of: L.length * MOST, score: null }; const total = L.reduce((n, m) => n + m.points!, 0), of = L.length * MOST; return { total, of, score: Math.round((total / of) * 1000) / 10 } }
/** A percentage, or an average of them, as points out of 18. */
export const points = (pct: number, digits = 1) => { const n = (pct / 100) * OUT_OF, f = 10 ** digits; return Math.round(n * f) / f }
export const fromPoints = (n: number) => Math.round((n / OUT_OF) * 1000) / 10
/** The KPIs that did not come up, which is why a call is out of 15 or 12 instead of 18. */
export const leftOut = (marks: Pick<Mark, 'name' | 'points'>[]) => marks.filter((m) => m.points === null || m.points === undefined).map((m) => m.name)
