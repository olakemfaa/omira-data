# OMIRA DATA: owner guide

## Open it
Double-click **OMIRA DATA** on the desktop. The first time, it asks you to create the main admin account. Do that yourself, with a password only you know.

## First 20 minutes
1. Create the main admin account, then turn on two-step sign-in in **My account**.
2. Open **Data sheets**. Your 30 MIRODATA sheets are already there.
3. Add your clients, your Nigerian staff, and who works for whom (**Virtual assistants**).
4. In **Scripts and rules**, add your call script. Under **How calls are graded**, set what a good call looks like. The AI grades every recorded call with these.
5. Make a **Campaign** (a sheet, a script and the hours to call), then press **Start calling** in the **Dialer**.
6. Team members press **Request an account** on the sign-in page and choose a username and password. In **Admin, Team and access, Requests**, press **Accept**, choose their level and tick what they can see and do. They are added to Nigerian staff, payroll, the schedule and reports by themselves.

## Where things are
| You want | Go to |
|---|---|
| Who works for which client | Operations, Virtual assistants |
| Hours and finished work | Operations, VA work log |
| Call leads one after another | Sales, Dialer |
| Daily calling numbers | Sales, Appointment setting |
| Call recordings, scores and results | Sales, Calls and reviews |
| Job applications and filters | Hiring, Applications |
| Make any form, with its statistics | Hiring, Forms |
| Salaries in dollars and naira | Money, Payroll |
| Lateness and other problems | Team, Misconduct tracker |
| Charts for every section | Tools, Statistics |
| What every user did | Admin, Omira Watch |
| What people asked the AI | Admin, Omira Watch, What they ask the AI |
| Everyone who opened the site, with IP and device | Admin, Visitor log (main admin only) |

## Data sheets, leads and the lead scraper

- **Data sheets** hold the raw lists to call. **Leads** holds only businesses somebody has called and spoken to. A voicemail or no answer leaves a business on its sheet.
- **Lead scraper** (Data, Lead scraper): type what you want, for example "Find every print shop in Florida, no franchises", and press **Find them**. The first search in a state takes about a minute because it saves that state's directory on this computer. After that the list takes seconds, then it opens every website to confirm each business and pick up emails and names.
- **Ready to move** is the list to use. **Needs a check** comes from one old or uncertain listing. Franchises, and numbers you already have, are kept apart.
- Press **Move to a data sheet** and choose a new sheet or one you have.
- It cannot promise every single business: one with no listing, license or website anywhere will not show up.

## Omira Brain
Talk to it the way you talk. It reads the records you are allowed to see, notices problems by itself, and prepares things for you to approve. It never saves a change until you press the button.

- **It is free and runs on this computer.** The records show in about a second. The written answer takes about 40 seconds to 3 minutes when memory is short.
- **Teach it:** upload PDFs, documents, spreadsheets and recordings in **Brain, Library**.
- **Second opinion:** turn it on under the message box and a second, bigger AI checks the answer. Slower.
- **Limits per person:** Admin, Team and access, open a person, then choose what the Brain may read for them.
- **Fixes to the app:** Admin, App workshop. It tests every change on a copy, asks for your password, and can undo it. The free AI is weak at coding, so this is only dependable with Claude connected.

Check important numbers on the page itself. The free AI is less clever than paid ones and can be wrong.

## The internet link
`scripts\online.ps1` gives a free temporary link. It works only while this computer is on, and the link changes each time. iPhone notifications and a lasting link for job applications need a fixed address (see below).

## Still needs you
| What | Cost | Why |
|---|---|---|
| Connect Zoom: Admin, Connections | Needs Zoom Phone for calls inside the app and automatic recordings. Check the current price with Zoom | Until then the dialer opens the phone app, and you can upload recordings by hand |
| Fixed web address and hosting | Paid | A link that never changes, iPhone notifications, and it works when this computer is off |
| Claude key: Admin, Connections | Paid per use | Smarter, faster Brain and dependable app fixes |
| Second backup: Admin, Settings | Free | Choose a passphrase and it keeps an encrypted copy in OneDrive. Keep the passphrase safe. Nobody can recover it |

## Good to know
- **Motivational quotes:** everyone sees a new one at each sign-in. Add your own in Admin, Settings.
- **Applicants:** gender and birthday are there for statistics and filters. Don't use them to accept or reject someone.
- **Spam:** applications that look automatic are kept and marked in the notes, not deleted.
- **Backups:** one a day, the last 14 are kept in `OMIRA DATA Files\backups`.
