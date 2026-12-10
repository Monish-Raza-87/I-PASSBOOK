# I-PASSBOOK — Project Knowledge Base

> **Purpose:** This `docs/` folder serves as an Obsidian-style knowledge base. Future Claude sessions can read these files instead of re-reading the entire codebase, saving significant context tokens.

---

## Quick Links

| File | What it contains |
|---|---|
| [[01 - Project Overview]] | What this app is, who it's for, tech stack |
| [[02 - Architecture & Data Flow]] | Frontend ↔ Backend ↔ Sheets flow; who owns which data |
| [[03 - Sections Reference]] | The 7 passbook sections (A–G), the Overview panel, and the 📋 Report intake tab, with field definitions |
| [[04 - Backend API Reference]] | GAS endpoint actions, params, responses, access control, sentinel stores |
| [[05 - Configuration & Secrets]] | What's hardcoded, what needs replacing before deploy |
| [[06 - UI Components & Styling]] | Design system tokens, component patterns |
| [[07 - Known Issues & TODO]] | Current bugs, tech debt, planned features, test suites |
| [[08 - Development Guide]] | How to run locally, dev mode, tests, deploying |
| [[09 - Design System]] | Token provenance, the generator, why the palette ships twice |
| [[10 - Auth & Access Model]] | How someone gets in, and what they may do — the canonical write-up |
| [[11 - LetsTranzact Integration]] | Inward/dispatch compatibility: what is scoped, what is blocked, and the one export that unblocks it |

## Launch pack

- [I-PASSBOOK Launch Deck](I-PASSBOOK%20Launch%20Deck.html) — a 22-slide, 16:9
  presentation for the team launch. Open in a browser, press **F** for fullscreen,
  **N** for presenter notes. Print to PDF for a handout.
- [I-PASSBOOK Launch Run-Sheet](I-PASSBOOK%20Launch%20Run-Sheet.md) — the timed
  presenter's pack: pre-flight, the three live demos with exact clicks, the Q&A
  bank, the fallback plan and the day-of card.
- [I-PASSBOOK Functionality Deck](I-PASSBOOK%20Functionality%20Deck.html) — a
  35-slide, function-by-function walkthrough in the same visual language: what it
  is, what you do, what it gives you, where it lives, and what to show live.

## Landing concepts (review only)

Three static landing/login mockups for choosing the new front door. Indrones
yellow/black, no Eigenspace branding. No production changes.

- [Open the concepts switcher](landing-concepts.html) — A/B/C + the background-only stage in one frame.
- [Product film landing](landing-product-video.html) - the INSPECT-style full-bleed landing: a random SIGMA 100 / SIGMA25G / SIGMA 25 PRO film behind the centred copy and the two login buttons. Poster first, then the film fades in on its first decoded frame; `?film=s100|s25g|s25pro` pins a film, `?copy=a|b` sets the copy variant (or use the **A / B** chip), `?mask=0` drops the caption mask, `?still=films/_frames/x.jpg` holds a chosen frame and `?auth=employee|customer` opens a login panel.
- [Film lab](landing-films.html) - the three web encodes with their lengths and weights. Both pages play `docs/films/`, which is gitignored build output: `node tools/encode-films.mjs` rebuilds it from `Product Videos/` (also not in git). The masters are captioned product films - see the note at the bottom of the film lab.
- [Clean background options](landing-background-options.html) — the earlier direction: current layout, logo above the login; **Grid + glow**, **Framed** and **Minimal**.
- [A — Telemetry Black](landing-concept-a.html) — the deck's canvas.
- [B — Editorial Split](landing-concept-b.html) — paper, black sign-in rail.
- [C — Yellow Field](landing-concept-c.html) — Indrones yellow, black doors.

---

## One-Liner Summary

**I-PASSBOOK** is a mobile-first PWA for Indrones staff to manage drone
repair/return tickets (IRs) — built with vanilla HTML/CSS/JS and a Google Apps
Script backend.

The client's **Google Form is the intake**; its Sheet is the immutable record of
what the customer reported. The app owns everything mutable about a ticket
(status, assignee, priority, category), and it shows the client's report in full on a
read-only **📋 Report** tab, so support staff work in one place instead of two.