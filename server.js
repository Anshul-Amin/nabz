const express = require('express');
const path = require('path');
const store = require('./lib/store');
const rules = require('./lib/rules');
const llm = require('./lib/llm');
const speech = require('./lib/speech');
const I18N = require('./lib/i18n');
const QRCode = require('qrcode');

const app = express();
app.use(express.json({ limit: '15mb' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.get('/patient', (req, res) => res.sendFile(path.join(__dirname, 'public', 'patient.html')));
app.get('/doctor', (req, res) => res.sendFile(path.join(__dirname, 'public', 'doctor.html')));
// QR code that opens the patient app on any phone.
app.get('/api/qr', async (req, res) => {
  const base = `${req.headers['x-forwarded-proto'] || req.protocol}://${req.get('host')}`;
  const svg = await QRCode.toString(`${base}/patient`, { type: 'svg', margin: 1, color: { dark: '#15265f', light: '#fffcf3' } });
  res.type('image/svg+xml').send(svg);
});
app.get('/i18n.js', (req, res) => res.sendFile(path.join(__dirname, 'lib', 'i18n.js')));

const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  console.error(e);
  res.status(500).json({ error: e.message });
});

// Try the LLM; on any failure (or no key) fall back to rules so the demo never breaks.
async function withFallback(llmFn, rulesFn, label) {
  if (llm.provider()) {
    try { return await llmFn(); } catch (e) { console.warn(`[${label}] LLM failed, using rules:`, e.message); }
  }
  return rulesFn();
}

// Doses, timings and durations always come from fixed phrases in each language (never from AI).
// Only the doctor's free-text advice may be translated by AI.
async function patientInstructions(p) {
  const { rows = [], advice = [] } = p.prescription || {};
  const translated = await withFallback(() => llm.translateAdvice(advice, p.language), () => advice, 'advice');
  return rules.instructions(rows, translated, p.language);
}

const sortQueue = (list) => list
  .filter((p) => p.status !== 'draft')
  .sort((a, b) => (b.urgent - a.urgent) || (a.token - b.token));

app.get('/api/config', (req, res) => {
  const p = llm.provider();
  res.json({
    llm: p ? `${p.name} (${p.model})` : null,
    stt: speech.sttEngine(),
    tts: speech.ttsEngine(),
    languages: I18N.ORDER
  });
});

app.get('/api/patients', (req, res) => res.json(sortQueue(store.all())));
app.get('/api/patients/:id', (req, res) => {
  const p = store.get(req.params.id);
  return p ? res.json(p) : res.status(404).json({ error: 'not found' });
});

// Patient finished speaking (or answered follow-ups): extract fields, decide what to ask next.
app.post('/api/intake', wrap(async (req, res) => {
  const { id, language = 'hi', speaker = 'self', name, age, transcript = '', answers = {} } = req.body;
  const input = { transcript, answers, age, speaker, language, name };
  const extraction = await withFallback(() => llm.extractIntake(input), () => rules.extractIntake(input), 'intake');
  // Safety net: rule-based red flags are always merged in, even when an LLM is used.
  const ruleFlags = rules.extractIntake(input).red_flags;
  extraction.red_flags = [...new Set([...(extraction.red_flags || []), ...ruleFlags])];
  const readback = extraction.readback_native || rules.readback({ language, transcript, answers });
  const fields = { language, speaker, name: name || 'Patient', age: age ?? null, transcript, answers, extraction, readback, urgent: extraction.red_flags.length > 0 };
  const patient = id && store.get(id) ? store.update(id, fields) : store.create(fields);
  res.json(patient);
}));

app.post('/api/patients/:id/confirm', (req, res) => {
  const p = store.get(req.params.id);
  if (!p) return res.status(404).json({ error: 'not found' });
  const token = p.token || store.nextToken();
  res.json(store.update(p.id, { status: 'waiting', token, confirmedAt: new Date().toISOString() }));
});

app.delete('/api/patients/:id', (req, res) => {
  const p = store.get(req.params.id);
  if (p && p.status === 'draft') store.update(p.id, { status: 'discarded' });
  res.json({ ok: true });
});

// Doctor dictated a prescription → structured table.
app.post('/api/patients/:id/prescription', wrap(async (req, res) => {
  const p = store.get(req.params.id);
  if (!p) return res.status(404).json({ error: 'not found' });
  const dictation = req.body.dictation || '';
  const ruled = rules.parsePrescription(dictation);
  const rx = await withFallback(() => llm.parsePrescription(dictation), () => ruled, 'rx');
  // Safety net: if the AI missed a medicine the rules found, add it back — nothing said is dropped.
  if (rx !== ruled) {
    const first = (m) => String(m || '').toLowerCase().split(/[\s(]/)[0];
    const have = new Set((rx.rows || []).map((r) => first(r.medicine)));
    for (const r of ruled.rows) if (!have.has(first(r.medicine))) { rx.rows.push({ ...r, addedByCheck: true }); (rx.notes = rx.notes || []).push(`${r.medicine} was added back by the safety check. Please confirm.`); }
    rx.notes = [...(rx.notes || []), ...ruled.notes.filter((n) => n.startsWith('Not placed') || n.startsWith('No medicine'))];
  }
  // Medicine names not in our list are flagged yellow for the doctor to check, whatever the engine said.
  rx.rows = (rx.rows || []).map((r) => ({ ...r, recognized: r.recognized !== false && !!rules.findKnownMed(String(r.medicine || '').toLowerCase()) }));
  // Safety: every number in the table must have been said by the doctor.
  const check = rules.numberCheck(dictation, rx.rows, rx.advice);
  rx.rows = check.rows; rx.unplaced = check.unplaced;
  res.json(store.update(p.id, { prescription: { ...rx, dictation }, status: p.status === 'draft' ? 'waiting' : p.status }));
}));

// Doctor edited the table by hand.
app.put('/api/patients/:id/prescription', (req, res) => {
  const p = store.get(req.params.id);
  if (!p) return res.status(404).json({ error: 'not found' });
  // A doctor's own edit counts as confirmation of that row.
  const rows = (req.body.rows || []).map((r) => ({ ...r, numbersOk: true, numberIssue: '' }));
  res.json(store.update(p.id, { prescription: { ...(p.prescription || {}), rows, advice: req.body.advice, unplaced: [] } }));
});

// Send to patient: instructions in the patient's language.
app.post('/api/patients/:id/send', wrap(async (req, res) => {
  const p = store.get(req.params.id);
  if (!p || !p.prescription) return res.status(400).json({ error: 'no prescription yet' });
  if ((p.prescription.rows || []).some((r) => r.numbersOk === false)) return res.status(400).json({ error: 'A dose or duration does not match what was said. Edit the red row first.' });
  const text = await patientInstructions(p);
  res.json(store.update(p.id, { instructions: { text, sentAt: new Date().toISOString() }, status: 'prescribed' }));
}));

// Preview exactly what the patient will receive, before sending.
app.post('/api/patients/:id/preview', wrap(async (req, res) => {
  const p = store.get(req.params.id);
  if (!p || !p.prescription) return res.status(400).json({ error: 'no prescription yet' });
  res.json({ text: await patientInstructions(p), language: p.language });
}));

app.post('/api/patients/:id/checkin/ask', (req, res) => {
  const p = store.get(req.params.id);
  if (!p) return res.status(404).json({ error: 'not found' });
  res.json(store.update(p.id, { checkin: { askedAt: new Date().toISOString(), answer: null } }));
});

app.post('/api/patients/:id/checkin', (req, res) => {
  const p = store.get(req.params.id);
  if (!p) return res.status(404).json({ error: 'not found' });
  const better = req.body.answer === 'better';
  res.json(store.update(p.id, {
    checkin: { ...(p.checkin || {}), answer: better ? 'better' : 'not_better', answeredAt: new Date().toISOString() },
    alert: !better, status: better ? 'closed' : 'prescribed'
  }));
});

// Small parsing helpers used by the patient screen.
app.post('/api/parse', (req, res) => {
  const out = {};
  if (req.body.nameAge !== undefined) out.nameAge = rules.parseNameAge(req.body.nameAge);
  if (Array.isArray(req.body.durations)) out.durations = req.body.durations.map((t) => rules.parseDuration(t));
  res.json(out);
});

app.post('/api/reset', (req, res) => { store.reset(); res.json({ ok: true }); });

// Optional Sarvam speech endpoints.
app.post('/api/stt', wrap(async (req, res) => {
  if (speech.sttEngine() === 'browser') return res.status(501).json({ error: 'No speech API key set' });
  res.json(await speech.speechToText(req.body.audio, req.body.mime, req.body.language));
}));
app.post('/api/tts', wrap(async (req, res) => {
  if (speech.ttsEngine() !== 'sarvam') return res.status(501).json({ error: 'SARVAM_API_KEY not set' });
  res.json({ audio: await speech.textToSpeech(req.body.text, req.body.language) });
}));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  const p = llm.provider();
  console.log(`Nabz running on http://localhost:${PORT}`);
  console.log(`  AI engine: ${p ? `${p.name} (${p.model})` : 'built-in rules (no API key set)'}`);
  console.log(`  Speech-to-text: ${speech.sttEngine()}   Text-to-speech: ${speech.ttsEngine()}`);
  console.log(`  Patient app: http://localhost:${PORT}/patient   Doctor app: http://localhost:${PORT}/doctor`);
});
