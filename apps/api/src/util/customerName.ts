/**
 * Owner, 9 Dec («هي كاتبة دعاء سبحان الله مب اسمها»): a WhatsApp profile name is often a prayer, a phrase or a
 * title, not a name (+971 56 900 3157 «سبحان الله و بحمده» got «هلا سبحان»). The first name is used only when it
 * looks like a real person's name; otherwise the greeting has no name («هلا يا قلبي»).
 */
const PHRASE = /(سبحان|الحمد|استغفر|بسم|اللهم|لا ?إله|لا ?اله|ما ?شاء|يا ?رب|يارب|حسبي|توكلت|صلى ?الله|صلي ?على|لا ?حول|الله ?أكبر|الله ?اكبر|اذكروا|أذكروا|ذكر ?الله|رحم|سبحانك|امين|آمين|إن ?شاء|ان ?شاء|الرحمن|الرحيم|قرآن|دعاء)/;
const NOT_A_NAME = new Set(['ام', 'أم', 'ابو', 'أبو', 'بنت', 'ولد', 'يا', 'الله', 'mom', 'mum', 'mama', 'mommy', 'mummy', 'mrs', 'mr', 'ms', 'miss', 'dr', 'eng', 'the', 'my', 'love', 'queen', 'princess', 'baby', 'official', 'store', 'shop']);

export function customerFirstName(raw: string | null | undefined): string {
  const name = String(raw ?? '').replace(/[‎‏‪-‮]/g, '').trim();
  if (!name || PHRASE.test(name)) return '';
  const first = name.split(/\s+/)[0] ?? '';
  if (!/^[\p{L}]{2,20}$/u.test(first) || NOT_A_NAME.has(first.toLowerCase())) return '';
  // «FRH» (9 Dec): initials in capitals, or Latin letters with no vowel, are not a name.
  if (/^[A-Z]{2,4}$/.test(first) || (/^[a-z]+$/i.test(first) && !/[aeiouy]/i.test(first))) return '';
  return first;
}
