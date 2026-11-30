// Rule-based fallback engine. Used when no LLM key is configured, and always used
// as a safety net (red-flag detection, medicine-name recognition) on top of any LLM.
const I18N = require('./i18n');
const rx = require('./rx');

const norm = (s) => (s || '').toLowerCase().normalize('NFC');
const hasAny = (text, terms) => terms.some((t) => text.includes(norm(t)));

const SYMPTOMS = [
  ['fever', ['fever', 'bukhar', 'bukhaar', 'temperature', 'बुखार', 'ताप', 'காய்ச்சல்', 'জ্বর', 'జ్వరం', 'ಜ್ವರ']],
  ['headache', ['headache', 'sar dard', 'sir dard', 'sar mein dard', 'sar mein pain', 'sir mein dard', 'sir mein pain', 'sar dukh', 'सिर में दर्द', 'सर में दर्द', 'सिर दर्द', 'सिरदर्द', 'सर दर्द', 'डोकेदुखी', 'डोकं दुख', 'தலைவலி', 'தலை வலி', 'মাথা ব্যথা', 'মাথাব্যথা', 'తలనొప్పి', 'ತಲೆನೋವು', 'ತಲೆ ನೋವು']],
  ['cough', ['cough', 'khansi', 'khaansi', 'खांसी', 'खाँसी', 'खोकला', 'இருமல்', 'কাশি', 'దగ్గు', 'ಕೆಮ್ಮು']],
  ['cold / runny nose', ['cold', 'jukam', 'zukam', 'जुकाम', 'ज़ुकाम', 'सर्दी', 'சளி', 'সর্দি', 'జలుబు', 'ನೆಗಡಿ']],
  ['sore throat', ['throat', 'gala dard', 'गले में दर्द', 'गला', 'घसा', 'தொண்டை', 'গলা ব্যথা', 'గొంతు', 'ಗಂಟಲು']],
  ['stomach pain', ['stomach', 'pet dard', 'pet mein dard', 'पेट दर्द', 'पेट में दर्द', 'पोटदुखी', 'पोटात दुख', 'வயிற்று வலி', 'வயிறு வலி', 'পেট ব্যথা', 'পেটে ব্যথা', 'కడుపు నొప్పి', 'ಹೊಟ್ಟೆ ನೋವು']],
  ['vomiting', ['vomit', 'ulti', 'उल्टी', 'उलटी', 'வாந்தி', 'বমি', 'వాంతి', 'ವಾಂತಿ']],
  ['loose motions', ['loose motion', 'diarrhea', 'diarrhoea', 'dast', 'दस्त', 'जुलाब', 'வயிற்றுப்போக்கு', 'পাতলা পায়খানা', 'ডায়রিয়া', 'విరేచనాలు', 'ಭೇದಿ']],
  ['body ache', ['body pain', 'body ache', 'badan dard', 'बदन दर्द', 'अंगदुखी', 'உடல் வலி', 'গায়ে ব্যথা', 'ఒళ్ళు నొప్పులు', 'ಮೈ ನೋವು']],
  ['knee / joint pain', ['knee', 'joint pain', 'ghutne', 'घुटने', 'घुटना', 'जोड़ों', 'गुडघ', 'முழங்கால்', 'மூட்டு வலி', 'হাঁটু', 'మోకాలు', 'ಮಂಡಿ']],
  ['back pain', ['back pain', 'kamar dard', 'कमर दर्द', 'पाठदुखी', 'முதுகு வலி', 'কোমর ব্যথা', 'পিঠে ব্যথা', 'నడుము నొప్పి', 'ಬೆನ್ನು ನೋವು']],
  ['dizziness', ['dizzy', 'chakkar', 'चक्कर', 'தலைசுற்றல்', 'மயக்கமா', 'মাথা ঘোরা', 'తల తిరగ', 'ತಲೆ ಸುತ್ತು']],
  ['weakness / tiredness', ['weakness', 'tired', 'kamzori', 'कमज़ोरी', 'कमजोरी', 'अशक्तपणा', 'சோர்வு', 'দুর্বল', 'నీరసం', 'ಸುಸ್ತು']],
  ['not eating / low appetite', ['not eating', 'no appetite', 'bhookh nahi', 'भूख नहीं', 'खा नहीं', 'சாப்பிடவில்லை', 'சாப்பிட மாட்ட', 'খাচ্ছে না', 'খিদে নেই', 'ఆకలి లేదు', 'ಹಸಿವಿಲ್ಲ']],
  ['rash / itching', ['rash', 'itching', 'itchy', 'khujli', 'खुजली', 'चकत्ते', 'அரிப்பு', 'চুলকানি', 'దురద', 'ತುರಿಕೆ', 'खाज']],
  ['ear pain', ['ear pain', 'earache', 'kaan dard', 'कान में दर्द', 'कान दर्द', 'காது வலி', 'কানে ব্যথা', 'చెవి నొప్పి', 'ಕಿವಿ ನೋವು']],
  ['eye problem', ['eye pain', 'red eye', 'eyes are red', 'itchy eyes', 'aankh', 'आँख', 'आंख', 'கண்', 'চোখ', 'కన్ను', 'ಕಣ್ಣು']],
  ['toothache', ['toothache', 'tooth pain', 'daant dard', 'दांत', 'दाँत', 'பல் வலி', 'দাঁতে ব্যথা', 'పంటి నొప్పి', 'ಹಲ್ಲು ನೋವು']],
  ['burning urination', ['burning urine', 'burning urination', 'burning while urinating', 'peshab mein jalan', 'पेशाब में जलन', 'சிறுநீர் எரிச்சல்', 'প্রস্রাবে জ্বালা', 'మూత్రంలో మంట']],
  ['acidity / gas', ['acidity', 'heartburn', 'gas', 'एसिडिटी', 'गैस', 'छाती में जलन', 'அசிடிட்டி', 'অম্বল', 'గ్యాస్', 'ಅಸಿಡಿಟಿ']],
  ['constipation', ['constipation', 'kabz', 'कब्ज', 'மலச்சிக்கல்', 'কোষ্ঠকাঠিন্য', 'మలబద్ధకం', 'ಮಲಬದ್ಧತೆ']],
  ['swelling', ['swelling', 'swollen', 'sujan', 'सूजन', 'வீக்கம்', 'ফোলা', 'వాపు', 'ಊತ']],
  ['neck / shoulder pain', ['neck pain', 'shoulder pain', 'gardan', 'गर्दन', 'कंधे', 'கழுத்து வலி', 'ঘাড়ে ব্যথা', 'మెడ నొప్పి', 'ಕುತ್ತಿಗೆ ನೋವು']],
  ['sneezing / runny nose', ['sneezing', 'runny nose', 'blocked nose', 'chheenk', 'छींक', 'नाक बह', 'தும்மல்', 'হাঁচি', 'తుమ్ములు', 'ಸೀನು']],
  ['sleep problems', ['cannot sleep', "can't sleep", 'no sleep', 'insomnia', 'neend nahi', 'नींद नहीं', 'தூக்கம் வரவில்லை', 'ঘুম হয় না', 'నిద్ర పట్టడం లేదు']],
  ['period pain / irregular periods', ['period pain', 'periods', 'menstrual', 'mahwari', 'माहवारी', 'पीरियड', 'மாதவிடாய்', 'মাসিক', 'పీరియడ్స్', 'ಮುಟ್ಟು']],
  ['difficulty walking', ['hard to walk', 'difficult to walk', 'chalne mein', 'चलने में', 'நடக்க கஷ்ட', 'நடக்க முடிய', 'হাঁটতে কষ্ট', 'నడవడం కష్ట', 'ನಡೆಯಲು ಕಷ್ಟ']]
];

const RED_FLAGS = [
  ['chest pain', ['chest pain', 'seene mein dard', 'sine mein dard', 'सीने में दर्द', 'छाती में दर्द', 'छातीत दुख', 'நெஞ்சு வலி', 'மார்பு வலி', 'বুকে ব্যথা', 'ఛాతీ నొప్పి', 'ఛాతి నొప్పి', 'ಎದೆ ನೋವು']],
  ['breathlessness', ['breathless', 'shortness of breath', 'saans phool', 'saans lene', 'सांस फूल', 'साँस फूल', 'सांस लेने', 'साँस लेने', 'दम लाग', 'धाप', 'மூச்சு திணறல்', 'மூச்சுத் திணறல்', 'மூச்சு விட கஷ்ட', 'শ্বাসকষ্ট', 'শ্বাস নিতে কষ্ট', 'ఆయాసం', 'ఊపిరి ఆడ', 'ಉಸಿರಾಟದ ತೊಂದರೆ']],
  ['fainting', ['faint', 'behosh', 'बेहोश', 'बेशुद्ध', 'மயக்கம்', 'অজ্ঞান', 'స్పృహ తప్ప', 'ಪ್ರಜ್ಞೆ ತಪ್ಪ']],
  ['bleeding', ['bleeding', 'blood', 'khoon', 'खून', 'रक्तस्त्राव', 'இரத்தம்', 'ரத்தம்', 'রক্ত', 'రక్తం', 'ರಕ್ತ']],
  ['one-sided weakness', ['paralysis', 'lakwa', 'लकवा', 'ek taraf', 'एक तरफ़', 'एक तरफ', 'one side']],
  ['pain in pregnancy', ['pregnant', 'pregnancy', 'garbh', 'गर्भ', 'प्रेग्नेंट', 'கர்ப்ப', 'গর্ভ', 'గర్భ', 'ಗರ್ಭ']]
];

const CHILD_WORDS = ['child', 'baby', 'son', 'daughter', 'beta', 'beti', 'बच्चे', 'बच्चा', 'बेटे', 'बेटा', 'बेटी', 'मुलगा', 'मुलगी', 'குழந்தை', 'மகன்', 'மகள்', 'ছেলে', 'মেয়ে', 'বাচ্চা', 'బాబు', 'పాప', 'పిల్ల', 'ಮಗು', 'ಮಗ'];

const CURRENT_MEDS = [
  ['BP medicine', ['bp', 'blood pressure', 'बीपी', 'ब्लड प्रेशर', 'பிபி', 'ரத்த அழுத்த', 'প্রেশার', 'বিপি', 'బీపీ', 'ಬಿಪಿ']],
  ['Diabetes medicine', ['sugar', 'diabetes', 'metformin', 'शुगर', 'डायबिटीज', 'मधुमेह', 'சுகர்', 'சர்க்கரை', 'সুগার', 'ডায়াবেটিস', 'షుగర్', 'ಶುಗರ್']],
  ['Thyroid medicine', ['thyroid', 'thyronorm', 'थायरॉइड', 'थायराइड', 'தைராய்டு', 'থাইরয়েড', 'థైరాయిడ్', 'ಥೈರಾಯ್ಡ್']],
  ['Asthma inhaler', ['asthma', 'inhaler', 'दमा', 'इनहेलर', 'ஆஸ்துமா', 'হাঁপানি', 'ఆస్తమా', 'ಅಸ್ತಮಾ']]
];

const NEGATIVE = ['no', 'nahi', 'nahin', 'none', 'nothing', 'koi nahi', 'नहीं', 'नही', 'कोई नहीं', 'नाही', 'काही नाही', 'இல்லை', 'ஒன்றும் இல்லை', 'না', 'নেই', 'లేదు', 'ఏమీ లేదు', 'ಇಲ್ಲ', 'pata nahi', 'पता नहीं'];

// Number words in several languages, used to read durations like "teen din" or "ரெண்டு வாரம்".
const NUM_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30,
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10, pandrah: 15, bees: 20, tees: 30,
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'छः': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10, 'पंद्रह': 15, 'बीस': 20, 'तीस': 30,
  'दोन': 2, 'सहा': 6, 'नऊ': 9, // Marathi
  'ஒரு': 1, 'ஒன்று': 1, 'இரண்டு': 2, 'ரெண்டு': 2, 'மூன்று': 3, 'மூணு': 3, 'நான்கு': 4, 'நாலு': 4, 'ஐந்து': 5, 'அஞ்சு': 5, 'பத்து': 10,
  'এক': 1, 'দুই': 2, 'দু': 2, 'তিন': 3, 'চার': 4, 'পাঁচ': 5, 'দশ': 10,
  'ఒక': 1, 'రెండు': 2, 'మూడు': 3, 'నాలుగు': 4, 'ఐదు': 5, 'పది': 10,
  'ಒಂದು': 1, 'ಎರಡು': 2, 'ಮೂರು': 3, 'ನಾಲ್ಕು': 4, 'ಐದು': 5, 'ಹತ್ತು': 10
};
const UNITS = [
  ['day', ['days', 'day', 'din', 'dino', 'दिन', 'दिनों', 'दिवस', 'நாள்', 'நாட்கள்', 'நாளா', 'நாளாக', 'দিন', 'রোজ', 'రోజులు', 'రోజు', 'ದಿನ']],
  ['week', ['weeks', 'week', 'hafte', 'hafta', 'हफ्ते', 'हफ़्ते', 'हफ्ता', 'सप्ताह', 'आठवडे', 'आठवडा', 'வாரம்', 'வாரமா', 'வாரங்கள்', 'সপ্তাহ', 'వారం', 'వారాలు', 'ವಾರ']],
  ['month', ['months', 'month', 'mahine', 'महीने', 'महीना', 'महिने', 'மாதம்', 'মাস', 'నెల', 'ತಿಂಗಳು']]
];

const toAsciiDigits = (s) => s
  .replace(/[०-९]/g, (d) => '०१२३४५६७८९'.indexOf(d))
  .replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d));

function parseDuration(textRaw) {
  const text = toAsciiDigits(norm(textRaw));
  if (!text) return null;
  if (/since (this )?morning|subah se|सुबह से|সকাল থেকে|காலையிலிருந்து|ಬೆಳಿಗ್ಗೆಯಿಂದ|ఉదయం నుండి|सकाळपासून/.test(text)) return 'since this morning';
  if (/yesterday|kal se|कल से|গতকাল|நேற்று|నిన్న|ನಿನ್ನೆ|कालपासून/.test(text)) return 'since yesterday';
  if (/দুদিন/.test(text)) return '2 days';
  const tokens = text.split(/[\s,.!?।]+/).filter(Boolean);
  for (let i = 0; i < tokens.length; i++) {
    for (const [unit, words] of UNITS) {
      const tok = tokens[i];
      const match = words.find((w) => tok === w || tok.startsWith(w));
      if (!match) continue;
      // Number may be glued to the unit ("3days") or in the previous token.
      let n = parseInt(tok, 10);
      if (isNaN(n) && i > 0) {
        const prev = tokens[i - 1];
        n = /^\d+$/.test(prev) ? parseInt(prev, 10) : NUM_WORDS[prev];
      }
      if (n) return `${n} ${unit}${n > 1 ? 's' : ''}`;
      if (unit === 'week' || unit === 'month') return `about a ${unit}`;
    }
  }
  return null;
}

// Words that are never a name: questions, fillers, pronouns (so "How do you know that" is rejected).
const NOT_NAME = new Set(['how', 'what', 'why', 'who', 'when', 'where', 'which', 'do', 'does', 'did', 'you', 'your', 'know', 'that', 'this', 'is', 'are',
  'am', 'i', 'me', 'my', 'it', 'the', 'a', 'an', 'to', 'of', 'yes', 'no', 'ok', 'okay', 'hello', 'hi', 'sorry', 'what\'s', 'can', 'not', 'don\'t', 'dont',
  'need', 'want', 'tell', 'say', 'please', 'thanks', 'thank', 'patient', 'name', 'age', 'years', 'old', 'hai', 'kya', 'kyun', 'kaise', 'kaun', 'nahi',
  'haan', 'mera', 'meri', 'aap', 'aapko', 'kyu', 'pata', 'क्या', 'क्यों', 'कैसे', 'कौन', 'नहीं', 'हाँ', 'आप', 'मुझे', 'पता', 'मैं', 'என்ன', 'ஏன்', 'எப்படி',
  'யார்', 'இல்லை', 'কী', 'কেন', 'কেমন', 'কে', 'না', 'ఏమిటి', 'ఎందుకు', 'ఎలా', 'ఎవరు', 'లేదు', 'काय', 'का', 'कसे', 'कोण', 'नाही', 'ಏನು', 'ಯಾಕೆ', 'ಹೇಗೆ', 'ಯಾರು', 'ಇಲ್ಲ']);
const AGE_WORDS = { ten: 10, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  bees: 20, tees: 30, chalis: 40, chaalis: 40, pachas: 50, pachaas: 50, saath: 60, sattar: 70, assi: 80, nabbe: 90,
  'दस': 10, 'बीस': 20, 'तीस': 30, 'चालीस': 40, 'पचास': 50, 'साठ': 60, 'सत्तर': 70, 'अस्सी': 80, 'नब्बे': 90 };

// "My son Arjun" → Arjun. Matched as whole words so they never cut into a real name.
const RELATION = new Set(['my', 'our', 'son', 'daughter', 'mother', 'father', 'wife', 'husband', 'child', 'baby', 'brother', 'sister', 'grandmother',
  'grandfather', 'mom', 'dad', 'beta', 'beti', 'bachcha', 'bacha', 'maa', 'papa', 'dadi', 'nani', 'mera', 'meri', 'mere',
  'मेरा', 'मेरी', 'मेरे', 'बेटा', 'बेटी', 'बच्चा', 'बच्ची', 'माँ', 'मां', 'पिता', 'पापा', 'पति', 'पत्नी', 'दादी', 'नानी', 'दादा', 'नाना',
  'আমার', 'ছেলে', 'মেয়ে', 'মা', 'বাবা', 'স্বামী', 'স্ত্রী', 'দিদা', 'ঠাকুমা', 'বাচ্চা',
  'என்', 'எங்கள்', 'மகன்', 'மகள்', 'அம்மா', 'அப்பா', 'கணவர்', 'மனைவி', 'பாட்டி', 'தாத்தா', 'குழந்தை',
  'నా', 'మా', 'కొడుకు', 'కూతురు', 'అమ్మ', 'నాన్న', 'భర్త', 'భార్య', 'బాబు', 'పాప',
  'माझा', 'माझी', 'माझे', 'मुलगा', 'मुलगी', 'आई', 'वडील', 'नवरा', 'बायको', 'आजी', 'आजोबा',
  'ನನ್ನ', 'ನಮ್ಮ', 'ಮಗ', 'ಮಗಳು', 'ಅಮ್ಮ', 'ಅಪ್ಪ', 'ಗಂಡ', 'ಹೆಂಡತಿ', 'ಮಗು', 'ಅಜ್ಜಿ', 'ಅಜ್ಜ']);

function parseNameAge(textRaw) {
  const text = toAsciiDigits(textRaw || '').trim();
  const ageMatch = text.match(/(\d{1,3})/);
  let age = ageMatch ? parseInt(ageMatch[1], 10) : null;
  if (age == null) { const w = norm(text).split(/[\s,.।!?]+/).find((t) => AGE_WORDS[t]); if (w) age = AGE_WORDS[w]; }
  if (age != null && (age < 0 || age > 110)) age = null;
  const rawTokens = text
    .replace(/\d{1,3}/g, ' ')
    .replace(/(\b(?:my name is|name is|i am|i'm|this is|aged?|years?|old|mera naam|naam|umar|saal|and|aur)\b|मेरा नाम|नाम|है|उम्र|साल|वर्ष|माझे नाव|वय|वर्षे|என் பெயர்|பெயர்|வயது|আমার নাম|নাম|বয়স|বছর|నా పేరు|పేరు|వయస్సు|సంవత్సరాలు|ನನ್ನ ಹೆಸರು|ಹೆಸರು|ವಯಸ್ಸು|ವರ್ಷ|और|आणि|மற்றும்|আর|మరియు|ಮತ್ತು)/gi, ' ')
    .replace(/[,.।!?]/g, ' ')
    .split(/\s+/).filter(Boolean)
    .filter((t) => AGE_WORDS[norm(t)] == null)
    .filter((t) => !RELATION.has(norm(t)));
  const isQuestion = /\?|\b(how|what|why|who|kya|kyun|kaise)\b|क्या|क्यों|कैसे|ஏன்|কেন|ఎందుకు|का |ಯಾಕೆ/i.test(text);
  const bad = rawTokens.some((t) => NOT_NAME.has(norm(t)));
  const tokens = rawTokens.slice(0, 3);
  let name = bad || isQuestion ? '' : tokens.join(' ');
  if (name && !/[\p{L}\p{M}]{2,}/u.test(name)) name = '';
  if (name) name = name.charAt(0).toUpperCase() + name.slice(1);
  return { name: name || null, age, isQuestion };
}

function isNegative(text) {
  const t = norm(text).trim();
  if (!t) return true;
  return NEGATIVE.some((w) => t === w || t.startsWith(w + ' ') || t.includes(' ' + w));
}

function detect(list, text) {
  return list.filter(([, terms]) => hasAny(text, terms)).map(([label]) => label);
}

// Turn the patient's spoken complaint (+ answers) into structured fields.
function extractIntake({ transcript, answers = {}, age, speaker, language }) {
  const all = norm([transcript, answers.duration, answers.meds, answers.allergy].join(' '));
  const symptoms = detect(SYMPTOMS, norm(transcript + ' ' + (answers.extra || '')));
  const redFlags = detect(RED_FLAGS, all);
  const isChild = (age != null && age < 5) || (speaker === 'family' && hasAny(all, CHILD_WORDS) && (age == null || age < 5));
  const highTemp = /10[3-6]|ऊंचा बुखार|तेज़ बुखार|तेज बुखार|bahut tez|very high|খুব জ্বর|அதிக காய்ச்சல்|తీవ్ర జ్వరం|ತೀವ್ರ ಜ್ವರ/.test(toAsciiDigits(all));
  if (symptoms.includes('fever') && (isChild || highTemp) && (age == null || age < 5)) redFlags.push('high fever in a young child');

  const duration = parseDuration(transcript) || parseDuration(answers.duration);
  const medsFromText = detect(CURRENT_MEDS, all);
  const named = rx.findAllMeds([transcript, answers.meds].join(' '));
  let currentMeds = [...new Set([...named, ...medsFromText])];
  if (!currentMeds.length && answers.meds && !isNegative(answers.meds)) currentMeds = [`(patient's words) ${answers.meds}`];
  if (!currentMeds.length && answers.meds !== undefined) currentMeds = ['None reported'];

  let allergies = [];
  if (answers.allergy !== undefined) allergies = isNegative(answers.allergy) ? ['None reported'] : [`(patient's words) ${answers.allergy}`];

  const conditions = medsFromText.map((m) => ({ 'BP medicine': 'Hypertension', 'Diabetes medicine': 'Diabetes', 'Thyroid medicine': 'Thyroid disorder', 'Asthma inhaler': 'Asthma' }[m])).filter(Boolean);

  // Generic "pain in my leg" / "my back hurts" — catch body parts the list above doesn't cover.
  const painM = norm(transcript).match(/(?:pain|ache|hurts?|hurting|dard|swelling) (?:in|on) (?:my |the |his |her )?([a-z]+)/) || norm(transcript).match(/\bmy ([a-z]+) (?:hurts|is hurting|is paining|pains)/);
  if (painM && !symptoms.some((x) => x.includes(painM[1]))) symptoms.push(`${painM[1]} pain`);
  const own = String(transcript || '').trim();
  const chief = symptoms.length ? symptoms.slice(0, 3).join(', ') : (redFlags[0] || (own ? `In patient's words: "${own.slice(0, 90)}${own.length > 90 ? '…' : ''}"` : 'Not said'));
  const unclear = [];
  if (!symptoms.length) unclear.push('chief complaint');
  if (!duration && answers.duration !== undefined) unclear.push('duration');

  const missing = [];
  if (!duration) missing.push('duration');
  if (!medsFromText.length && !named.length && answers.meds === undefined) missing.push('meds');
  if (answers.allergy === undefined) missing.push('allergy');

  const parts = [];
  parts.push(`Complaint: ${chief}${duration ? `, for ${duration}` : ''}.`);
  if (symptoms.length > 3) parts.push(`Also: ${symptoms.slice(3).join(', ')}.`);
  parts.push(`Current medicines: ${currentMeds.length ? currentMeds.join(', ') : 'not asked'}.`);
  parts.push(`Allergies: ${allergies.length ? allergies.join(', ') : 'not asked'}.`);
  if (redFlags.length) parts.push(`WARNING SIGNS: ${redFlags.join(', ')}.`);
  if (language && language !== 'en') parts.push(`Patient spoke in ${I18N[language].english}; original words below.`);

  const words = own.split(/\s+/).filter(Boolean).length;
  const asksBack = /\?|\b(what|why|how|who|kya|kyun|kaise|matlab)\b|क्या|क्यों|कैसे|मतलब|என்ன|ஏன்|কী|কেন|ఏమిటి|ఎందుకు|काय|ಏನು|ಯಾಕೆ/i.test(own);
  const unclearComplaint = !symptoms.length && !redFlags.length && (asksBack || words < 2);
  return {
    unclear_complaint: unclearComplaint,
    chief_complaint: chief,
    duration: duration || null,
    symptoms,
    current_medicines: currentMeds,
    allergies,
    conditions,
    red_flags: [...new Set(redFlags)],
    summary_en: parts.join(' '),
    unclear,
    missing: missing.slice(0, 3),
    engine: 'rules'
  };
}

// Read-back to the patient uses their own words, so it works in every language without translation.
function readback({ language, transcript, answers = {} }) {
  const L = I18N[language] || I18N.en;
  const bits = [`${L.readbackIntro} "${transcript.trim()}"`];
  if (answers.duration) bits.push(`${L.lblDur}: ${answers.duration}`);
  if (answers.meds) bits.push(`${L.lblMeds}: ${answers.meds}`);
  if (answers.allergy) bits.push(`${L.lblAllergy}: ${answers.allergy}`);
  return bits.join('. ') + '.';
}

// ---------- Prescription dictation ----------
const KNOWN_MEDS = [
  'paracetamol', 'dolo', 'crocin', 'calpol', 'pantoprazole', 'pan-d', 'pan d', 'pan 40', 'pantocid', 'omeprazole', 'omez', 'rabeprazole', 'razo',
  'ranitidine', 'rantac', 'azithromycin', 'azithral', 'azee', 'amoxicillin', 'mox', 'augmentin', 'amoxyclav', 'cefixime', 'taxim', 'ciprofloxacin', 'ciplox',
  'cetirizine', 'cetzine', 'levocetirizine', 'levocet', 'montelukast', 'montair', 'allegra', 'fexofenadine', 'ibuprofen', 'brufen', 'combiflam', 'diclofenac',
  'voveran', 'aceclofenac', 'zerodol', 'ondansetron', 'ondem', 'domperidone', 'domstal', 'ors', 'electral', 'metformin', 'glycomet', 'amlodipine', 'amlong',
  'telmisartan', 'telma', 'losartan', 'atorvastatin', 'atorva', 'ecosprin', 'aspirin', 'thyronorm', 'eltroxin', 'shelcal', 'calcium', 'vitamin d', 'zincovit',
  'becosules', 'limcee', 'benadryl', 'ascoril', 'grilinctus', 'salbutamol', 'asthalin', 'metronidazole', 'flagyl', 'norflox', 'sinarest', 'vicks', 'volini',
  'iron', 'folic acid', 'livogen', 'prednisolone', 'wysolone', 'drotaverine', 'drotin', 'meftal', 'cyclopam', 'loperamide', 'eldoper', 'racecadotril'
];

const FREQ_RULES = [
  [/\b(sos|when needed|if needed|as needed|only if)\b/, 'sos'],
  [/\b(thrice|three times|3 times|tds|tid|teen baar)\b|1-1-1/, 'freq3'],
  [/\b(twice|two times|2 times|bd|bid|morning and night|morning and evening|subah shaam|do baar)\b|1-0-1/, 'freq2'],
  [/\b(at night|bedtime|night only|hs|raat ko)\b|0-0-1/, 'night'],
  [/\b(once|one time|od|daily|ek baar|every day)\b|1-0-0/, 'freq1']
];
const TIMING_RULES = [
  [/before breakfast|empty stomach in the morning/, 'beforeBreakfast'],
  [/before food|before meals?|empty stomach|khane se pehle|khaane se pehle/, 'beforeFood'],
  [/after food|after meals?|after eating|khane ke baad|khaane ke baad/, 'afterFood']
];
const FREQ_EN = { freq1: 'Once daily', freq2: 'Twice daily (1-0-1)', freq3: 'Three times daily (1-1-1)', night: 'At night (0-0-1)', sos: 'When needed (SOS)' };
const TIMING_EN = { afterFood: 'After food', beforeFood: 'Before food', beforeBreakfast: 'Before breakfast' };
const ADVICE_HINT = /come back|review|follow up|follow-up|rest|drink|avoid|if .* (continue|persist)|plenty of|steam|gargle|test|x-ray|xray|ecg|refer|admit|walk|exercise|diet/;

const findKnownMed = (t) => rx.findKnownMed(t);
const titleCase = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());
const NUM_EN = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fourteen: 14, fifteen: 15, thirty: 30 };

const parsePrescription = (d) => rx.parsePrescription(d);

// Plain-language instructions in the patient's language, built from templates.
function instructions(rows, advice, language) {
  const L = (I18N[language] || I18N.en).rx;
  const lines = rows.map((r) => {
    const parts = [];
    if (r.freq && L[r.freq]) parts.push(L[r.freq]);
    if (r.timingKey && L[r.timingKey]) parts.push(L[r.timingKey]);
    if (r.durN) parts.push((r.durUnit === 'weeks' ? L.weeks : L.days).replace('{n}', r.durN));
    return `${r.medicine}${r.strength ? ' ' + r.strength : ''}: ${parts.join(', ') || r.frequency}`;
  });
  if (advice && advice.length) lines.push(`${L.advice} ${advice.join('. ')}`);
  return lines.join('\n');
}

// Safety check: every number in a row must have been said by the doctor, and every number the doctor said must land in the table.
const WORD_NUMS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30 };
function numbersIn(text) {
  const t = norm(text);
  const nums = (t.match(/\d+(\.\d+)?/g) || []).map(Number);
  for (const [w, n] of Object.entries(WORD_NUMS)) if (new RegExp(`\\b${w}\\b`).test(t)) nums.push(n);
  if (/\b(a|an) (day|week|month)\b/.test(t)) nums.push(1);
  return nums;
}
function numberCheck(dictation, rows, advice = []) {
  const said = new Set(numbersIn(dictation));
  const used = new Set();
  const checked = rows.map((r) => {
    const rowNums = [...numbersIn(String(r.strength || '')), ...(r.durN ? [Number(r.durN)] : [])];
    rowNums.forEach((n) => used.add(n));
    const bad = rowNums.filter((n) => !said.has(n));
    return { ...r, numbersOk: bad.length === 0, numberIssue: bad.length ? `Doctor did not say ${bad.join(', ')}` : '' };
  });
  numbersIn((advice || []).join(' ')).forEach((n) => used.add(n));
  // Numbers said but placed nowhere (small numbers can be frequencies like 1-0-1, so only flag > 3).
  const missing = [...said].filter((n) => !used.has(n) && n > 3);
  return { rows: checked, unplaced: missing };
}

module.exports = { numberCheck, extractIntake, readback, parsePrescription, instructions, parseDuration, parseNameAge, findKnownMed, RED_FLAGS, KNOWN_MEDS, isNegative, detect };
