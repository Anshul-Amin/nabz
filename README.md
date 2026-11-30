# Nabz (नब्ज़) — the patient speaks first, so the doctor is ready

**Voice-first patient intake and prescription assistant for small clinics in India.**
Built for *India Runs on Voice* (Scaler × Wispr Flow), Healthcare track. Built by voice with Wispr Flow.

**Live demo:** https://nabz-7r7m.onrender.com (open in Google Chrome and allow the microphone; the free server may take about a minute to wake up)

In India a primary-care consultation lasts about two minutes. Patients think and speak in Tamil, Bhojpuri, Bengali or a mix; doctors write in English; patients leave with a prescription they cannot read. Nabz fixes both ends with voice:

1. **Before the consultation** the patient (or a family member) speaks their problem in their own language on a WhatsApp-style chat. Nabz asks at most three follow-up questions, only for what is missing, reads a summary back for a yes/no, and gives a token.
2. **The doctor's phone** shows a queue with an English summary per patient. Warning signs (chest pain, breathlessness, high fever in a child under five, and more) jump to the top in red.
3. **After the consultation** the doctor *speaks* the prescription. Nabz turns it into a table (unknown medicine names are highlighted yellow) and sends it back to the patient as a voice note **in the patient's language**.
4. **Day 3** a voice check-in asks "Are you feeling better?" A "no" alerts the doctor.

Nabz never diagnoses or suggests medicines. Every summary is labelled *AI-generated, doctor to review*.

---

## Run it

```bash
docker compose up --build   (or double-click `start-nabz.bat` on Windows)
```

On Windows you can also just double-click **`start-nabz.bat`**.

Open **http://localhost:3000 in Google Chrome** and allow the microphone.

**No API keys are needed.** Without a `.env` file Nabz runs in demo mode:
- speech recognition and speech output use Chrome's built-in engine (Hindi, Tamil, Bengali, Telugu, Marathi, Kannada, English);
- intake summaries, red flags, durations and prescription parsing use the built-in multilingual rule engine (`lib/rules.js`);
- three demo patients are preloaded (Tamil knee pain, Hindi chest pain flagged red, Bengali mother speaking for a feverish child).

### Optional keys (better quality)

Copy `.env.example` to `.env` and set any of:

| Variable | What it improves |
|---|---|
| `ANTHROPIC_API_KEY` *or* `OPENAI_API_KEY` *or* `GEMINI_API_KEY` | LLM summaries of free speech in any language, prescription parsing, natural patient instructions |
| `SARVAM_API_KEY` | Indian-language speech-to-text and natural text-to-speech for all languages, server side |

If a key is missing or a call fails, Nabz falls back to the rule engine automatically, so the demo never breaks.

### Without Docker

```bash
npm install
npm start
```

## Demo script (2 minutes)

1. Patient phone: pick **हिंदी** → **मेरे लिए** → say *"मेरा नाम सुरेश है, उम्र चालीस"* → say *"मुझे तीन दिन से बुखार और सिर दर्द है"* → answer the follow-ups → **हाँ, सही है**. A token appears.
2. Doctor phone: Ramesh (chest pain) and Arjun (child fever) sit on top in red. Open Suresh: English summary, structured fields, patient's own words.
3. Tap **Speak prescription** and say *"Dolo 650 twice daily after food for three days, come back if fever continues."* → **Send to patient**. The patient phone receives a Hindi voice note.
4. **Simulate day-3 check-in** → patient taps **नहीं** → the doctor sees an alert.
5. Use the dropdown on the patient phone to view Kamala's Tamil conversation.

## How it handles things going wrong

| Situation | What Nabz does |
|---|---|
| Noise / nothing recognised | "आवाज़ साफ़ नहीं आई…" and asks again; after two failures shows tap-to-select symptom icons |
| Silence | Re-prompts after 8 s; after 20 s shows "please ask the receptionist" |
| Mixed languages (Hinglish etc.) | Accepted in one recording; replies always in the chosen language |
| Misheard numbers ("teen" vs "tees" din) | Compares recognition alternatives and asks one confirming question |
| Strong accents / dialects | Never rejects input; the read-back step lets the patient correct it |
| Warning signs | Immediate spoken warning to the patient, red at the top of the doctor's queue |
| Unknown medicine in dictation | Row highlighted yellow; doctor edits the cell before sending |
| No microphone / non-Chrome browser | "Type instead" box on every step |

## Architecture

```
public/            Browser app: patient phone + doctor phone (vanilla JS, no build step)
  app.js           Voice flow, Web Speech API / MediaRecorder, polling UI
lib/i18n.js        Prompts and prescription templates in 7 languages (shared by browser and server)
lib/rules.js       Multilingual rule engine: symptoms, red flags, durations, name/age, prescription parser
lib/llm.js         Optional LLM layer (Anthropic / OpenAI / Gemini) with JSON outputs and safety prompt
lib/speech.js      Optional Sarvam AI speech-to-text / text-to-speech
lib/store.js       JSON-file store (Docker volume)
server.js          Express API
test/rules.test.js Rule-engine tests (npm test)
```

Red flags from the rule engine are **always** merged into LLM output as a safety net, and medicine names are always checked against a known list.

## Privacy

Prototype only, using demo data. A production version would take explicit consent at the first message (DPDP Act 2023), store data in India, and link records to ABHA only with patient consent.

## Licence

MIT
