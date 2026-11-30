const assert = require('assert');
const r = require('../lib/rules');
let e = r.extractIntake({ transcript: 'मुझे तीन दिन से बुखार है और सिर दर्द हो रहा है', answers: {}, language: 'hi' });
console.log(e.summary_en, e.missing);
assert(e.symptoms.includes('fever') && e.duration === '3 days');
e = r.extractIntake({ transcript: 'mujhe teen din se fever hai aur sar mein bahut pain hai', answers: { meds: 'BP ki goli', allergy: 'nahi' }, language: 'hi' });
console.log(e.summary_en);
assert(e.symptoms.includes('fever') && e.current_medicines[0] === 'BP medicine' && e.allergies[0] === 'None reported');
e = r.extractIntake({ transcript: 'सुबह से सीने में दर्द हो रहा है और साँस फूल रही है', answers: {}, language: 'hi' });
assert(e.red_flags.includes('chest pain') && e.red_flags.includes('breathlessness'));
e = r.extractIntake({ transcript: 'আমার ছেলের দুদিন ধরে খুব জ্বর, ১০৩ ডিগ্রি', answers: {}, age: 3, speaker: 'family', language: 'bn' });
console.log(e.red_flags, e.duration);
assert(e.red_flags.includes('high fever in a young child'));
e = r.extractIntake({ transcript: 'எனக்கு ரெண்டு வாரமா முழங்கால் வலி இருக்கு', answers: {}, language: 'ta' });
console.log(e.symptoms, e.duration);
assert(e.duration === '2 weeks');
console.log(r.parseNameAge('मेरा नाम रमेश है, उम्र 54 साल'), r.parseNameAge('Kamala 68'));
const rx = r.parsePrescription('Dolo 650 twice daily after food for three days, Pantoprazole 40 before breakfast for five days, Zyxomab 10 mg once daily for 7 days, come back if fever continues');
console.log(JSON.stringify(rx, null, 1));
assert(rx.rows.length === 3 && rx.rows[0].freq === 'freq2' && rx.rows[0].durN === 3 && rx.rows[1].timingKey === 'beforeBreakfast' && rx.rows[2].recognized === false && rx.advice.length === 1);
console.log(r.instructions(rx.rows, rx.advice, 'hi'));
console.log(r.instructions(rx.rows, rx.advice, 'ta'));
console.log('ALL PASSED');

// Run-on doctor dictation: no medicine may be dropped.
const rx2 = r.parsePrescription('Okay so take calpol 360 for two days Uh twice a day And Additionally take Delco Flex liquid every day at night for one week');
assert(rx2.rows.length === 2, 'both medicines kept');
assert(rx2.rows[0].medicine === 'Calpol' && rx2.rows[0].strength === '360' && rx2.rows[0].freq === 'freq2' && rx2.rows[0].durN === 2);
assert(rx2.rows[1].medicine.startsWith('Delco Flex') && rx2.rows[1].recognized === false && rx2.rows[1].freq === 'night' && rx2.rows[1].durN === 1 && rx2.rows[1].durUnit === 'weeks');
const rx3 = r.parsePrescription('give azithromycin 500 mg once a day for 3 days and montair lc at night for 5 days drink plenty of water');
assert(rx3.rows[0].durN === 3 && rx3.rows[1].durN === 5 && rx3.advice.length === 1, '"once a day" is not a duration');
const chk = r.numberCheck('Dolo 650 twice daily for three days', [{ medicine: 'Dolo', strength: '500', durN: 3 }]);
assert(chk.rows[0].numbersOk === false, 'changed dose is caught');
console.log('RX TESTS PASSED');

// Name step must reject questions and fillers.
assert(r.parseNameAge('How do you know that').name === null);
assert(r.parseNameAge('मेरा नाम सुरेश है, उम्र चालीस').name === 'सुरेश' && r.parseNameAge('मेरा नाम सुरेश है, उम्र चालीस').age === 40);
assert(r.parseNameAge('Arjun aged 3').name === 'Arjun');
console.log('NAME TESTS PASSED');

// Family member names, unclear complaints, no repeat medicine question.
assert(r.parseNameAge('আমার ছেলে অর্জুন, বয়স ৩').name === 'অর্জুন');
assert(r.parseNameAge('मेरा बेटा राहुल, 5 साल').name === 'राहुल');
assert(r.extractIntake({ transcript: 'what do you mean', answers: {}, language: 'en' }).unclear_complaint === true);
assert(!r.extractIntake({ transcript: 'I take Dolo, fever since 2 days', answers: {}, language: 'en' }).missing.includes('meds'));
console.log('SWEEP FIX TESTS PASSED');
