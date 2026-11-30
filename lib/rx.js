// Prescription parser built for how doctors actually talk: one run-on sentence, fillers ("uh", "okay so"),
// number words ("two days", "one week"), unknown brand names. Golden rule: nothing the doctor said is
// silently dropped. Unknown names become yellow rows; leftover words are reported back to the doctor.
const MEDS = require('./meds');

const norm = (s) => (s || '').toLowerCase().normalize('NFC');
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  fourteen: 14, fifteen: 15, twenty: 20, thirty: 30, half: 0.5 };
const FORMS = ['tablet', 'tablets', 'tab', 'tabs', 'capsule', 'capsules', 'cap', 'caps', 'syrup', 'liquid', 'suspension', 'drops', 'drop', 'gel', 'cream',
  'ointment', 'spray', 'inhaler', 'sachet', 'powder', 'injection', 'inj', 'lotion', 'solution', 'gargle', 'puff', 'puffs'];
const FORM_NAME = { tab: 'tablet', tabs: 'tablet', tablets: 'tablet', cap: 'capsule', caps: 'capsule', capsules: 'capsule', drop: 'drops', inj: 'injection', puffs: 'puff', liquid: 'liquid' };
const VERBS = ['take', 'takes', 'taking', 'give', 'start', 'continue', 'apply', 'use', 'prescribe', 'prescribing', 'add'];
const FILLERS = /\b(uh+|um+|umm+|hmm+|erm|okay so|ok so|okay|ok|alright|right so|so|well|basically|like|you know|please|additionally|also|then|and then|plus|let's|lets|i will|i'll|we will|we'll|i am|i'm)\b/g;
// Words that end a medicine name.
const STOP = new Set(['for', 'every', 'each', 'daily', 'once', 'twice', 'thrice', 'times', 'time', 'a', 'an', 'the', 'at', 'in', 'after', 'before', 'with',
  'when', 'if', 'as', 'and', 'morning', 'night', 'evening', 'afternoon', 'bedtime', 'day', 'days', 'week', 'weeks', 'month', 'months', 'mg', 'ml', 'mcg',
  'gm', 'g', 'one', 'two', 'three', 'four', 'five', 'ten', 'half', 'sos', 'od', 'bd', 'tds', 'tid', 'hs', 'of', 'to', 'it', 'this', 'that', 'only', 'empty',
  'stomach', 'food', 'meals', 'meal', 'breakfast', 'lunch', 'dinner', ...FORMS]);

const ADVICE_RE = /\b(come back|come again|review|follow up|follow-up|revisit|get (a|an|the)? ?[a-z-]+ (test|done)|do (a|an) [a-z-]+ test|test for|blood test|x-ray|xray|ecg|drink (plenty|lots|more)|plenty of (water|fluids)|rest\b|avoid [a-z ]+|no [a-z]+ food|steam inhalation|warm water gargle|gargle|walk daily|light food|bland diet)[^.;,]*/g;

const FREQ = [
  [/\b(sos|when needed|if needed|as needed|when required|if required|only if)\b/, 'sos'],
  [/\b(thrice|three times|3 times|tds|tid)\b|1-1-1/, 'freq3'],
  [/\b(twice|two times|2 times|bd|bid|morning and (night|evening)|subah shaam)\b|1-0-1/, 'freq2'],
  [/\b(at night|every night|night only|bedtime|bed time|hs|before sleep(ing)?)\b|0-0-1/, 'night'],
  [/\b(once|one time|od|daily|every day|everyday|each day|in the morning|every morning)\b|1-0-0/, 'freq1']
];
const TIMING = [
  [/before breakfast|empty stomach in the morning|first thing in the morning/, 'beforeBreakfast'],
  [/before (food|meals?|eating|lunch|dinner)|empty stomach|khane se pehle/, 'beforeFood'],
  [/after (food|meals?|eating|lunch|dinner|breakfast)|with (food|meals?)|khane ke baad/, 'afterFood']
];
const FREQ_EN = { freq1: 'Once daily', freq2: 'Twice daily (1-0-1)', freq3: 'Three times daily (1-1-1)', night: 'At night (0-0-1)', sos: 'When needed (SOS)' };
const TIMING_EN = { afterFood: 'After food', beforeFood: 'Before food', beforeBreakfast: 'Before breakfast' };

const titleCase = (s) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
const numOf = (w) => (/^\d+(\.\d+)?$/.test(w) ? Number(w) : NUM[w]);

// Longest known medicine starting at token i (handles multi-word names like "pan d", "vitamin d").
function knownAt(tokens, i) {
  for (let len = 3; len >= 1; len--) {
    const cand = tokens.slice(i, i + len).join(' ');
    if (MEDS.includes(cand)) return { name: cand, len };
    const joined = tokens.slice(i, i + len).join(''); // "pand" / "pan-d"
    const hit = MEDS.find((m) => m.replace(/[\s-]/g, '') === joined.replace(/-/g, ''));
    if (hit && len > 1) return { name: hit, len };
  }
  const t = tokens[i].replace(/-/g, ' ');
  if (MEDS.includes(t)) return { name: t, len: 1 };
  return null;
}

function findKnownMed(text) {
  const tokens = norm(text).replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(Boolean);
  for (let i = 0; i < tokens.length; i++) { const k = knownAt(tokens, i); if (k) return k.name; }
  return null;
}

// Find where each medicine starts in the token stream.
function medicineStarts(tokens) {
  const starts = [];
  for (let i = 0; i < tokens.length; i++) {
    const known = knownAt(tokens, i);
    if (known) { starts.push({ i, len: known.len, name: known.name, known: true }); i += known.len - 1; continue; }
    // "take X ...", "give X ...": X up to the next stop word is a (possibly unknown) medicine name.
    if (VERBS.includes(tokens[i]) && i + 1 < tokens.length) {
      let j = i + 1;
      while (j < tokens.length && (tokens[j] === 'the' || tokens[j] === 'a' || FORMS.includes(tokens[j]))) j++;
      if (j < tokens.length && knownAt(tokens, j)) continue; // handled next loop
      let k = j;
      while (k < tokens.length && !STOP.has(tokens[k]) && !/^\d/.test(tokens[k]) && !VERBS.includes(tokens[k]) && k - j < 4) k++;
      if (k > j) { starts.push({ i: j, len: k - j, name: tokens.slice(j, k).join(' '), known: false }); i = k - 1; }
      continue;
    }
    // "X 500 mg", "X syrup", "X liquid": a word right before a dose or a form word.
    const next = tokens[i + 1] || '';
    if (!STOP.has(tokens[i]) && !/^\d/.test(tokens[i]) && !VERBS.includes(tokens[i]) && tokens[i].length > 2 &&
        (FORMS.includes(next) || (/^\d+(\.\d+)?$/.test(next) && /^(mg|ml|mcg|g|gm)$/.test(tokens[i + 2] || '')))) {
      // Allow a two-word name: "delco flex liquid".
      const prev = tokens[i - 1];
      const two = prev && !STOP.has(prev) && !/^\d/.test(prev) && !VERBS.includes(prev) && !starts.some((s) => s.i + s.len > i - 1) && prev.length > 2;
      if (two) starts.push({ i: i - 1, len: 2, name: `${prev} ${tokens[i]}`, known: false });
      else starts.push({ i, len: 1, name: tokens[i], known: false });
    }
  }
  return starts.sort((a, b) => a.i - b.i).filter((s, k, arr) => k === 0 || s.i >= arr[k - 1].i + arr[k - 1].len);
}

function parseSegment(seg, start) {
  const text = seg.join(' ');
  const after = seg.slice(start.len);
  // Strength: first number right after the name (optionally "mg"/"ml"), not followed by a time unit.
  let strength = '';
  for (let k = 0; k < Math.min(after.length, 3); k++) {
    const n = after[k];
    if (FORMS.includes(n)) continue;
    if (/^\d+(\.\d+)?$/.test(n) && !/^(day|days|week|weeks|month|months|times|time)$/.test(after[k + 1] || '')) {
      strength = n + (/^(mg|ml|mcg|g|gm)$/.test(after[k + 1] || '') ? ' ' + after[k + 1] : '');
    }
    break;
  }
  const formTok = seg.find((t) => FORMS.includes(t));
  const form = formTok ? (FORM_NAME[formTok] || formTok) : '';
  let freq = null; for (const [re, key] of FREQ) if (re.test(text)) { freq = key; break; }
  let timingKey = null; for (const [re, key] of TIMING) if (re.test(text)) { timingKey = key; break; }
  if (!freq && timingKey === 'beforeBreakfast') freq = 'freq1';
  let durN = null; let durUnit = null;
  // Duration: "for 5 days", "for a week", or a bare "5 days" — but never the "a day" in "once a day".
  const W = '(\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen|fifteen|twenty|thirty)';
  const dm = text.match(new RegExp(`\\bfor\\s+(${W.slice(1, -1)}|a|an)\\s+(day|days|week|weeks|month|months)\\b`)) ||
             text.match(new RegExp(`(?<!times |time |once |twice |thrice |per )\\b${W}\\s+(day|days|week|weeks|month|months)\\b`));
  if (dm) { durN = numOf(dm[1]); durUnit = dm[2].startsWith('week') ? 'weeks' : dm[2].startsWith('month') ? 'months' : 'days'; }
  // A known name that ends in a number ("dolo 650") is name + strength.
  let baseName = start.name;
  const nm = baseName.match(/^(.*\D) (\d+)$/);
  if (nm && !strength) { baseName = nm[1]; strength = nm[2]; }
  const name = titleCase(baseName) + (form && !baseName.includes(form) ? ` (${form})` : '');
  const missing = [];
  if (!freq) missing.push('how often');
  if (!durN && freq !== 'sos') missing.push('how long');
  return {
    medicine: name, strength, form, recognized: start.known,
    freq, frequency: freq ? FREQ_EN[freq] : '',
    timingKey, timing: timingKey ? TIMING_EN[timingKey] : '',
    durN, durUnit, duration: durN ? `${durN} ${durN === 1 ? durUnit.replace(/s$/, '') : durUnit}` : '',
    missing
  };
}

function parsePrescription(dictationRaw) {
  let text = norm(dictationRaw).replace(/[“”"]/g, ' ');
  // Pull out advice first so it can't be mistaken for a medicine.
  const advice = [];
  text = text.replace(ADVICE_RE, (m) => { advice.push(m.trim().replace(/^./, (c) => c.toUpperCase())); return ' . '; });
  text = text.replace(FILLERS, ' ').replace(/[,;:!?]/g, ' ').replace(/(\d)\s*(mg|ml|mcg)\b/g, '$1 $2').replace(/\s+/g, ' ').trim();
  const tokens = text.split(' ').filter((t) => t && t !== '.');
  const starts = medicineStarts(tokens);
  const rows = [];
  const notes = [];
  starts.forEach((s, k) => {
    const end = k + 1 < starts.length ? starts[k + 1].i : tokens.length;
    rows.push(parseSegment(tokens.slice(s.i, end), s));
  });
  // Anything said before the first medicine that has numbers is reported, never dropped.
  const lead = starts.length ? tokens.slice(0, starts[0].i) : tokens;
  const leadText = lead.filter((t) => !VERBS.includes(t) && !['and', 'the', 'a'].includes(t)).join(' ').trim();
  if (!starts.length && leadText) notes.push(`No medicine name recognised in: "${leadText}". Please type or say the medicine name.`);
  else if (/\d/.test(leadText)) notes.push(`Not placed in the table: "${leadText}"`);
  rows.forEach((r) => { if (r.missing.length) notes.push(`${r.medicine}: ${r.missing.join(' and ')} not said.`); });
  return { rows, advice, notes, engine: 'rules' };
}

// Every known medicine mentioned in free speech (patient side: "I take Dolo and BP tablets").
function findAllMeds(text) {
  const tokens = norm(text).replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(Boolean);
  const found = [];
  for (let i = 0; i < tokens.length; i++) { const k = knownAt(tokens, i); if (k) { found.push(titleCase(k.name)); i += k.len - 1; } }
  return [...new Set(found)];
}

module.exports = { parsePrescription, findKnownMed, findAllMeds, MEDS };
