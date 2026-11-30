// Optional Sarvam AI speech layer (Indian-language speech-to-text and text-to-speech).
// Without SARVAM_API_KEY the browser's built-in speech recognition and synthesis are used instead.
const env = (k) => (process.env[k] || '').trim();
const enabled = () => !!env('SARVAM_API_KEY');

async function speechToText(audioBase64, mime, languageCode) {
  const buf = Buffer.from(audioBase64, 'base64');
  const form = new FormData();
  form.append('file', new Blob([buf], { type: mime || 'audio/webm' }), 'audio.webm');
  form.append('model', env('SARVAM_STT_MODEL') || 'saarika:v2.5');
  form.append('language_code', languageCode || 'unknown');
  const r = await fetch('https://api.sarvam.ai/speech-to-text', {
    method: 'POST', headers: { 'api-subscription-key': env('SARVAM_API_KEY') }, body: form
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error?.message || j.message || r.statusText);
  return { transcript: j.transcript || '', language: j.language_code || languageCode };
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

module.exports = { enabled, speechToText, textToSpeech };
