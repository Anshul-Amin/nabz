/* Nabz front end: a patient phone (WhatsApp-style voice intake) and a doctor phone (queue + spoken prescription). */
(() => {
  const $ = (sel, el = document) => el.querySelector(sel);
  const h = (tag, attrs = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null) el.append(kid.nodeType ? kid : document.createTextNode(kid));
    return el;
  };
  const api = async (method, url, body) => {
    const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || r.statusText);
    return j;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const L = (lang) => I18N[lang] || I18N.en;

  let config = { llm: null, speech: 'browser' };
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

  // ---------------- Speech out ----------------
  let voices = [];
  const loadVoices = () => { voices = window.speechSynthesis ? speechSynthesis.getVoices() : []; };
  if (window.speechSynthesis) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
  let currentAudio = null;

  async function speak(text, lang) {
    if (!text) return;
    const code = L(lang).speech;
    if (currentAudio) { currentAudio.pause(); currentAudio = null; }
    if (window.speechSynthesis) speechSynthesis.cancel();
    if (config.speech === 'sarvam') {
      try {
        const { audio } = await api('POST', '/api/tts', { text, language: code });
        if (audio) {
          currentAudio = new Audio('data:audio/wav;base64,' + audio);
          await new Promise((res) => { currentAudio.onended = res; currentAudio.onerror = res; currentAudio.play().catch(res); });
          return;
        }
      } catch (e) { console.warn('Sarvam TTS failed, using browser voice', e); }
    }
    if (!window.speechSynthesis) return;
    const v = voices.find((x) => x.lang === code) || voices.find((x) => x.lang && x.lang.startsWith(code.split('-')[0]));
    if (!v && lang !== 'en' && lang !== 'hi') return; // no voice installed for this language: text stays on screen
    const u = new SpeechSynthesisUtterance(text);
    u.lang = code; if (v) u.voice = v; u.rate = 0.95;
    await new Promise((res) => { u.onend = res; u.onerror = res; speechSynthesis.speak(u); setTimeout(res, 20000); });
  }

  // ---------------- Speech in ----------------
  // Returns { transcript, confidence, alternatives, silent }.
  function makeListener(lang, { onInterim, onSilence } = {}) {
    const code = L(lang).speech;
    let stopFn = () => {};
    const promise = new Promise((resolve) => {
      if (config.speech === 'sarvam' && navigator.mediaDevices && window.MediaRecorder) {
        navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
          const rec = new MediaRecorder(stream);
          const chunks = [];
          rec.ondataavailable = (e) => chunks.push(e.data);
          rec.onstop = async () => {
            stream.getTracks().forEach((t) => t.stop());
            const blob = new Blob(chunks, { type: rec.mimeType });
            if (blob.size < 2000) return resolve({ transcript: '', confidence: 0, alternatives: [], silent: true });
            const b64 = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result.split(',')[1]); fr.readAsDataURL(blob); });
            onInterim && onInterim('…');
            try {
              const out = await api('POST', '/api/stt', { audio: b64, mime: rec.mimeType, language: code });
              resolve({ transcript: out.transcript, confidence: out.transcript ? 0.9 : 0, alternatives: [out.transcript] });
            } catch (e) { console.warn(e); resolve({ transcript: '', confidence: 0, alternatives: [], error: true }); }
          };
          rec.start();
          const t1 = setTimeout(() => onSilence && onSilence(1), 8000);
          const t2 = setTimeout(() => { onSilence && onSilence(2); }, 60000);
          stopFn = () => { clearTimeout(t1); clearTimeout(t2); if (rec.state !== 'inactive') rec.stop(); };
        }).catch(() => resolve({ transcript: '', confidence: 0, alternatives: [], error: true }));
        return;
      }
      if (!SR) return resolve({ transcript: '', confidence: 0, alternatives: [], unsupported: true });
      const rec = new SR();
      rec.lang = code; rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 3;
      let finals = []; let conf = []; let alts = []; let heard = false; let done = false;
      let silence1 = setTimeout(() => { if (!heard) onSilence && onSilence(1); }, 8000);
      let silence2 = setTimeout(() => { if (!heard) { onSilence && onSilence(2); stopFn(); } }, 20000);
      rec.onresult = (e) => {
        heard = true;
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) {
            finals.push(r[0].transcript.trim()); conf.push(r[0].confidence || 0.8);
            alts.push(Array.from(r).map((a) => a.transcript.trim()));
          } else interim += r[0].transcript;
        }
        onInterim && onInterim((finals.join(' ') + ' ' + interim).trim());
      };
      const finish = () => {
        if (done) return; done = true;
        clearTimeout(silence1); clearTimeout(silence2);
        const transcript = finals.join(' ').trim();
        const confidence = conf.length ? conf.reduce((a, b) => a + b, 0) / conf.length : 0;
        // Build whole-utterance alternatives by swapping in each alternative of the last segment.
        const last = alts[alts.length - 1] || [];
        const prefix = finals.slice(0, -1).join(' ');
        const alternatives = last.map((a) => (prefix + ' ' + a).trim());
        resolve({ transcript, confidence, alternatives, silent: !heard });
      };
      rec.onerror = (e) => { console.warn('speech error', e.error); if (e.error === 'not-allowed') alert('Please allow microphone access.'); };
      rec.onend = finish;
      stopFn = () => { try { rec.stop(); } catch { finish(); } };
      try { rec.start(); } catch { finish(); }
    });
    return { promise, stop: () => stopFn() };
  }

  // ================= PATIENT PHONE =================
  const chat = $('#chat');
  const composer = $('#composer');
  let S = null; // session state
  const newSession = () => ({ lang: null, speaker: 'self', name: null, age: null, transcript: '', answers: {}, pid: null, noiseFails: 0, warned: false, seen: {} });

  function scrollChat() { chat.scrollTop = chat.scrollHeight; }
  function bot(text, { lang, voice = false, cls = '', sub } = {}) {
    const lg = lang || (S && S.lang) || 'hi';
    const play = h('button', { class: 'play', title: 'Play', onclick: () => speak(text, lg) }, '▶');
    const el = h('div', { class: `msg bot ${voice ? 'voice' : ''} ${cls}` }, play, text, sub ? h('span', { class: 'sub' }, sub) : null);
    chat.append(el); scrollChat();
    return el;
  }
  function user(text, sub) { chat.append(h('div', { class: 'msg user' }, text, sub ? h('span', { class: 'sub' }, sub) : null)); scrollChat(); }
  function sys(text) { chat.append(h('div', { class: 'msg sys' }, text)); scrollChat(); }
  async function say(text, opts = {}) { bot(text, opts); await speak(text, opts.lang || S.lang); }
  function setComposer(...nodes) { composer.innerHTML = ''; composer.append(...nodes); }

  // Mic + "type instead" composer. Resolves with the user's words (or null if they gave up).
  function ask({ hint } = {}) {
    return new Promise((resolve) => {
      const T = L(S.lang);
      const live = h('div', { class: 'live' });
      const label = h('div', { class: 'mic-label' }, hint || T.tapToSpeak);
      let listener = null;
      const mic = h('button', { class: 'mic', title: T.tapToSpeak, 'aria-label': T.tapToSpeak }, '🎙');
      mic.onclick = async () => {
        if (listener) { listener.stop(); return; }
        if (window.speechSynthesis) speechSynthesis.cancel();
        mic.classList.add('on'); label.textContent = T.listening;
        listener = makeListener(S.lang, {
          onInterim: (t) => { live.textContent = t; },
          onSilence: async (n) => {
            if (n === 1) { bot(T.silence1); speak(T.silence1, S.lang); }
            else { bot(T.silence2, { cls: 'alert' }); }
          }
        });
        const out = await listener.promise;
        listener = null; mic.classList.remove('on'); label.textContent = T.tapToSpeak;
        if (out.unsupported) { showType(); return; }
        resolve(out);
      };
      const box = h('div', { class: 'typebox', style: 'display:none' },
        h('input', { placeholder: T.typeInstead, onkeydown: (e) => { if (e.key === 'Enter') sendTyped(); } }),
        h('button', { onclick: () => sendTyped() }, T.send));
      const sendTyped = () => { const v = $('input', box).value.trim(); if (v) resolve({ transcript: v, confidence: 1, alternatives: [v], typed: true }); };
      const showType = () => { box.style.display = 'flex'; $('input', box).focus(); };
      setComposer(mic, label, live, box, h('button', { class: 'linkish', onclick: showType }, T.typeInstead));
      if (!SR && config.speech !== 'sarvam') { label.textContent = 'Voice needs Google Chrome — type below for now'; showType(); }
    });
  }

  function choose(options) {
    return new Promise((resolve) => {
      setComposer(h('div', { class: 'grid' }, options.map((o) => h('button', { class: `big ${o.primary ? 'primary' : ''}`, onclick: () => resolve(o.value) }, o.label))));
    });
  }

  function iconPicker() {
    const T = L(S.lang);
    const icons = [['fever', '🤒'], ['pain', '🦴'], ['cough', '😷'], ['stomach', '🤢'], ['injury', '🩹']];
    return new Promise((resolve) => {
      setComposer(h('div', { class: 'icons' }, icons.map(([k, e]) =>
        h('button', { class: 'big', onclick: () => resolve(`${T.icons[k]} (${I18N.en.icons[k]})`) }, h('span', {}, e), T.icons[k]))));
    });
  }

  // Listen with noise / silence handling. After 2 failed tries, fall back to tap icons when allowed.
  async function listenRobust({ allowIcons = false } = {}) {
    const T = L(S.lang);
    for (;;) {
      const out = await ask();
      const text = (out.transcript || '').trim();
      const tooShort = text.replace(/\s/g, '').length < 2;
      if (!tooShort && (out.typed || out.confidence === 0 || out.confidence >= 0.35)) { S.noiseFails = 0; return out; }
      S.noiseFails++;
      await say(T.noise, { cls: 'alert' });
      if (allowIcons && S.noiseFails >= 2) {
        await say(T.tapIcons);
        const picked = await iconPicker();
        S.noiseFails = 0;
        return { transcript: picked, confidence: 1, alternatives: [picked], typed: true };
      }
    }
  }

  async function startIntake() {
    S = newSession();
    chat.innerHTML = '';
    viewAs.value = 'live';
    const greet = `${I18N.hi.greet}\n${I18N.hi.chooseLang} / Choose your language`;
    bot(greet, { lang: 'hi' });
    speak(I18N.hi.greet + ' ' + I18N.hi.chooseLang, 'hi');
    const lang = await choose(I18N.ORDER.map((k) => ({ label: I18N[k].label, value: k })));
    S.lang = lang; const T = L(lang);
    user(T.label);
    await say(T.who);
    S.speaker = await choose([{ label: '🙋 ' + T.self, value: 'self' }, { label: '👨‍👩‍👧 ' + T.family, value: 'family' }]);
    user(S.speaker === 'self' ? T.self : T.family);

    await say(S.speaker === 'self' ? T.askNameSelf : T.askNameFamily);
    const na = await listenRobust();
    user(na.transcript);
    const { nameAge } = await api('POST', '/api/parse', { nameAge: na.transcript });
    S.name = nameAge.name; S.age = nameAge.age;
    $('#waSub').textContent = `${S.name}${S.age ? ', ' + S.age : ''} · ${T.english || T.label}`;

    await askComplaint();
  }

  async function askComplaint() {
    const T = L(S.lang);
    S.answers = {};
    await say(T.complaint);
    const out = await listenRobust({ allowIcons: true });
    S.transcript = out.transcript;
    user(out.transcript);
    let p = await api('POST', '/api/intake', { id: S.pid, language: S.lang, speaker: S.speaker, name: S.name, age: S.age, transcript: S.transcript, answers: {} });
    S.pid = p.id;
    if (p.urgent && !S.warned) { S.warned = true; await say(T.redflag, { cls: 'alert' }); }

    // Up to three follow-up questions, only for what is missing.
    const missing = (p.extraction.missing || []).slice(0, 3);
    for (const key of missing) {
      await say(T[key]);
      const a = await listenRobust();
      let answer = a.transcript;
      if (key === 'duration' && a.alternatives && a.alternatives.length > 1) {
        // Misheard numbers: "teen din" vs "tees din" → ask once to confirm.
        const { durations } = await api('POST', '/api/parse', { durations: a.alternatives });
        const distinct = [...new Set(durations.filter(Boolean))];
        if (distinct.length > 1) {
          const [x, y] = a.alternatives.filter((alt, i) => durations[i] === distinct[0] || durations[i] === distinct[1]).slice(0, 2);
          await say(T.durConfirm.replace('{a}', x).replace('{b}', y));
          answer = await choose([{ label: x, value: x }, { label: y, value: y }]);
        }
      }
      S.answers[key] = answer;
      user(answer);
    }
    if (missing.length) {
      p = await api('POST', '/api/intake', { id: S.pid, language: S.lang, speaker: S.speaker, name: S.name, age: S.age, transcript: S.transcript, answers: S.answers });
      if (p.urgent && !S.warned) { S.warned = true; await say(T.redflag, { cls: 'alert' }); }
    }

    await say(`${p.readback}\n${T.confirmQ}`, { voice: true });
    const ok = await choose([{ label: '✅ ' + T.yes, value: true, primary: true }, { label: '🔁 ' + T.again, value: false }]);
    if (!ok) { user(T.again); return askComplaint(); }
    user(T.yes);
    p = await api('POST', `/api/patients/${S.pid}/confirm`);
    await say(T.token.replace('{n}', p.token));
    refreshDoctor();
    waitForDoctor(p.token);
  }

  function waitForDoctor(token) {
    setComposer(h('div', { class: 'waiting' }, `⏳ Token #${token} · waiting for the doctor`),
      h('button', { class: 'linkish', onclick: () => startIntake() }, '＋ New patient'));
  }

  // Show what the clinic has sent to this patient (prescription voice note, check-in).
  async function showUpdates(p) {
    const T = L(p.language);
    const key = (k) => `${p.id}:${k}`;
    if (p.instructions && !S.seen[key('rx' + p.instructions.sentAt)]) {
      S.seen[key('rx' + p.instructions.sentAt)] = true;
      const text = `${T.rxIntro}\n${p.instructions.text}`;
      bot(text, { lang: p.language, voice: true, sub: '🎧 voice note' });
      speak(text, p.language);
    }
    if (p.checkin && p.checkin.askedAt && !S.seen[key('ci' + p.checkin.askedAt)]) {
      S.seen[key('ci' + p.checkin.askedAt)] = true;
      bot(T.checkin, { lang: p.language, voice: true, sub: 'Day 3 check-in' });
      speak(T.checkin, p.language);
      if (!p.checkin.answer) {
        const ans = await choose([{ label: '😊 ' + T.better, value: 'better', primary: true }, { label: '😟 ' + T.notBetter, value: 'not_better' }]);
        user(ans === 'better' ? T.better : T.notBetter);
        await api('POST', `/api/patients/${p.id}/checkin`, { answer: ans });
        bot(ans === 'better' ? T.thanksBetter : T.alertSent, { lang: p.language, cls: ans === 'better' ? '' : 'alert' });
        refreshDoctor();
        setComposer(h('div', { class: 'waiting' }, '—'));
      }
    }
  }

  // Read-only history view for a stored patient (e.g. the demo patients).
  function renderHistory(p) {
    S = { ...newSession(), lang: p.language, pid: p.id, history: true };
    chat.innerHTML = '';
    const T = L(p.language);
    $('#waSub').textContent = `${p.name}${p.age != null ? ', ' + p.age : ''} · ${T.english}${p.speaker === 'family' ? ' · family member speaking' : ''}`;
    bot(T.complaint, { lang: p.language });
    user(p.transcript, '🎙 voice');
    if (p.answers?.duration) { bot(T.duration, { lang: p.language }); user(p.answers.duration, '🎙 voice'); }
    if (p.answers?.meds) { bot(T.meds, { lang: p.language }); user(p.answers.meds, '🎙 voice'); }
    if (p.answers?.allergy) { bot(T.allergy, { lang: p.language }); user(p.answers.allergy, '🎙 voice'); }
    if (p.urgent) bot(T.redflag, { lang: p.language, cls: 'alert' });
    bot(`${p.readback}\n${T.confirmQ}`, { lang: p.language, voice: true });
    user(T.yes);
    if (p.token) bot(T.token.replace('{n}', p.token), { lang: p.language });
    setComposer(h('div', { class: 'waiting' }, 'Viewing this patient’s phone'), h('button', { class: 'linkish', onclick: () => startIntake() }, '＋ New patient (live voice demo)'));
    showUpdates(p);
  }

  // ---------- "View as" selector ----------
  const viewAs = $('#viewAs');
  viewAs.onchange = async () => {
    if (viewAs.value === 'live') return startIntake();
    renderHistory(await api('GET', `/api/patients/${viewAs.value}`));
  };
  function fillViewAs(list) {
    const cur = viewAs.value;
    viewAs.innerHTML = '';
    viewAs.append(h('option', { value: 'live' }, '＋ New patient'));
    for (const p of list) viewAs.append(h('option', { value: p.id }, `#${p.token} ${p.name}`));
    viewAs.value = [...viewAs.options].some((o) => o.value === cur) ? cur : (S && S.pid && !S.history ? 'live' : cur || 'live');
  }

  // Poll the current patient's record for anything the doctor sent.
  setInterval(async () => {
    if (!S || !S.pid) return;
    try { const p = await api('GET', `/api/patients/${S.pid}`); if (p.status !== 'draft') showUpdates(p); } catch {}
  }, 2000);

  // ================= DOCTOR PHONE =================
  const doc = $('#doc');
  let openId = null;
  let lastQueueJson = '';

  async function refreshDoctor(force) {
    const list = await api('GET', '/api/patients');
    fillViewAs(list);
    const waiting = list.filter((p) => p.status === 'waiting').length;
    $('#queueCount').textContent = `${waiting} waiting`;
    if (openId) { if (force) renderDetail(await api('GET', `/api/patients/${openId}`)); else updateDetailLive(list.find((p) => p.id === openId)); return; }
    const json = JSON.stringify(list);
    if (!force && json === lastQueueJson) return;
    lastQueueJson = json;
    renderQueue(list);
  }

  const LANG_NAME = (k) => (I18N[k] ? I18N[k].english : k);
  const statusBadge = (p) => p.status === 'prescribed' ? h('span', { class: 'badge ok' }, 'Prescribed') : p.status === 'closed' ? h('span', { class: 'badge' }, 'Closed · better') : h('span', { class: 'badge' }, 'Waiting');

  function renderQueue(list) {
    doc.innerHTML = '';
    $('#docSub').textContent = "Today's patients";
    const alerts = list.filter((p) => p.alert);
    for (const a of alerts) doc.append(h('div', { class: 'banner amber', onclick: () => openPatient(a.id) }, `🔔 Day-3 check-in: ${a.name} is NOT feeling better. Tap to review.`));
    if (!list.length) doc.append(h('div', { class: 'empty' }, 'No patients yet.'));
    for (const p of list) {
      const ex = p.extraction || {};
      doc.append(h('div', { class: `card ${p.urgent ? 'urgent' : ''}`, onclick: () => openPatient(p.id) },
        h('div', { class: 'row1' },
          h('span', { class: 'tok' }, `#${p.token} ${p.name}${p.age != null ? ', ' + p.age : ''}`),
          p.urgent ? h('span', { class: 'badge red' }, '⚠ URGENT') : statusBadge(p)),
        h('div', { class: 'cc' }, `${ex.chief_complaint || '—'}${ex.duration ? ' · ' + ex.duration : ''}`),
        h('div', { class: 'row1', style: 'margin-top:6px' },
          h('span', { class: 'badge' }, `🗣 ${LANG_NAME(p.language)}${p.speaker === 'family' ? ' · by family' : ''}`),
          p.urgent ? h('span', { class: 'badge red' }, (ex.red_flags || []).join(', ')) : null,
          p.alert ? h('span', { class: 'badge warn' }, 'Not better') : null)));
    }
  }

  async function openPatient(id) { openId = id; renderDetail(await api('GET', `/api/patients/${id}`)); }

  function fieldRow(label, value, unclear) {
    return h('tr', { class: unclear ? 'unclear' : '' }, h('td', {}, label), h('td', {}, (Array.isArray(value) ? value.join(', ') : value) || '—', unclear ? h('div', { class: 'unrec-note' }, 'unclear, please confirm') : null));
  }

  function renderDetail(p) {
    const ex = p.extraction || {};
    const un = new Set(ex.unclear || []);
    doc.innerHTML = '';
    $('#docSub').textContent = `Token #${p.token} · ${LANG_NAME(p.language)}`;
    doc.append(h('button', { class: 'back', onclick: () => { openId = null; lastQueueJson = ''; refreshDoctor(true); } }, '← Queue'));
    if (p.alert) doc.append(h('div', { class: 'banner amber' }, '🔔 Day-3 check-in: patient says they are NOT feeling better. Call them back.'));
    if (p.urgent) doc.append(h('div', { class: 'banner' }, `⚠ WARNING SIGNS: ${(ex.red_flags || []).join(', ')}. See this patient first.`));

    doc.append(h('div', { class: 'sec' },
      h('h4', {}, `${p.name}${p.age != null ? ', ' + p.age : ''}${p.speaker === 'family' ? ' · family member spoke for patient' : ''}`),
      h('div', { class: 'summary' }, ex.summary_en || ''),
      h('div', { class: 'ai-note' }, `AI-generated (${ex.engine || 'rules'}) — doctor to review`)));

    doc.append(h('div', { class: 'sec' }, h('h4', {}, 'Structured intake'),
      h('table', { class: 'fields' },
        fieldRow('Chief complaint', ex.chief_complaint, un.has('chief complaint') || un.has('chief_complaint')),
        fieldRow('Duration', ex.duration, un.has('duration') || !ex.duration),
        fieldRow('Symptoms', ex.symptoms),
        fieldRow('Current medicines', ex.current_medicines, un.has('meds') || un.has('current_medicines')),
        fieldRow('Allergies', ex.allergies, un.has('allergy') || un.has('allergies')),
        fieldRow('Conditions', ex.conditions))));

    const ans = p.answers || {};
    const own = [p.transcript, ans.duration, ans.meds, ans.allergy].filter(Boolean).join('\n');
    doc.append(h('div', { class: 'sec' }, h('h4', {}, `Patient's own words (${LANG_NAME(p.language)})`),
      h('div', { class: 'native' }, own),
      h('div', { class: 'btns' }, h('button', { class: 'btn light', onclick: () => speak(own, p.language) }, '▶ Play patient’s words'))));

    // Prescription
    const rx = p.prescription || { rows: [], advice: [] };
    const dict = h('textarea', { class: 'dict', placeholder: 'e.g. "Dolo 650 twice daily after food for three days, come back if fever continues"' }, rx.dictation || '');
    const micBtn = h('button', { class: 'btn mic-doc' }, '🎙 Speak prescription');
    let listener = null;
    micBtn.onclick = async () => {
      if (listener) { listener.stop(); return; }
      micBtn.classList.add('on'); micBtn.textContent = '⏹ Stop';
      const base = dict.value ? dict.value + ' ' : '';
      listener = makeListener('en', { onInterim: (t) => { dict.value = base + t; } });
      const out = await listener.promise;
      listener = null; micBtn.classList.remove('on'); micBtn.textContent = '🎙 Speak prescription';
      if (out.unsupported) { alert('Voice dictation needs Google Chrome. You can type the prescription instead.'); return; }
      if (out.transcript) { dict.value = base + out.transcript; await makeTable(); }
    };
    const makeTable = async () => {
      if (!dict.value.trim()) return;
      const up = await api('POST', `/api/patients/${p.id}/prescription`, { dictation: dict.value });
      renderDetail(up);
    };
    const rxSec = h('div', { class: 'sec' }, h('h4', {}, 'Prescription'), h('div', { class: 'btns' }, micBtn, h('button', { class: 'btn light', onclick: makeTable }, 'Make table')), dict);
    if (rx.rows && rx.rows.length) {
      const cols = [['medicine', 'Medicine'], ['strength', 'Dose'], ['frequency', 'How often'], ['timing', 'When'], ['duration', 'Days']];
      const tbl = h('table', { class: 'rx' }, h('tr', {}, cols.map(([, t]) => h('th', {}, t))));
      rx.rows.forEach((r, i) => {
        tbl.append(h('tr', { class: r.recognized === false ? 'unrec' : '' }, cols.map(([k]) => h('td', {
          contenteditable: 'true', 'data-i': i, 'data-k': k,
          onblur: async (e) => {
            const v = e.target.textContent.trim();
            if (v === String(rx.rows[i][k] || '')) return;
            rx.rows[i][k] = v;
            if (k === 'medicine') rx.rows[i].recognized = true; // doctor confirmed the name
            if (k === 'frequency') rx.rows[i].freq = null; if (k === 'timing') rx.rows[i].timingKey = null; if (k === 'duration') { const m = v.match(/(\d+)\s*(w)?/i); rx.rows[i].durN = m ? +m[1] : null; rx.rows[i].durUnit = m && m[2] ? 'weeks' : 'days'; }
            await api('PUT', `/api/patients/${p.id}/prescription`, { rows: rx.rows, advice: rx.advice });
          }
        }, String(r[k] || '')))));
      });
      rxSec.append(tbl);
      if (rx.rows.some((r) => r.recognized === false)) rxSec.append(h('div', { class: 'unrec-note' }, '⚠ Yellow rows: medicine name not recognised. Please check or correct before sending.'));
      if (rx.advice && rx.advice.length) rxSec.append(h('div', { style: 'margin-top:6px;font-size:14px' }, h('strong', {}, 'Advice: '), rx.advice.join('. ')));
      rxSec.append(h('div', { class: 'btns' },
        h('button', { class: 'btn green', onclick: async () => { const up = await api('POST', `/api/patients/${p.id}/send`); renderDetail(up); } }, `Send to patient (${LANG_NAME(p.language)}) ▶`)));
    }
    doc.append(rxSec);

    if (p.instructions) {
      doc.append(h('div', { class: 'sec' }, h('h4', {}, `Sent to patient in ${LANG_NAME(p.language)}`),
        h('div', { class: 'native' }, p.instructions.text),
        h('div', { class: 'btns' },
          h('button', { class: 'btn light', onclick: () => speak(p.instructions.text, p.language) }, '▶ Play voice note'),
          h('button', { class: 'btn blue', onclick: async () => { const up = await api('POST', `/api/patients/${p.id}/checkin/ask`); renderDetail(up); } }, '⏩ Simulate day-3 check-in')),
        h('div', { class: 'live', id: 'ciStatus' }, checkinText(p))));
    }
  }
  const checkinText = (p) => !p.checkin ? '' : !p.checkin.answer ? '⏳ Waiting for patient’s answer…' : p.checkin.answer === 'better' ? '😊 Patient feels better — case closed.' : '😟 Patient is NOT better — call them back.';
  function updateDetailLive(p) {
    if (!p) return;
    const el = document.getElementById('ciStatus');
    if (el) el.textContent = checkinText(p);
  }

  setInterval(() => refreshDoctor().catch(() => {}), 2500);

  // ================= BOOT =================
  $('#btnReset').onclick = async () => { await api('POST', '/api/reset'); openId = null; lastQueueJson = ''; await refreshDoctor(true); startIntake(); };
  (async () => {
    config = await api('GET', '/api/config');
    $('#chipEngine').textContent = config.llm ? `AI: ${config.llm}` : 'AI: built-in rules (demo mode)';
    $('#chipSpeech').textContent = config.speech === 'sarvam' ? 'Voice: Sarvam AI' : (SR ? 'Voice: browser (Chrome)' : 'Voice: unavailable — use Chrome');
    await refreshDoctor(true);
    startIntake();
  })();
})();
