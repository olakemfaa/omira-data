// Omira's first scripts, answers to objections and rules. They go into Scripts and rules once, while that page is empty.
// {your name}, {name}, {business} and {town} fill in on the Dialer. No prices, results or promises: those are for the meeting.
export type Starter = { name: string; kind: 'Script' | 'Objections' | 'Rules' | 'Product and pricing' | 'Training'; used?: string; body: string }
export const STARTERS: Starter[] = [
  { name: 'Voicemail', kind: 'Training', used: 'When you reach a recording', body: `Keep it under 20 seconds. Say your number slowly, twice.

"Hi {name}, this is {your name} with Omira Staffing. We help small companies take scheduling, quotes and other office work off the owner's plate. I had one quick question about how you handle that at {business}. You can reach me at [your number]. Again, that's [your number]. I'll try you again too. Have a good day."

Leave one message, not one for every try. Then choose Voicemail as the result.` },
  { name: 'Calling somebody back', kind: 'Training', used: 'Callbacks', body: `"Hi {name}, this is {your name} with Omira Staffing. You asked me to call you back today, so here I am. Is now still okay for two minutes?"

THEY SAY YES
"Great. Last time we spoke about [what your note says]. Is that still taking up your time?"
Then go straight to the meeting: "Would tomorrow at 10 or Thursday at 2 be better?"

THEY SAY NOT NOW
"No problem. Is later today or tomorrow morning better?" Log the new time while you are still on the call.

SOMEBODY ELSE ANSWERS
"Hi, {name} asked me to call back today. Are they in?"` },
  { name: 'Booking again after a missed meeting', kind: 'Training', used: 'Rebook calls', body: `Be friendly. Never make them feel bad about it.

"Hi {name}, this is {your name} with Omira Staffing. We had a call planned and I think we missed each other. Things come up, no problem at all. Is tomorrow at the same time better, or would later this week work?"

THEY GIVE A TIME
"Perfect. I'll send the new link to your email. Is it still [read the email back]?"

THEY ARE NOT SURE ANYMORE
"I understand. Can I ask what changed?" Listen. Answer in one sentence, then: "It's a short call and there's nothing to decide on it. Would Thursday be okay?"` },
  { name: 'Confirming tomorrow\'s meeting', kind: 'Training', used: 'The day before a meeting', body: `"Hi {name}, this is {your name} with Omira Staffing. Just a quick call to confirm we're still on for tomorrow at [time], your time. Did the link reach your email?"

THEY CONFIRM
"Great. If you have a minute before the call, think about the two or three jobs you'd like off your plate. That way you'll get the most out of it. Talk tomorrow!"

THEY CANNOT MAKE IT
"Thanks for telling me. What day is better?" Move the meeting while you are on the call.

NOBODY ANSWERS
Send the message that is ready on the meeting's page, then press Confirmed when they reply.` },
  { name: 'What Omira does, in plain words', kind: 'Product and pricing', used: 'When they ask what you do', body: `IN ONE SENTENCE
"We match small businesses in the U.S. with a trained virtual assistant who takes the office work off the owner's plate."

WHAT AN ASSISTANT CAN DO
Answer emails and messages. Keep the calendar. Follow up on quotes. Send invoices and reminders. Update customer records and spreadsheets. Order supplies. Post on social media. Research and lists.

HOW IT WORKS
1. A short call to learn what takes up their time.
2. We suggest an assistant who fits the work and the hours.
3. The assistant works remotely during the hours that were agreed.

WHERE THE ASSISTANTS ARE
In Nigeria. Say it openly when they ask.

PRICE
Do not give a price or a range on the phone, not even a rough one. "It depends on the hours and the kind of work. My colleague goes through that with you, and you'll have a clear number after that call."

DO NOT PROMISE
A start date, a saving, a result, or a certain person.` },
  { name: 'Calling rules', kind: 'Rules', used: 'Every call', body: `1. Say your real first name and Omira Staffing at the start of every call.
2. "Do not call me" in any words means Do not call, right away. No second try.
3. Tell the truth. Never say you are in the United States, that you know the owner, or that they are waiting for your call.
4. No prices, no promises, no start dates. Those are for the meeting.
5. If they ask whether the call is recorded, say that it can be.
6. Ask for the owner by first name. Save only the first name.
7. One polite answer to a no. After the second no, thank them and end the call.
8. Every callback and every meeting has a day and a time, on their clock.
9. Every call gets its real result and a short note.
10. Confirm every meeting the day before.` },
  { name: '"I\'m not interested"', kind: 'Objections', body: `"That's fair, you don't know us yet. Before I let you go, can I ask one thing: who handles your scheduling and quotes right now?"

They answer: "And is that something you'd like off your plate?"
They say no again: "I understand. Thank you for your time, {name}. Have a good day."` },
  { name: '"I\'m busy right now"', kind: 'Objections', body: `"I can hear that, so I'll be quick. Is later today or tomorrow morning better for two minutes?"

Get a real time and log it before you hang up.` },
  { name: '"How much does it cost?"', kind: 'Objections', body: `"It depends on the hours you need and the kind of work. My colleague goes through that with you, and you'll have a clear number after a short call. Would tomorrow at 10 or Thursday at 2 be better?"

They push for a number: "I'd only be guessing, and I don't want to give you the wrong one. That's exactly what the call is for."` },
  { name: '"Just send me an email"', kind: 'Objections', body: `"Happy to. What's the best address?" Spell it back.
"So I send you the right thing: what takes up most of your time in the office?"
"Thank you. I'll call you after you've had a look. Is Wednesday or Thursday better?"` },
  { name: '"We already have somebody for that"', kind: 'Objections', body: `"That's good to hear. Many owners still have a few things that land on their own desk. Is there anything you'd rather not be doing yourself?"

They name something: "That's exactly what an assistant could take over. Would a short call this week be worth it to see how?"` },
  { name: '"I do it all myself"', kind: 'Objections', body: `"I believe it, that's how most owners start. About how many hours a week does the office work take you?"

"And if you had those hours back, what would you use them for?" Use their own words when you ask for the meeting.` },
  { name: '"We can\'t afford it"', kind: 'Objections', body: `"I understand, you have to watch what goes out. Most people don't know what it would be for them until they've had the call. There's nothing to pay and nothing to decide on it. Would it hurt to have the number?"

Still no: "No problem. Would it be okay if I checked in again in a few months?"` },
  { name: '"Where are you calling from?"', kind: 'Objections', body: `"I'm in Nigeria. That's where our assistants are too. They work the hours you agree on, and you talk to them by phone, email or video like anybody else on your team."

Say it with a smile, then go on: "Can I ask who takes care of your scheduling at the moment?"` },
  { name: '"I want somebody here in the office"', kind: 'Objections', body: `"That makes sense for some work. Which parts have to happen in the office, and which ones happen on a computer or a phone?"

"The second part is what an assistant can take over, so the people in the office can do the rest. Would you like to see how that would look for {business}?"` },
  { name: '"How do I know I can trust them?"', kind: 'Objections', body: `"That's the right question to ask. On the call my colleague will tell you how we choose people, how you see the work they do, and what happens if it isn't a fit. Then you decide. Would tomorrow or Thursday work?"

Do not promise anything yourself. Write down the worry in the notes so the closer is ready for it.` },
  { name: '"How did you get my number?"', kind: 'Objections', body: `"It's the business number that's listed publicly for {business}. If you'd rather not be called, I'll take you off our list right now. Would you like me to do that?"

If they say yes: choose Do not call.` },
  { name: '"I have to talk to my partner"', kind: 'Objections', body: `"Of course. Would it help if you were both on the call? Then nobody has to repeat it. What day works for the two of you?"` },
  { name: '"I tried a virtual assistant and it did not work"', kind: 'Objections', body: `"I'm sorry to hear that. What went wrong?" Listen to all of it. Write it down.

"Thank you, that helps. My colleague should hear that before anything else, so you don't go through it again. Is Thursday at 2 okay for a short call?"` },
  { name: '"Is this a sales call?"', kind: 'Objections', body: `"It is, and I'll be quick. We take office work off the owner's plate. If that's not something you need, I'll let you go. Who handles your scheduling and quotes right now?"` },
  { name: 'Print shops', kind: 'Script', used: 'Print shop', body: `OPENING
"Hi, is this {name}? Hi {name}, this is {your name} with Omira Staffing. I know I'm calling out of the blue, so I'll be quick. We help print shops take the back-and-forth with customers off the owner's plate. Who handles order questions and quotes at {business} right now?"
Stop. Let them talk.

NO OWNER ON THE LINE
"Maybe you can help me. I'm trying to reach the owner. Who would that be, and when is a good time to catch them?"

ASK TWO OF THESE
"How much of your day goes to telling people where their order is?"
"Who chases customers for the right file or for their approval?"
"What happens to the quotes you sent out and never heard back on?"

CONNECT IT
"So [repeat what they said] is landing on you. That's the kind of thing our assistants take care of, remotely, during your shop hours. You stay on the printing."

ASK FOR THE MEETING
"The easiest next step is a short call with my colleague. They'll ask a few questions about the shop and show you how it would work. Would tomorrow at 10 or Thursday at 2 be better, your time?"

LOCK IT IN
Day and time on their clock. First name. Email, spelled back. Best number. What they need help with.
"I'll send the link to your email. If something comes up, will you let me know so we can move it?"

NOT TODAY
"No problem. When is a better time for two minutes, later today or tomorrow morning?"` },
  { name: 'Commercial cleaning companies', kind: 'Script', used: 'Commercial cleaning', body: `OPENING
"Hi, is this {name}? Hi {name}, this is {your name} with Omira Staffing. I know I'm calling out of the blue, so I'll be quick. We help cleaning companies take the office work off the owner's plate. Who handles your quotes and scheduling at {business} right now?"
Stop. Let them talk.

NO OWNER ON THE LINE
"Maybe you can help me. I'm trying to reach the owner. Who would that be, and when is a good time to catch them?"

ASK TWO OF THESE
"When a new request comes in while you're on a job, who answers it?"
"What happens to the quotes you sent out last month? Does somebody follow up?"
"Who sorts it out when one of the crew can't make it?"
"How do you keep up with invoices that haven't been paid?"

CONNECT IT
"So [repeat what they said] is landing on you. That's the kind of thing our assistants take care of, remotely, during your hours. You stay on the jobs and on getting new contracts."

ASK FOR THE MEETING
"The easiest next step is a short call with my colleague. They'll ask a few questions about your company and show you how it would work. Would tomorrow at 10 or Thursday at 2 be better, your time?"

LOCK IT IN
Day and time on their clock. First name. Email, spelled back. Best number. What they need help with.
"I'll send the link to your email. If something comes up, will you let me know so we can move it?"

NOT TODAY
"No problem. When is a better time for two minutes, later today or tomorrow morning?"` },
  { name: 'Any small business', kind: 'Script', used: 'Any other business', body: `OPENING
"Hi, is this {name}? Hi {name}, this is {your name} with Omira Staffing. I know I'm calling out of the blue, so I'll be quick. We help small businesses take the office work off the owner's plate. Who handles things like scheduling, emails and quotes at {business} right now?"
Stop. Let them talk.

NO OWNER ON THE LINE
"Maybe you can help me. I'm trying to reach the owner. Who would that be, and when is a good time to catch them?"

ASK TWO OF THESE
"What part of the office work takes up the most of your time?"
"Who answers when customers call or email while you're busy?"
"If you had an extra ten hours a week, where would you put them?"

CONNECT IT
"So [repeat what they said] is landing on you. That's the kind of thing our assistants take care of, remotely, during your hours. You get that time back for the business."

ASK FOR THE MEETING
"The easiest next step is a short call with my colleague. They'll ask a few questions and show you how it would work for you. Would tomorrow at 10 or Thursday at 2 be better, your time?"

LOCK IT IN
Day and time on their clock. First name. Email, spelled back. Best number. What they need help with.
"I'll send the link to your email. If something comes up, will you let me know so we can move it?"

NOT TODAY
"No problem. When is a better time for two minutes, later today or tomorrow morning?"` },
]
