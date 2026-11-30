// Common medicine names and brands in Indian outpatient practice (generic + brand), lower case.
// Used to (a) recognise names in speech and (b) flag unknown names yellow for the doctor to check.
// Not exhaustive by design: anything not on this list is still kept, just highlighted.
module.exports = [
  // fever / pain
  'paracetamol', 'dolo', 'dolo 650', 'crocin', 'calpol', 'pacimol', 'p 650', 'sumo', 'combiflam', 'ibuprofen', 'brufen', 'meftal', 'meftal spas',
  'mefenamic acid', 'diclofenac', 'voveran', 'aceclofenac', 'zerodol', 'zerodol sp', 'hifenac', 'nimesulide', 'nise', 'naproxen', 'tramadol', 'ultracet',
  'volini', 'moov', 'iodex', 'dicloran', 'etoricoxib', 'etoshine',
  // antacid / stomach
  'pantoprazole', 'pan', 'pan 40', 'pan d', 'pantocid', 'pantop', 'omeprazole', 'omez', 'omez d', 'rabeprazole', 'razo', 'rablet', 'esomeprazole', 'nexpro',
  'ranitidine', 'rantac', 'aciloc', 'famotidine', 'digene', 'gelusil', 'mucaine', 'sucralfate', 'domperidone', 'domstal', 'ondansetron', 'ondem', 'emeset',
  'vomikind', 'drotaverine', 'drotin', 'cyclopam', 'buscopan', 'loperamide', 'eldoper', 'racecadotril', 'redotil', 'ors', 'electral', 'enerzal',
  'lactulose', 'duphalac', 'cremaffin', 'isabgol', 'sporlac', 'econorm', 'enterogermina', 'bifilac', 'metronidazole', 'flagyl', 'metrogyl', 'norflox',
  'norfloxacin', 'ofloxacin', 'oflox', 'o2', 'tinidazole',
  // antibiotics
  'azithromycin', 'azithral', 'azee', 'zithromax', 'amoxicillin', 'mox', 'novamox', 'augmentin', 'amoxyclav', 'clavam', 'moxikind', 'cefixime', 'taxim',
  'taxim o', 'zifi', 'cefpodoxime', 'cefuroxime', 'ceftum', 'cephalexin', 'ciprofloxacin', 'ciplox', 'cifran', 'levofloxacin', 'levoflox', 'doxycycline',
  'doxy', 'nitrofurantoin', 'niftran', 'linezolid', 'clarithromycin',
  // allergy / cough / cold
  'cetirizine', 'cetzine', 'okacet', 'levocetirizine', 'levocet', 'xyzal', 'montelukast', 'montair', 'montair lc', 'montek lc', 'fexofenadine', 'allegra',
  'chlorpheniramine', 'avil', 'sinarest', 'cheston cold', 'coldact', 'd cold', 'vicks', 'benadryl', 'ascoril', 'ascoril ls', 'alex', 'grilinctus',
  'corex', 'tusq', 'honitus', 'dextromethorphan', 'ambroxol', 'mucolite', 'salbutamol', 'asthalin', 'levolin', 'budecort', 'foracort', 'duolin',
  'deriphyllin', 'otrivin', 'nasivion', 'steam', 'betadine gargle',
  // chronic
  'metformin', 'glycomet', 'glycomet gp', 'gluconorm', 'glimepiride', 'amaryl', 'janumet', 'januvia', 'sitagliptin', 'vildagliptin', 'galvus',
  'dapagliflozin', 'forxiga', 'insulin', 'lantus', 'huminsulin', 'amlodipine', 'amlong', 'amlokind', 'stamlo', 'telmisartan', 'telma', 'telma h',
  'telma am', 'losartan', 'losar', 'olmesartan', 'olmezest', 'atenolol', 'aten', 'metoprolol', 'metolar', 'nebivolol', 'cilnidipine', 'cilacar',
  'hydrochlorothiazide', 'torsemide', 'furosemide', 'lasix', 'atorvastatin', 'atorva', 'rosuvastatin', 'rosuvas', 'ecosprin', 'aspirin', 'clopidogrel',
  'clopilet', 'deplatt', 'thyronorm', 'eltroxin', 'thyrox', 'levothyroxine',
  // vitamins / supplements
  'shelcal', 'calcium', 'vitamin d', 'uprise d3', 'calcirol', 'zincovit', 'becosules', 'neurobion', 'limcee', 'vitamin c', 'iron', 'folic acid',
  'livogen', 'autrin', 'dexorange', 'evion', 'b complex', 'supradyn', 'revital',
  // steroids / skin / eye / other
  'prednisolone', 'wysolone', 'omnacortil', 'dexamethasone', 'deflazacort', 'defcort', 'betnovate', 'candid', 'clotrimazole', 'fluconazole', 'forcan',
  'terbinafine', 'mupirocin', 't bact', 'soframycin', 'silverex', 'calamine', 'permethrin', 'ivermectin', 'albendazole', 'zentel', 'moxifloxacin',
  'moxicip', 'refresh tears', 'ciplox eye', 'pregabalin', 'gabapentin', 'methylcobalamin', 'nurokind', 'alprazolam', 'clonazepam', 'zolpidem',
  'sertraline', 'escitalopram', 'amitriptyline', 'hydroxychloroquine', 'ivermectin', 'oseltamivir', 'fabiflu', 'cough syrup'
];
