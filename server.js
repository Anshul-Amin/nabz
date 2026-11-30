const express = require('express');
const path = require('path');
const store = require('./lib/store');
const rules = require('./lib/rules');
const llm = require('./lib/llm');
const speech = require('./lib/speech');
const I18N = require('./lib/i18n');

const app = express();
app.use(express.json({ limit: '15mb' }));
app.use(express.static(path.join(__dirname, 'public')));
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

const sortQueue = (list) => list
  .filter((p) => p.status !== 'draft')
  .sort((a, b) => (b.urgent - a.urgent) || (a.token - b.token));

app.get('/api/config', (req, res) => {
  const p = llm.provider();
  res.json({
    llm: p ? `${p.name} (${p.model})` : null,
    speech: speech.enabled() ? 'sarvam' : 'browser',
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
  const rx = await withFallback(() => llm.parsePrescription(dictation), () => rules.parsePrescription(dictation), 'rx');
  // Medicine names not in our list are flagged yellow for the doctor to check, whatever the engine said.
  rx.rows = (rx.rows || []).map((r) => ({ ...r, recognized: r.recognized !== false && !!rules.findKnownMed(String(r.medicine || '').toLowerCase()) }));
  res.json(store.update(p.id, { prescription: { ...rx, dictation }, status: p.status === 'draft' ? 'waiting' : p.status }));
}));

// Doctor edited the table by hand.
app.put('/api/patients/:id/prescription', (req, res) => {
  const p = store.get(req.params.id);
  if (!p) return res.status(404).json({ error: 'not found' });
  res.json(store.update(p.id, { prescription: { ...(p.prescription || {}), rows: req.body.rows, advice: req.body.advice } }));
});

// Send to patient: instructions in the patient's language.
app.post('/api/patients/:id/send', wrap(async (req, res) => {
  const p = store.get(req.params.id);
  if (!p || !p.prescription) return res.status(400).json({ error: 'no prescription yet' });
  const { rows, advice } = p.prescription;
  const text = await withFallback(() => llm.instructions(rows, advice, p.language), () => rules.instructions(rows, advice, p.language), 'instructions');
  res.json(store.update(p.id, { instructions: { text, sentAt: new Date().toISOString() }, status: 'prescribed' }));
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
  if (!speech.enabled()) return res.status(501).json({ error: 'SARVAM_API_KEY not set' });
  res.json(await speech.speechToText(req.body.audio, req.body.mime, req.body.language));
}));
app.post('/api/tts', wrap(async (req, res) => {
  if (!speech.enabled()) return res.status(501).json({ error: 'SARVAM_API_KEY not set' });
  res.json({ audio: await speech.textToSpeech(req.body.text, req.body.language) });
}));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  const p = llm.provider();
  console.log(`Nabz running on http://localhost:${PORT}`);
  console.log(`  AI engine: ${p ? `${p.name} (${p.model})` : 'built-in rules (no API key set)'}`);
  console.log(`  Speech:    ${speech.enabled() ? 'Sarvam AI' : 'browser built-in (use Chrome)'}`);
});
