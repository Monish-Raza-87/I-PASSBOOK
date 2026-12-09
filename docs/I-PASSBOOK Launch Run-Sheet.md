# I-PASSBOOK — Launch Run-Sheet

The presenter's pack for the team launch. The deck is **`I-PASSBOOK Launch Deck.html`**;
this file is what you keep on the second screen (or printed) while it is on the projector.

**Audience:** CR, IQC, Production, QC, Flight Test, Purchase, Inventory, Engineering,
Compliance, Management — everyone who touches an IR.
**Length:** 35–40 minutes including three live demos and questions.
**Format:** one laptop, one projector, one real IR open; the customer portal in an
incognito window.

**The one-line goal:** every department leaves knowing *their gate*, and agreeing to open
the **next real IR** in I-PASSBOOK — not a demo ticket.

---

## Before the room — pre-flight

### T-1 day

- [ ] **Accounts work.** Admin (`monish.raza@indrones.com`), one ordinary staff account,
      one real customer account. Sign in once on each; confirm the emailed code arrives.
- [ ] **Pick three IRs.**
      1. A **live** IR with work in progress (the main ticket).
      2. **IR514** for evidence — 3 × `.bin`, 3 × `.tlog`, the crash thread.
      3. A **closed** IR, for the archive/reopen story.
- [ ] **Evidence is in the folders.** The backfill and merge are complete; IR514's
      `By ID/IR514` has the logs and `IR514 - Email Conversation.txt`.
- [ ] **Versions are live.** Frontend **v172**, backend **API 31**. Photo save works.
- [ ] **Deck opens.** `docs/I-PASSBOOK Launch Deck.html` in Chrome. Press `F` for
      fullscreen. Check it on the actual projector, not just the laptop.
- [ ] **Tabs ready.** App, deck, portal (incognito), and a second app tab on the live IR.
- [ ] **Notifications off.** Phone silent; laptop notifications off; WhatsApp Web closed.

### T-1 hour

- [ ] Run **Demo 1** and **Demo 2** once, end to end, on the real accounts.
- [ ] Check the network. Have a phone hotspot ready.
- [ ] Charge the laptop; carry the charger.
- [ ] Print this run-sheet (or open it on the phone).
- [ ] Confirm the customer portal account can see the chosen IR.

### T-5 minutes

- [ ] Sign in as staff. Land on the IR list. Do **not** leave a modal open.
- [ ] Open the deck; press `F`.
- [ ] Incognito window: customer door already signed in, portal landing open.
- [ ] Phone on silent. Water. Breathe.

> **Do not demo a ticket you would not want the room to read.** Pick a real but neutral
> IR. If the customer name is sensitive, use another one.

---

## Agenda

| Time | Beat | Deck slide |
|---|---|---|
| 0:00 | Title — one record for every journey | 01 |
| 0:01 | Why: the record is the problem | 02 |
| 0:03 | The idea: nothing lost, hidden or repeated | 03 |
| 0:04 | The product and the two doors | 04–05 |
| 0:06 | The journey of one IR, A–G | 06 |
| 0:08 | The customer's words are sacred | 07 |
| 0:09 | Evidence: the log is in the ticket | 08 |
| 0:10 | Accountability, Insights, portal | 09–11 |
| 0:13 | Security and access | 12 |
| 0:14 | Designed for the floor | 13 |
| 0:15 | **Demo 1 — a ticket, end to end** | 14 |
| 0:21 | **Demo 2 — the evidence and the log** | 15 |
| 0:26 | **Demo 3 — the customer's view** | 16 |
| 0:30 | What changes for each role | 17 |
| 0:31 | Rollout and the five numbers | 18–19 |
| 0:32 | Ground rules and the ask | 20–21 |
| 0:33 | Q&A | 22 |

If you are running late, **protect the three demos** and cut slides 09–13 to one line each.
The demos are the argument.

---

## Demo 1 — A ticket, end to end (6 min)

**Open:** the app, employee door, signed in as yourself.

1. **Sign in.** If the session is already live, say: *“This is the working day; the session
   is 8h30m and does not slide.”* Do not spend time on login unless asked.
2. **IR list.** Search a drone serial (not the IR number) — *“someone calls you about a
   drone, not a ticket number.”* Clear it. Click **Open**. Click a category chip. Point
   out that the chips **stack**. Click **↻ Refresh** once and explain it re-reads the
   intake sheet.
3. **Open the live IR.** Point at the header: IR number, drone, customer, status, priority,
   category, owner. *“If nobody owns it, it says Unassigned in plain words.”*
4. **Report tab.** *“This is exactly what the customer typed. Read-only, forever. The app
   never edits it.”* Read one line from the customer's own description. Do not change it.
5. **Overview.** Hide and show it. Point at the two editable boxes — CR Manager and phone —
   *“only CR and Management can edit these; everyone else reads.”*
6. **Walk A–G.** Name each tab in one sentence; do not read the fields. Open the section
   that has evidence. Point at **Mark Section X completed** — *“this is not Save. Save is
   automatic. This says the section is finished.”*
7. **Allot CAPS.** Open it. Show status, assignee, priority, category. Change the status to
   the next real stage, then **change it back** after the demo — or use a ticket where the
   change is genuine. **Do not assign a colleague** unless they know; assignment sends a
   notification. Say that out loud: *“I am not saving this, because it would notify someone.”*
8. **Comments.** Open the comment sheet on a field. Show the @mention. Type one line, then
   cancel — do not leave a test comment on a real ticket. *“Ask on the field, tag the
   person, resolve when answered.”*
9. **Bell.** Open it; show what is waiting. Close.
10. **History.** Open **History**. Show one line with old → new. *“Who changed it, when,
    and what it was before. The argument ends here.”* Close.
11. **Activity fold.** Scroll to the bottom; open it. *“The last 40 things that happened.”*
12. **Download.** Point at **⬇ Download** and **⬇ Download and share**. *“A clean PDF for
    one section — send the investigation summary without sending the whole system.”*
    Do not wait for a large PDF unless it is quick.

**Say once, clearly:** *“Everything you just saw is one ticket. The customer's report, our
work, the evidence, the history — one record.”*

---

## Demo 2 — The evidence and the log (5 min)

**Open:** the IR with the logs — IR514 is the strong story.

1. **The ticket's evidence.** Show the email conversation on the timeline and the files in
   the IR folder. *“The conversation, the attachments and the Drive links are pulled into
   this ticket's own folder. The log is not in someone's inbox.”*
2. **Log analyser.** Sidebar → **Log analyser**. Pick the IR (or open it from the IR
   picker). Choose the **`.bin`**.
3. **Read the analysis.** Point at the summary; then at the fact that an **80 MB** file was
   read in ranges — *“no download, no zip, no file too big.”*
4. **The `.tlog`.** Choose a `.tlog`; show that the same analyser reads MAVLink telemetry,
   airframe-independent.
5. **Close the loop.** *“This is why the evidence belongs to the ticket: the analyst, the
   engineer and the CR desk all open the same file from the same place.”*

**If the analysis is slow:** keep talking through the file list and the reading state; do
not stand in silence. If it fails, say the range read is the feature, show the folder and
the conversation, and move on. Do not debug in front of the room.

---

## Demo 3 — The customer's view (4 min)

**Open:** an incognito window, the app URL, the **Customer** door, a real customer account.

1. **Landing.** *“The customer signs in at the same link and lands in their own space.”*
2. **Support history.** Open the same IR. Point at the status and the fields the customer
   can see. *“Same record, narrowed to their company. No internal notes, no other
   customer's data.”*
3. **Product library.** Open a model; show the manuals, checklists, logbooks, training.
4. **Company profile.** Show addresses, contacts, approved users, fleet.
5. **Compliance / Mandates.** Show service bulletins and acknowledgements.
6. **Business enquiry / CS form.** Show the in-app form. **Do not submit** a real ticket
   unless you intend to create one.
7. **Profile photo.** Company menu → **Profile photo** → choose a photo → drag/zoom →
   Save. Show the header change. Then say: *“The shared support identity is the Indrones
   logo for everyone; a customer never sees an employee's face.”*
8. **Sign out.** *“The customer's session is separate from ours. A shared laptop cannot
   leak one into the other.”*

---

## The lines to say at least once

- *“The customer's report is evidence, not a draft. The app never edits it.”*
- *“Everyone reads and comments. Editing is granted by department. Triage is separate.”*
- *“One record, one timeline, one truth.”*
- *“The log is in the ticket, not in someone's inbox.”*
- *“The next IR is the adoption.”*

---

## Questions to expect

**“Can I edit what the customer wrote?”**
No. The Report tab is read-only, forever. Add your work in the Overview or a section.

**“Can I see tickets that are not mine?”**
Yes — read and comment on every IR. Only editing is restricted, by department.

**“What happens when a ticket is closed?”**
It keeps working. Files move to the archive after 30 days; reopening brings them back.

**“Is there an app to install?”**
No. Open the link. Add it to your home screen if you want the app feel.

**“Who gives me access?”**
The admin. Access comes from your department, not from your account.

**“What about the old records?”**
**Legacy Records** stays read-only in the sidebar. Nothing old is lost.

**“What if the internet drops?”**
The shell opens; saves land when the connection returns. Do not close the tab mid-sentence
on a bad connection — but autosave usually has it.

**“Can a customer see internal comments?”**
No. The portal is scoped to their company and the fields we publish.

**“Why not just Excel and WhatsApp?”**
Because the record is the product. Excel knows the row; it does not know the evidence, the
history, or who changed what. WhatsApp is a conversation, not a record.

**“What if I make a mistake?”**
Edit the field. The History keeps the old value, so the correction is visible — which is
better than a silent overwrite.

**“How long does it take to learn?”**
One real ticket. Your gate only. Ten minutes with a champion.

**“Is my data safe?”**
Private Drive store, no self-signup, 8h30 sessions, department-based edit, audit trail,
nightly backup. The customer portal is scoped per company.

**“Can customers see employee photos?”**
No. Only the Indrones logo for the shared support identity. No individual employee face
goes to a customer.

---

## If something goes wrong

| Symptom | What to do |
|---|---|
| The app is slow on the first click | It is the cold start. Say so, keep talking, retry once. |
| A demo account will not sign in | Switch to the admin account for the staff demo; use the incognito customer account for the portal. |
| The log analysis stalls | Show the file list and the conversation; say the range read is the point; move on. |
| The network drops | Phone hotspot. If it still fails, switch to the deck and reschedule the live demo — do not debug. |
| Someone asks for a feature that is not live | Be honest: “Not in v1; noted for the next review.” Do not promise a date. |
| A real ticket is sensitive | Use a neutral IR. Never show a customer name you would not want on the projector. |

---

## The 5-minute version

If the meeting is cut short, do these five and stop:

1. **IR list** — search by serial; show the stacked filters.
2. **Report tab** — the customer's words are read-only.
3. **A–G** — name the seven gates; do not open every field.
4. **Allot CAPS** — status, assignee, priority; assignment notifies.
5. **The permission model** — everyone reads; departments edit; triage routes.

Then hand out the ground rules and ask for the next real IR.

---

## After the room

- Send the deck as a PDF (print the HTML), the **five ground rules**, and the three IR
  links used in the demo.
- Name the **champion per department** in the same message.
- Book the **week-1 stand-up**: 10 minutes, one blocker per department.
- Ask one question in the follow-up: *“What stopped you from opening your next IR here?”*
- At day 30, review the five numbers on slide 19 — not logins, the work.

---

## Day-of card (print this)

```
I-PASSBOOK LAUNCH — DAY OF

TABS:  [deck]  [staff app]  [incognito portal]
DECK:  F = fullscreen   N = notes   → = next
DEMO 1: list → Report → A–G → Allot CAPS → Comments → History
DEMO 2: IR514 → Log analyser → .bin → .tlog
DEMO 3: customer door → history → library → profile photo

SAY: report read-only · everyone reads · departments edit ·
     triage routes · the log is in the ticket · next IR is adoption

DO NOT: save an assignment · post a test comment · debug live
```
