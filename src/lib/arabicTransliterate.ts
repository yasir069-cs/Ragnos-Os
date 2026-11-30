const EXACT_WORD_MAP: Record<string, string> = {
  salman: 'سلمان',
  salmaan: 'سلمان',
  fahad: 'فهد',
  fahd: 'فهد',
  yasir: 'ياسر',
  yasser: 'ياسر',
  noura: 'نورة',
  nora: 'نورة',
  noor: 'نور',
  bader: 'بدر',
  badr: 'بدر',
  talal: 'طلال',
  hessa: 'حصة',
  dalal: 'دلال',
  reem: 'ريم',
  lulwa: 'لولوة',
  shaikha: 'شيخة',
  sheikha: 'شيخة',
  jasem: 'جاسم',
  jassim: 'جاسم',
  mohammed: 'محمد',
  muhammad: 'محمد',
  mohamad: 'محمد',
  ahmed: 'أحمد',
  ahmad: 'أحمد',
  ali: 'علي',
  omar: 'عمر',
  umar: 'عمر',
  yousef: 'يوسف',
  yusuf: 'يوسف',
  khalid: 'خالد',
  khaled: 'خالد',
  abdullah: 'عبدالله',
  abdulrahman: 'عبدالرحمن',
  abdulaziz: 'عبدالعزيز',
  faisal: 'فيصل',
  nasser: 'ناصر',
  saad: 'سعد',
  saud: 'سعود',
  hamad: 'حمد',
  rashid: 'راشد',
  rashed: 'راشد',
  tariq: 'طارق',
  tarek: 'طارق',
  zaid: 'زيد',
  zayd: 'زيد',
  kareem: 'كريم',
  karim: 'كريم',
  hassan: 'حسن',
  hussain: 'حسين',
  hussein: 'حسين',
  fatima: 'فاطمة',
  fatma: 'فاطمة',
  mariam: 'مريم',
  maryam: 'مريم',
  sara: 'سارة',
  sarah: 'سارة',
  dana: 'دانة',
  latifa: 'لطيفة',
  aisha: 'عائشة',
  eman: 'إيمان',
  iman: 'إيمان',
  amal: 'أمل',
  khan: 'خان',
  mansour: 'منصور',
  mutairi: 'المطيري',
  otaibi: 'العتيبي',
  sabah: 'الصباح',
  kandari: 'الكندري',
  ajmi: 'العجمي',
  enezi: 'العنزي',
  dosari: 'الدوسري',
  ghanim: 'الغانم',
  harbi: 'الحربي',
  subaie: 'السبيعي',
  qabandi: 'القبندي',
  // Gym & Academy terms
  monthly: 'شهري',
  quarterly: 'ربع سنوي',
  yearly: 'سنوي',
  gold: 'ذهبية',
  boxing: 'ملاكمة',
  fitness: 'لياقة',
  strength: 'قوة بدنية',
  crossfit: 'كروس فت',
  academy: 'أكاديمية',
  youth: 'ناشئين',
  ladies: 'سيدات',
  personal: 'تدريب شخصي',
  training: 'تدريب',
  locker: 'خزانة',
  protein: 'بروتين',
  creatine: 'كرياتين',
  day: 'يومي',
  pass: 'تصريح',
  visit: 'زيارة',
  guest: 'ضيف',
  trial: 'تجربة',
  engineer: 'مهندس',
  doctor: 'طبيب',
  teacher: 'معلم',
  student: 'طالب',
  manager: 'مدير',
  business: 'أعمال',
  officer: 'ضابط',
};

const DIGRAPHS: Array<[string, string]> = [
  ['sh', 'ش'],
  ['ch', 'تش'],
  ['th', 'ث'],
  ['dh', 'ذ'],
  ['kh', 'خ'],
  ['gh', 'غ'],
  ['ph', 'ف'],
  ['qu', 'كو'],
  ['aa', 'ا'],
  ['ee', 'ي'],
  ['oo', 'و'],
  ['ou', 'و'],
  ['ai', 'اي'],
  ['ei', 'ي'],
];

const CHAR_MAP: Record<string, string> = {
  a: 'ا',
  b: 'ب',
  c: 'ك',
  d: 'د',
  e: 'ي',
  f: 'ف',
  g: 'ج',
  h: 'ه',
  i: 'ي',
  j: 'ج',
  k: 'ك',
  l: 'ل',
  m: 'م',
  n: 'ن',
  o: 'و',
  p: 'ب',
  q: 'ق',
  r: 'ر',
  s: 'س',
  t: 'ت',
  u: 'و',
  v: 'ف',
  w: 'و',
  x: 'كس',
  y: 'ي',
  z: 'ز',
};

function transliteratePhoneticWord(raw: string): string {
  const clean = raw.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return '';

  let i = 0;
  let out = '';

  // Leading vowel sound
  if (clean.startsWith('a')) {
    out += 'أ';
    i = 1;
    if (clean[1] === 'a') i = 2;
  } else if (clean.startsWith('e') || clean.startsWith('i')) {
    out += 'إ';
    i = 1;
  } else if (clean.startsWith('o') || clean.startsWith('u')) {
    out += 'أو';
    i = 1;
  }

  while (i < clean.length) {
    // Collapse repeated consonants (e.g. ll -> l, mm -> m)
    if (i > 0 && clean[i] === clean[i - 1] && !'aeio'.includes(clean[i])) {
      i += 1;
      continue;
    }

    const pair = clean.slice(i, i + 2);
    const digraph = DIGRAPHS.find(([d]) => d === pair);
    if (digraph) {
      out += digraph[1];
      i += 2;
      continue;
    }

    const ch = clean[i];
    if (ch === 'e' && i === clean.length - 1) {
      // Silent trailing e
      i += 1;
      continue;
    }
    if ((ch === 'e' || ch === 'i') && i > 0 && i < clean.length - 1) {
      // Short medial vowel often omitted or light ي
      if (clean[i + 1] && !'aeiou'.includes(clean[i + 1])) {
        i += 1;
        continue;
      }
    }
    if (ch === 'a' && i > 0 && i < clean.length - 1) {
      // Short 'a' in middle of consonant cluster (e.g. Salmaan -> a after s omitted, aa kept)
      const prev = clean[i - 1];
      const next = clean[i + 1];
      if (!'aeiou'.includes(prev) && !'aeiou'.includes(next) && clean.length <= 6) {
        i += 1;
        continue;
      }
    }

    out += CHAR_MAP[ch] ?? '';
    i += 1;
  }

  return out;
}

function transliterateToken(token: string): string {
  const lower = token.toLowerCase().trim();
  if (!lower) return '';

  // Handle "Al-Something" Kuwaiti/Arabic surnames cleanly
  if (lower.startsWith('al-') || lower.startsWith('al ')) {
    const rest = lower.slice(3).trim();
    const mappedRest = EXACT_WORD_MAP[rest];
    if (mappedRest) {
      return mappedRest.startsWith('ال') ? mappedRest : `ال${mappedRest}`;
    }
    const phoneticRest = transliteratePhoneticWord(rest);
    return phoneticRest ? `ال${phoneticRest}` : '';
  }

  if (EXACT_WORD_MAP[lower]) {
    return EXACT_WORD_MAP[lower];
  }

  return transliteratePhoneticWord(lower);
}

/**
 * Generates an Arabic spelling suggestion from an English name or phrase.
 */
export function suggestArabicText(englishInput: string): string {
  const trimmed = englishInput.trim();
  if (!trimmed) return '';

  // Direct phrase match
  const exactPhrase = EXACT_WORD_MAP[trimmed.toLowerCase()];
  if (exactPhrase) return exactPhrase;

  const tokens = trimmed.split(/\s+/);
  return tokens
    .map((tok) => transliterateToken(tok))
    .filter(Boolean)
    .join(' ');
}
