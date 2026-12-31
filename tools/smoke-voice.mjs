// Smoke test for the token-free voice/intake policy.
//
// This suite does not judge transcription quality. It guards the two properties that
// matter for launch: the feature exists on both sides, and neither side depends on a
// paid AI service, an API key or a token budget.
//
//   node tools/smoke-voice.mjs

import { readFileSync, existsSync } from 'node:fs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const portal = read('portal.js');
const portalCss = read('portal.css');
const app = read('app.js');
const components = read('components.css');
const index = read('index.html');
const doc = read('docs/13 - Voice & Guided Intake.md');

let fails = 0;
const ok = (name, cond, extra) => {
  console.log((cond ? '  PASS  ' : '  FAIL  ') + name + (cond ? '' : '   → ' + JSON.stringify(extra)));
  if (!cond) fails++;
};
const head = t => console.log('\n— ' + t + ' —');

head('the customer chat can fill the real report');
ok('the guided intake is present', /const IIRA = \{/.test(portal) && /function iiraSteps\(\)/.test(portal));
ok('it starts from the chat', /function iiraStart\(/.test(portal) && /'intake'/.test(portal));
ok('it submits through the existing createIR action',
  /apiPost\('createIR', payload\)/.test(portal));
ok('it reuses the form evidence reader', /readFileBase64\(item\.file\)/.test(portal));
ok('it saves a resumable draft', /ipbc_iira_intake_v1/.test(portal) && /function iiraSave\(/.test(portal));
ok('optional questions can be skipped', /function iiraSkip\(/.test(portal) && /step\.optional/.test(portal));
ok('the review can edit an answer', /function iiraEdit\(/.test(portal) && /chat-review-edit/.test(portal));
ok('English and Hindi prompts exist', /iiraT\('Select the product or UAS model\.'/.test(portal) && /उत्पाद या UAS मॉडल चुनें।/.test(portal));
ok('the full assistant name is stated in both languages', /Indrones Instant Response Assistant/.test(portal) && /इंड्रोन्स इंस्टेंट रिस्पॉन्स असिस्टेंट/.test(portal));
ok('the assistant prefers a female, natural voice', /IIRA_FEMALE/.test(portal) && /IIRA_MALE/.test(portal) && /natural\|neural\|enhanced/.test(portal));
ok('prosody is warmer than the platform default', /u\.rate = 0\.96/.test(portal) && /u\.pitch = 1\.03/.test(portal));
ok('the name is spoken as AA-YE-RA, not as letters', /IIRA_SPOKEN = 'Aayera'/.test(portal) && /replace\(\/\\bIIRA\\b\/gi, IIRA_SPOKEN\)/.test(portal));
ok('a standalone voice sampler is served for the owner and uses the same heuristic',
  existsSync(new URL('../preview/voice-samples.html', import.meta.url)) &&
  read('tools/deploy-ghpages.mjs').includes("'preview/voice-samples.html'") &&
  /IIRA EN auto-pick/.test(read('preview/voice-samples.html')) &&
  /u\.rate = Number\(rate\.value\) \|\| 0\.96/.test(read('preview/voice-samples.html')) &&
  !/fetch\(/.test(read('preview/voice-samples.html')));
ok('the chat shows a live listening state', /chat-mic-bars/.test(portal) && /is-listening/.test(portalCss) && /interimResults = true/.test(portal));
ok('the form opens in a large window', /chat-expand/.test(portal) && /function iiraSetExpanded/.test(portal) && /is-expanded/.test(portalCss));
ok('local spoken navigation exists', /function iiraVoiceCommand\(/.test(portal));
ok('the chat has a composer, mic and progress', /id="chat-compose"/.test(portal) && /id="chat-mic"/.test(portal) && /id="chat-progress"/.test(portal));

head('the employee portal can dictate every descriptive field');
ok('a mic is added to textareas', /field-voice-btn/.test(app) && /toggleFieldDictation/.test(app));
ok('the field button has a stylesheet', /\.field-voice-btn/.test(components) && /is-listening/.test(components));
ok('dictation follows the app language', /_dictationLang/.test(app) && /'hi-IN'/.test(app) && /'en-IN'/.test(app));
ok('dictation is unmistakable while it runs', /dictation-indicator/.test(app) && /id="dictation-indicator"/.test(index) && /\.dictation-indicator/.test(components));
ok('the dictation keeps a voice note with the field', /audioNotes/.test(app) && /_audio_links/.test(app) && /field-audio/.test(app));
ok('the voice note is uploaded through the section save', /field\.id \+ '_audio'/.test(app) && /fileFields\.push/.test(app));
ok('on-device recognition is preferred when already available, without blocking on a pack install',
  /processLocally/.test(app) && /SR\.available/.test(app) &&
  /status === 'available'\) local = true/.test(app) &&
  /Promise\.race\(/.test(app) && !/await SR\.install\(/.test(app));
ok('the browser service remains the fallback', /rec\.processLocally = local/.test(app) && /rec\.start\(\)/.test(app));
ok('a missing recogniser is explained, not a dead button', /Voice input is not available in this browser/.test(app));
ok('audio recording starts only after speech recognition starts',
  /rec\.onstart = \(\) => \{[\s\S]{0,650}startRecording\(\);/.test(app) &&
  !/showDictationIndicator\(\);\s*\n\s*startFieldAudio\(id, sectionId\)\.then/.test(app) &&
  /const startRecording = \(\) => \{/.test(app));
ok('a voice note has a Delete audio control',
  /field-audio-delete/.test(app) && /deleteAudioNote\('/.test(app) &&
  /function deleteAudioNote\(fieldId, sectionId\)/.test(app) &&
  /\.field-audio-delete/.test(components));
ok('deleting audio clears the saved _audio_links on the next save and survives drafts',
  /audioNotes\[fieldId\] = \{ deleted: true \}/.test(app) &&
  /const deleted = !!\(note && note\.deleted\)/.test(app) &&
  /fieldValues\[field\.id \+ '_audio_links'\] = ''/.test(app) &&
  /if \(!rawLink\)/.test(app) && /note\.deleted/.test(app));

head('no paid AI, no key, no token budget');
const banned = [
  'api.openai.com', 'generativelanguage.googleapis.com', 'openai', 'anthropic',
  'sarvam', 'bhashini', 'deepgram', 'elevenlabs', 'assemblyai', 'gemini'
];
const cites = banned.filter(s => new RegExp(s, 'i').test(portal) || new RegExp(s, 'i').test(app));
ok('neither voice path names a paid AI service', cites.length === 0, cites);
ok('no API key is introduced', !/api[_-]?key/i.test(portal) && !/api[_-]?key/i.test(app));
ok('no new paid fetch endpoint is introduced',
  !/fetch\([^)]*(openai|gemini|sarvam|bhashini|deepgram|elevenlabs|anthropic)/i.test(portal) &&
  !/fetch\([^)]*(openai|gemini|sarvam|bhashini|deepgram|elevenlabs|anthropic)/i.test(app));
ok('the design note states the zero-cost rule', /No paid AI, no API keys, no token budget/.test(doc));

head('the browser is the only dependency');
ok('speech recognition is feature-detected', /webSpeechRecognition|SpeechRecognition/.test(portal) && /SpeechRecognition/.test(app));
ok('typing remains available in the chat', /id="chat-input"/.test(portal) && /Type your answer/.test(portal));
ok('typing remains available in the fields', /textarea/.test(app));

console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
process.exitCode = fails ? 1 : 0;
