/**
 * Arabic DISPLAY text for the 6 fixed packages (ids are stable). English copy,
 * prices, inclusions and quantities are unchanged — this only swaps the shown
 * name / capacity / badge when the UI language is Arabic. Falls back to the
 * English value for anything not listed here.
 */
export const PKG_AR: Record<string, { name: string; capacity: string; tag: string }> = {
  bronze: { name: 'باقة عيد الميلاد البرونزية', capacity: 'حتى 40 طفل', tag: 'سعر مميز' },
  silver: { name: 'باقة عيد الميلاد الفضية', capacity: 'حتى 40 طفل', tag: 'يلا نحتفل!' },
  golden: { name: 'باقة عيد الميلاد الذهبية', capacity: 'حتى 40 طفل', tag: 'الأكثر طلباً' },
  summer: { name: 'باقة عيد الميلاد الصيفية', capacity: 'حتى 40 طفل', tag: 'أجواء صيفية' },
  spa: { name: 'باقة سبا للأطفال', capacity: 'حتى 15 طفلة', tag: 'للبنات' },
  movie: { name: 'باقة ليلة السينما', capacity: 'حتى 40 طفل', tag: 'ليلة مميزة' },
  'gender-reveal': { name: 'باقة الجندر ريفيل', capacity: 'الترتيب الأساسي', tag: 'وردي ولا أزرق' },
  'gender-disney': { name: 'باقة توينكل', capacity: 'ترتيب فاخر', tag: 'الأكثر طلباً' },
  'gender-teddy': { name: 'باقة تيدي بير', capacity: 'حتى 20 ضيف', tag: 'المفضّلة للعائلات' },
};

/**
 * Per-celebration "coming soon" copy in Arabic (Explore, non-kids). Any
 * celebration not listed falls back to the generic explore.coming* strings.
 * English is never affected (only used when the UI language is Arabic).
 */
export const COMING_AR: Record<string, { title: string; body: string; cta: string }> = {
  graduation: {
    title: 'حفلة تخرجك تستاهل أحلى ترتيب! 🎓',
    body: 'من الديكور والتنسيقات لأحلى التفاصيل، صمّمي حفلة تخرجك على ذوقك وخلّ الباقي علينا!',
    cta: 'صمّمي حفلة تخرجك',
  },
  bride: {
    title: 'حفلة برايد تو بي على ذوقج! 💕',
    body: 'من الديكور والتنسيقات لأحلى التفاصيل، صمّمي حفلة برايد تو بي مثل ما تتخيلينها وخلّي الباقي علينا!',
    cta: 'صمّمي حفلة برايد تو بي',
  },
  baby: {
    title: 'حفلة بيبي شور تستاهل أحلى ترتيب! 💕',
    body: 'من الديكور والبالونات لأحلى التفاصيل، صمّموا حفلة البيبي شور على ذوقكم وخلّوا الباقي علينا!',
    cta: 'صمّمي حفلة بيبي شور',
  },
  gender: {
    title: 'وردي ولا أزرق؟ خلّوا المفاجأة علينا! 🩷🩵',
    body: 'صمّموا حفلة الجندر ريفيل على ذوقكم، من الديكور والبالونات لأحلى التفاصيل.',
    cta: 'صمّمي حفلة جندر ريفيل',
  },
  adult: {
    title: 'كل عمر يستاهل احتفال مميز! 🎉',
    body: 'من الديكور والتنسيقات لأحلى التفاصيل، صمّموا حفلة عيد الميلاد على ذوقكم.',
    cta: 'صمّمي حفلة عيد ميلاد',
  },
  corporate: {
    title: 'فعاليات شركتكم بترتيب يليق فيها! ✨',
    body: 'من الديكور والفعاليات لأدق التفاصيل، نجهّز لكم مناسبات وفعاليات الشركات حسب احتياجاتكم.',
    cta: 'صمّمي فعالية شركتك',
  },
};

/** Arabic names for the Gender Reveal themes (keyed by stable theme id). */
export const THEME_AR: Record<string, string> = {
  g0: 'الوزة',
  g1: 'تيدي بير',
  g2: 'اللولو',
  g3: 'التنس',
  g4: 'الأرنب',
  g5: 'الورود',
  g6: 'البيكنك',
  g7: 'الليمون',
  g8: 'القصص الخيالية',
  g9: 'وايلد ون',
};
export const thName = (id: string, en: string, ar: boolean): string => (ar ? (THEME_AR[id] ?? en) : en);

/** Arabic for package "what's included" item names (gender packages). Keyed by
 *  the English item name (lowercased). Falls back to English when unmapped. */
export const PKG_ITEM_AR: Record<string, string> = {
  'main backdrop': 'الستاند الرئيسي',
  'premium main backdrop': 'الستاند الرئيسي الفاخر',
  'voting stand': 'ستاند التصويت',
  'entrance stand': 'ستاند المدخل',
  'gender reveal spray': 'سبراي كشف جنس البيبي',
  '3 cake stands': '3 ستاندات كيك',
  'large gender reveal box with 20 helium balloons': 'بوكس جندر ريفيل كبير + 20 بالون هيليوم',
  'tables & chairs for 20 guests': 'طاولات وكراسي لـ20 ضيف',
  'baby onesie painting activity': 'فقرة رسم أوفارول البيبي',
  'interactive games & activities': 'ألعاب وأنشطة تفاعلية',
  // Birthday, Spa, Summer and Movie Night package items (live catalogue, 8 Dec).
  '3 clowns': '3 مهرجين',
  '2 clowns': 'مهرجين اثنين',
  'bouncy castle 4x4m': 'نطاطية القلعة 4×4 متر',
  'bubbles house 4x4m': 'بابلز هاوس 4×4 متر',
  'ball pool slide 4x4m': 'زحليقة مع مسبح كرات 4×4 متر',
  'face painting (40 kids)': 'رسم على الوجه (40 طفل)',
  'cotton candy (40 kids)': 'كوتن كاندي (40 طفل)',
  'cotton candy (20 kids)': 'كوتن كاندي (20 طفل)',
  'popcorn (40 kids)': 'بوب كورن (40 طفل)',
  'popcorn (20 kids)': 'بوب كورن (20 طفل)',
  'ice cream (40 kids)': 'آيس كريم (40 طفل)',
  'hot chocolate (40 kids)': 'هوت شوكليت (40 طفل)',
  'welcoming stand': 'ستاند الترحيب',
  'main balloon backdrop': 'ستاند البالونات الرئيسي',
  'themed tables & chairs for 20 kids': 'طاولات وكراسي بالثيم لـ20 طفل',
  'tables & chairs for 15 kids': 'طاولات وكراسي لـ15 طفل',
  '10 giveaways': '10 توزيعات',
  '10 game prizes': '10 جوائز للألعاب',
  'music speaker': 'سماعة موسيقى',
  '1 cake stand': 'ستاند كيك واحد',
  '2 cake stands': 'ستاندين كيك',
  '15 pink robes with stand': '15 روب وردي مع ستاند',
  'kids manicure': 'مناكير للأطفال',
  'kids pedicure': 'بديكير للأطفال',
  'braid corner': 'ركن الضفائر',
  'spa tables & essentials': 'طاولات السبا ومستلزماتها',
  'foam machine': 'جهاز الفوم',
  'instant photography (10 prints)': 'تصوير فوري (10 صور مطبوعة)',
  'inflatable movie screen 3x4m': 'شاشة سينما قابلة للنفخ 3×4 متر',
  'projector + speaker': 'بروجكتر + سماعة',
  '10 bean bags + tables + lights': '10 بين باغ + طاولات + إضاءة',
};

/** Arabic labels for the Themes filter chips (catalogue themeTags are English). */
export const THEME_TAG_AR: Record<string, string> = {
  All: 'الكل',
  Princess: 'أميرات',
  Characters: 'شخصيات',
  Sports: 'رياضة',
  Cars: 'سيارات',
  Animals: 'حيوانات',
  Fantasy: 'خيال',
  Cute: 'كيوت',
  Adventure: 'مغامرات',
  Girls: 'بنات',
  Boys: 'أولاد',
  Neutral: 'للجميع',
};
export const themeTagName = (en: string, ar: boolean): string => (ar ? (THEME_TAG_AR[en] ?? en) : en);
export const itemNameAr = (en: string, ar: boolean): string =>
  (ar ? (PKG_ITEM_AR[String(en ?? '').trim().toLowerCase()] ?? en) : en);

/** Arabic package name keyed by the ENGLISH display name (for places that only
 *  have the stored name string, e.g. MyEvent/receipts, not the package id). */
export const PKG_NAME_AR: Record<string, string> = {
  'golden birthday package': 'باقة عيد الميلاد الذهبية',
  'silver birthday package': 'باقة عيد الميلاد الفضية',
  'bronze birthday package': 'باقة عيد الميلاد البرونزية',
  'spa birthday package': 'باقة سبا للأطفال',
  'summer birthday package': 'باقة عيد الميلاد الصيفية',
  'movie night package': 'باقة ليلة السينما',
  'gender reveal package': 'باقة الجندر ريفيل',
  'twinkle package': 'باقة توينكل',
  'teddy bear package': 'باقة تيدي بير',
};
export const pkgNameByEn = (en: string | null | undefined, ar: boolean): string => {
  const s = String(en ?? '');
  return ar ? (PKG_NAME_AR[s.trim().toLowerCase()] ?? s) : s;
};

export const pkgName = (id: string, en: string, ar: boolean): string => (ar ? (PKG_AR[id]?.name ?? en) : en);
export const pkgCapacity = (id: string, en: string, ar: boolean): string => (ar ? (PKG_AR[id]?.capacity ?? en) : en);
export const pkgTag = (id: string, en: string, ar: boolean): string => (ar ? (PKG_AR[id]?.tag ?? en) : en);

/** Owner-chosen package order: cheapest tier first (Bronze), then specials. */
export const PKG_SORT = ['bronze', 'silver', 'golden', 'summer', 'spa', 'movie'];
/** The package shown first and highlighted, so visitors see the entry price first (owner, 7 Dec). */
export const FIRST_PKG_ID = 'bronze';
export const sortPackages = <T extends { id: string }>(list: readonly T[]): T[] =>
  [...list].sort((a, b) => (PKG_SORT.indexOf(a.id) + 1 || 99) - (PKG_SORT.indexOf(b.id) + 1 || 99));
