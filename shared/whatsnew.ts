// What changed in the app, in plain words. Each note shows once, on the page it is about, to the people who can open that page.
// Adding a feature: put a new note at the top. `id` never changes afterwards. Keep `text` to what somebody can do now, in one or two sentences.
import type { ModuleKey } from './schema.ts'

export type News = { id: string; on: string; page: string; title: string; text: string; needs: [ModuleKey, 1 | 2 | 3 | 4]; /** A button: its words, and the event it sends. */ act?: [string, string] }
export const NEWS: News[] = [
  { id: 'hiring-choose', on: '2026-12-23', page: '/sales/hiring', needs: ['hiring_now', 3], title: 'Search anything you like', text: 'Press Choose what to search and mix industries, states, data sheets and positions, or take all of them.' },
  { id: 'own-email', on: '2026-12-23', page: '/sales/dialer', needs: ['dialer', 3], title: 'Send from your own email', text: 'Connect your email once. The messages after your calls then go out from your address with one press.', act: ['Connect my email', 'connect-email'] },
  { id: 'company-money', on: '2026-12-23', page: '/r/staff_payments', needs: ['staff_payments', 3], title: 'Money for company work', text: 'When you send somebody money to buy or do something for the company, choose For company work and write what it was for. It is kept apart from their pay.' },
  { id: 'hiring-now', on: '2026-12-23', page: '/sales/hiring', needs: ['hiring_now', 2], title: 'Businesses that are hiring', text: 'The app looks through business websites for office and front desk jobs. Call these first: press Call, or choose a few and add them to your call list.' },
  { id: 'after-call-email', on: '2026-12-23', page: '/sales/dialer', needs: ['dialer', 3], title: 'Send an email right after the call', text: 'Choose Meeting booked and the thank-you email and text open, already written. When nobody answers, a short email is ready too. Read it, change it if you like, and press send or skip.' },
  { id: 'messages', on: '2026-12-23', page: '/sales/messages', needs: ['outbox', 1], title: 'Every email and text in one place', text: 'See what was sent after meetings and missed calls, and who wrote back. Managers can change the wording here, and let the missed-call email go by itself.' },
  { id: 'email-replies', on: '2026-12-23', page: '/sales/messages/replies', needs: ['outbox', 1], title: 'Real replies go to the top of the call list', text: 'When a person answers our email, whoever called them last gets the call. Out-of-office and other automatic answers are kept apart.' },
  { id: 'shortlists', on: '2026-12-23', page: '/sales/shortlists', needs: ['shortlists', 2], title: 'Send a prospect three VAs in one link', text: 'Pick the VAs and send the page. The prospect sees each full profile, CV and intro video, and you are told when they open it and who they want to meet.' },
  { id: 'va-cv', on: '2026-12-23', page: '/r/approved_vas', needs: ['approved_vas', 3], title: 'CVs on every approved VA', text: 'Open a VA to add their CV. If it came with their application, it is there already.' },
  { id: 'handbook', on: '2026-12-23', page: '/ops/handbook', needs: ['handbook', 1], title: 'Write down how the work is done', text: 'Add each task for your client step by step, with pictures. If you are away, your backup can follow it.' },
]
