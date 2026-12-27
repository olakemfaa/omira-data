// The Naijomi profile. Naijomi is an app of its own, with its own members and records. Nothing of it is kept here:
// OMIRA DATA signs an admin in to their own Naijomi account and passes on only the requests listed below.
export type NaijomiMe = { handle: string; name: string; main: boolean; posts: boolean; twoStep: boolean }
export type NaijomiInfo = { access: boolean; manage: boolean; address: string; sample: boolean; me: NaijomiMe | null; lists: { skills: { id: string; name: string }[]; topics: string[]; states: string[] } }
export type NaijomiSettings = { members: string[]; address: string; version: number }

type Rule = [method: 'GET' | 'POST' | 'PUT', path: RegExp, /** What Omira Watch says. Reading a page is not written down. */ words?: string]
const id = '[\\w-]{1,60}'
const r = (s: string) => new RegExp('^' + s.replaceAll(':id', id) + '$')
/** Everything this profile may ask Naijomi for. Paying people, bank details, private chats, following a member's activity and
 *  handing over the main admin role are left out on purpose: those are done inside Naijomi itself. */
export const RULES: Rule[] = [
  ['GET', r('today')], ['GET', r('stats')], ['GET', r('gigs')], ['GET', r('gigs/:id/stats')], ['GET', r('review')], ['GET', r('jobs')], ['GET', r('jobs/:id')], ['GET', r('jobs/:id/stats')],
  ['GET', r('news')], ['GET', r('members')], ['GET', r('members/:id')], ['GET', r('reports')], ['GET', r('team')], ['GET', r('links')], ['GET', r('mfa')],
  ['POST', r('mfa'), 'Naijomi: turned on two-step sign-in'],
  ['POST', r('gigs'), 'Naijomi: saved a gig'], ['POST', r('gigs/:id/open'), 'Naijomi: opened a gig'], ['POST', r('gigs/:id/close'), 'Naijomi: closed a gig'], ['POST', r('gigs/:id/back'), 'Naijomi: sent a gig back'],
  ['POST', r('review/:id'), 'Naijomi: decided on somebody’s work'],
  ['POST', r('jobs'), 'Naijomi: saved a job'], ['POST', r('jobs/picture'), 'Naijomi: added a job picture'], ['POST', r('jobs/:id/check'), 'Naijomi: checked a job is still open'], ['POST', r('jobs/:id/close'), 'Naijomi: closed a job'], ['POST', r('applications/:id'), 'Naijomi: moved an application'],
  ['POST', r('news'), 'Naijomi: saved a story'], ['POST', r('news/fetch'), 'Naijomi: read a link for a story'], ['POST', r('news/intake'), 'Naijomi: checked the news sources'], ['POST', r('news/headlines'), 'Naijomi: switched automatic headlines'], ['POST', r('news/headlines/:id/remove'), 'Naijomi: removed a headline'], ['POST', r('news/leads/:id/skip'), 'Naijomi: skipped a headline'],
  ['POST', r('news/:id/review'), 'Naijomi: sent a story for review'], ['POST', r('news/:id/check'), 'Naijomi: did the second check on a story'], ['POST', r('news/:id/publish'), 'Naijomi: published a story'], ['POST', r('news/:id/withdraw'), 'Naijomi: took a story down'], ['POST', r('news/:id/draft'), 'Naijomi: moved a story back to drafts'],
  ['POST', r('members/:id/block'), 'Naijomi: put a member on hold'], ['POST', r('members/:id/unblock'), 'Naijomi: took a member off hold'], ['POST', r('members/:id/handle'), 'Naijomi: corrected a username'],
  ['POST', r('reports/:id'), 'Naijomi: answered a report'], ['POST', r('links'), 'Naijomi: changed the Follow us links'],
  ['PUT', r('team/:id'), 'Naijomi: changed somebody’s role'], ['PUT', r('flags/:id'), 'Naijomi: paused or opened a part of the app'],
]
export const ruleFor = (method: string, path: string) => RULES.find(([m, p]) => m === method && p.test(path))
