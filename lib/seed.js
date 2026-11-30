// Three preloaded demo patients so the doctor queue is never empty and the app demos without any API key.
module.exports = function seed() {
  const now = Date.now();
  const at = (minsAgo) => new Date(now - minsAgo * 60000).toISOString();
  return {
    nextToken: 4,
    patients: [
      {
        id: 'demo-kamala', token: 1, status: 'waiting', createdAt: at(22),
        name: 'Kamala', age: 68, language: 'ta', speaker: 'self',
        transcript: 'எனக்கு ரெண்டு வாரமா முழங்கால் வலி இருக்கு, நடக்க கஷ்டமா இருக்கு.',
        answers: { meds: 'சுகர் மாத்திரை சாப்பிடுறேன்', allergy: 'இல்லை' },
        readback: 'நீங்கள் சொன்னது: இரண்டு வாரமாக முழங்கால் வலி, நடக்க கஷ்டம். சுகர் மாத்திரை சாப்பிடுகிறீர்கள், ஒவ்வாமை இல்லை.',
        urgent: false,
        extraction: {
          chief_complaint: 'knee pain, difficulty walking', duration: '2 weeks',
          symptoms: ['knee / joint pain', 'difficulty walking'], current_medicines: ['Diabetes medicine'], allergies: ['None reported'],
          conditions: ['Diabetes'], red_flags: [], unclear: [], engine: 'demo',
          summary_en: '68-year-old woman. Knee pain for 2 weeks, now finding it hard to walk. On diabetes tablets. No known allergies. Spoke in Tamil.'
        }
      },
      {
        id: 'demo-ramesh', token: 2, status: 'waiting', createdAt: at(9),
        name: 'Ramesh', age: 54, language: 'hi', speaker: 'self',
        transcript: 'सुबह से सीने में दर्द हो रहा है और साँस फूल रही है।',
        answers: { meds: 'बीपी की दवाई लेता हूँ', allergy: 'नहीं' },
        readback: 'आपने बताया: सुबह से सीने में दर्द और साँस फूल रही है। आप बीपी की दवाई लेते हैं, कोई एलर्जी नहीं।',
        urgent: true,
        extraction: {
          chief_complaint: 'chest pain with breathlessness', duration: 'since this morning',
          symptoms: [], current_medicines: ['BP medicine'], allergies: ['None reported'],
          conditions: ['Hypertension'], red_flags: ['chest pain', 'breathlessness'], unclear: [], engine: 'demo',
          summary_en: '54-year-old man. Chest pain since this morning with breathlessness. Known hypertensive on BP medicine. No known allergies. SEE FIRST.'
        }
      },
      {
        id: 'demo-arjun', token: 3, status: 'waiting', createdAt: at(4),
        name: 'Arjun', age: 3, language: 'bn', speaker: 'family',
        transcript: 'আমার ছেলের দুদিন ধরে খুব জ্বর, ১০৩ ডিগ্রি, কিছু খাচ্ছে না।',
        answers: { meds: 'ক্যালপল সিরাপ দিয়েছি', allergy: 'না' },
        readback: 'আপনি বললেন: ছেলের দুদিন ধরে ১০৩ ডিগ্রি জ্বর, কিছু খাচ্ছে না। ক্যালপল সিরাপ দিয়েছেন, অ্যালার্জি নেই।',
        urgent: true,
        extraction: {
          chief_complaint: 'high fever (103°F), not eating', duration: '2 days',
          symptoms: ['fever', 'not eating / low appetite'], current_medicines: ['Calpol syrup (given by mother)'], allergies: ['None reported'],
          conditions: [], red_flags: ['high fever in a young child'], unclear: [], engine: 'demo',
          summary_en: '3-year-old boy, brought by mother. Fever of 103°F for 2 days, not eating. Mother has given Calpol syrup. No known allergies. Spoke in Bengali.'
        }
      }
    ]
  };
};
