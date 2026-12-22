# 13 — Voice & Guided Intake (IIRA)

*Last updated: 2026-12-14*

## The rule this feature is built on

**No paid AI, no API keys, no token budget.** Every question, suggestion and
transcript is produced locally or by the browser's speech engine. The only network
call in the whole flow is the existing `createIR` submit.

If that ever changes, it is a product and budget decision, not a hidden dependency.

## 1. Customer portal — IIRA fills the report in the chat

`portal.js` keeps the quick-answer tree and adds a **guided intake** beside it
("Start guided form"). It is a deterministic state machine, not an LLM:

- one question at a time, English or हिंदी, switchable mid-flow;
- the assistant's full name — **Indrones Instant Response Assistant** — is stated
  in the header and in the greeting, in English and Hindi;
- required fields mirror the in-app form; non-mandatory fields have **Skip**. The
  skip rule is stated once at the start, not repeated on every prompt;
- answers are presented as a plain form list, not a cloud of chips: one full label
  per row, two or three columns only when the window is wide enough;
- **Back** and **Edit** on the review card;
- date/time accept natural phrases (`yesterday`, `3 days ago`, `कल`, `4:30 pm`);
- product/serial rules reuse `REPORT_MODELS`, `reportPrefixFor`, `reportFreeSerial`,
  `reportIsRs2`, `reportNoSerial` and `reportIsAccessory`;
- the type question suggests a choice from keywords in the description (crash,
  battery, service…), which the person can accept or change;
- evidence uses the same file/camera staging and 50 MB limit as the form;
- the final payload is the same shape as `openReportForm()` and goes through
  `apiPost('createIR', …)`, so an IR created in chat is indistinguishable from one
  created in the form;
- a draft is saved after each answer (`ipbc_iira_intake_v1`). Evidence files are
  deliberately **not** saved; the resume message says so.

Spoken navigation is a small local phrasebook: **skip / next / back / repeat** in
English and Hindi, plus common product names ("sigma hundred", "s25p", "आरएस2").

### Why not an LLM

A free-form model would understand a paragraph, but it would also introduce a token
bill, a key, latency and a hallucination risk. The form is structured; a state
machine can ask every required question reliably. The "intelligence" lives in
validation, branching, aliases, date parsing and keyword suggestions — all local.

## 2. Voice in the chat

- Input: `SpeechRecognition` / `webkitSpeechRecognition`, `en-IN` / `hi-IN`.
- Choices can be spoken ("crash related", "sigma 100", "हिंदी").
- Free-text answers appear live in the composer while the person speaks.
- Output: `speechSynthesis`, with a speaker toggle remembered on the device.
- **The voice is chosen for her, not left on the platform default.** A
  female-first, locale-matching, natural/enhanced heuristic picks the best
  available voice (Swara/Neerja/Veena/Lekha/Kalpana/Samantha/Karen…); a male
  voice is used only if no female voice exists. Delivery is slower and slightly
  brighter than default (rate 0.96, pitch 1.03), and the speaker button names the
  voice it picked.
- **The name is spoken “AA-YE-RA”, not spelled out.** The screen says **IIRA**;
  the voice is given the respelling **Aayera** at speech time, because
  `speechSynthesis` has no phonetic input. The interface is unchanged.
- **Filling the form opens a large window.** Choosing “Start guided form” expands
  the chat to a ~900px window inset 10px from the viewport edges (full-screen on a
  phone), so the language choice, model list and review are not squeezed into a
  sidebar. The chat panel opts out of the portal's generic `section` padding, so
  there are no dead bands above the header or below the composer. The
  expand/collapse control in the header also works manually.
- Consent is shown once: the browser may process audio on its own service.
  I-PASSBOOK never stores audio.
- Unsupported browsers keep the **type instead** path. A mic is never a dead end.

### Voice sampler page (review tool, not shipped in the app shell)

`preview/voice-samples.html` plays the IIRA greeting and a sample question in every
voice the current browser/device exposes, using the exact heuristic, rate (0.96) and
pitch (1.03) from `portal.js`. It marks the automatic EN-IN and HI-IN picks in yellow,
can search/filter voices, and never calls a network service or stores audio. It is served
under `preview/` only (not precached by the service worker), so the owner can compare
voices on the actual desktop and phone used by staff/customers and name the preferred one.
The speaker toggle already removes spoken output per device; replacing the voice later is a
preference/README-style heuristic change, and an optional bundled neural voice
(Piper/Kokoro) can be added behind a flag and removed or replaced independently of chat.


## 3. Employee portal — dictation in every descriptive field

`buildField()` adds a mic to every editable `textarea`, across every section. It
uses the same insertion path as typing, so autosave, dirty state and the audit trail
apply unchanged.

**On-device first (D).** Chrome 139+ supports on-device speech packs:

```js
SpeechRecognition.available({ langs: [lang], processLocally: true, quality: 'dictation' })
SpeechRecognition.install({ langs: [lang], processLocally: true, quality: 'dictation' })
rec.processLocally = true
```

The first use may download a language pack once. That is browser-managed, free, and
then works offline. If the pack is unavailable or cannot be installed, the same
recogniser falls back to the browser's normal speech service. If the browser has no
speech recognition at all, the mic shows a message and typing continues.

**The listening state is a visible object, not a subtle icon change.** Starting a
field mic shows a fixed dark pill with animated bars, the recording time, the words
“Audio is kept with this field”, and a **Stop** button; the textarea itself takes a
red recording outline. The same audio is recorded with `MediaRecorder` while the
words are transcribed, uploaded with the next section save, and stored as
`<fieldId>_audio_links` beside the text. The field then carries an `<audio>` player
and an “Open in Drive” link, so a manager can replay the original voice note later.
The audio is a normal file in the IR's section folder, subject to the same Drive
sharing as the other evidence.

The dictation language follows the app's own language choice (`en-IN` / `hi-IN`), so
there is no second language setting to keep in step.

**Why not bundle Vosk/Whisper?** A Hindi + Indian-English Vosk pair is roughly 80 MB
of repository and deploy weight, and Whisper in the browser is heavier still. The
browser's language packs achieve the same one-time/offline result without shipping
models, which keeps the project's "no paid service, no model hosting" promise. If a
future browser lacks packs, an on-device Vosk/Whisper module can be added behind a
feature flag without changing the field integration.

## 4. Privacy and honest limits

- Browser speech recognition is free but **not always local**: Chrome's traditional
  service may send audio to Google. The on-device path (`processLocally: true`) keeps
  audio on the device. The chat shows a one-time consent note.
- Audio is never written to Drive, localStorage or the audit trail. Only the text
  the person accepts is saved with the ticket.
- Firefox has no speech recognition. An installed iOS PWA can block it. Both fall
  back to typing; the form is never gated on voice.
- Hindi TTS depends on the device's installed voices; if none exists, the question is
  simply shown as text.
- Accuracy varies with microphone, accent and factory noise. The text is always
  editable before saving/submitting; serials and model names should be typed or
  chosen, not dictated.
- On-device packs are a Chrome-era capability; availability is checked at runtime,
  never assumed.

## 5. Where the code lives

| Piece | File |
|---|---|
| Guided intake state machine, bilingual prompts, voice commands | `portal.js` (`IIRA`, `iiraSteps`, `iiraStart`, `iiraRender`, `iiraSubmit`) |
| Chat shell (composer, mic, language/speaker, progress, review) | `portal.js` markup + `portal.css` |
| Employee field mic and on-device/fallback dictation | `app.js` (`toggleFieldDictation`, `stopFieldDictation`) |
| Mic icon | `app.js` `ICON_PATHS.mic` |
| Field button styling | `components.css` |

## 6. Testing

- `tools/smoke-portal.mjs` — the report form and its single `createIR` path.
- `tools/smoke-voice.mjs` — asserts both voice paths are keyless, tokenless and
  present, and that no paid AI endpoint is referenced.
- Manual: open the portal chat, start a report, complete it with two skips and one
  photo; switch to Hindi mid-flow; test a spoken choice and a spoken description; in
  the app, dictate into Investigation and confirm autosave.

## 7. Deliberately out of scope

- Gemini/OpenAI/Sarvam/Bhashini/Deepgram/ElevenLabs calls.
- AI rewriting of investigation notes.
- Free-form conversational understanding.
- A second speech server or a bundled model.
