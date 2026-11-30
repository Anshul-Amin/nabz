// Speech layer. Speech-to-text priority: Wispr Flow API → Sarvam AI → the browser's own engine.
// Text-to-speech: Sarvam AI if a key is set, otherwise the browser's own voices.
const env = (k) => (process.env[k] || '').trim();

const sttEngine = () => (env('WISPR_API_KEY') ? 'wispr' : env('SARVAM_API_KEY') ? 'sarvam' : 'browser');
const ttsEngine = () => (env('SARVAM_API_KEY') ? 'sarvam' : 'browser');

// Medical words that help the recogniser (Wispr "dictionary_context").
const DICTIONARY = ['Dolo', 'Crocin', 'Paracetamol', 'Pantoprazole', 'Pan-D', 'Azithromycin', 'Amoxicillin', 'Cetirizine', 'Metformin',
  'Amlodipine', 'Telma', 'Ecosprin', 'Thyronorm', 'ORS', 'BP', 'sugar', 'bukhar', 'khansi', 'sar dard', 'pet dard', 'ulti', 'chakkar'];

async function wisprTranscribe(wavBase64, languageCode) {
  const lang = (languageCode || '').split('-')[0];
  const r = await fetch(env('WISPR_API_URL') || 'https://platform-api.wisprflow.ai/api/v1/dash/api', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env('WISPR_API_KEY')}` },
    body: JSON.stringify({
      audio: wavBase64,
      language: lang ? [lang, 'en'] : [],
      context: { app: { type: 'other' }, dictionary_context: DICTIONARY }
    })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Wispr ${r.status}: ${j.detail || r.statusText}`);
  return { transcript: j.text || '', language: j.detected_language || lang, engine: 'wispr' };
}

async function sarvamTranscribe(audioBase64, mime, languageCode) {
  const buf = Buffer.from(audioBase64, 'base64');
  const form = new FormData();
  form.append('file', new Blob([buf], { type: mime || 'audio/wav' }), mime && mime.includes('webm') ? 'audio.webm' : 'audio.wav');
  form.append('model', env('SARVAM_STT_MODEL') || 'saarika:v2.5');
  form.append('language_code', languageCode || 'unknown');
  const r = await fetch('https://api.sarvam.ai/speech-to-text', { method: 'POST', headers: { 'api-subscription-key': env('SARVAM_API_KEY') }, body: form });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error?.message || j.message || r.statusText);
  return { transcript: j.transcript || '', language: j.language_code || languageCode, engine: 'sarvam' };
}

async function speechToText(audioBase64, mime, languageCode) {
  if (env('WISPR_API_KEY')) {
    try { return await wisprTranscribe(audioBase64, languageCode); } catch (e) {
      if (!env('SARVAM_API_KEY')) throw e;
      console.warn('[stt] Wispr failed, trying Sarvam:', e.message);
    }
  }
  return sarvamTranscribe(audioBase64, mime, languageCode);
}

async function textToSpeech(text, languageCode) {
  const r = await fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST',
    headers: { 'api-subscription-key': env('SARVAM_API_KEY'), 'content-type': 'application/json' },
    body: JSON.stringify({ text: text.slice(0, 1500), target_language_code: languageCode, model: env('SARVAM_TTS_MODEL') || 'bulbul:v2', speaker: env('SARVAM_SPEAKER') || 'anushka' })
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error?.message || j.message || r.statusText);
  return j.audios && j.audios[0];
}

module.exports = { sttEngine, ttsEngine, speechToText, textToSpeech };
