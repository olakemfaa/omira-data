# OMIRA DATA: build notes (for Claude or a developer)

Source: this folder. Runs from `%USERPROFILE%\OMIRA DATA Files\runtime` on http://127.0.0.1:4780. Records: `OMIRA DATA Files\storage\omira.db`. Never edit the runtime copy by hand, and never open the real database in a test.

## The prayer form · January 2, 2027 (Claude)

- Ola's Google form for the Mirola Prayer and Appreciation Initiative, rebuilt as a starting point in Forms (`prayer` in `TEMPLATES`, `shared/forms.ts`). It is a plain form, not a job application: nobody who answers it becomes an applicant. No graduate, NYSC, school or CV questions (Ola's wish). The title, the thanksgiving and the permission all say Naijomi, not Mirola (Ola, 2027-01-02).
- It asks name, gender, email, WhatsApp, who referred them (name and phone only after Yes), bank, account name, account number (10 digits, first zero kept), and at the end the video and two agreements.
- **Videos can have a shortest length** (`least` on a file question, next to `secs`), checked on the phone before sending and again on the server. "Shortest video" in the form editor.
- **Bank answers never reach the Brain** (`aboutBank`): not its memory and not "sum up answers".
- Test: `tests/prayer.try.ts`.

## Industry research · January 2, 2027 (Claude)

- `/data/research` (permission `research`: 2 see, 3 count), `server/research.ts`, `server/research-worker.ts`, `server/industries.ts`, `web/src/research.tsx`. Ola wants to see what an industry would bring before scraping it, and to scrape the ones with the most emails and decision-maker names first.
- **Counts:** read from the saved directories `finder/map_XX.parquet` and `fsq_XX.parquet`, one state at a time in a process of its own. It never downloads, waits while a search runs, and saves after each state (`research`, `research_runs`), so a restart goes on. The first count starts by itself (`researchBeat`). The whole country takes about half an hour.
- A business is one phone number, or its name and ZIP code. Chains (a `brand`, or one name in 12 ZIP codes of a state) are left out. The scraper's own types (`kinds.ts`) are matched by category and name, every other category becomes an industry of its own (`industries.ts`), and public places and vague categories are left out.
- **Estimates:** the directories have no DM names and not every email. "Likely" = what is listed times what our own sheets brought for each listed email (and for each website, for DM names; medical types learn from medical types). A state counts as scraped when our sheets hold at least 5% of its businesses, and then shows its real numbers. An industry we have in some states leans on its own results (more with more states), then on the other industries. The page says how far off the estimates were on industries we have.
- An industry in somebody's own words is counted by name and category and stays in the list (`own:`).
- The worker runs at priority 10, not 19: at the lowest priority it never finished on a busy computer.
- **Scrape box** (Ola, 2027-01-02): Scrape next to an industry opens `web/src/statepick.tsx`: All states, Not scraped yet, 10 states with the most emails, or tap states one by one. `GET /api/research/plan` (needs finder 3) gives the estimates, what the scraper looks for (`scrapeAs`), states being scraped now, and the usual speed for the time estimate. It starts a normal scrape list (`POST /api/finder/list`), one search for each state. The Lead scraper's State field has the same All states and Choose states.
- **Joined industries** (Ola, 2027-01-02): an industry made of several directory categories (Bars and nightclubs, Fast food, breakfast and food trucks) is searched by the same category pattern it is counted by (`joinedKind` in `server/industries.ts`, field `cat` on a Kind). Words too loose for a business name (bar, farm, market, investment) count only as a category or on the website. Its sheets are recognised again by `scraperFor`.
- Tests: `tests/research.test.ts`, `tests/research.try.ts`.

## The report at the end of a setter's day · January 1, 2027 (Claude)

- `server/dayreport.ts`, `web/src/dayreport.tsx`, page `/sales/day?day=&user=`. Sign out and both ways of clocking out call `POST /api/day-report`; a setter with calls that day gets the report on the screen and one note in the bell and on the phone. Everybody else simply goes on, and no answer within 8 seconds never holds up a sign-out.
- Every number (average out of 18, best, worst, each KPI, what they did) is read from the calls each time. Only the AI's words are kept (`day_reports`, one row for each person, day and business). Without the AI, the reasons come from the grading itself.
- **Cost:** one Claude call for a report, at most 3 for a day (calls graded afterwards), plus one when somebody presses Write the feedback. Nothing is read twice while the scores are the same (`sign`).
- The best call is the highest score, but never one with the result Do not call (Ola, January 1, 2027). Those calls still count in the average and can be the worst call.
- **Daily setter reports** (`/sales/days?day=`, `GET /api/day-reports`, permission `setterdays`: 1 own, 2 everybody's). Every setter's report of any day, the 31 days around it, and who made no calls. Ola asked for it under Sales, for the setter leader and for Ola. People who already saw everybody's Daily log got 2 once (`grants_setterdays_v1`).
- Each report also goes as a note to everyone with the Lead appointment setter badge and to the owners (`told` = it was sent). Somebody else who may see the page gets no note.
- `dayCatch` (every 10 minutes): from 9 PM company time, and the morning after, whoever spoke with somebody and never signed out gets the report too. Somebody who called in the last hour is left alone.
- It waits up to 20 minutes for recordings that are still being graded. Later grades change the report without another note, except when the first one had no score at all.
- Own report: always. Somebody else's: Daily setter reports permission 2; the words stay hidden for whoever may not see recordings.
- Tests: `tests/dayreport.test.ts`, `tests/dayreport.try.ts` (PART=1 computer, PART=2 phone, pretend Claude).

## Two meeting times ready to offer · January 1, 2027 (Claude)

- `GET /api/offer-times` (`server/offertimes.ts`): a morning and an afternoon on the next two business days in the prospect's time zone, from tomorrow, between 8 AM and 6 PM Eastern. Skips meetings of the closer, interviews, calendar events up to 4 hours, off days and U.S. office holidays. `skip` moves on by business days.
- `TwoTimes` in `web/src/call-work.tsx`: one slim row in the dialer (every result button must stay in view), the full sentence in `WrapUp`. One press ticks Booking and fills in the time and the closer (the campaign's, else the first main admin). Nothing is saved until Log call.

## Every document, or only the chosen ones · January 1, 2027 (Claude)

- Somebody with the Documents page sees every document (`users.docs` is null, as before) or only a list of ids. Chosen in their Permissions ("Every document", "Only chosen ones"), or from the document itself with the people button ("Who can see it", admins only).
- The server decides (`mine`, `shown`, `wanted` in `server/documents.ts`): a document that is not theirs answers 404 everywhere, and its name, numbers and file never leave. That also holds for somebody who can edit. What they attach themselves is added to their list. New documents stay hidden from people with a list.
- **Delete for good** sits beside Bring back under Removed, admins only, with one question first. It deletes every version's file, the history and the numbers. Older backups keep their copy until they are replaced.
- Ticking somebody from a document opens the page for them (can see). Taking away their last one hides the page again. Somebody who saw everything keeps all the others, in both businesses.

## Call scripts and the Cold Call Grading System · January 1, 2027 (Claude)

- **Scripts are uploaded, not typed:** Sales, Scripts and rules has three tabs: Scripts (`web/src/scripts.tsx`), Rules and other notes (the old list without scripts) and How calls are graded. `POST /api/scripts/upload` takes several PDF, Word or text files; one bad file does not stop the others. `server/scripttext.ts` reads the lines of a PDF with their place on the page, `shared/scripts.ts` turns them into parts (You, Prospect, directions, objections) without any AI and keeps every word. The job `script` then lets the AI order scripts without those marks, pick the kind of business and write what to listen for (`playbook.parts`). The starter documents (`server/starters.ts`) are gone and are never loaded again.
- **Which script counts** (`scriptFor`): the setter's own choice, then the campaign's, then the kind of business, then "Any business", then the newest. The choice (`PUT /api/dialer/script`) also changes the call they are on. Every outbound call keeps `calls.script_id`; it can be changed on the page of the call, which reads the call again.
- **Who said what** (`whoSpoke` in `server/callai.ts`, names in `shared/calls.ts`): Zoom records both voices on one track, so Claude names every line from what is said. Lines are cut only where the speaker changes and carry `guess: true`; Read again works the names out again. Older graded calls get their names once at start-up (job `who`), without touching a result or a score. A recording with two real tracks still uses the tracks. While the recording plays, the line being said stays in view.
- **Grading is Ola's Cold Call Grading System** (`shared/kpis.ts`, word for word in spirit from the PDF): six KPIs, 0 to 3 points, 18 in all. 0 is Ola's addition to the PDF: not done at all when the call needed it, or done horribly. A weak try is 1, and no chance to show it is left out. That includes a prospect who says no and hangs up: the AI is told how many seconds after the last words the line closed. The call and the list of calls say which KPI is left out and why the score is out of 15. **Last 15 Seconds always counts** (Ola, January 1, 2027): a call that ends abruptly, hang-ups too, is always 0 there, with no exceptions, as long as it is sure that the call just ended. The AI says how the call ended (closed, cut off, not sure) and `lastPoints` in `server/callai.ts` sets the 0. A KPI without a fair chance is left out, so a call without an objection is out of 15. `calls.score` stays a percentage; `points()` shows it out of 18. Reviews have `kind: 'kpis'`; older ones keep their old layout until somebody presses Read again. The script check is in the same answer of the AI and never changes the points. "Said" only counts when the quoted words are in the transcript.
- The first 15 seconds start when our caller first speaks (`edges` in `server/callai.ts`), so a recorded greeting or a phone menu does not use them up.
- The AI reads words and cannot hear a voice. Tonality is judged by wording and pace, and the page says so.
- `tests/scripts.try.ts` (SCRIPT=<file> tries a real script, ONLY=desk or phone). `tests/ready.ts` now finishes the whole profile. `tests/dialer.try.ts` PART=1 stopped matching the dialer before this work (auto-dial pauses after Voicemail with the pretend Zoom line).

## Tasks made simple, and alerts on days off · January 1, 2027 (Claude)

- **Three permissions, nothing else:** `tasks` is 0 (hidden), 1 (only what is given to them) or 4 (sees, gives out and changes everybody's). Everybody starts with 1 (`startsWith`). `grantsFor` reads 2 and 3 as 4, and there is no "only look" (`view:tasks`). `taskGrants` in `db.ts` moved the saved ones once: 3 and up became 4, 2 (could look at everybody's) became their own.
- `server/tasks.ts`: the page, the history, the numbers, giving one task to several people (one each), "seen", and everything that happens when a task is saved. With their own, a person can only say they saw it and mark it completed. They can add, change and delete tasks they made for themselves.
- **Documents take HTML files too:** `paper(q, { html: true })` (ID cards stay PDF only). A web page is shown in a sandboxed frame from `/api/documents/:id/view` with its own rules (`PAGE_RULES`); Present (`usePresent`) puts that same frame on the full screen; on an iPhone, which cannot, it covers the app. Never add `allow-same-origin`, or an attached page could use the app as whoever opens it.
- **Pending tasks come first on the dashboard:** `PendingTasks` sits above everything on the Omira and icL dashboards, with the answer buttons, for whoever has one. It cannot be hidden with Customize, and it disappears when nothing is pending.
- Tasks have `seen_at`, `done_at` and `next_id` (the next one of a repeating task, taken away again on undo). "Doing" is gone. Passing a task to somebody else clears `seen_at`. Tasks the app makes itself (no `created_by`) need no "seen".
- `web/src/tasks.tsx`: one page, two views (`can('tasks', 4)`). The old table is at `/r/tasks?table=1` and for links with filters. `TaskForm` is used everywhere a task is added. The menu shows how many tasks somebody has not answered (`session.tasks`).
- **Days off saved afterwards:** `server/offclear.ts` takes back "Not clocked in yet", "is late" and report alerts of days that are closed, and sets the late marks aside (`clock.off_was`), so they return when the day off is removed. It runs when a day off is saved or removed and every 30 minutes. The Schedule expects nobody on a day off, and "no report for three workdays" skips days off.

## The question people stop on · January 1, 2027 (Claude)

- `form_opens.step` holds the furthest screen somebody got to (a question id, `check` or `late`), `step_at` the last sign of life. The form tells the server each new screen once they have answered something (`onPage` in `formflow.tsx`, `/progress`). Opening the first question is still not "started".
- `server/formstops.ts`: everybody counts once (by visitor), somebody who came back and finished did not stop, and somebody active in the last hour is not counted yet. "Where people stop" uses the same people now; it counted every visit before, so its numbers went down.
- The average and the list only use people whose exact question is known (from January 1, 2027). For older ones only the part of the form is known, and the card says how many. Questions are numbered in the order of the form as it is now; one that was removed is not counted.

## Company ID cards · December 31, 2026 (Claude)

- One PDF per team member (`staff.id_card`, files with resource `idcard`), shown in `Papers` under the signed agreement. Only the main admin and admins can add, replace or remove it, and only once the person has an account. The person sees their own card in their profile; nobody else can open it, whatever their Staff permission is. It is never asked for at sign-up.

## Out of credit is one alert a day · December 31, 2026 (Claude)

- Recordings are retried every half hour while Claude has no credit, so "Background work is failing" and "Back to normal" took turns all night. `alerts.ts` now has one problem, `credit`, that stays until Claude answers again. It is sent once, then at most once a day after 9:00 AM Eastern (`daily`). Failures for any other reason still alert as before.

## The look of the company calendar · December 31, 2026 (Claude)

- One idea: the month wears the colors of what is in it. `Hero` in `company-calendar.tsx` washes the top with the four most used colors of the month, names it large, counts what is in it and shows the next three things from today (always from today, whatever month is open). No animation.
- Days with something on them are tinted, days off are striped, weekends are quieter. On a wide screen the chosen day opens beside the month (`.cal-split`, 1280 and up), below that under it. The list has one date tile per day (`Tile`). Birthdays show the person's picture.

## A client chooses and books the interview; notification settings in the bell · December 31, 2026 (Claude)

- Why: a client said they had chosen somebody, and nothing was saved. The old page only sent the choice after three presses (choose, "Ask to meet", then a date box). Now the first press saves it.
- Client page (`publicshortlist.tsx`, `pickinterview.tsx`): "I'd like to interview Ada" calls `POST /api/shortlist/:token/choose`, then the calendar opens. `GET …/times` gives `interviewDays()` in `server/calendar.ts`: the next five business days from tomorrow, without weekends, company days off and U.S. office holidays; half hours from 8:00 AM, the last one 4:30 PM Eastern; never a time that is taken. `POST …/book` books one person for one time (`company_events.va`). A person who is booked shows "Selected for an interview" with the time. Undo works until a time is booked. `/slots` and `/pick` stay for pages that were already open.
- Alerts: every opening (a reload within 20 minutes is the same visit), every choice, every booking and an undone choice go to whoever made the shortlist, the closer and all admins, as kind `shortlist`. Chosen without a time for 15 minutes makes one follow-up call (`pickBeat`).
- These pages never take the holiday colors (`applyHoliday`).
- The bell opens a panel with New and Settings. `notifysettings.tsx` is the one block with every switch: each device on or off (`push_subs.off`, a device that was turned off stays off when the app opens), each kind, sounds. The Notifications page and Profile use the same block. Alerts sent with `must` always reach the phone.

## One company calendar, and no half-finished accounts · December 31, 2026 (Claude)

- **One permission, "Company calendar"** (`calendar`): hidden, can see, can see and post. On for every account by default (`startsWith` in `server/auth.ts`), and it can be turned off. The five `cal_` permissions are gone; `grants_calendar_v1` in `server/db.ts` moved them once and kept each old event with the people who could see it.
- **Posts** (`server/calendar.ts`): `people` is null for everybody or a list of user ids. It has no default, so an old open page can never post to everybody by accident. Posters change their own posts; the owner and admins see and change all.
- **Categories** have any name and any color, added, changed and deleted by the main admins (`web/src/calendar-categories.tsx`; stored as `labels`). A deleted one leaves its events on the calendar without a category. The label `interview` still stops two interviews from overlapping, because clients book from a shortlist.
- **Reminders** (`server/calendar-remind.ts`, every minute): usual times 1 hour and 10 minutes before, or own times for each event. `mark` and `timed_at` keep an edited event from reminding twice.
- **Days off** (`server/offdays.ts`, table `company_off`): holidays once or every year, and own dates. On those days nobody is late, no daily report is asked for, repeating meetings rest, and clients and website visitors cannot book.
- **Accounts:** picture, gender, birthday, WhatsApp, Telegram, home, emergency contact, job, working days and hours are needed before a request or an invitation goes through (`shared/hours.ts`, `leftToDo` in `server/accounts.ts`). Whoever misses one is asked when they next open the app. Somebody fills in their own hours only while they are empty; after that an admin changes them. Assistants with a client shift are not asked. Bank details and the signed agreement can still wait.
- **Next and Previous** on an application or answer keep the same question at the same height (`holdPlace` in `web/src/reader.tsx`, by `data-q`). Give any new block on that page a `data-q`. Check: `tests/keepplace.try.ts`.
- Checks: `tests/calendar.test.ts`, `tests/joining.test.ts`, and `tests/calendar.try.ts` in a browser.

## Their details, video and CV follow them by themselves · December 28, 2026 (Claude)

- Ola's rule: once somebody applied, nobody types or uploads anything about them again. `carry(vaId)` in `server/fromapplication.ts` brings everything from the application to the Approved VA. It runs when they are approved or added by hand, when the application, its files, its answers or an interview change, when they go onto a shortlist, and for everybody at the start and every hour (`carryAll`).
- `approved_vas.carried` keeps what came along before (values, and file hashes as `file_photo`, `file_cv`, `file_video`). A box is only filled when it is empty and new, or still holds what came along before. So a box our team changed or emptied stays that way, and a later answer or video still comes through.
- Somebody added by hand is linked to their newest application with the same email address or phone number, unless a person took the link off.
- `intro` (shown to prospects) comes from their answer to "why you should be selected", without sentences about pay. Staff can change it.
- A video taken off an application goes from the profile too (`uncarryVideo`), when it is the same one.
- `server/theirfilm.ts` and `TheirFilm` in `web/src/theirfilm.tsx` show the video and CV on interviews, team members and Virtual assistants. Nothing is copied: it finds the file through the profile or the application. Whoever may open the record may see it.
- Word CVs: `server/cvword.ts` draws a .docx as pages with the app's own font, for `cvPages` and `cvPage`. Words, headings, bold text and bullets, not columns or pictures. Old .doc files still only download.
- Checks: `tests/follow.test.ts`, and `tests/follow.try.ts` after a build.

## Application to Approved VAs to shortlist, one tap each · December 28, 2026 (Claude)

- `server/fromapplication.ts`: `vaFrom` turns an application (its mapped boxes, then the wording of the other questions) into the boxes of an approved VA. `papersOf` finds the face picture (`shownFace`, never an ID), CV and video. `POST /api/applicants/:id/approve` does it all and moves the applicant from New to Shortlisted. `POST /api/approved-vas/:id/fill` fills only empty boxes for people added earlier. The form for adding by hand uses the same (`/as-va`).
- An application with one name only opens the form, filled in, to add the last name. What they wrote about themselves is shown on the profile under Their application, and only their answer about why to choose them goes to clients.
- `ToShortlist` in `web/src/shortlist.tsx`: open shortlists (not off, not past their date), or the form for a new one when there are none. `POST /api/shortlists/:id/va` adds at the end so earlier picks by the prospect stay right.
- One path everywhere: `server/vapath.ts` and `web/src/vapath.tsx`. `VaPath` (applied, approved, shortlisted, with a client) sits on the application and the profile, the green button is the next step. `PathBar` sits on top of Applications, Approved VAs and VA shortlists.
- New hiring stage Approved, set only by adding the approved VA. Assigning can start from a shortlist (`shortlist_id`): if that business is not a client yet, `clientFrom` in `server/newclient.ts` makes it one, the same code a won deal uses.
- Checks: `tests/fromapplication.test.ts`, and `tests/fromapplication.try.ts` after a build.

## Adding an intro video to an application · December 28, 2026 (Claude)

- For people who applied before the form asked for a video. `server/introvideo.ts` (`/api/applicants/:id/video`, in pieces, needs candidates 3) and `web/src/introvideo.tsx`, shown in the Documents part of an application.
- The kept file on the applicant is what counts (`withVideo`). The answer on the form is written too, so Forms and its statistics agree. A video the person sent themselves is never replaced or removed here.
- Somebody already in Approved VAs gets it too (`carry`, see above). `f.film=none` lists people whose form asks for a video and who have none.
- Checks: `tests/introvideo.test.ts`, and `tests/introvideo.try.ts` after a build. Safari's engine for Windows cannot play signed-in videos; a real iPhone can.

## Filling in a form: one question at a time, with a card · December 28, 2026 (Claude)

- `web/src/formflow.tsx` is what people meet at /f/... and /apply: a start screen, one question per screen, a check screen, then a "Received" stamp. The card fills itself in: a badge on a strap for applications (name, picture, state, experience, start), a slip with the latest answers for every other form. On phones the card is small and sits under the question.
- `publicform.tsx` still loads, keeps, checks and sends the answers, and still draws the one-page look (`settings.onePage`), closed forms and forms that cannot be opened. The rules are unchanged: `read`, `shown` and `nextPage` in `shared/forms.ts`. `steps` there decides the screens, `shownFace` which picture may go on the card (never an ID).
- `web/src/formscene.tsx` is the picture behind it: Lagos in the morning, drawn in the form's own color. The sun rises with every answer (`part`), a yellow bus crosses the bridge, and nothing moves for people who turned motion off. Words that would sit on the picture get a panel. Ola does not want question counts or minutes shown anywhere on the form.
- **Saved for 12 hours** (`KEPT_HOURS` in `shared/forms.ts`): `web/src/formsave.ts` keeps answers on the device at once and on the server a moment later (`server/formdrafts.ts`, table `form_drafts`, files in `storage/drafts`). The clock starts again with every answer. `clearDrafts` deletes the rest every 10 minutes. The private link is `/f/<slug>#go=<key>`; only a fingerprint of the key is stored. Files go up in 1 MB pieces as soon as they are chosen, and Send only hands over the key. Sending the same draft twice gives one application. One-page forms keep answers on the device only.
- **A video on the form itself** is a `video` item with `film` (a file of the form, played from `/api/f/<slug>/film/<id>`), or `url` for YouTube. Use H.264 MP4: iPhone videos (HEVC) do not play on many Android phones and PCs, and the builder warns about them.
- **Changing an open form:** `since` on a question is when it became required (the server sets it on save). Somebody who opened the form before that can still send without it (`take`), because they never saw it. Everybody after them must answer. Pages opened from 2026-12-29 on look at the form again before sending (`?again=1`, not counted as a visit) and take the person to the new question first.
- **Every question is compulsory unless somebody turns that off** (`compulsory()` in `shared/forms.ts`, applied on every save; all templates and AI-written forms too). `required: false` is the only way to make one optional, and the builder then shows "(optional)".
- **Preview is a walk-through:** somebody who may see forms can press Next all the way to the thank-you page without answering (`walk`). Only the server's `preview: true` turns it on, so a visitor who types `?preview=1` still has to answer. Questions that depend on an earlier answer are shown with a line saying when people see them. Check: `tests/formpreview.try.ts`.
- **A last step** is a section with `after: true`. Flow shows it on one screen, after "Confirm your answers", and mentions it nowhere before that. A file question that only takes one video (`kinds: ['video']`, `secs` for the longest) uses `web/src/film.tsx`: the phone's camera, or a recorder on a computer. The length is checked in the browser. The video goes with the applicant into Approved VAs.
- Checks: `tests/formdrafts.test.ts` and `node tests/formlast.try.ts` after a build.
- **Files open inside the app** (`web/src/peek.tsx`, once in `main.tsx`): an installed app on a phone has no browser bar, so a file in a tab of its own is a dead end. Any `target="_blank"` link to `/api/files/…` opens in a viewer with Back; PDFs are drawn as pictures by `/api/files/:id/pages`. On a computer a PDF link still gets its own tab. Use `openFile()` for buttons. Check: `node tests/peek.try.ts`.
- A form without a color is dark green (`FORM_GREEN`). Answers are kept on the device with every key press; files are not. The public page now knows which question is the name, birthday or state (`maps`), nothing else.
- Every style starts with `.flow` or `.fl-`. Short names like `look`, `slip` and `ask` are taken elsewhere, and `main` scrolls by itself, so `.fl-main` turns that off.
- Checks: `node --test tests/formflow.test.ts`, and after a build `node tests/formflow.try.ts` (ENGINE=webkit for Safari's engine).

## Business numbers: expenses and projections · December 27, 2026 (Claude)

- One place in the menu with three tabs: Numbers (`/stats/business`), Expenses (`/r/expenses`, same address, records and permission as before) and Projections (`/stats/projections`).
- Numbers starts with Money this month (`web/src/monthmoney.tsx`): a normal month beside what really moved so far. Revenue is the fees of active clients; labor cost is every salary, split into office team, assistants with clients and assistants waiting. `business().thisMonth` in `server/stats.ts` feeds it. An expense is added right there, every month or just this month.
- `shared/projection.ts` holds the sums (used by the page and the server) and the goal, now 40 clients by December 2027. `server/projections.ts` works out the starting numbers, each with a note saying where it came from. With no clients it uses the price list (160 hours) and the usual naira wage, and says so.
- Projections need Business numbers, Client payments and the Payment tracker, because they show fees and pay. The part `business.projections` can hide them for one person. Saving needs Business numbers at change level. At most 20 saved, in the setting `projections` (icL keeps its own).
- A saved projection keeps its rows, so real results show beside them. Real results reach back 12 months.
- Line charts now draw zero as its own line when something goes below it.
- Checks: `tests/projections.test.ts` and `tests/projections.try.ts` (PART=empty or full; computer, phone 390 and 320).

## Naijomi profile · December 27, 2026 (Claude)

- A third choice in the business picker. It is not a workspace in our database like icL: nothing of Naijomi is stored here. The browser keeps `naijomi` in the same per-tab setting, sends no x-workspace header (the server accepts only omira and icl there), and shows only `/` and `/naijomi/*`. An Omira page opened in a Naijomi tab switches the tab back, and the other way round.
- `shared/naijomi.ts` is the allow-list. `server/naijomi.ts` signs in to Naijomi's own `/api/auth/login`, refuses anybody without the `admin` role, keeps Naijomi's session cookie sealed in `naijomi_logins` (one row per OMIRA DATA session, 7 days, gone at sign-out), and forwards only listed requests to `/api/staff/*`. The role is checked again every 2 minutes. Money, payouts, bank details, chats, Naijomi Watch, AI writing and handing over the main admin are left out on purpose.
- Two gates: the owner or people the owner picks (setting `workspace:naijomi`), and their own Naijomi admin account. Omira Watch writes down what was changed, never the contents or a password.
- Pages: `web/src/naijomi.tsx` (sign-in, overview, statistics, money), `naijomiposts.tsx` (news, gigs, review, jobs), `naijomiadmin.tsx` (members, reports, team, links), `naijomikit.tsx` (shared). Naijomi times are in ms and typed in Nigeria time; its money is in kobo, but gig pay is posted in naira.
- If Naijomi changes an address or a field under `/api/staff`, change it here too. Its code is in icL AI\Naijomi.
- Checks: `tests/naijomi.test.ts` (a stand-in Naijomi; runs on GitHub) and `tests/naijomi.try.ts` (a practice copy of Naijomi, parts 1 to 4). A real-mode copy with a made-up admin was also tried: member refused, authenticator set-up, second sign-in with a code.
- Not yet checked: the real Naijomi, which is not online yet.

## Emails after calls, shortlists, hiring signals, replies, handbooks, what is new, company money · December 23, 2026 (Claude)

- **After a call** (`server/outbox.ts`, `web/src/outbox.tsx`): Meeting booked opens a written thank-you email and text; the dialer waits for that box. A missed call leaves a line (above the business card on the dialer) with a written email: send, read first, or not. "Send them by themselves" is off until somebody turns it on; then they go after 5 minutes, at most 40 a day, one per business in 14 days, never after a no, a stop, or a meeting. Every missed-call email has the business address and a stop link (`/stop/<id>`).
- Sending needs an email account on Connections (Ola types the password). Without one, messages open in the person's own email app. Texts need RingCentral's SMS permission; without it they open on the phone.
- `api()` in `lib.ts` fires the `outbox` event after any save under /api/calls, /api/dialer or meetings. It must look at the address, not at anything else: it once did not, and the box never opened.
- **VA shortlists** (`shortlist.ts`): a private page for a prospect with each chosen VA's profile, CV and intro video. No phone, email or LinkedIn on it; age and gender are off unless turned on. Links end after the chosen days. One can be saved with no VAs (state "No VAs yet"): it cannot be sent, visits do not count, and the page says we are still choosing. `/api/shortlists/prospects` fills the "Who is it for?" list from proposals.
- **Hiring now** (`hiring.ts`): reads businesses' own websites for office jobs, slowly, starting with cleaning companies and print shops. Respects robots.txt.
- **Email replies** (`replies.ts`): only answers from a person go to the top of the call list; automatic ones are kept apart. Never opens a thread in Mailstream, because that marks it read.
- **Client handbooks** (`handbook.ts`): each client's tasks step by step with pictures, and who could take over.
- **What's new** (`shared/whatsnew.ts`): add one line to `NEWS` for each new thing. It shows once on its page to people who can use it, and "New" shows in the menu.
- **Money for company work** (payment tracker): category `Company work` with a required `what_for` and an optional kind of cost. It is a company cost, never the person's pay: `stats.ts` counts it under expenses, `paystats.ts` keeps it out of the per-person figures. Do not also add it to Expenses.
- Light or dark is set by `web/public/look.js` before the page is drawn. Without it Safari's engine sometimes left words white on a light page.
- Browser tests: `selling.try.ts`, `sharing.try.ts`, `payments.try.ts` (ENGINE=webkit for Safari's engine); `screens.try.ts` and `taps.try.ts` take PART=1/4.

## Paying a commission asks for the amount · December 22, 2026 (Claude)

- Ola: they sometimes pay a little more or less than the commission. Pay now asks "Did you pay Ada ₦15,000?": yes, or the amount really paid. The screenshot is still asked for in the same box.
- The payment tracker gets the amount really paid, with a line saying how much more or less it was. The commission counts as fully paid either way. "Paid" everywhere, and what calling costs, use the real amount: `PAID_NGN` in `commissionpaid.ts` works it out from the tracker entry, so correcting the entry there corrects the totals.

## Holiday themes come back after X · December 23, 2026 (Claude)

- X on a holiday greeting hides it and the snow only until the page is left or opened again. Before, it hid them on that device for the whole season. Turning one off for good is on the profile, under Look.

## Emails on Data sheets follow the filters · December 23, 2026 (Claude)

- The "With an email" card went away as soon as a state, industry, time zone or search was chosen. It is always there now and counts only what is shown: different addresses, without bounced or nonexistent ones (`/api/sheet-emails`, kept for a minute).

## Gyms, all states: finished December 23, 2026 (Claude)

- 51 areas scraped and sent. 112,467 gyms added; Gym sheets went from 13 to 52 (Gym (GA) 2 is an old second sheet, left alone).
- Checked apart from the app: every row of the 52 gym sheets against each other, and against all 577,792 rows of the other sheets. 11 rows were moved to the trash: 7 repeats, 1 recreation department, 2 medical spas and 1 preschool.
- The app compares names and websites only inside one state, so a business listed under a wrong state (Ridge Gym in Ardmore, AL and TN) gets through when its phone differs. Not fixed yet.

## Last look at gym names before sending · December 22, 2026 (Claude)

- About 1 in 50 "ready" gyms was something else (aquatic centers, ball fields, stables, scuba shops, rec departments) whose website mentions fitness somewhere, or a YMCA or Gold's Gym listed under several names.
- `strictnames.ts` judges the name once more. `markAll` runs it, so it also covers searches that are done and not sent yet. Such places move to "Needs a check" or "Chains"; nothing is deleted. Gymnastics and cheer gyms stay when their website proves them. Rules are the `strict` field in `kinds.ts`, only for gyms so far.

## Gym searches without rec centers and franchises · December 22, 2026 (Claude)

- Ola asked for every gym in the U.S. The first gym searches had about 1 in 10 names that are not a gym business: city recreation centers, school, hotel and apartment gyms, homeowners' associations, sports leagues, and gym franchises.
- `never` on a type in `kinds.ts` holds name words of places that are part of something else. They are kept as unsure ("Part of a school, city, hotel...") and the deeper dive cannot turn them into sure ones. `GYM_BIG` holds the gym franchises and counts only for gyms. Checks: `tests/gyms.test.ts`.
- `proof` on a type: a place that only one directory lists as this type, with a name that does not say so, stays unsure until its website or a second directory shows the work (horse training and a food bank were listed as gyms). A place marked by `never` stays marked when its website is read.
- Searches running at the same time never exceed the number of processors (`AT_ONCE`): the server has two, and more made the site stop answering. One search may take two hours.
- A finished search that was done again later is not offered for sending any more (`NEWEST`); it stays in the list of searches.
- For a big list: let every state finish before sending. The nationwide chain check then knows every state and marks companies that are only a few in each.

## Sheet totals first, sending finished scrapes together, stricter duplicate check · December 22, 2026 (Claude)

- Ola's words: a data sheet page must first show how much data the sheet holds, not read like the page after a scrape; when several scrapes finish there must be one option to send all of it to the correct sheets; nothing may ever duplicate.
- Sheet page: `SheetTotal` in `data.tsx` (styles in `sheet.css`) comes first, with the total of the whole sheet whatever the filters show (`whole` on `GET /api/sheets/:id`). The last update is one folded line under the clock bar.
- A scrape list now waits when it is done (`finds.hold=1`). `unsent()` in `finder.ts` lists every finished search that never went to a sheet, with the sheet it belongs in, and the lead scraper shows them at the top with one Send all button. `POST /api/finder/send` (`sendAll()`) moves the chosen searches to a run of kind `send`, so there is one report and one notification. The switch "Send everything to the sheets automatically" (`auto` on `POST /api/finder/list`) keeps the old way. Update and "Search and add to this sheet" still go in by themselves.
- `putIn()` puts searches into sheets strictly one after another, so what one adds is known by the next. It works in steps of 1,000 and lets pages answer in between: 14,000 businesses took 4 seconds, with no stop over half a second. A search in the line, or sent before, is refused, so a double press sends nothing twice. If the app closes in the middle it carries on after the restart and finds what it had added.
- `markAll()` compares every found business with every business of the same state in all sheets and Leads by phone, website, name and address (`keysOf`). Before, a business in ANOTHER sheet was only recognized by its phone. `mark()` is the quick phone check across the whole country. `found.have='-'` means it is in Leads without a sheet. `haveLater()` gives the check once to searches from before.
- A business that was taken out of a sheet stays out (`found.have='x'`, the deleted rows of the sheet a search goes into, in `markAll()`). Send, Update and Move leave it out and the report counts it; picking the row by hand still adds it. Found the hard way on December 22, 2026: the first real send brought 73 cleaned-out businesses back.
- An old search that is sent today does not mark newer rows as "Not found again".
- Checks: `tests/sendall.test.ts`, and `node tests/sendall.try.ts` after a build (ENGINE=webkit for Safari's engine).

## Rating applications · December 22, 2026 (Claude)

- Ola's wish: HR gives every application a rating from 1 to 10 with a box for the reason, and everybody who sees applications can filter by rating.
- It uses the fields that already held the ratings from the old spreadsheet: `review`, `review_why`, `review_by`, `review_on`. New ratings are whole numbers from 1 to 10. Old ones keep their value (125 zeros and one 7.5) until somebody changes them, so the filters run from 0.
- `before.applicants` in `server/rules.ts` writes who rated and when. Nobody can send those two themselves. Taking a rating off clears all four.
- `shared/rating.ts` has the groups (8 to 10, 5 to 7, 0 to 4, Not rated) and the filter words. `web/src/rating.tsx` has everything on the screen: the Rate button in the list and on a form's Answers page, the card inside an application, the filter bar and the statistics.
- Changing a rating needs edit on Hiring. On a form's Answers page the ratings are left out for anybody who cannot see Hiring, and the person who applied never gets them.
- The old star field `score` was never used and is gone from the screens. Its column is still in the database.
- Phones: on list pages, buttons that do not fit beside the title now go under it. Several pages had their title squashed to nothing.
- Check: `node --test tests/rating.test.ts`, and `node tests/rating.try.ts` after a build, also with ENGINE=webkit.

## Sync only some sheets to Mailstream · January 2, 2027 (Claude)

- On Data sheets, search or filter, then More > Sync only these sheets to Mailstream. `POST /api/mailstream/sync` takes `{ sheets: [ids] }`; without it every sheet goes as before. Opening the normal Sync box still starts a full sync at once.
- Landscaping sheets (about 51,000 with an email) have not been sent. Ask Ola before a full sync.

## No next call before a result · January 2, 2027 (Claude)

- Ola's rule: an appointment setter cannot make another call until they logged the result of the last one, in the auto dialer, the manual dialer and every Call button. The result buttons are right in front of them and the screen says calling is locked.
- `server/logfirst.ts` is the one place for the rule (role `setter` only). `logFirst(a)` refuses with code `log_first` in `/api/call/start` and when the auto dialer starts, dials or goes on. Owners and admins work as before.
- Nothing is filed for a setter any more: an unanswered call waits in `wrapping` with No answer on top (one press), the AI no longer files their result (`theirsToLog`), and `later` is refused. Pressing Nobody answered in the phone panel counts as choosing.
- Setting `log_first_from` is written once, when the rule started. Calls from before it lock nobody. Calls in a Zoom line check or never placed do not lock either. Signing out is never blocked.
- Screens: gold banner in `web/src/results.tsx`, the box after a manual call in `web/src/loggate.tsx` (it folds into a bar that stays), `Dialog must` in `ui.tsx`.
- Check: `node --test tests/logfirst.test.ts`, and `node tests/logfirst.try.ts` after a build.

## Who rated applications · January 2, 2027 (Claude)

- Ola's wish: see who rated an application with the date and time, and how many each person rated by day, week and month.
- New field `review_at` on applicants, written with `review_by` and `review_on`. `timeRatings()` filled it once from the history for older ratings.
- `server/ratings.ts` reads every rating from the `history` table, so old ones count too. Each application counts once per person, however often it is changed. Ratings from the old spreadsheet have a name and a day but no time. People from a removed form and deleted applications are left out.
- Page `/ratings` (`web/src/ratings.tsx`), opened with the Who rated button on Applications. It needs view on Hiring. The list, the Answers page and the application show the name, date and time next to the rating.
- Check: `node --test tests/ratinglog.test.ts`, and `node tests/ratinglog.try.ts` after a build.

## Sending and deleting forms · December 22, 2026 (Claude)

- Every form can be deleted from its three-dot menu, the first one ("Work with Omira Staffing", /apply) too: Ola asked for it. It moves to Deleted forms with its answers and can be brought back. seedForms never makes it again, because the deleted row still holds the address.
- `web/src/formshare.tsx`: the Send box (link, WhatsApp, email, QR code picture) and the Delete box, used by the list and by the form itself.
- `server/qr.ts` draws the QR code in black and Naijomi green with the "na" mark in the middle, and the picture has the full Naijomi logo on top (Ola's choice, December 22, 2026; files `web/public/naijomi-*.svg`, traced from Ola's pictures). It always uses error correction H, because the mark covers part of the code. Do not make the mark bigger or the colors lighter without running `tests/qr.test.ts`: it reads the code back at full size, small, blurred, tilted and compressed (`tests/qrread.ts` is the reader).
- The page people fill in has the Naijomi logo too, and `formPage` in `server/forms.ts` gives it its own title, icon and link preview (WhatsApp and others). A draft, team-only or deleted form shows only "Naijomi form" there. The privacy line at the bottom says Naijomi as well (Ola asked for it), whatever the company in Settings is called.
- Check: `node tests/forms.try.ts` after a build, and with ENGINE=webkit for Safari's engine.

## Approved VAs · December 22, 2026 (Claude)

- Ola's wish: a place under Team for every virtual assistant who was interviewed and vetted and is waiting for a client, with all their details, skills to pick from, a picture, their intro video for clients, and filters by age, gender, skills and more.
- Table and permission `approved_vas` (page `/r/approved_vas`). It is private like staff pay: a group switch never opens it, only its own choice per person. So at the start only the owner and admins see it.
- `server/approved.ts`: the rules (nobody twice by email, phone or WhatsApp; the app keeps name, picture, video, client and team record itself), picture and video, and "Assign to a client". Assigning makes the assignment on Virtual assistants, adds the person to Team members if they are not there, and marks their application Hired. When the last assignment ends they are Ready to assign again by themselves (`vaFollows`, called from the placement hooks in rules.ts). Letting them go marks them No longer available.
- `server/pieces.ts`: sending big files in pieces, shared by interview recordings and intro videos. Its table is still called interview_parts and its column interview_id.
- `web/src/vaform.tsx` is the form, `web/src/approved.tsx` the cards, filters, charts, video and the assign box. `Records` takes `card` and `bar` for any section that should show cards and filters in view.
- The skills list is longer and in groups (`SKILL_GROUPS`), shared by clients' needs, the team, applications and approved VAs, so matching still works. Add to it, never rename. The public application form still asks for the first 15 (`COMMON_SKILLS`).
- Intro videos, like interview recordings, are left out of the packed daily backup (`BIG` in backup.ts). With Cloudflare R2 on, every stored file is copied there by itself.
- Some phones record a kind of video that a Windows browser cannot play (HEVC). The page says so and offers the download.
- Checks: `tests/approved.test.ts`, and `node tests/approved.try.ts` after a build.

## Nothing gets lost: follow-up, clients, reports and phones · December 22, 2026 (Claude)

- Ola picked these from the review list and all of them are built: F1, F2, M1 to M6, M10 to M13, C3, C7, C9 to C11, T6, L1 to L4, L6, and the bugs B1 to B20. The rest of the list is not picked: do not build it unasked.
- Pop-ups: Ola works on an iPhone. On it, "Change" on a salary dimmed the page but the box itself was not seen. Moving the box to `document.body` did not cure it. Making phone pop-ups solid did: Ola confirmed it on the iPhone on December 22, 2026. The most likely cause is the glass and blur (`backdrop-filter`) on a box above another box, but size, animation and top spacing changed in the same release, and the test browsers cannot show that fault. So on phones every pop-up is a plain solid box with no blur, no animation, sized by its content, and clear of the clock at the top (end of `app.css`). Keep it that way. `Dialog` in `web/src/ui.tsx` hangs on `document.body`, and a pop-up with an impossible size on a phone reports itself to Omira Watch. Copying and opening a window must happen right at the tap, not after waiting for the server (`copy()` in `lib.ts` has the older way as a second try).
- `node tests/taps.try.ts` after a build presses every button on every page at phone size (PART=1/8 for a part, WHO=setter for a setter). Run it after any change to pop-ups, menus or bars. It runs in Edge. `node tests/safari.try.ts` opens the main pop-ups in WebKit, the engine of Safari (`npx playwright-core install webkit` once, ask Ola first). On Windows it draws no blur, so only a real iPhone proves how it looks.
- Anything that sticks to the bottom needs room for the phone menu (82 px and the safe area).
- `server/chase.ts`: callbacks, confirming meetings, next steps, proposals and deals that move together. `remind()` runs for icL first and then for Omira, and both share the settings table: anything done "once" needs a key for each business.
- `server/clientcare.ts`, `server/winning.ts`, `server/starters.ts` (scripts, loaded only while Scripts and rules is empty) and `shared/guide.ts` (first-day guide) hold the rest. The guide is a tab of Scripts and rules, not of the setter hub (Ola's wish); the hub shows a button only to a setter who has not finished the checklist. The app never emails a client: weekly reports are checked, sent by a person and marked as sent.
- Backups are made in a worker. The live server keeps its copies in Cloudflare R2 through its own environment keys. Without a passphrase those copies open only with this server's key, so Settings and backups asks the owner for one.
- Checks: `tests/followthrough.test.ts`, `tests/outside.test.ts`, `tests/r2.test.ts`, and `node tests/followthrough.try.ts` after a build.
## Time zones · December 22, 2026 (Claude)

- Ola's rule: everybody sets their own time zone, and anything with a time shows theirs and the one of the person they are talking to. "Just make sure that the time zones and the time that people are in match."
- `shared/zones.ts` holds the table and every way of saying a time (`bothTimes`, `callMoment`). `server/geo.ts` gives the zone of a business: `zoneOf(state, zip, town)`; `rowZone(row)` lets a zone written on a meeting or callback count first. Fifteen or so states keep two zones: the ZIP code decides, then the town. In queries use `tz_of(state,zip_code,town)` or `inZones()`. Never guess a zone from the state alone.
- A person's zone is `users.timezone` (chosen: top bar, Profile, phone More page). Without one the screen uses the device, and notifications use `users.zone_seen`, which the page reports by itself. Notification texts that name a time are functions of the zone: `(tz) => text`.
- The dialer asks each business's own clock (`openIn`, `openNow`). "Calling opens at" reads the zones of the businesses still waiting, not every zone of their states.
- A meeting or callback takes its zone from the lead unless somebody chose another one, and moves along when the lead's state, ZIP code or town changes. `rightZones()` corrected the old ones once (setting `right_zones_v1`).
- On a phone, a callback or meeting card shows who and when on the card itself, never behind Details.
- The top bar is full. Anything new there must still pass `node tests/back.try.ts` (360 to 1280 wide).

## Scraping several things at once · December 22, 2026 (Claude)

- Lead scraper, "Several at once": line up searches (typed, one on each line, or picked), press Start once. `POST /api/finder/list`, `addList()` in `finder.ts`, `web/src/scrapelist.tsx`. Every type in every state is a search of its own; repeats and the ones already on their way are left out. Up to 200 on a list, four run at once.
- With the automatic switch on (since the change at the top of this file it is off unless somebody turns it on), `finds.auto=1` marks a list search with no sheet yet. When it is done `sheetFor()` uses a sheet that exists by then or makes one, and makes none when nothing is sure enough to add. Then `mergeUpdate()` runs, the same as an update, so nothing is added twice.
- A list is an `update_runs` row with `kind='list'`: one report and one notification at the end. `lists()` in `updates.ts` gives the progress and is read inside the ten-second cache of `GET /api/finder`.
- A phone number marked "shared by several listings" does not make two rows one business (`own()` in `samebusiness.ts`).
- Checks: `tests/zones.test.ts`, and `node tests/zones.try.ts` after a build (ONLY=desk or phone for half of it).

## Lead scraper: full updates, official lists and adding to a sheet · December 22, 2026 (Claude)

- Ola's rule: Update searches the whole state again and adds every business the sheet does not have. A search for something there is a sheet for offers to add what is new to that sheet, and nothing is ever added twice.
- `server/samebusiness.ts` alone decides when two rows are the same business: any phone number, the website in the same town, the name in the same town or ZIP code, or the street number, ZIP code and start of the name. `mergeUpdate()` and the scraper's Move use it (`addRows(..., { strict: true })`). CSV import keeps its older check.
- `addSearch()` in `finder.ts` (`add: true` on `POST /api/finder` and `/again`) makes one search for each type and state. It fills the biggest sheet of that type and state; a part with no sheet is an ordinary search. A sheet with a search on its way refuses a second one.
- `OFFICIAL` in `finder-worker.ts` holds lists where every line is licensed or registered for one type of work: Pennsylvania and Missouri adult day centers, and New York City social adult day care. Those rows are Confirmed when they have a phone or a website. Add a state there when it publishes a list. Other states rely on the general sources.
- The saved copy of the map directory is used only while it is the newest edition (`<file>.edition`). The Foursquare list is one fixed edition, so it is kept longer.
- The health provider list also counts a business that names the exact work second. Such a row needs its name or website to prove it.
- A lead is marked "Not found again" only when the search covered the whole sheet and every main source answered. Franchises, unsure ones and businesses in another sheet are left out, and the sheet shows how many.
- Browser check: `node tests/addsheet.try.ts` after a build.

## One appointment setter scoreboard · December 22, 2026 (Claude)

- The scoreboard and the setter statistics are one page, `/sales/scoreboard`, for the day, week, month, quarter and year, for each setter and for the whole team. The old statistics address leads there and there is one permission. Reports stay a page of their own.

## Payment tracker is a plain log · December 22, 2026 (Claude)

- Ola's rule: "whenever we want to make a payment for any reason we will just go to the payment tracker and log it." No salaries waiting to be marked as sent, no payroll by month, no status to change. Do not bring those back.
- The form asks for the date, the person, what it was for, the naira amount, notes and the screenshot. Two tabs: Payments and Statistics. `payGrants()` in `db.ts` removed the old payroll permission; a person needs Can edit on the payment tracker to log a payment, and sees only their own payments without it.

## Only appointment setters are in setter statistics · December 22, 2026 (Claude)

- Ola's rule: making calls does not make somebody a setter. Only people whose job is appointment setter are on the scoreboard or in any setter statistic. The setter leader is not one.
- `countsAsSetter()` in `shared/schema.ts` decides, from the job title on the staff record (or the account role when there is no job title). A leader badge, or a title such as director, manager or lead, does not count. `setterIds()` in `server/sales.ts` gives the people. It is worked out each time, so changing a job title changes the statistics, past ones included.
- Used by: scoreboard and awards, setter statistics, weekly, monthly and quarterly reports and their messages, today's goals, the setter hub for managers, the daily log, and the "calling much less" and "no bookings yesterday" warnings.
- Not changed: Calling numbers and the Calls page still count every call by everybody, and commissions work as before.

## Setter statistics and reports · December 22, 2026 (Claude)

- `server/setterstats.ts`, `web/src/setterstats.tsx`. The statistics are on the scoreboard page (see above); `/sales/reports` has its own permission (`setterreports`; 1 is their own numbers, 2 is everybody's).
- Nothing is stored for a report. It reads `numbers()` for its own days, so a corrected result is right in old reports too. A report is ready at 6 PM on the last day of its week, month or quarter; `reportReminders()` (from `remind()`) tells everybody who sees all numbers, and each setter who called gets their own. An unfinished report is compared with the same days of the period before.
- A deliverable is a meeting booked, a callback, a decision maker's name or an email, the same sum MIRODATA uses.
- Printing sets the light colors and A4 landscape while the report is open.
- Browser check: `node tests/setterstats.try.ts` after a build (`PART=1` statistics, `PART=2` reports).

## Payment statistics, account photo and commission screenshots · December 22, 2026 (Claude)

- `server/paystats.ts`, `web/src/paystats.tsx`: the Statistics tab of the payment tracker. `web/src/receipt.tsx` holds the screenshot box. `payOut()` in `setters.ts` pays commissions and writes the payment in the tracker with its screenshot; deleting or failing that payment makes the commissions owed again (`commissionsPaid` in `crud.ts`).
- Everybody needs a clear face photo before using the app. Omira Staff are asked for less than virtual assistants. Tests that sign people in call `settle()` from `tests/ready.ts`.
- Known and not fixed: the App workshop refuses every change, because `checks()` in `server/workshop.ts` expects 4 skipped tests and there are 5, and a test starts a program after it has ended, which the workshop's restrictions do not allow.

## Codex handoff to Claude · December 16, 2026

I started from `e8968a2`. REA compared the installed server, shared files and web source with this checkout before editing. All three matched. The REA JavaScript analyzer requires Windows x64 and this laptop is ARM64, so I used the source, TypeScript, the local models and Playwright for the rest.

- The owner can choose **Ask OpenAI** per question. It uses the existing streaming loop with a separate encrypted key, a fixed OpenAI endpoint, GPT-5.4 mini, read-only tools, no prior conversation and a maximum of three requests. Settings live at `/api/settings/openai`. The key stays separate from Claude, generic cloud routing, scheduled tasks and the workshop. Saving the key does not verify it or trigger a request. Tests intercept fetch. A live paid request remains untested.
- Local answers now cover setter progress, payments, and town-based call evidence. The Newark prompt in `tests/brain.try.ts` originally took 186.5 seconds for a generated answer. The direct path returned the transcript in under 0.1 seconds on the same sample. Ambiguous matches ask for clarification. The first refresh of `mind_since_v2` revisits existing sources and reuses embeddings with unchanged content.
- `shared/schema.ts` holds the 160-dial or one-booking rule. `server/sales.ts` uses the same day totals as the reporting page, including manual overrides. Existing campaign targets stay separate. `collections()` in `server/stats.ts` totals balances per client, excludes refunded lines and keeps processing fees. A recorded current-month payment is separate from active status.
- The shared call form moved to `web/src/wrapup.tsx` and the shared clock to `web/src/clockcard.tsx`. The dialer and operations pages now load separately.
- Checks with installed dependencies are `npm run typecheck`, `npm test` (40 tests), `npm run build`, `node tests/screens.try.ts` (46 routes each with empty and sample data, plus mobile Brain), and `node tests/brain.try.ts newark`. All use temporary records. The API tests need localhost access for the stand-ins.
- The desktop updater `Update OMIRA DATA.cmd` prompts before it runs the existing setup and start scripts. Coordinate downtime before using it. Setup closes the running app and mirrors source folders.

## Setter hub, time clock and App workshop with ChatGPT · December 16, 2026 (Claude, with ChatGPT's review)

- `server/hub.ts`, `web/src/hub.tsx`. Setters have their own clock (`clock` rows with `calling=1`); assistants keep the one in `tools.ts`. Shift figures are never stored: they are read from `calls` between clock-in and clock-out, so late and corrected results land right. `onTheClock()` guards the dialer and the Call buttons (code `clock_in`, handled by `clockFirst` in phone.tsx). `closeForgotten()` runs every 5 minutes.
- The goal (160 dials or one booking) on the hub uses the same day totals as Calling numbers, so hand-entered days count there. The daily log only counts work done on the clock.
- `server/coder.ts` runs ChatGPT's Codex from the installed ChatGPT app with `codex exec`, signed in with Ola's plan, never a paid key. Writing is limited to the copy. Storage, backups, logs and keys are denied through Codex's permission profile, which needs the "elevated" Windows sandbox; "minimal" read profiles do not work on Windows. Protected files that were touched are put back by `settleCopy`.
- `scripts/revisions.ts` (by ChatGPT) refuses to install or undo when anything changed since the checks.
- Inside the workshop the tests run with restricted permissions, so four integrations are skipped there and run in the full suite (`node --test tests/app.test.ts tests/workshop-review.test.ts`).
- A menu order for everyone is the instant change `menu_order`. A person's own "Change the order" still wins for them inside a section.

## Commands
- `scripts\setup.ps1`: install or update (closes the app, copies, builds, makes the desktop shortcut)
- `scripts\start.ps1`, `scripts\stop.ps1`, `scripts\online.ps1`
- `node scripts/import-mirodata.ts`: copies the saved MIRODATA sheets in, safe to repeat (run in the runtime folder, app closed)
- In the runtime folder: `npx tsc --noEmit -p .`, `node --test tests/app.test.ts`, and the slow real-AI checks `tests/brain.try.ts`, `library.try.ts`, `workshop.try.ts`

## Shape
- `server/`: Node runs the TypeScript directly (no enums, no parameter properties). Fastify and the built-in SQLite. One file per area.
- `shared/schema.ts`: every record type, its fields and who may see it. Lists, forms, filters, statistics and the Brain all read it, so a new section starts there.
- `web/src/`: React. `records.tsx` draws every list and record, `charts.tsx` every chart, `app.css` every colour and size.
- `scripts/run.ts` keeps the app running, and puts the last working version back when a change does not start.

## AI
llama-server and whisper-server come from icL Scribe's tools. Models are in `OMIRA DATA Files\models`: Qwen3.5-4B (main), Qwen3.5-9B (second opinion), nomic-embed-text (meaning search). With little free memory the models are read from disk. The Brain's long instructions are read once and kept in `storage\ai-ready`, so the first start after a change to them takes a few minutes. Claude and other cloud AIs are off until the owner connects one.

## Before handing over a change
- Open every page twice: with sample data, and on a brand new empty app right after the main admin account is made. The first real sign-in crashed because only the first was checked.
- The app reads its start page once, so restart it after building the screens.

## Not proven yet
- Live Zoom: calling inside the page, recording sync and webhooks were tested against a stand-in, never a real account. The app's address must also be approved for Zoom's Smart Embed.
- Notifications on a real iPhone: they need an https address and Add to Home Screen.
- The Claude connection: written, never called.
- Email needs a mail account connected in Connections.

## Added December 16, 2026
- Account requests: username required, accept screen with level and permission boxes, staff record made on acceptance (`addToStaff` in accounts.ts). Levels are in `LADDER`, sections in `AREAS` (shared/schema.ts).
- `ai_log` keeps every AI question, answer and search, word for word, for the main admin only. Clearing a chat does not clear it.
- `server/instant.ts` answers plain questions from the records with no AI. It steps in only when every word is understood.
- Claude: monthly limit, cost record (`ai_use`), falls back to the free AI. Tested against a stand-in only, never with a real key.


## Leads split and lead scraper, December 16, 2026

- `leads.lead_at` is empty while a business is only data. It is set by a call that reached somebody, a deal, a meeting or a manual change of stage (`makeLead` in rules.ts). The leads list, map and statistics filter on it; sheets pass `all=1`.
- Lead scraper: `server/kinds.ts` (63 business types and the plain-words reader), `server/finder-worker.ts` (child process: sources, merging, website checks), `server/finder.ts` (queue, tables `finds` and `found`, routes), `web/src/finder.tsx`.
- Searches run side by side, up to 4 (`jobs` in finder.ts), only while 450 MB of memory is free. They share 180 website connections (`share()`), and websites that never answered get two slower tries at the end. Measured on Massachusetts: 1,577 to 1,580 ready with four running, 1,581 alone. More connections at once made good websites look closed, so do not raise the limit without measuring again.
- `server/labels.ts` names every data sheet Type of Business (STATE): on create, rename, import, move, restore and at every start. OpenStreetMap has been too busy to answer in every search so far.
- Sources: Overture Maps and Foursquare (Feb 2025 copy) read with DuckDB, saved per state in `OMIRA DATA Files\finder` (32 days, about 2 GB at most), SBA small business search, NPI for health, state and city license lists (NJ, WA, OR, TX, DE, CT, NY city, Chicago, Los Angeles), OpenStreetMap. A source that fails is skipped and named on the page.
- Measured here: NJ HVAC 5,136 found, 3,043 websites checked, 60 to 150 seconds in all. TX dental 18,355 listed in 32 seconds, websites about 3.5 minutes.
- Not proven: OpenStreetMap was too busy in every test. Accuracy was judged by reading samples, not by calling businesses. License lists other than NJ and TX were not run inside the app.
- "Cleaners" on its own means a dry cleaner, so it is kept out of commercial cleaning. Check a sample whenever a type's words change.

## Calling, menus and staff links
- `server/callnow.ts` and `web/src/phone.tsx`: the Call button and the phone panel on every page. One Zoom window stays open for the whole visit and the dialer uses it too. Zoom's events become `phone` window events (ringing, connected, ended, missed).
- A call without a result waits in `GET /api/call` for four days. `callai.ts` files it from the recording, and asks the person when a date is missing.
- `shell.tsx` NAV holds the sections; `tabs` on a link puts several pages under one menu entry. Each person's order is `prefs.order`.
- `POST /api/invites/staff` makes a staff link; `ABOUT_ME` in `accounts.ts` is the list of fields a new person may fill in.
- The deeper dive is `deeper()` in `finder-worker.ts`. Tested with made-up businesses only, never yet on the real list.

## Nigerian team: green look, archive, profiles and addresses · December 16, 2026 (Claude)
- Green: `teamLook()` sets `data-team="ng"` on the page root by address (`ngPage` in `lib.ts`); the colours are at the top of `app.css`. The joining and finish-profile pages set it themselves.
- Archive: table `old_payments`, read-only `server/archive.ts`, `web/src/archive.tsx`. Filled by `node scripts/import-payments.ts` from `OMIRA DATA Files\imports\mirodata-payments` (safe to repeat; it compares every amount, date and receipt fingerprint). 1,420 payments, 112,991,410 naira, 1,415 receipts. Payment 162 has no name in MIRODATA; 1580, 1031, 1029, 471 and 289 never had a receipt.
- MIRODATA's links to 924 older receipts point to a closed picture store. The same files are in its newer store, and they were copied from there.
- Profiles: `staff.photo` (kept the same as the account picture), `staff.agreement_id`, `emergency_relation`. Routes are in `accounts.ts`. `todo` in the session asks people for what is missing.
- Addresses: `homeProblem()` in `geo.ts` checks state, town (from the all-the-cities list), street text, and a pin within 60 km of the town. `placeHome()` in `crud.ts` applies it to every way of saving staff. No address is sent to an address service. It proves the pin is in the right area, not that the house number is true.
- Searches can be slowed by a website that never answers; `within()` in `finder-worker.ts` gives up on it.

**Cleaning sheets, December 16, 2026:** 14 new Eastern-state sheets (8,987 businesses) are live, so there are 49 sheets and 74,273 businesses. They passed a homes-only website check and name rules, done by a one-time script, not by the app itself. The scraper now also recognises more national cleaning franchises, such as Vanguard Cleaning, Jani King and System4. Not checked by phone.

The NY, SC and VA sheets then lost 1,070 homes-only and specialty cleaners (backup before-cleaning-ny-sc-va-2026-12-16.db), leaving 73,203 businesses. The payment archive was compared again with MIRODATA: all 1,420 Nigerian payments match. MIRODATA has 87 unused payment numbers across US and Nigerian payments, probably deleted entries.

Ola then approved removing 776 franchises and doubtful names from NY, SC and VA too (backup before-removing-doubtful-2026-12-16.db), leaving 72,427 businesses in 49 sheets.

## Virtual assistant applicants (December 16, 2026)
The Google application form was rebuilt as the form `virtual-assistant` and its 2,438 applications (about 2,171 people) were imported from the form's CSV, with ratings and interview results from the linked Google Sheet. New applicant fields: interviewed before, application rating out of 10, reason, rated by, rated on, first contacted, times applied. CVs, ID pictures and face pictures are links to Google Drive, not copies. The Google form does not feed the app: later applications need another import. Backup: before-va-applicants-2026-12-16.db.

## Public form link (December 16, 2026)
`server/door.ts` is a forms-only door on port 4781. The Share window of a form turns on a free temporary Cloudflare address that leads to that door, so visitors can open and send forms and reach nothing else. Off until an admin turns it on. The address changes when the computer restarts. A lasting address needs a Cloudflare account and a domain. Turned on and tested over the internet on December 16, 2026 with Ola's approval. Form pages use the Nigerian team theme (black, green buttons and highlights, small flag), not a solid green header.

## Form statistics (December 17, 2026)

- `server/same.ts` puts different spellings of one answer together: places (PH, ABJ, FCT), years of experience, start date, reference relationship, how they heard, Telegram, email typos. Anything unreadable is counted as "Not clear", never guessed. Charts, answer filters and new applications all use it.
- Impossible birthdays are shown as "Date cannot be right" and left out of the ages. "95" typed as a year is read as 1995.
- "Count each person once" removes repeat applications (same email or phone).
- The setter hub test fails between midnight and 4am only, because it clocks someone in four hours ago.

## Reading applications (December 17, 2026)
`web/src/reader.tsx` is the full-screen reader. An application opens the same way from Hiring and from a form's answers: `Detail` in `records.tsx` uses it for `applicants`, and other forms use it through `PlainAnswer` in `forms.tsx`. `groupOf` puts every question in exactly one topic by its type, `maps` and wording; anything it does not know goes to "Other answers". `GET /api/applicants/:id/application` gives the answers, the "worth checking" list (facts only, from `checks()` in `server/forms.ts`) and other applications with the same email or phone. `useSteps` handles Previous and Next across pages, and when a decision removes somebody from a filtered list, Next is the person who took their place. The "setter hub" test still fails between midnight and 4am because it clocks in four hours ago.

## Whole app online (December 17, 2026)
Ola approved it. `scripts\online.ps1 -Quiet` opened a temporary Cloudflare link to port 4780. From the internet, every data address tried answered 401 without a sign-in, setup answered 409 and a post from another site answered 403. The separate forms-only link still works. No second person has signed in through the link yet.

## Interviews (December 17, 2026)
Hiring > Interviews (`/r/interviews`), an Interviews tab on every application, and `/stats/interviews`. Screens: `web/src/interviews.tsx`. Server: `server/interviews.ts`.
- Scorecard: ten ratings 1 to 5, each with a reason (`SCORECARD` in `shared/schema.ts`). The total out of 50 is worked out by the server and only exists when all ten have a number and a reason. It can be saved unfinished. The newest interview updates the applicant's stage and interview result.
- Recordings go up in 4 MB pieces (2 GB limit), carry on after a dropped connection, and then the job `interview` writes the transcript, names the speakers and sums it up. Interviews have their own line in `server/jobs.ts` so they never hold up other work.
- Speech runs on the laptop's AI chip through icL Scribe's engine (`server/ears.py`, needs the `icL Scribe` folder and `icL Scribe Data`). A 2.8 minute recording took about 1 minute, against 3.5 to 4 on the processor. If it fails, `readAudio` falls back to whisper.cpp. Phone calls still use whisper.cpp.
- Recordings are NOT in the daily backups (size). Scores, transcripts and summaries are.
- Proven only with one made-up interview in two computer voices. Not proven: real Nigerian accents, noisy calls, an hour-long file, three or more people.
- Known: the test "setter hub" fails if run between midnight and 4am.

## Linux server with Coolify (December 17, 2026)
`Dockerfile`, `docker-compose.yml`, `scripts/docker-start.sh` and `DEPLOY-COOLIFY.md`. Ubuntu 24.04, Node 24 from nodejs.org, runs as user `omira` (uid 10001) with all records in the `/data` volume (`OMIRA_DATA=/data`).
- The Brain uses Claude only on the server. No llama-server, Qwen or Nomic: `LLAMA_SERVER` and `EMBED_MODEL` are unset, so meaning search falls back to words.
- Whisper is built from source (v1.9.6, `GGML_NATIVE=ON`, so the image is built on the VPS). `ggml-small-q8_0.bin` downloads into `/data/models` at the first start. PyAV and NumPy are in `/opt/audio`. Speaker separation is off: there are no sherpa models.
- `server/main.ts` now honours `TRUST_PROXY=1` (trusts loopback and private addresses), so visitor IPs and sign-in limits see the real visitor behind Coolify's proxy, not the proxy.
- Checked in Docker: the image builds; `/api/session` answers; another host gets 421; a request through a private-address hop records the visitor's IP; `npm run typecheck` and `npm test` (57 tests) pass on Linux. Not checked: the model download (blocked in the build sandbox), a real transcription, and a deployment on the VPS itself.

## Sync to Mailstream (December 17, 2026)
**Sync to Mailstream** on Data sheets sends every sheet that icL Mailstream does not have yet to the live copy at omirastaff.com. Code: `server/mailstream.ts`, `web/src/mailsync.tsx`, tables `mail_sheets` and `mail_runs`.
- It uses Mailstream's ordinary import, so nothing had to change there. One sheet becomes one list in the Omira workspace.
- Already there means, in this order: the list it was sent to before, the same name, or a list of similar size where 70% or more of a sample are the same businesses. Those sheets are skipped whole, so rows added later to a sheet that is already there are not sent.
- Leads arrive held (basis "unsure"). Businesses marked Do not call go on Mailstream's do-not-contact list if they have an email. The sync cannot send email.
- A branch that shares an email with another keeps its place, with the email in "Also uses email". An email that cannot be read is kept in the notes.
- The password is used once and not saved. The sign-in is kept sealed and ends after two weeks, as everywhere in Mailstream.
- It has its own background line, survives a restart, and picks up a cut-off upload without making a second list.
- Tested twice end to end against the same Mailstream version that is online, on throwaway copies with made-up businesses, the largest sheet 15,258 rows. The first real sync, the same day, sent 21 sheets with 41,874 businesses in 10 minutes and skipped 30: 41,689 new leads, 183 it already had, 2 left out.

## Duplicate warning and new sheet steps (December 17, 2026)
The lead scraper warns while you type, and asks before it starts, when a sheet with businesses already covers that type and state. The server checks it too, for Run again as well (`sheetsFor` in `server/labels.ts`, error `have_sheet`; `sure: true` makes a separate list, `add: true` adds what is new to the sheet). Types are matched by meaning, so Doctor Offices counts as Medical offices. New data sheet now starts with a list of states, then the sheets that state has, then Add a new sheet.

## One Nigerian team page (December 17, 2026)
Accounts and invites is now part of Nigerian team (`/r/staff`): tabs Team, Requests and Invitations, an App account column, and people without a staff record in a list underneath. Old `/admin/team` links open the new place. Code: `web/src/accounts.tsx` and `Staff` in `web/src/team.tsx`.

## Team clock-in and a switch for every tab · December 17, 2026 (Claude)

- One clock for everybody. `server/clocking.ts` holds the rules (planned start, late, announcing, forgotten shifts) and `server/teamclock.ts` the routes. `web/src/teamclock.tsx` is the page at `/team/clock`; `web/src/clockcard.tsx` has the picture dialog, opened from any page with `askClock('in' | 'out')`. The older clock-in routes for assistants and setters now refuse with the code `photo`, so nobody can clock in without a picture.
- Late means after `staff.work_start` plus the setting `clock_grace` (5 minutes). Without own hours, client shifts are used. Only the first clock-in of a shift is judged. HR (role or badge), admins and teamclock level 3 are notified of every clock-in and clock-out; a late one is titled "... is late".
- Clock rows and their pictures (files with resource `clock`) have no delete route. A corrected time keeps the first one in `clock.was`.
- `staff.badge` is the special role (`BADGES`). It is shown by `Badge` and is separate from the account role. Only HR changes who is notified.
- Permissions: accounts other than admins start with nothing, plus `teamclock: 1` when linked to a staff record (`startsWith` in `server/auth.ts`). `GRANTS` is now only the "usual set" a button turns on. `PATCH /api/team/:id` with `grants` replaces the whole set, so always send all of it.
- Tabs that shared a permission now have their own: setterhub, daylog, sheets, finder, schedule, interviews, payroll, payarchive, stats, connections. `KEPT` lists what people may read about themselves but never write, which is how monthly check-ins stay with HR.
- Not proven: a real phone camera (the browser used for testing blocks cameras, so a stand-in video was used), and a real push notification for a clock-in.

## Files in Cloudflare R2 (December 18, 2026)
`server/r2.ts`. With `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` set, R2 holds every stored file under `files/<2>/<sha256>` and every backup under `backups/`. The server's `storage/files` folder is only a cache. Without them nothing changes, so the laptop still works as before.
- `store()`/`storeFrom()` send each new file to R2 at once. `sweep()` runs at start and every 10 minutes and sends anything not yet there: the files from before R2, failed uploads and backups. `r2_objects` remembers what R2 holds, so nothing is sent twice.
- Reading goes through `local(h)` (fetches from R2 into the cache and checks the fingerprint before using it) or the now async `stream()`. `kept(h)` replaces `existsSync(pathOf(h))`. Use these for any new code that opens a stored file.
- Nothing is ever deleted from R2: `dropFile` only removes the server copy, so older backups can always find their files.
- With R2 on, a backup holds only the database (files are already in R2 for good). Backups are encrypted with `secret.key` or `BACKUP_PASSPHRASE`: keep a copy of `secret.key` away from the server, or the R2 backups cannot be opened.
- In the container: `node server/r2.ts status`, `node server/r2.ts copy`, `node server/r2.ts verify` (asks R2 for every file), `node server/r2.ts prune --yes` (removes server copies R2 holds, after checking each).
- Checked: `tests/r2.test.ts` against a stand-in, and against a local S3 server (moto). Not yet run against the real R2 bucket.

## Lead scraper keeps every contact · December 19, 2026 (Claude, with Codex's review in icL AI\OMIRA DATA\LEAD SCRAPER HANDOFF.md)

Ola's rule: keep as much data as possible. Scores only rank and explain; nothing is dropped because of a score.

- Every email, name and phone the sources give is kept per business as candidates (`found.cands`, JSON), with source, title, score and mailbox check. Sheets get the best one in the columns when it is 70% sure or more (or chosen with "Add it anyway", per row or for the whole move), and every other one in **Other emails / Other names / Other phones** (`email_others`, `dm_others`, `phone_others`). Exports carry them too.
- `server/trust.ts`: how sure (0 to 100). Source kind, same domain as the website, and whether the email names the person; guesses stay at 65 or less, registered agents 60 or less, possible registry matches 50 or less. "Ann" does not match joanne@.
- `server/mailbox.ts` + `server/mailcheck.ts`: free mailbox check in the background (SMTP RCPT, no email is sent). Port 25 is tested first and the result shows at GET /api/mailcheck. "Server accepts it" only stands when a made-up address at the same server was clearly refused; a plain 550 or a late answer is "Could not check". A result is only saved if the email is unchanged and not Bounced. Guessed addresses (from the owner's name) are always made and kept, but only asked about once the `mailcheck` setting has `guesses: true` (waits for Ola's yes: reputation of the server's address).
- Mailstream hard bounces mark sheet emails Bounced every 3 hours (`pullBounces`). Mailstream's /api/suppressions returns only the newest 200: OMIRA DATA sends `after`/`limit` and follows `next` when Mailstream supports it, and records `partial` in the `mailstream_bounces` setting until then.
- Websites: contact, about and team pages are always read (link words count as much as the address), missing page types come from the site map (XML types and site map indexes too), every named person with a role is kept, and the 13-email / 25-phone page limits are gone. `mailOk` keeps john@ and long endings like .photography.
- Merging: a brand's website no longer joins branches that have their own address, town or ZIP (Peak Fitness NY and NJ stay two). Registry owners only match businesses in the registry's own state; same-name filings elsewhere are kept as "Possible match".
- Asking: regions become states you can remove (Northeast = every East Coast state, Ola's rule; all 50 states; Midwest and others). No more silent cut at 10 states: the screen starts one search per 10 states, and a town only narrows its own state.
- Moving: only rows really saved or joined to the same business are marked moved. A duplicate gives the sheet row its new details (empty columns and Other fields), never writes over anything.
- Checks: `tests/scraper.test.ts` (12 tests, offline). Codex's `OMIRA DATA/docs/scraper-regression-cases.mjs` passes all cases. Replay of 19 cached states: 133,951 distinct emails kept (133,644 before), 21,015 extra phones kept per business, 275,423 businesses (257,048 before, because branches stay apart).
- Still to do from the handoff: contact enrichment for ready and existing rows (the deeper dive still only takes "Needs a check"), source continuation past the 60,000 / 100,000 page limits, Chicago owners, NYC SBS, Florida Sunbiz and Austin SBE sources, one-row-per-contact export, per-source funnel statistics, a preview of changed contacts for lists already in Mailstream, paging in Mailstream itself.

## icL Digital Services profile · December 19, 2026 (Codex built it, Claude integrated it; see icL AI\OMIRA DATA\ICL PROFILE HANDOFF.md)

- The picker at the top (beside the logo) switches between Omira Data and icL Digital Services, per browser tab. Only the owner sees it at first; the owner grants people and chooses visible tabs under **Manage icL profile**. Nobody else was granted.
- Shared both ways: data sheets, contacts, scraper results, the scraper's email evidence (scores, checks, Other emails, names and phones), suppression. Separate: lead progress (stage, owner, attempts, calls, next call), calls, dial sessions, meetings, deals, follow-ups, proposals, clients, tasks, notifications, review rules.
- `server/workspace-db.ts`: icL tables are `icl_*` in the same file; an icL connection shows them under the usual names through temporary views. `addColumns()` now rebuilds the shared contact view and reopens the icL connection when a new field is added, so new lead fields reach icL at once.
- Checks: `tests/workspaces.test.ts` (3 tests, including a scraper move with duplicates, Other fields and Bounced from inside icL), `tests/workspaces.try.ts` (headless Edge: desktop, tab settings, 11 pages, mobile, switching back).
- Not yet checked: real phone-provider matching of outside calls to icL, many people using both profiles at once.

## icL client book and proposals by service · December 19, 2026

- Clients and proposals have a **Service** field: Virtual assistant, Website, Ads, Other. Clients also have One-time price, Total paid so far, Last paid on, What we did for them, Website went live, Ad platforms, Monthly ad spend. Proposals also have Who we met, phone, email, Met on, Decision expected by, One-time price, Next step, and the status **Waiting on decision** (met, no answer yet).
- In icL (`web/src/book.tsx`): Clients opens on Website clients, with tabs for Ads clients and All clients; Proposals opens on Waiting on decision, with tabs for Website, Ads, Virtual assistant and All. Each tab has its own figures and charts from `GET /api/book/clients` and `/api/book/proposals` (`server/book.ts`, `?service=`). Omira's Clients and Proposals pages look as before, with the new fields.
- Checks: `tests/workspaces.test.ts` (client book and proposals, icL and Omira kept apart); a browser run of both pages; an older database gets the new fields in both profiles on start.

## Update reports · December 19, 2026

- Sheets updated together form one run (`update_runs`; `finds.run_id`): every sheet, one state, one industry, both, or one sheet. `mergeUpdate` writes each change to `update_changes`: new business (with its details), details filled in (only the new values, and only the new part of Other emails, names and phones), another phone number, may have closed, not found again.
- When the last sheet of a run is done (finished, failed or stopped), `closeRun` saves the totals and notifies whoever started it, linking to `/data/updates/<run>`. The Data sheets page shows the latest run (progress while it runs, the totals for a week after). `/data/updates` lists every run.
- Report: figures (new businesses, emails, DM names, phones, websites and social pages, filled in, may have closed, not found again), charts by detail, by change and by sheet, the sheet table, every change (up to 2,000 on screen, all of them in the CSV download).
- Checks: the sheet-update test in `tests/app.test.ts` reads the report, its filter and CSV and the notification; browser run of the banner, the report and the list.

## Setters: can't-miss reminders, deliverables, scoreboard, commissions, best leads first · December 20, 2026 (Claude)

- Ola's rule: a setter or the setter leader must not be able to miss a callback or forget a meeting. `web/src/setters.tsx` `AlertBar` shows on every page (late and coming callbacks, meetings within the hour, meetings waiting for Held / Not held, and the team's late callbacks for leaders and admins) until each is done. `server/setters.ts` `remindSales()` runs every minute. It pushes to phones even when sales pushes are off (`notify(..., { must: true })`). Callbacks: 15 minutes before, when due, then every 30 minutes while late. Leaders hear at 30 minutes late, admins at 2 hours. Meetings: the evening before, the morning of, 1 hour, 15 minutes and at the start, to the setter, the closer, the leaders and the admins. After the end time it asks "Was this meeting held?" every 3 hours for two days.
- Deliverables (booking, callback, decision maker's name, email) are ticked in the end-of-call form (`wrapup.tsx`). Typed data ticks them on its own. A ticked callback needs a time, so it becomes a real follow-up. They are stored on `calls.deliverables`, `got_callback`, `dm_name_got` and `email_got`, and counted in `numbers()`.
- Commissions (`commissions` table): ₦15,000 to the booking setter and ₦5,000 to the setter leader for each meeting marked Held. Changing it back removes the unpaid ones. Amounts and the leader are set on the Commissions page (settings `commission_setter`, `commission_leader`, `commission_leader_id`). The default leader is the person with the 'Lead appointment setter' badge. New permission areas: `scoreboard` and `commissions`. A one-time grant (`grants_sales_v1`) gave the scoreboard to existing callers, and gave the leader commissions and every meeting.
- Scoreboard `/sales/scoreboard`: ranked by meetings held, then booked, then calls. It shows every deliverable, show rate and booking rate, plus awards for this month and the past 5 months.
- Lead quality `leads.quality` (0 to 100) is kept by SQLite triggers. `fillLeadQuality()` scores old rows in batches of 2,000 after the start. Data sheets open best first, and the dialer serves new leads best first.
- Proposals: "Monthly quote" field, totals of monthly revenue in open proposals, quoted this month, won and lost, and a chart by month. Omira now shows these numbers too.
- Test: 'setters: best leads first, deliverables on every call, ...' in tests/app.test.ts.

## Team members, page permissions and the payment tracker · December 22, 2026 (Claude)
- Permissions are one choice a page: hidden, can see, can edit. `shared/access.ts` translates between that and the saved levels; the server still checks levels. Every new page needs its place in `AREAS`.
- Choices inside a page (`PARTS` in `shared/access.ts`) are saved as `part:<page>.<part>`: 1 hidden, 2 the smaller choice, 3 everything. Nothing saved means it follows its page, so nobody's access changes by itself. The server reads them with `part(actor, key)`. Fields carry `part` in `shared/schema.ts`.
- `/r/staff` is cards (`web/src/members.tsx`) with a table view. `/api/team-directory` gives the public fields to everybody and contacts, pay and homes only to those allowed. Dollars show only on the total.
- Fire (`POST /api/staff/:id/fire`) sets Former, the end date, and turns the account off in one step. Bring back is `/rehire`. Both are for admins, never on the owner or yourself.
- There is no Payroll page. `/money/payroll` goes to `/r/staff_payments`, the payment tracker. Payments are typed in naira; dollars are worked out for the profit figures.
- Browser check: `npm run build`, then `node tests/team.try.ts` (SHOTS=folder saves pictures).

## Counts kept in memory (December 22, 2026)

- `server/foundcount.ts` remembers what each search found and the zones of each data sheet. Database triggers on both connections say which search or sheet changed, and only that one is counted again. Nothing is remembered inside a change that may be undone. The icL workspace counts for itself.
- If a new column of `leads` is ever added to those counts, add it to the `leads_seen_update` trigger too. `tests/counts.test.ts` compares the remembered counts with the database after every kind of change.
- A search that cannot start is marked Failed (a deeper dive goes back to Done) and never stops the app.

## Closing the bar, and calling from it (December 22, 2026)

- Every message on the bar at the top (`AlertBar` in `web/src/setters.tsx`) has an X. Closing it is saved per person on the server (setting `alerts_closed:<user>`, one key per callback or meeting and its time), so it stays closed on every device and shows again only for something new or a new time.
- Appointment setters and their leader (`mustCall` in `server/callfirst.ts`) get no X on their own callbacks and meetings, and the server refuses it too. Pressing the callback anywhere calls that business at once. It goes away when the call has a result. Until the call is made they also cannot finish, postpone, give away or delete that callback; admins can.
- Lasting notices on pages use `<Alert closeAs="key">`: an X, remembered on that device for that person, until the key changes.
- Tests: `tests/alerts.test.ts` and `tests/alertbar.try.ts` (browser, nothing dials).

## World clock on the dashboard (December 22, 2026)

- Everybody in the Omira workspace sees it under the banner. Nigeria (WAT) and US Eastern (EST, EDT in summer) are fixed in `shared/places.ts` for the whole team: nobody can rename or remove them, and Customize does not hide them. Their place in the row and their color are up to each person.
- Each person adds up to 4 more countries. All clocks are saved in their order in that person's `prefs.clocks`, the look (10 designs, 8 colors, 24-hour time, date, second hand, cards, own names) in `prefs.clockLook`. `clockLook` in `shared/places.ts` turns anything unknown into the usual look.
- `tests/worldclock.test.ts` checks the places and time differences, `tests/worldclock.try.ts` the screens for every job and width.

## Meeting reminders and recordings (December 25, 2026)

- `server/meetremind.ts` sends reminders before a meeting, every minute, in both workspaces. Rules (on, up to 8 times, email and text for each, words) are per workspace in the setting `meeting_reminders`; the usual meeting link is `meeting_link`. They start switched OFF. What went is kept in `outbox` with kind `reminder` and `step` = start time and minutes, so nothing goes twice and a moved meeting is reminded again. A reminder more than half its own time late (3 hours at most) is left out.
- Emails need a connected mailbox, texts a connected line that can text. Without one, the reminder is written down as not sent and the people of the meeting are told once. Zoom texting is not built: it needs an approved texting campaign first.
- `server/recordings.ts` reads recordings attached to meetings, proposals, deals, clients, ops calls, client reports, complaints, quality checks and tasks (`file_notes`). Applicants, staff and misconduct files are never read. Files reach it through `onAttach` in `server/files.ts`.
- `catchUp()` runs every ten minutes: recorded calls nobody read, then readings that failed because the AI was away (no credit, limit, key). While Claude has a problem it tries one every half hour; when that works the rest follow five at a time. A damaged recording is not tried again.
- `proposal_calls` keeps calls with a proposal. Attaching needs the right to open the call; taking it off never deletes the call; nothing is ever sent to the client.
- Tests: `tests/meetremind.test.ts`, `tests/recordings.test.ts`, and `tests/talks.try.ts` in a browser. `server/config.ts` now refuses to open the real data from anything in the `tests` folder: a browser check must set OMIRA_DATA before it imports from `server`.

## Pricing in dollars and naira (December 27, 2026)

- `/sales/pricing` shows the client price in both currencies to everybody who opens it. The card "What the assistant earns" (`web/src/vapay.tsx`) takes an hourly wage in naira and shows what the client pays, the assistant earns and Omira keeps, by hour, week, month and year. The math is `split()` in `shared/desk.ts`.
- Wage and margin follow the permission for salaries (`staff.pay`): hidden, can see, can edit. The server refuses `/api/desk/wage` without it. The naira rate is the one the whole app uses (`/api/rate`); changing it needs `staff_payments` 3.
- The usual wage is kept per workspace in the setting `va_wage` (full time and part time). A typed wage is only a try until somebody presses Save as usual. Proposals never show naira, wage or margin.
- Tests: `tests/pricing.test.ts` and `tests/pricing.try.ts` (browser).

## Louder intro videos, the skills question, notices and the way back (December 29, 2026)

- `web/src/loudvideo.tsx` plays every intro video: the application, Approved VAs, interviews, staff, clients, the shortlist a client opens and the example on the form. The files are never changed. The sound is measured while it plays (Web Audio) and lifted to one level (`GOAL`), then a limiter and a soft clip keep it clean. 22 of 31 real videos were 10 to 20 dB too quiet, so a fixed boost would not do. The control under it goes from 25% to 800% and is remembered on the device. If a phone gives no sound that way, it goes back to playing the plain way by itself. Use `LoudVideo`, never a bare `<video>`, for somebody talking. The applicant's own look at their video before sending stays plain, so they hear how quiet it is.
- A form question of the kind "several answers" that fills in Skills and has at least 8 of our skills is drawn by `web/src/formskills.tsx` (groups, search, count). The names must be the ones in `SKILL_GROUPS`. What they tap goes to the applicant, the approved VA, shortlists and staff by itself through `carry()`; what they write under "Anything else" goes to Other skills.
- A note on a form can "stand out" (`loud`): big, in amber, above everything else on that page.
- `web/src/wayout.tsx`: pages outside the app frame (shortlist, proposal, stop, form) show our own signed-in team a Back bar. On phones `peek.tsx` opens our own pages inside the app, never as a page of their own. Clients and applicants do not see the bar.
- Tests: `tests/skillvideo.try.ts` (screens, and it measures the sound that comes out in Edge) and one in `tests/fromapplication.test.ts`.

## Asking earlier applicants for their skills (December 29, 2026)

- For people who applied before the form asked. `server/askskills.ts`, `web/src/askskills.tsx`, table `skill_links` (one private link per person, when they were asked, when they opened it, when they answered).
- `/skills` is one link for everybody: the email and the WhatsApp number of the application must both match, and the answer never says which one was wrong. `/skills/<token>` is the private link of one person. Neither shows anything but a first name and the skills. Our own signed-in team can look but not save.
- What they tap goes on `applicants.skills`, then to Approved VAs through `carry` (skills our team set there stay), and to an empty skills box on their team record. `withSkills` shows it among the answers on the application.
- Our team: Ask for skills on Applications, and a message on an application or profile without skills. WhatsApp opens with the message ready; the app sends nothing by itself. Rejected people are left out, and somebody who applied twice is one person.
- Tests: `tests/askskills.test.ts`, `tests/askskills.try.ts`.

## The Omira logo on intro videos, and the form preview (December 29, 2026; Omira instead of Naijomi since December 30)

- `server/filmmark.py` puts the full Omira Staffing logo, with nothing behind it (Ola: no white background), in the top right corner of the picture itself, with the video tool that already reads recordings (PyAV in `/opt/audio`). It writes an upright MP4 every browser plays, at most 1080 x 1920 and 30 pictures a second, HDR brought back to normal colours, the sound taken over untouched.
- `server/filmmark.ts` looks every minute for videos on applications, Approved VA profiles and application forms (the example) that have no logo, and does them one at a time in a job line of their own, at low priority. The black letters of the logo go on a corner that is light all over, the white letters of the brand package with a soft shadow on everything else (`corner_is_light`). `film_copies` remembers what every copy was made from. Table `film_marks`: fingerprint of what was sent, fingerprint of the copy with the logo, state.
- What somebody sent is never changed. `shownFilm` and `stream` in `server/files.ts` show the copy wherever the video is played or downloaded. To take the logo off: delete the row. For a new logo: change the picture and the name `LOGO` in `server/filmmark.ts`. Every video is then made again from what was sent, and the old copies are removed.
- The copies are left out of the daily backup: they can be made again.
- A video that was already cut off on the phone (its header promises more than the file holds) gets the logo on the part that exists. Any other difference in length is refused and the original stays.
- Form preview: `web/src/formpreviewbar.tsx`. Close preview leaves in one press (each question is its own step in the browser history, counted in `history.state.steps`), Back and Next go by the order of the form, and the list goes to any question.
- Ask for skills shows 40 people at a time with a search, as there are over 2,000.
- Tests: `tests/filmmark.test.ts`, `tests/filmmark.try.ts` (needs FILMS), `tests/formpreview.try.ts`.

## Calls booked on the website, December 29, 2026
- `server/webcalls.ts`: GET, POST and OPTIONS `/api/web/calls`, open only to the addresses in `SITES` (route option `from` in http.ts). GET gives free hours and nothing else. A picked time becomes a meeting (Phone, 15 minutes, no setter, so no commission) with its lead. "Call me now" (weekdays 9 to 5 Eastern) becomes a high-priority callback with no owner, and `chaseWebCalls` alerts again after 4 and 8 minutes until the lead is called.
- Any meeting on the calendar blocks that hour, because one person holds the calls today. A known business is never changed by what a visitor types. Limits: 6 an hour per connection, 60 an hour in all, 2 open requests per number.
- Tests: `node --test tests/webcalls.test.ts`. The website side is `output/omira-redesign/site/book.js`.

## Change video (December 29, 2026)

- Change video on an application and on an Approved VA profile. A change in one place shows in the other (`letVideoFollow` in `server/fromapplication.ts`, `videoToApplication` in `server/introvideo.ts`) and on shortlists.
- The video somebody sent with their own application is never deleted. After a change, the application offers Put back the one they sent. The newest choice of the team counts before the largest file (`papersOf`).
- Tests: `tests/introvideo.test.ts`, `tests/introvideo.try.ts`.

## Forms with a second color, and jobs that are not assistant work (December 29, 2026)

- `settings.accent` on a form: buttons, choices, badge, progress and the sky take it (class `duo` in app.css, `accent` in formscene.tsx: night, street lamps and a black car in place of the bridge and the bus). Forms without it look exactly as before.
- The Executive Personal Aide form (`/f/executive-personal-aide`) uses it: #150709 with #c81024. It is made in the app, not in the code. Applications carry the position Executive Personal Aide.
- `aboutOther` in shared/forms.ts: a question about a guarantor or a reference. Its picture is never taken for the face of the applicant, the browser does not fill in the applicant's own details there, and the application warns when the phone number is their own or the two are the same.
- `forAssistant`: applications for another job are not asked for assistant skills and do not show Move to Approved VAs. A form with parts of its own opens in form order.
- Tests: `tests/formflow.test.ts`, `tests/askskills.test.ts`, `tests/formflow.try.ts`.

## A guide inside a form (December 30, 2026)

- A text note with `fold: true` is a guide people open and close in place (`web/src/formguide.tsx`). Its text is read by `guideParts` in shared/forms.ts: a number starts a part, - is something to do, x is something to avoid, and lines above the first part always show.
- A text note with `script: true` is a script people read out loud (`Script` in formguide.tsx): each line on its own, `//` drawn as a short pause. On the last page it always sits right above the video question, and while the camera is on both share one screen. Check: `tests/script.try.ts`.
- **Standard for every application form: "Are you a graduate?" is followed by `schoolAfter()` from shared/forms.ts.** It is a short answer with `list: 'schools'`, shown only for a graduate, saved as `school` on the applicant and carried to Approved VAs. The list is `shared/schools.ts` (name, short name, other words). `schoolOf` turns "unilag" into the full name only when it can mean one school; anything else stays as typed. Checks: `tests/schools.test.ts`, `tests/school.try.ts`.
- Parts about the background, the light, the phone and how to look get a pair of drawings, chosen by the words in the title.
- It is first on the intro video page of the full-time form: how to look professional to a foreign client. The text lives in the form, so the team can change it.
- Tests: `tests/formflow.test.ts`, `tests/formlast.try.ts`.

## Intro videos start louder (December 30, 2026)

- `web/src/loudvideo.tsx`, the one player for every intro video. 100% is now about 5 decibels louder than before on real speech (-14.5 to -9.2), measured with the whole chain offline. The old 100% is about the new 50%.
- One hold alone could not go louder: doubling the control gave 2 decibels. Now the voice is held, pushed up twice as far, held again, and the last step is rounded off. A small lift around 2.8 kHz keeps words clear.
- The control works at the end of the chain below 100%, so turning down really is quieter.
- Test: `tests/skillvideo.try.ts` measures what comes out.

## The page a client opens, new look (December 31, 2026)
- `web/src/publicshortlist.tsx` and `web/src/shortlist.css`: always Omira black, red and white (`useOurColors` keeps staff colors, team green and holidays off it, also in a staff preview, and gives them back after). One stage with everybody on it, all equally bright (the moving spotlight was removed on December 31 because Ola asked; do not bring it back); a press goes to the person. Their own light comes on when they are reached. The intro video opens on a dark screen with the interview button under it. Side by side table for two or more people. What happens next in three steps that tick off.
- A picture with no background is measured in the browser (`standing`) and stood on the stage; the picture itself is not changed.
- Check: `tests/clientpage.try.ts` (ONLY=desk, phone or small; ENGINE=webkit for Safari).

## People from a removed form (December 31, 2026)
- They stay saved but leave the Applications list and every number: `server/current.ts` (`CURRENT`). `?f.gone=yes` lists them, one press from the Applications page. Restoring the form brings them back. Since January 1, 2027 that also covers the Omira Map, Omira Watch, the record counts in Settings (they have their own line there), the suggestions and what the AI remembers. Searching a name still finds them, last and marked "From a removed form". Any new query that counts applicants must use `CURRENT`. Test: `tests/removedform.test.ts`.
- A photo on a plain white background is lifted off it in the browser (`web/src/lift.ts`), only when that is certain; white clothes on white stay as they came. The stored picture never changes.

## Alerts for payments and commissions (December 31, 2026)
- Every owner is told when a payment is logged in the payment tracker (`after.staff_payments` in `server/rules.ts`), when a commission is earned (`meetingHeld` in `server/setters.ts`) and when it is paid (it lands in the tracker). Their own entries too. Changes to an old payment do not send one. Test: `tests/moneyalerts.test.ts`.

## Move businesses to another sheet (January 2, 2027, Claude)
- Data sheets: tick businesses, press **Move to another sheet**, pick a sheet or name a new one. `POST /api/sheets/:id/move` changes the sheet on the same record, so calls, notes, callbacks, proposals and stage stay with it. The type of business follows the new sheet only when it was the old sheet's.
- A business already in the other sheet (same phone, or same website or name in the same town) stays where it is, so nothing is in a sheet twice. Branches in different towns both move.
- `/data/<sheet>?f.phone.in=NUMBER|NUMBER` opens just those businesses, with the numbers written as the sheet shows them.
- Test: `tests/movesheet.test.ts`. First used to take the home-only cleaners out of the Commercial Cleaning sheets, which Ola approved.

## Residential cleaners only (January 1, 2027, Claude)
- Ola: every residential cleaning company in the country, and no company that also does commercial work. The type `house_cleaning` is now "Residential cleaning companies", with its own sheets, Residential Cleaning Company (XX), and its own industry.
- `server/homesonly.ts` decides. A business only goes in when its own website shows home cleaning and no sign of commercial work (text, menus, links, descriptions for search engines and page code are read, up to nine pages). Commercial words in the name, an office or janitorial listing, or a government cleaning code settle it the other way. These reasons are final: the deeper dive skips them.
- A name is no proof: of the companies called maids or house cleaning in Florida and Ohio whose websites could be read, about 4 in 5 also offered commercial cleaning. So those without a readable website stay under "Needs a check".
- A company already in a Commercial Cleaning sheet is not added a second time. Checks: `tests/homesonly.test.ts`.
- January 2, 2027: all 50 states and D.C. searched, 137,968 listings. 33 companies were added by hand-checked choice to 21 new sheets. About 900 more home-only cleaners already sit in the Commercial Cleaning sheets; moving them is Ola's decision. The 86 left as "ready" in those searches are non-cleaners, companies with any office work, or other branches of companies already held: never press Send all on them, run the states again instead.
- The same day the rule got stricter: a front page about products, fireplaces, lodging, linen, turf or clean-outs is not a cleaner; "home or office is cleaned" and a customer saying "cleans my office" count as commercial; when a listing points at a page inside a website, its front page and the pages it links to are read too.
