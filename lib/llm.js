// Optional LLM layer. Works with Anthropic, OpenAI or Google Gemini — whichever key is set.
// If no key is set, or a call fails, the caller falls back to the rule-based engine.
const I18N = require('./i18n');

const env = (k) => (process.env[k] || '').trim();

function provider() {
  if (env('ANTHROPIC_API_KEY')) return { name: 'anthropic', model: env('LLM_MODEL') || 'claude-haiku-5-5' };
  if (env('OPENAI_API_KEY')) return { name: 'openai', model: env('LLM_MODEL') || 'gpt-4o-mini' };
  if (env('GEMINI_API_KEY')) return { name: 'gemini', model: env('LLM_MODEL') || 'gemini-2.5-flash' };
  return null;
}

async function complete(system, user) {
  const p = provider();
  if (!p) throw new Error('no LLM key set');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25000);
  try {
    if (p.name === 'anthropic') {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', signal: ctrl.signal,
        headers: { 'content-type': 'application/json', 'x-api-key': env('ANTHROPIC_API_KEY'), 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: p.model, max_tokens: 1500, system, messages: [{ role: 'user', content: user }] })
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error?.message || r.statusText);
      return j.content.map((c) => c.text || '').join('');
    }
    if (p.name === 'openai') {
      const r = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST', signal: ctrl.signal,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${env('OPENAI_API_KEY')}` },
        body: JSON.stringify({ model: p.model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], response_format: { type: 'json_object' } })
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error?.message || r.statusText);
      return j.choices[0].message.content;
    }
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${p.model}:generateContent?key=${env('GEMINI_API_KEY')}`, {
      method: 'POST', signal: ctrl.signal, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig: { responseMimeType: 'application/json' } })
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error?.message || r.statusText);
    return j.candidates[0].content.parts.map((x) => x.text || '').join('');
  } finally {
    clearTimeout(timer);
  }
}

function parseJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  return JSON.parse(text.slice(start, end + 1));
}

const SAFETY = 'You are a clinical intake assistant for a small Indian clinic. You NEVER diagnose, never suggest medicines, never give medical advice. You only organise what the patient said. Reply with JSON only.';

async function extractIntake({ transcript, answers, age, speaker, language, name }) {
  const lang = I18N[language]?.english || 'English';
  const user = `Patient spoke in ${lang} (may be mixed with English or other Indian languages; may contain speech-recognition errors).
Speaker: ${speaker === 'family' ? 'a family member speaking for the patient' : 'the patient'}. Patient: ${name || 'unknown'}, age ${age ?? 'unknown'}.
Complaint transcript: """${transcript}"""
Answers to follow-up questions: duration="""${answers.duration ?? ''}""", current medicines="""${answers.meds ?? ''}""", allergies="""${answers.allergy ?? ''}"""

Return JSON with keys:
chief_complaint (short English), duration (English or null), symptoms (English array), current_medicines (English array; [] if not mentioned; ["None reported"] if patient said none),
allergies (English array, same rules), conditions (English array of known conditions like diabetes/hypertension),
red_flags (English array; include ONLY if present: chest pain, breathlessness, fainting, heavy bleeding, one-sided weakness, high fever in a child under five, pain in pregnancy),
summary_en (max 5 short lines for the doctor, English), unclear (array of field names you are not confident about, e.g. "duration"),
missing (array from ["duration","meds","allergy"] for details the patient has NOT given yet, in that order),
readback_native (2 short sentences in ${lang}, simple words, summarising what the patient said, to be read aloud to them).`;
  const out = parseJson(await complete(SAFETY, user));
  out.engine = provider().name;
  return out;
}

async function parsePrescription(dictation) {
  const user = `A doctor dictated this prescription (Indian English/Hinglish, may include Indian brand names, may contain speech-recognition errors):
"""${dictation}"""
Return JSON: { "rows": [ { "medicine": string, "strength": string, "freq": one of "freq1","freq2","freq3","night","sos" or null, "frequency": human readable English,
"timingKey": one of "afterFood","beforeFood","beforeBreakfast" or null, "timing": English, "durN": number or null, "durUnit": "days"|"weeks"|null, "duration": English,
"recognized": true if this is a real medicine name you are confident about, else false } ], "advice": [English strings] }.
Copy only what the doctor said. Do not add medicines or doses.`;
  const out = parseJson(await complete('You convert doctor dictation into a structured prescription table. Never add anything the doctor did not say. JSON only.', user));
  out.engine = provider().name;
  return out;
}

async function instructions(rows, advice, language) {
  const lang = I18N[language]?.english || 'English';
  const user = `Write simple patient instructions in ${lang} (native script, very simple words a low-literacy elderly person understands; keep medicine names in English letters).
One line per medicine: what, how many, when, before/after food, how many days. Then one line for the doctor's advice if any. Do not add anything not in the data.
Data: ${JSON.stringify({ rows, advice })}
Return JSON: { "text": "..." }`;
  const out = parseJson(await complete('You explain prescriptions to Indian patients in their own language. Never change doses. JSON only.', user));
  return out.text;
}

// Only the doctor's free-text advice is translated by AI. Doses and timings never pass through AI.
async function translateAdvice(advice, language) {
  if (!advice || !advice.length || language === 'en') return advice;
  const lang = I18N[language]?.english || 'English';
  const user = `Translate each line of a doctor's advice into simple ${lang} (native script). Keep the meaning exactly; do not add or remove anything; keep any numbers and medicine names unchanged.
Lines: ${JSON.stringify(advice)}
Return JSON: { "lines": ["...", "..."] } with the same number of lines.`;
  const out = parseJson(await complete('You translate medical advice word-for-word in meaning. Never add advice. JSON only.', user));
  return Array.isArray(out.lines) && out.lines.length === advice.length ? out.lines : advice;
}

module.exports = { provider, extractIntake, parsePrescription, instructions, translateAdvice };
