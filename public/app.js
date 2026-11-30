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
  const svg = (d, cls = '') => { const w = document.createElement('span'); w.innerHTML = `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true">${d}</svg>`; return w.firstChild; };
  const ICON_PLAY = '<path d="M6 4l14 8-14 8z"/>';
  const ICON_MIC = '<path d="M12 15a4 4 0 0 0 4-4V6a4 4 0 0 0-8 0v5a4 4 0 0 0 4 4zm7-4a1 1 0 1 0-2 0 5 5 0 0 1-10 0 1 1 0 1 0-2 0 7 7 0 0 0 6 6.92V21h-2a1 1 0 1 0 0 2h6a1 1 0 1 0 0-2h-2v-3.08A7 7 0 0 0 19 11z"/>';
  const ICON_STOP = '<rect x="6" y="6" width="12" height="12" rx="2"/>';
  const GLYPH = { hi: 'अ', ta: 'த', bn: 'অ', te: 'తె', mr: 'म', kn: 'ಕ', en: 'En' };

  // ---------- The pulse between the two phones ----------
  function firePulse(dir, note) {
    const beat = document.getElementById('ecgBeat');
    const n = document.getElementById('bridgeNote');
    if (n && note) { n.textContent = note; n.classList.add('lit'); setTimeout(() => n.classList.remove('lit'), 2500); }
    if (!beat) return;
    beat.classList.remove('go-right', 'go-left');
    void beat.getBoundingClientRect();
    beat.classList.add(dir === 'left' ? 'go-left' : 'go-right');
  }

  // ---------- Progress rail on the patient phone ----------
  const STEPS = ['Language', 'Who is speaking', 'Name and age', 'The problem', 'A few questions', 'Check it', 'Token'];
  function setStep(i) {
    const rail = document.getElementById('rail');
    if (!rail) return;
    if (!rail.children.length) STEPS.forEach((t) => rail.append(h('li', {}, h('span', {}, t))));
    [...rail.children].forEach((li, k) => { li.className = k < i ? 'done' : k === i ? 'now' : ''; });
  }

  // ---------- Live waveform while the patient talks ----------
  let waveStop = null;
  async function startWave(canvas) {
    stopWave();
    const ctx2d = canvas.getContext('2d');
    let raf = 0; let stream = null; let ac = null; let analyser = null; let data = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      ac = new (window.AudioContext || window.webkitAudioContext)();
      const src = ac.createMediaStreamSource(stream);
      analyser = ac.createAnalyser(); analyser.fftSize = 512; src.connect(analyser);
      data = new Uint8Array(analyser.fftSize);
    } catch { /* no analyser: draw a calm line */ }
    const draw = () => {
      const w = canvas.width = canvas.clientWidth * devicePixelRatio; const hgt = canvas.height = canvas.clientHeight * devicePixelRatio;
      ctx2d.clearRect(0, 0, w, hgt); ctx2d.lineWidth = 2.5 * devicePixelRatio; ctx2d.strokeStyle = '#ef3e5c'; ctx2d.lineJoin = 'round';
      ctx2d.beginPath();
      if (analyser) {
        analyser.getByteTimeDomainData(data);
        for (let i = 0; i < data.length; i++) { const x = (i / (data.length - 1)) * w; const y = hgt / 2 + ((data[i] - 128) / 128) * hgt * 1.6; i ? ctx2d.lineTo(x, y) : ctx2d.moveTo(x, y); }
      } else {
        const t = performance.now() / 400;
        for (let x = 0; x <= w; x += 4) { const y = hgt / 2 + Math.sin(x / 18 + t) * hgt * 0.15; x ? ctx2d.lineTo(x, y) : ctx2d.moveTo(x, y); }
      }
      ctx2d.stroke(); raf = requestAnimationFrame(draw);
    };
    draw();
    waveStop = () => { cancelAnimationFrame(raf); if (stream) stream.getTracks().forEach((t) => t.stop()); if (ac) ac.close().catch(() => {}); ctx2d.clearRect(0, 0, canvas.width, canvas.height); };
  }
  function stopWave() { if (waveStop) { waveStop(); waveStop = null; } }

  const MODE = document.body.dataset.mode || 'demo'; // demo | patient | doctor
  let config = { llm: null, stt: 'browser', tts: 'browser' };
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
    if (config.tts === 'sarvam') {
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

  // Convert any recorded audio to 16 kHz mono PCM16 WAV (what the Wispr Flow API expects).
  async function toWav16k(blob) {
    const buf = await blob.arrayBuffer();
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const decoded = await ac.decodeAudioData(buf);
    ac.close().catch(() => {});
    const rate = 16000;
    const off = new OfflineAudioContext(1, Math.ceil(decoded.duration * rate), rate);
    const src = off.createBufferSource(); src.buffer = decoded; src.connect(off.destination); src.start();
    const pcm = (await off.startRendering()).getChannelData(0);
    const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
    const str = (o, t) => [...t].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
    str(0, 'RIFF'); out.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true); out.setUint32(24, rate, true);
    out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); str(36, 'data'); out.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) { const v = Math.max(-1, Math.min(1, pcm[i])); out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
    let bin = ''; const bytes = new Uint8Array(out.buffer);
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return { b64: btoa(bin), seconds: decoded.duration };
  }

  // ---------------- Speech in ----------------
  // Returns { transcript, confidence, alternatives, silent }.
  function makeListener(lang, { onInterim, onSilence } = {}) {
    const code = L(lang).speech;
    let stopFn = () => {};
    const promise = new Promise((resolve) => {
      if (config.stt !== 'browser' && navigator.mediaDevices && window.MediaRecorder) {
        navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
          const rec = new MediaRecorder(stream);
          const chunks = [];
          rec.ondataavailable = (e) => chunks.push(e.data);
          rec.onstop = async () => {
            stream.getTracks().forEach((t) => t.stop());
            const blob = new Blob(chunks, { type: rec.mimeType });
            if (blob.size < 2000) return resolve({ transcript: '', confidence: 0, alternatives: [], silent: true });
            onInterim && onInterim(config.stt === 'wispr' ? 'Wispr Flow is listening…' : '…');
            try {
              const wav = await toWav16k(blob);
              const out = await api('POST', '/api/stt', { audio: wav.b64, mime: 'audio/wav', language: code });
              resolve({ transcript: out.transcript, confidence: out.transcript ? 0.9 : 0, alternatives: [out.transcript] });
            } catch (e) {
              // Speech API refused (e.g. key not approved yet): switch to the browser's own engine for this session.
              console.warn('Speech API failed, switching to browser speech:', e.message);
              if (SR) { config.stt = 'browser'; const cs = $('#chipSpeech'); if (cs) cs.textContent = 'Voice: Chrome speech'; }
              resolve({ transcript: '', confidence: 0, alternatives: [], error: true });
            }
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
  const chat = $('#chat') || document.createElement('div');
  const composer = $('#composer') || document.createElement('div');
  let S = null; // session state
  const newSession = () => ({ lang: null, speaker: 'self', name: null, age: null, transcript: '', answers: {}, pid: null, noiseFails: 0, warned: false, seen: {} });

  function scrollChat() { chat.scrollTop = chat.scrollHeight; }
  function bot(text, { lang, voice = false, cls = '', sub } = {}) {
    const lg = lang || (S && S.lang) || 'hi';
    const play = h('button', { class: 'play', title: 'Play aloud', 'aria-label': 'Play aloud', onclick: () => speak(text, lg) }, svg(ICON_PLAY));
    const el = h('div', { class: `msg bot enter ${voice ? 'voice' : ''} ${cls}` }, play, h('span', { class: 'txt' }, text, sub ? h('span', { class: 'sub' }, sub) : null));
    chat.append(el); scrollChat();
    return el;
  }
  function user(text, sub) { chat.append(h('div', { class: 'msg user enter' }, h('span', {}, text), sub ? h('span', { class: 'sub' }, sub) : null)); scrollChat(); }
  function ticket(n, lang) {
    const T = L(lang);
    chat.append(h('div', { class: 'ticket enter' }, h('div', { class: 'lbl' }, 'Token'), h('div', { class: 'num' }, String(n)), h('div', { class: 'lbl' }, T.token.replace('{n}', n))));
    scrollChat();
  }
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
      const mic = h('button', { class: 'mic', title: T.tapToSpeak, 'aria-label': T.tapToSpeak }, svg(ICON_MIC));
      const wave = h('canvas', { class: 'wave' });
      mic.onclick = async () => {
        if (listener) { listener.stop(); return; }
        if (window.speechSynthesis) speechSynthesis.cancel();
        mic.classList.add('on'); mic.replaceChildren(svg(ICON_STOP)); label.textContent = T.listening;
        startWave(wave);
        listener = makeListener(S.lang, {
          onInterim: (t) => { live.textContent = t; },
          onSilence: async (n) => {
            if (n === 1) { bot(T.silence1); speak(T.silence1, S.lang); }
            else { bot(T.silence2, { cls: 'alert' }); }
          }
        });
        const out = await listener.promise;
        listener = null; stopWave(); mic.classList.remove('on'); mic.replaceChildren(svg(ICON_MIC)); label.textContent = T.tapToSpeak;
        if (out.unsupported) { showType(); return; }
        resolve(out);
      };
      const box = h('div', { class: 'typebox', style: 'display:none' },
        h('input', { placeholder: T.typeInstead, onkeydown: (e) => { if (e.key === 'Enter') sendTyped(); } }),
        h('button', { onclick: () => sendTyped() }, T.send));
      const sendTyped = () => { const v = $('input', box).value.trim(); if (v) resolve({ transcript: v, confidence: 1, alternatives: [v], typed: true }); };
      const showType = () => { box.style.display = 'flex'; $('input', box).focus(); };
      setComposer(h('div', { class: 'micwrap' }, wave, mic, label), live, box, h('button', { class: 'linkish', onclick: showType }, T.typeInstead));
      if (!SR && config.stt === 'browser') { label.textContent = 'Voice needs Google Chrome — type below for now'; showType(); }
    });
  }

  function choose(options, gridClass = '') {
    return new Promise((resolve) => {
      setComposer(h('div', { class: `grid ${gridClass}` }, options.map((o) => h('button', { class: `big ${o.primary ? 'primary' : ''}`, onclick: () => resolve(o.value) }, o.label, o.small ? h('small', {}, o.small) : null))));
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
    if (viewAs) viewAs.value = 'live';
    setStep(0);
    $('#waSub').textContent = 'online';
    const greet = `${I18N.hi.greet}\n${I18N.hi.chooseLang} / Choose your language`;
    bot(greet, { lang: 'hi' });
    speak(I18N.hi.greet + ' ' + I18N.hi.chooseLang, 'hi');
    const lang = await choose(I18N.ORDER.map((k) => ({ label: I18N[k].label, small: I18N[k].english, value: k })), 'langs');
    S.lang = lang; const T = L(lang);
    user(T.label);
    setStep(1);
    await say(T.who);
    S.speaker = await choose([{ label: '🙋 ' + T.self, value: 'self' }, { label: '👨‍👩‍👧 ' + T.family, value: 'family' }]);
    user(S.speaker === 'self' ? T.self : T.family);

    setStep(2);
    await say(S.speaker === 'self' ? T.askNameSelf : T.askNameFamily);
    // Ask until we have a real name and age. Questions get an explanation; after 2 tries we move on politely.
    let name = null; let age = null;
    for (let attempt = 0; attempt < 3 && (!name || age == null); attempt++) {
      const na = await listenRobust();
      user(na.transcript);
      const { nameAge } = await api('POST', '/api/parse', { nameAge: na.transcript });
      name = name || nameAge.name; age = age != null ? age : nameAge.age;
      if (name && age != null) break;
      if (attempt === 2) break;
      if (nameAge.isQuestion || (!name && age == null)) await say(T.nameRetry);
      else if (!name) await say(T.askNameOnly);
      else await say(T.askAge);
    }
    if (!name || age == null) await say(T.skipName);
    S.name = name || (S.speaker === 'family' ? 'Family member' : 'Patient'); S.age = age;
    $('#waSub').textContent = `${S.name}${S.age ? ', ' + S.age : ''}, speaking ${T.english}`;

    await askComplaint();
  }

  async function askComplaint() {
    const T = L(S.lang);
    S.answers = {};
    setStep(3);
    await say(T.complaint);
    let p = null;
    for (let tries = 0; tries < 3; tries++) {
      const out = await listenRobust({ allowIcons: true });
      S.transcript = tries ? `${S.transcript} ${out.transcript}`.trim() : out.transcript;
      user(out.transcript);
      p = await api('POST', '/api/intake', { id: S.pid, language: S.lang, speaker: S.speaker, name: S.name, age: S.age, transcript: S.transcript, answers: {} });
      S.pid = p.id;
      // A question back ("what do you mean?") or no real content: explain with examples and ask again (max twice).
      if (!p.extraction.unclear_complaint || tries === 2) break;
      if (tries === 0) S.transcript = '';
      await say(T.complaintRetry);
    }
    if (p.urgent && !S.warned) { S.warned = true; await say(T.redflag, { cls: 'alert' }); }

    // Up to three follow-up questions, only for what is missing.
    const missing = (p.extraction.missing || []).slice(0, 3);
    if (missing.length) setStep(4);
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

    setStep(5);
    await say(`${p.readback}\n${T.confirmQ}`, { voice: true });
    const ok = await choose([{ label: '✅ ' + T.yes, value: true, primary: true }, { label: '🔁 ' + T.again, value: false }]);
    if (!ok) { user(T.again); return askComplaint(); }
    user(T.yes);
    p = await api('POST', `/api/patients/${S.pid}/confirm`);
    setStep(6);
    ticket(p.token, S.lang);
    firePulse('right', `${p.name}'s intake reached Dr. Sharma`);
    justLanded = p.id;
    speak(T.token.replace('{n}', p.token), S.lang);
    refreshDoctor();
    waitForDoctor(p.token);
  }

  function waitForDoctor(token) {
    setComposer(h('div', { class: 'waiting' }, `Token ${token}. The doctor will call you soon.`),
      h('button', { class: 'linkish', onclick: () => startIntake() }, 'Start a new patient'));
  }

  // Show what the clinic has sent to this patient (prescription voice note, check-in).
  async function showUpdates(p) {
    const T = L(p.language);
    const key = (k) => `${p.id}:${k}`;
    if (p.instructions && !S.seen[key('rx' + p.instructions.sentAt)]) {
      S.seen[key('rx' + p.instructions.sentAt)] = true;
      const text = `${T.rxIntro}\n${p.instructions.text}`;
      bot(text, { lang: p.language, voice: true, sub: 'Voice note from the doctor' });
      speak(text, p.language);
    }
    if (p.checkin && p.checkin.askedAt && !S.seen[key('ci' + p.checkin.askedAt)]) {
      S.seen[key('ci' + p.checkin.askedAt)] = true;
      bot(T.checkin, { lang: p.language, voice: true, sub: 'Day-3 check-in' });
      speak(T.checkin, p.language);
      if (!p.checkin.answer) {
        const ans = await choose([{ label: '😊 ' + T.better, value: 'better', primary: true }, { label: '😟 ' + T.notBetter, value: 'not_better' }]);
        user(ans === 'better' ? T.better : T.notBetter);
        await api('POST', `/api/patients/${p.id}/checkin`, { answer: ans });
        firePulse('right', ans === 'better' ? 'Patient feels better' : 'Patient is not better: doctor alerted');
        bot(ans === 'better' ? T.thanksBetter : T.alertSent, { lang: p.language, cls: ans === 'better' ? '' : 'alert' });
        refreshDoctor();
        setComposer(h('div', { class: 'waiting' }, 'Get well soon.'), h('button', { class: 'linkish', onclick: () => startIntake() }, 'Start a new patient'));
      }
    }
  }

  // Read-only history view for a stored patient (e.g. the demo patients).
  function renderHistory(p) {
    S = { ...newSession(), lang: p.language, pid: p.id, history: true };
    chat.innerHTML = '';
    const T = L(p.language);
    $('#waSub').textContent = `${p.name}${p.age != null ? ', ' + p.age : ''}, ${p.speaker === 'family' ? 'family speaking ' : 'speaking '}${T.english}`;
    setStep(6);
    bot(T.complaint, { lang: p.language });
    user(p.transcript, 'Spoken');
    if (p.answers?.duration) { bot(T.duration, { lang: p.language }); user(p.answers.duration, 'Spoken'); }
    if (p.answers?.meds) { bot(T.meds, { lang: p.language }); user(p.answers.meds, 'Spoken'); }
    if (p.answers?.allergy) { bot(T.allergy, { lang: p.language }); user(p.answers.allergy, 'Spoken'); }
    if (p.urgent) bot(T.redflag, { lang: p.language, cls: 'alert' });
    bot(`${p.readback}\n${T.confirmQ}`, { lang: p.language, voice: true });
    user(T.yes);
    if (p.token) ticket(p.token, p.language);
    setComposer(h('div', { class: 'waiting' }, `You are looking at ${p.name}'s phone.`), h('button', { class: 'big primary', onclick: () => startIntake() }, 'Start a new patient by voice'));
    showUpdates(p);
  }

  // ---------- "View as" selector ----------
  const viewAs = $('#viewAs');
  if (viewAs) viewAs.onchange = async () => {
    if (viewAs.value === 'live') return startIntake();
    renderHistory(await api('GET', `/api/patients/${viewAs.value}`));
  };
  function fillViewAs(list) {
    if (!viewAs) return;
    const cur = viewAs.value;
    viewAs.innerHTML = '';
    viewAs.append(h('option', { value: 'live' }, 'New patient'));
    for (const p of list) viewAs.append(h('option', { value: p.id }, `${p.token}. ${p.name}`));
    viewAs.value = [...viewAs.options].some((o) => o.value === cur) ? cur : (S && S.pid && !S.history ? 'live' : cur || 'live');
  }

  // Poll the current patient's record for anything the doctor sent.
  setInterval(async () => {
    if (!S || !S.pid) return;
    try { const p = await api('GET', `/api/patients/${S.pid}`); if (p.status !== 'draft') showUpdates(p); } catch {}
  }, 2000);

  // ================= DOCTOR PHONE =================
  const WIDE = MODE === 'doctor';
  const docList = $('#docList') || $('#doc');
  const docDetail = $('#docDetail') || $('#doc');
  let doc = docList;
  let openId = null;
  let lastQueueJson = '';
  let justLanded = null;

  async function refreshDoctor(force) {
    if (!docList) return;
    const list = await api('GET', '/api/patients');
    fillViewAs(list);
    const waiting = list.filter((p) => p.status === 'waiting').length;
    $('#queueCount').textContent = waiting;
    $('#queueCount').title = `${waiting} waiting`;
    if (openId && !WIDE) { if (force) renderDetail(await api('GET', `/api/patients/${openId}`)); else updateDetailLive(list.find((p) => p.id === openId)); return; }
    if (openId && WIDE) updateDetailLive(list.find((p) => p.id === openId));
    const json = JSON.stringify(list);
    if (!force && json === lastQueueJson) return;
    if (WIDE && lastQueueJson) { const before = new Set(JSON.parse(lastQueueJson).map((p) => p.id)); const fresh = list.find((p) => !before.has(p.id)); if (fresh) justLanded = fresh.id; }
    lastQueueJson = json;
    renderQueue(list);
  }

  const LANG_NAME = (k) => (I18N[k] ? I18N[k].english : k);
  const statusTag = (p) => p.status === 'prescribed' ? h('span', { class: 'tag ok' }, 'Prescribed') : p.status === 'closed' ? h('span', { class: 'tag ok' }, 'Feels better') : null;

  function renderQueue(list) {
    doc = docList;
    doc.innerHTML = '';
    const waiting = list.filter((p) => p.status === 'waiting').length;
    const urgent = list.filter((p) => p.urgent && p.status === 'waiting').length;
    $('#docSub').textContent = urgent ? `${waiting} waiting, ${urgent} need you first` : `${waiting} waiting`;
    for (const a of list.filter((p) => p.alert)) {
      doc.append(h('div', { class: 'alertbar', role: 'button', tabindex: '0', onclick: () => openPatient(a.id) }, `${a.name} is not feeling better on day 3. Open to call back.`));
    }
    if (!list.length) doc.append(h('div', { class: 'empty' }, 'No patients yet. When someone speaks on the patient phone, they appear here.'));
    for (const p of list) {
      const ex = p.extraction || {};
      const done = p.status === 'prescribed' || p.status === 'closed';
      const card = h('button', { class: `card ${p.urgent ? 'urgent' : ''} ${done ? 'done' : ''} ${p.id === justLanded ? 'landed' : ''} ${WIDE && p.id === openId ? 'selected' : ''}`, onclick: () => openPatient(p.id) },
        h('div', { class: 'glyph', title: LANG_NAME(p.language) }, GLYPH[p.language] || '?'),
        h('div', {},
          h('div', { class: 'who' }, p.name, h('em', {}, p.age != null ? `, ${p.age}` : '')),
          h('div', { class: 'cc' }, `${ex.chief_complaint || 'Not clear yet'}${ex.duration ? ', ' + ex.duration : ''}`),
          h('div', { class: 'flags' },
            ...(p.urgent ? (ex.red_flags || []).map((f) => h('span', { class: 'tag red' }, f)) : []),
            p.speaker === 'family' ? h('span', { class: 'tag' }, 'Family spoke') : null,
            h('span', { class: 'tag' }, LANG_NAME(p.language)),
            statusTag(p),
            p.alert ? h('span', { class: 'tag warn' }, 'Not better') : null)),
        h('div', { class: 'tok', title: 'Token' }, String(p.token)));
      doc.append(card);
    }
    if (justLanded) setTimeout(() => { justLanded = null; }, 1500);
  }

  async function openPatient(id) {
    openId = id; renderDetail(await api('GET', `/api/patients/${id}`));
    if (WIDE) { lastQueueJson = ''; refreshDoctor(); if (window.innerWidth <= 820) docDetail.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  }

  function fieldRow(label, value, unclear) {
    return h('tr', { class: unclear ? 'unclear' : '' }, h('td', {}, label), h('td', {}, (Array.isArray(value) ? value.join(', ') : value) || '—', unclear ? h('div', { class: 'note-small' }, 'Unclear, please confirm') : null));
  }

  function renderDetail(p) {
    const ex = p.extraction || {};
    const un = new Set(ex.unclear || []);
    doc = docDetail;
    doc.innerHTML = '';
    if (!WIDE) {
      $('#docSub').textContent = `Token ${p.token}, spoke ${LANG_NAME(p.language)}`;
      doc.append(h('button', { class: 'back', onclick: () => { openId = null; lastQueueJson = ''; refreshDoctor(true); } }, 'Back to queue'));
    }
    if (p.alert) doc.append(h('div', { class: 'banner amber' }, 'Day-3 check-in: the patient is not feeling better. Call them back.'));
    if (p.urgent) doc.append(h('div', { class: 'banner' }, `Warning signs: ${(ex.red_flags || []).join(', ')}. See this patient first.`));

    doc.append(h('div', { class: 'sheet' },
      h('h3', {}, `${p.name}${p.age != null ? ', ' + p.age : ''}`),
      h('div', { class: 'meta' }, `${p.speaker === 'family' ? 'A family member spoke for the patient' : 'The patient spoke'} in ${LANG_NAME(p.language)}`),
      h('div', { class: 'summary' }, ex.summary_en || ''),
      h('div', { class: 'ai-note' }, `AI-generated (${ex.engine || 'rules'}). Please review.`)));

    doc.append(h('div', { class: 'sheet' }, h('h3', {}, 'Intake'),
      h('table', { class: 'fields' },
        fieldRow('Chief complaint', ex.chief_complaint, un.has('chief complaint') || un.has('chief_complaint')),
        fieldRow('Duration', ex.duration, un.has('duration') || !ex.duration),
        fieldRow('Symptoms', ex.symptoms),
        fieldRow('Current medicines', ex.current_medicines, un.has('meds') || un.has('current_medicines')),
        fieldRow('Allergies', ex.allergies, un.has('allergy') || un.has('allergies')),
        fieldRow('Conditions', ex.conditions))));

    const ans = p.answers || {};
    const own = [p.transcript, ans.duration, ans.meds, ans.allergy].filter(Boolean).join('\n');
    doc.append(h('div', { class: 'sheet' }, h('h3', {}, 'In their own words'),
      h('div', { class: 'native' }, own),
      h('div', { class: 'btns' }, h('button', { class: 'btn light', onclick: () => speak(own, p.language) }, svg(ICON_PLAY), `Play in ${LANG_NAME(p.language)}`))));

    // Prescription
    const rx = p.prescription || { rows: [], advice: [] };
    const dict = h('textarea', { class: 'dict', placeholder: 'e.g. "Dolo 650 twice daily after food for three days, come back if fever continues"' }, rx.dictation || '');
    const micBtn = h('button', { class: 'btn rec' }, 'Speak prescription');
    let listener = null;
    micBtn.onclick = async () => {
      if (listener) { listener.stop(); return; }
      micBtn.classList.add('on'); micBtn.textContent = 'Stop and make table';
      const base = dict.value ? dict.value + ' ' : '';
      listener = makeListener('en', { onInterim: (t) => { dict.value = base + t; } });
      const out = await listener.promise;
      listener = null; micBtn.classList.remove('on'); micBtn.textContent = 'Speak prescription';
      if (out.unsupported) { alert('Voice dictation needs Google Chrome. You can type the prescription instead.'); return; }
      if (out.transcript) { dict.value = base + out.transcript; await makeTable(); }
    };
    const makeTable = async () => {
      if (!dict.value.trim()) return;
      const up = await api('POST', `/api/patients/${p.id}/prescription`, { dictation: dict.value });
      renderDetail(up);
    };
    const rxSec = h('div', { class: 'pad' },
      h('div', { class: 'pad-head' }, h('span', { class: 'rx-mark', 'aria-hidden': 'true' }, '℞'), h('div', {}, h('h3', {}, 'Prescription'), h('small', {}, 'Speak it. Nabz writes the table.'))),
      dict, h('div', { class: 'btns' }, micBtn, h('button', { class: 'btn light', onclick: makeTable }, 'Make table')));
    if (rx.notes && rx.notes.length) rxSec.append(h('ul', { class: 'rx-notes' }, rx.notes.map((n) => h('li', {}, n))));
    const hasRows = !!(rx.rows && rx.rows.length);
    if (hasRows || (rx.advice && rx.advice.length)) {
      rx.rows = rx.rows || [];
      if (hasRows) {
      const cols = [['medicine', 'Medicine'], ['strength', 'Dose'], ['frequency', 'How often'], ['timing', 'When'], ['duration', 'Days']];
      const tbl = h('table', { class: 'rx' }, h('tr', {}, cols.map(([, t]) => h('th', {}, t))));
      rx.rows.forEach((r, i) => {
        tbl.append(h('tr', { class: r.numbersOk === false ? 'badnum' : r.recognized === false ? 'unrec' : '', title: r.numberIssue || '' }, cols.map(([k]) => h('td', {
          contenteditable: 'true', 'data-i': i, 'data-k': k,
          onblur: async (e) => {
            const v = e.target.textContent.trim();
            if (v === String(rx.rows[i][k] || '')) return;
            rx.rows[i][k] = v;
            if (k === 'medicine') rx.rows[i].recognized = true; // doctor confirmed the name
            if (k === 'frequency') rx.rows[i].freq = null; if (k === 'timing') rx.rows[i].timingKey = null; if (k === 'duration') { const m = v.match(/(\d+)\s*(w)?/i); rx.rows[i].durN = m ? +m[1] : null; rx.rows[i].durUnit = m && m[2] ? 'weeks' : 'days'; }
            renderDetail(await api('PUT', `/api/patients/${p.id}/prescription`, { rows: rx.rows, advice: rx.advice }));
          }
        }, String(r[k] || '')))));
      });
      rxSec.append(tbl);
      }
      const badNums = rx.rows.filter((r) => r.numbersOk === false);
      if (badNums.length) rxSec.append(h('div', { class: 'note-bad' }, `Red rows: a dose or duration doesn't match what you said (${badNums.map((r) => r.numberIssue).join('; ')}). Correct the cell to unlock sending.`));
      if (rx.unplaced && rx.unplaced.length) rxSec.append(h('div', { class: 'note-small' }, `You said ${rx.unplaced.join(', ')} but it isn't in the table. Please check.`));
      if (rx.rows.some((r) => r.recognized === false)) rxSec.append(h('div', { class: 'note-small' }, 'Yellow rows: medicine name not in our list. It is kept as you said it; check the spelling before sending.'));
      if (rx.advice && rx.advice.length) rxSec.append(h('div', { class: 'advice' }, h('strong', {}, 'Advice: '), rx.advice.join('. ')));
      const preview = h('div', {});
      const previewBtn = h('button', { class: 'btn neem', disabled: badNums.length ? true : null, onclick: async () => {
        const pv = await api('POST', `/api/patients/${p.id}/preview`);
        preview.replaceChildren(h('div', { class: 'preview' },
          h('div', { class: 'preview-title' }, `${p.name} will hear this in ${LANG_NAME(p.language)}:`),
          h('div', { class: 'native' }, pv.text),
          h('div', { class: 'preview-note' }, 'Doses, timings and days come from fixed phrases, never from AI.'),
          h('div', { class: 'btns' },
            h('button', { class: 'btn light', onclick: () => speak(pv.text, p.language) }, svg(ICON_PLAY), 'Listen'),
            h('button', { class: 'btn neem', onclick: async () => { const up = await api('POST', `/api/patients/${p.id}/send`); firePulse('left', `Prescription sent to ${p.name} in ${LANG_NAME(p.language)}`); renderDetail(up); } }, 'Send now'))));
      } }, `Preview for patient (${LANG_NAME(p.language)})`);
      rxSec.append(h('div', { class: 'btns' }, previewBtn), preview);
    }
    doc.append(rxSec);

    if (p.instructions) {
      doc.append(h('div', { class: 'sheet' }, h('h3', {}, `Sent in ${LANG_NAME(p.language)}`),
        h('div', { class: 'native' }, p.instructions.text),
        h('div', { class: 'btns' },
          h('button', { class: 'btn light', onclick: () => speak(p.instructions.text, p.language) }, svg(ICON_PLAY), 'Play voice note'),
          h('button', { class: 'btn ink', onclick: async () => { const up = await api('POST', `/api/patients/${p.id}/checkin/ask`); firePulse('left', `Day-3 check-in sent to ${p.name}`); renderDetail(up); } }, 'Send day-3 check-in')),
        h('div', { class: 'live', id: 'ciStatus' }, checkinText(p))));
    }
  }
  const checkinText = (p) => !p.checkin ? '' : !p.checkin.answer ? 'Waiting for the patient to answer.' : p.checkin.answer === 'better' ? 'The patient feels better. Case closed.' : 'The patient is not better. Call them back.';
  function updateDetailLive(p) {
    if (!p) return;
    const el = document.getElementById('ciStatus');
    if (el) el.textContent = checkinText(p);
  }

  if (MODE !== 'patient') setInterval(() => refreshDoctor().catch(() => {}), 2500);

  // ================= BOOT =================
  const resetBtn = $('#btnReset');
  if (resetBtn) resetBtn.onclick = async () => { await api('POST', '/api/reset'); openId = null; lastQueueJson = ''; if (MODE === 'doctor') docDetail.replaceChildren(emptyDetail()); await refreshDoctor(true); if (MODE !== 'doctor') startIntake(); };
  const emptyDetail = () => h('div', { class: 'detail-empty' }, h('div', { class: 'qr', id: 'qrBig' }), h('p', {}, 'Patients scan this at the clinic to speak on their own phone. Pick a patient from the waiting room to see their intake.'));
  async function loadQr() {
    const svgText = await fetch('/api/qr').then((r) => r.text()).catch(() => '');
    document.querySelectorAll('.qr').forEach((el) => { el.innerHTML = svgText; });
  }
  (async () => {
    config = await api('GET', '/api/config');
    const ce = $('#chipEngine'); const cs = $('#chipSpeech');
    if (ce) ce.textContent = config.llm ? `AI: ${config.llm.split(' ')[0]}` : 'AI: built-in rules';
    if (cs) cs.textContent = config.stt === 'wispr' ? 'Voice: Wispr Flow' : config.stt === 'sarvam' ? 'Voice: Sarvam AI' : (SR ? 'Voice: Chrome speech' : 'Voice needs Chrome');
    if (MODE === 'doctor') docDetail.replaceChildren(emptyDetail());
    loadQr();
    if (MODE !== 'patient') await refreshDoctor(true);
    if (MODE !== 'doctor') startIntake();
    if ('serviceWorker' in navigator && MODE === 'patient') navigator.serviceWorker.register('/sw.js').catch(() => {});
  })();
})();
