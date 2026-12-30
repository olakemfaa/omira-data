// The first-day guide for appointment setters. The words live here; admins can change any part in the app.
// How the text is written: "## " a small heading, "- " a point, "1. " a step, "> " words to say, "| a | b |" a table row (the first row is the head),
// "**bold**", "[text](/page)" a link. {dials}, {setter_pay}, {leader_pay}, {company}, {me} and {hours} fill in by themselves.
export type GuidePart = { id: string; title: string; text: string; group: string; body: string }
export const GUIDE_CHECKS: [string, string, string][] = [
  ['profile', 'Fill in your profile and add a picture', '/me'],
  ['phone', 'Connect your phone line, plug in your headset and test your microphone', '/sales/dialer'],
  ['clock', 'Learn what time it is where you will call today', ''],
  ['script', 'Read the script out loud three times', '/sales/playbook'],
  ['objections', 'Practice the five objections you will hear most', '/sales/playbook'],
  ['opening', 'Practice your opening until it takes under 15 seconds', ''],
  ['dialer', 'Open the Dialer and look at every button before the first call', '/sales/dialer'],
  ['results', 'Learn the 13 call results', ''],
  ['first10', 'Make your first 10 calls', '/sales/dialer'],
  ['callback', 'Log a callback with a day and a time', ''],
  ['report', 'Send your report at the end of the day', '/r/daily_reports'],
  ['review', 'Listen to one of your own calls and write down one thing to do better', '/sales/calls'],
]
export const GUIDE: GuidePart[] = [
  { id: 'welcome', group: 'Start here', title: 'What your job is', text: 'The whole job in one minute.', body: `Your job is to book meetings with business owners in the United States. You do not sell on the phone. You find the owner, find out what takes up their time, and get them to agree to a short meeting with us. The person who runs the meeting does the selling.

## What we do
{company} matches businesses in the United States with a trained virtual assistant in Nigeria. The assistant works remotely and takes routine work off the owner: answering emails and messages, scheduling, following up on quotes, chasing invoices, keeping records and similar jobs. Our slogan is **Work Less. Achieve More.**

## What a good day looks like
- **{dials} calls, or one booked meeting.** Book a meeting early and your day counts as met.
- Every callback you promised is made on time.
- Every call has a result and a short note.
- Your report is sent before you finish.

## What you earn on top of your pay
- **{setter_pay}** for every meeting you booked that is held. Held means they showed up. A booking that never happens pays nothing, so book people who really want to come.
- The setter leader gets {leader_pay} for each held meeting booked by another setter.
- See yours on [Commissions](/sales/commissions). It is added by itself when the meeting is marked held.` },
  { id: 'today', group: 'Start here', title: 'Your first day, hour by hour', text: 'Follow this order and you will not feel lost.', body: `1. **Before you call (45 minutes).** Finish your profile. Read this guide to the end. Read the script out loud three times. Read the answers to objections.
2. **Set up (15 minutes).** Quiet room, headset on, water next to you, laptop plugged in, notifications off. Open the [Dialer](/sales/dialer).
3. **First block (60 minutes).** Do not aim for a booking. Aim to say the opening smoothly 20 times. Give every call a result.
4. **Pause (10 minutes).** Which sentence felt wrong in your mouth? Say it your own way, keep the meaning.
5. **Second and third block (90 minutes each, 10 minutes between).** Now ask for the meeting every time you reach the owner.
6. **Last 30 minutes.** Make the callbacks that are due. Check that no call is waiting for a result. Send your [daily report](/r/daily_reports).

## Expect this
Most calls are not answered. That is normal and it is not about you. In our calling before this app, about 1 call in 9 or 10 reached a decision maker, and it took a few hundred calls to get one meeting. The people who book are the ones who keep an even pace and call back when they said they would.` },
  { id: 'times', group: 'Start here', title: 'When to call: their time and yours', text: 'You can call at any time. This shows when their offices are open.', body: `You can call at any time. The Dialer gives you businesses that are at work right now first, then all the others, and it always shows their time next to the number. Most offices are open from 9 AM to 5 PM **where they are**:

{hours}

## Good to know
- The clocks in the United States change twice a year, in March and November. Nigeria's do not. The table above is always right for today.
- When somebody says "call me at 2", they mean **2 on their clock**. Type it as they said it. The app turns it into your time.
- Say the time zone when you book: "2 PM your time, Eastern".
- People answer more at some hours than others. [Winning lists](/sales/winning) shows which hours work best, if you can see that page.` },
  { id: 'screen', group: 'Using the app', title: 'The Dialer, step by step', text: 'What each button does.', body: `1. [Clock in](/team/clock) with a picture when you start work. Then open [Dialer](/sales/dialer), choose your campaign and press **Start calling**. If you forget, your first call clocks you in at that time. Clock out when you finish.
2. Look at the business for a few seconds: name, town, owner's name, their time, earlier notes. If it says we know them from another sheet, read what happened there first.
3. The first call starts by itself after 3 seconds, or press **Call now**. After every logged call the next one is dialed.
4. They pick up: use the script on the right. Press **Objections** for the answers and **About them** for earlier calls and notes.
5. While you talk, tick what you got: **Booking**, **Email**, **DM name** or **Call back time**. Each one opens the box it needs right there.
6. Press **Log call, dial next**. It hangs up, saves everything and dials the next business. If you got nothing, choose how it went first, such as Not interested.
7. Nobody answered? Press **No answer**, **Voicemail**, **Busy** or **Wrong number** once. It is saved and the next call starts.
8. Wrong press? The line above the script shows the last call. Press **Change**.

## Buttons worth knowing
- **Wait** stops the countdown so you can read first.
- **Skip** passes this business for now.
- **Stop auto-dial** is at the top at all times. Pressing Esc does the same.
- **The gear** opens your calling settings: auto-dial, the time before the next call, and emails that go by themselves.
- **Pause** stops the calls. Your place is kept.
- **I did not place this call** removes a call that never went out.
- **Let the AI do it** files the result from the recording. Use it only when you are sure the recording is clear.` },
  { id: 'results', group: 'Using the app', title: 'The 13 call results and when to use each', text: 'The right result decides what happens next.', body: `| Result | Use it when | What the app does next |
| Meeting booked | They agreed to a day and time | Adds the meeting and reminds everybody |
| Interested | They want to know more, no time agreed | Keeps the business warm. Add a callback date |
| Follow up (call back) | They gave you a time to call again | Reminds you, and keeps it open until somebody answers |
| Email requested | They asked for something in writing | Saves the email. Ask when you can call after they read it |
| Decision maker unavailable | The owner exists but is not in | Ask for the best time and log a callback |
| Gatekeeper | Somebody else answered and would not put you through | The business comes back later |
| Not interested | A clear no from the owner | You choose: try in 3 months, leave it, or never call again |
| No answer | It rang out | Tried again another day |
| Voicemail | You reached a recording | Tried again another day |
| Busy | The line was busy | Tried again |
| Wrong number | It is not that business | We stop calling this number |
| Do not call | They asked us to stop calling | Never called again, and open callbacks are closed |
| Other | Nothing above fits | Write a note |

## Two rules
- Somebody who says "take me off your list" or "do not call again" is always **Do not call**. No exceptions, and no last try.
- Never choose a better result than what happened. The recordings are checked, and a wrong result hides a real problem.` },
  { id: 'callbacks', group: 'Using the app', title: 'Callbacks: how not to lose one', text: 'A callback is a promise you made for the company.', body: `- When a callback is due, a red bar shows at the top of every page. Press it and the call starts.
- **The bar stays until you made the call and gave it a result.** It cannot be closed.
- Nobody answered? You do not have to do anything. The callback comes back later the same day, and then on the next days, until somebody answers.
- Always say why you are calling back: "You asked me to try you today at 2."
- See all of yours under [Follow-ups](/r/followups).

## Ask for a real time
> "When is a better time, later today or tomorrow morning?"
"Sometime next week" is not a time. Offer two choices and let them pick.` },
  { id: 'opening', group: 'On the phone', title: 'The first 15 seconds', text: 'This decides most calls.', body: `Say who you are, why you called them, and ask one question. Then stop talking.

> "Hi, is this {name}? Hi {name}, this is {me} with {company}. I know I'm calling out of the blue, so I'll be quick. We help small companies take the office work off the owner's plate. Who handles things like scheduling and following up on quotes for you right now?"

## What makes it work
- **Smile while you talk.** People hear it.
- **Slow down.** Say your name and the company clearly. On a U.S. line, slower sounds more sure.
- **Use the first name** if you have it.
- **Do not ask "How are you today?"** first. It tells them it is a sales call.
- **After your question, be silent.** Count to three in your head. Let them fill it.

## Never say
- That you are calling from the United States, or that you are somebody else.
- That we promise a result, a saving or a start date.
- Anything about how much we charge. We talk about price in the meeting, when we know what they need.` },
  { id: 'gatekeeper', group: 'On the phone', title: 'When somebody else answers', text: 'Be kind to them. They decide if you get through.', body: `The person who answers is often family or the office manager. Ask for help instead of trying to get around them.

> "Hi, maybe you can help me. I'm trying to reach the owner. Who would that be?"

> "Thank you. And when is usually a good time to catch them?"

- Write down the owner's **first name**, even if you do not get through. Getting it counts as a deliverable in the rankings on your [Setter hub](/sales/hub).
- They ask what it is about: "It's about taking some of the office work off the owner. It's a quick question for them."
- They say "send an email": ask for the owner's email, and ask when you should call after they have read it.
- Never pretend you know the owner or that they are waiting for your call.` },
  { id: 'questions', group: 'On the phone', title: 'Questions that lead to a meeting', text: 'Two or three are enough. Then ask for the meeting.', body: `Ask one, listen to the whole answer, and use their words in your next sentence.

- "What part of the office work takes up the most of your time?"
- "Who answers when customers call or email while you are on a job?"
- "How do you follow up on quotes you sent out?"
- "If you had an extra ten hours a week, where would you put them?"
- "Has anybody ever helped you with that, or has it always been you?"

## Then ask for the meeting
> "That is exactly the kind of thing our assistants take care of. The easiest next step is a short call with my colleague. They'll ask a few questions and show you how it would work for you. Would tomorrow at 10 or Thursday at 2 be better?"

- Offer **two times**. Do not ask "Would you like a meeting?"
- When they say yes, stop selling. Take the details.` },
  { id: 'booking', group: 'On the phone', title: 'Booking a meeting that really happens', text: 'Only held meetings count, so lock it in.', body: `Before you hang up, get all six:
1. The day and time, **on their clock**.
2. Their first name, and that they are the person who decides.
3. Their email. Spell it back letter by letter.
4. The best number to reach them on that day.
5. One sentence about what they need help with. Write it in "What do they need help with?"
6. Their yes to the plan: "I'll send the link to your email. Will you be near your phone or computer at that time?"

> "Perfect. So that's Thursday at 2 PM Eastern with my colleague. If anything comes up, will you let me know so we can move it?"

## The day before
The app reminds you to confirm the meeting and gives you a message that is ready to send. Confirm **every** meeting. It takes a minute, and it is the best way to stop no-shows.

## If they do not show up
Mark it **Not held**. The app gives you a call to book it again. Call the same day if you can, and be friendly: "We missed you today. Is tomorrow at the same time better?"` },
  { id: 'objections', group: 'On the phone', title: 'When they say no', text: 'Agree, answer in one sentence, ask again.', body: `Most first noes are a reflex, not a decision. Stay calm and use three steps:
1. **Agree.** "I understand."
2. **Answer** in one sentence.
3. **Ask** for the meeting or a time to call back.

## The five you will hear most
- **"I'm not interested."**
> "That's fair, you don't know us yet. Can I ask one thing before I go: who handles your scheduling and quotes right now?"
- **"I'm busy."**
> "I can hear that, I'll be quick. Is later today or tomorrow morning better for two minutes?"
- **"How much is it?"**
> "It depends on the hours and the kind of work, and my colleague goes through that with you. It's a short call and you'll have a clear number. Would tomorrow or Thursday be better?"
- **"Just send me an email."**
> "Happy to. What's the best address? And when should I call to see what you thought, Wednesday or Thursday?"
- **"We already have somebody."**
> "That's good. Is there anything that still lands on your desk that you'd rather not do?"

More answers are in [Scripts and rules](/sales/playbook) and next to every call in the Dialer.

**One polite try, then stop.** If they say no a second time, thank them and end the call well.` },
  { id: 'accent', group: 'On the phone', title: 'Being understood on a U.S. line', text: 'Clear beats perfect. Nobody needs to change their accent.', body: `- Speak about one step slower than you do with friends. Pause between sentences.
- Keep the microphone two fingers away from your mouth, a little to the side.
- Finish the ends of your words: "schedul**ed**", "quot**es**", "cost**s**".
- Say numbers one by one: "two, one, four" and not "two fourteen".
- Did not catch it? "Sorry, the line dropped for a second. Could you say that again?"
- Spelling an email: "B as in boy, D as in dog, M as in Mary, N as in Nancy".

## Words they use
| They say | They mean |
| Quote or estimate | The price you give a customer before a job |
| Invoice | The bill |
| Crew | The workers on a job |
| Walk-through | A visit to look at a place before giving a price |
| Voicemail | The recording where you leave a message |
| I'm in a meeting | Call me later |
| Shoot me an email | Send me an email |
| Touch base | Talk again |
| I'll pass | No |` },
  { id: 'industries', group: 'Who we call', title: 'The businesses we call', text: 'Know their day and you will sound like you belong.', body: `## Commercial cleaning companies
They clean offices, schools, clinics and shops, mostly in the evening and at night. The owner often works on jobs and does the office work after that.
- **What eats their time:** answering new requests, sending quotes, planning crews, somebody not showing up, chasing unpaid invoices.
- **What an assistant can take over:** the inbox, follow-up on quotes, the crew schedule, invoices and reminders, asking customers for reviews.
- **Best question:** "What happens to the quotes you sent out last month? Does somebody follow up?"

## Print shops
They print signs, shirts, banners, flyers and business cards. Customers want to know when their order is ready.
- **What eats their time:** questions about orders, asking customers for the right file, waiting for approval of the design, sending quotes, supplies.
- **What an assistant can take over:** order updates, chasing files and approvals, quotes, invoices, simple design changes, social media posts.
- **Best question:** "How much of your day goes to telling people where their order is?"

## Any other small business
Ask what they do again and again every week. If it happens on a computer or a phone, an assistant can probably help.` },
  { id: 'rules', group: 'Rules', title: 'Rules we never break', text: 'These protect you, the client and the company.', body: `- **Do not call means do not call.** Mark it the moment they ask.
- **Tell the truth.** About who you are, where you are and what we do. If they ask where you are calling from, say so: "I'm in Nigeria. That's how we match you with a full-time assistant for your business."
- **Tell them about the recording if they ask.** Our calls can be recorded. Never say they are not.
- **No prices, no promises, no start dates.** That is for the meeting.
- **Never argue** and never hang up on somebody. "Thank you for your time, have a good day" ends every call.
- **Keep lists and names inside the app.** No copies, no photos of the screen, no sharing in personal chats.
- **Never share your password** or let somebody else call from your account.
- **Only write what happened.** Made-up calls or results are treated as dishonesty.` },
  { id: 'numbers', group: 'Rules', title: 'Your numbers and what they tell you', text: 'Use them to know what to fix.', body: `See yours on the [Setter hub](/sales/hub), under Rankings and statistics. Reports for the week, month and quarter are made there too.

| When this is low | It usually means | Try this |
| Calls made | Too much time between calls | Turn on auto-dial and keep notes to one line |
| People reached | Calling at the wrong hours | Call earlier or later in their day |
| Decision makers | Stopped by whoever answers | Ask for help and for the owner's first name |
| Meetings booked | You talk but do not ask | Offer two times on every good call |
| Meetings held | Weak bookings | Get all six details and confirm the day before |

## Deliverables
These count next to bookings: a **callback time**, the **owner's name** and an **email address**. On a day without a booking they show that you moved things forward.` },
  { id: 'problems', group: 'Help', title: 'When something goes wrong', text: 'Try this first.', body: `| Problem | Do this |
| They cannot hear you | Check that your browser may use the microphone, then unplug the headset and plug it in again |
| The phone says it is not ready | Reload the page and wait until RingCentral shows you are signed in |
| "Nobody to call right now" | Press Check again. If it stays like that, tell your leader the list is finished |
| A call has no result | Press the bar at the top and finish it |
| You chose the wrong result | Open the call under [Calls](/sales/calls) and change it |
| Power or internet is gone | Message your leader right away. Turn on your phone's hotspot and carry on when you can |
| Somebody is angry or rude | "I'm sorry for the trouble, I'll make sure you're not called again." Mark Do not call. Take one minute, then go on |

## Who to ask
- **Calls, scripts, lists:** the appointment setter leader.
- **Pay, days off, contract:** the HR manager.
- **The app does not work:** press **Report a problem** in the menu, or tell your leader.
- **Anything else:** ask in [Messages](/chat). A question on day one is a good sign.` },
  { id: 'card', group: 'Help', title: 'The one-page reminder', text: 'Keep this open next to you, or print it.', body: `1. **Look** at the business for a few seconds.
2. **Open:** name, company, why you called, one question. Then be silent.
3. **Ask** two questions about their time.
4. **Offer** two times for a short meeting.
5. **A no?** Agree, answer in one sentence, ask once more.
6. **Lock it in:** their time zone, first name, email, number, what they need.
7. **Result and note** right away.
8. **Callbacks** first, new calls after.
9. **Confirm** tomorrow's meetings.
10. **Report** before you leave.

**{dials} calls or one booked meeting. Every callback on time.**` },
]
