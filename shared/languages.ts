// The languages a person can choose to speak and read. Vietnamese and English are always written, every other one when somebody in the room reads it.
/** code: [name in the language itself, name in English, code for speech recognition, usual country] */
const LANGUAGES = {
  vi: ['Tiếng Việt', 'Vietnamese', 'vi-VN', 'vn'],
  en: ['English', 'English', 'en-US', ''],
  am: ['አማርኛ', 'Amharic', 'am-ET', 'et'],
  ar: ['العربية', 'Arabic', 'ar-EG', ''],
  bn: ['বাংলা', 'Bengali', 'bn-BD', 'bd'],
  de: ['Deutsch', 'German', 'de-DE', 'de'],
  es: ['Español', 'Spanish', 'es-ES', ''],
  fa: ['فارسی', 'Persian', 'fa-IR', 'ir'],
  fil: ['Filipino', 'Filipino', 'fil-PH', 'ph'],
  fr: ['Français', 'French', 'fr-FR', ''],
  hi: ['हिन्दी', 'Hindi', 'hi-IN', 'in'],
  id: ['Bahasa Indonesia', 'Indonesian', 'id-ID', 'id'],
  it: ['Italiano', 'Italian', 'it-IT', 'it'],
  ja: ['日本語', 'Japanese', 'ja-JP', 'jp'],
  kk: ['Қазақша', 'Kazakh', 'kk-KZ', 'kz'],
  km: ['ខ្មែរ', 'Khmer', 'km-KH', 'kh'],
  ko: ['한국어', 'Korean', 'ko-KR', 'kr'],
  lo: ['ລາວ', 'Lao', 'lo-LA', 'la'],
  mn: ['Монгол', 'Mongolian', 'mn-MN', 'mn'],
  ms: ['Bahasa Melayu', 'Malay', 'ms-MY', 'my'],
  my: ['မြန်မာ', 'Burmese', 'my-MM', 'mm'],
  ne: ['नेपाली', 'Nepali', 'ne-NP', 'np'],
  nl: ['Nederlands', 'Dutch', 'nl-NL', 'nl'],
  pl: ['Polski', 'Polish', 'pl-PL', 'pl'],
  pt: ['Português', 'Portuguese', 'pt-BR', ''],
  ru: ['Русский', 'Russian', 'ru-RU', ''],
  sw: ['Kiswahili', 'Swahili', 'sw-KE', ''],
  th: ['ไทย', 'Thai', 'th-TH', 'th'],
  tr: ['Türkçe', 'Turkish', 'tr-TR', 'tr'],
  uk: ['Українська', 'Ukrainian', 'uk-UA', 'ua'],
  ur: ['اردو', 'Urdu', 'ur-PK', 'pk'],
  uz: ['Oʻzbekcha', 'Uzbek', 'uz-UZ', 'uz'],
  zh: ['中文', 'Chinese (Simplified)', 'cmn-Hans-CN', 'cn'],
} as const;

export type Lang = keyof typeof LANGUAGES;
/** The two languages of the buttons and menus, which are also always written on the board. */
export type UiLang = 'vi' | 'en';

export const LANGS = Object.keys(LANGUAGES) as [Lang, ...Lang[]];
export const isLang = (code: string): code is Lang => Object.hasOwn(LANGUAGES, code);
export const nativeName = (lang: Lang): string => LANGUAGES[lang][0];
export const englishName = (lang: Lang): string => LANGUAGES[lang][1];
export const speechCode = (lang: Lang): string => LANGUAGES[lang][2];
export const usualCountry = (lang: Lang): string => LANGUAGES[lang][3];
export const uiLang = (lang: Lang): UiLang => (lang === 'vi' ? 'vi' : 'en');

/** A language code as a model may write it ("kk-KZ", "tl"), or `usual` when it is not one of ours. */
export function toLang(code: string, usual: Lang): Lang {
  const short = code.trim().toLowerCase().split(/[-_]/)[0];
  const known = short === 'tl' ? 'fil' : short === 'cmn' ? 'zh' : short;
  return isLang(known) ? known : usual;
}

/** A text in Vietnamese, in English, and in the other languages people in the room read. */
export interface Texts {
  textVi: string;
  textEn: string;
  more: Partial<Record<Lang, string>>;
}

/** The text in one language. English stands in until a translation is there. */
export const textIn = (item: Texts, lang: Lang): string =>
  (lang === 'vi' ? item.textVi : lang === 'en' ? item.textEn : item.more[lang]) || item.textEn;

/** Puts what was really said or typed in the place of its own language. */
export const withOriginal = (texts: Texts, lang: Lang, original: string): Texts =>
  lang === 'vi' ? { ...texts, textVi: original } : lang === 'en' ? { ...texts, textEn: original } : { ...texts, more: { ...texts.more, [lang]: original } };
