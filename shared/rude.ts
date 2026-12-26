// Hides swear words and insults. A short list works at once, also on live captions; the AI adds what it finds in any language.
/** Common ones only, matched as whole words, so "đĩa" and "class" stay as they are. */
const COMMON = [
  'địt', 'đụ', 'đéo', 'lồn', 'cặc', 'buồi', 'đĩ', 'đm', 'đmm', 'đcm', 'dcm', 'đkm', 'vcl', 'vkl', 'vãi lồn', 'clgt', 'cmm', 'óc chó', 'thằng chó', 'đồ chó', 'đồ ngu', 'ngu ngốc', 'thằng ngu', 'con ngu', 'mẹ mày', 'bố mày', 'mất dạy', 'khốn nạn',
  'fuck', 'fucks', 'fucked', 'fucker', 'fucking', 'motherfucker', 'shit', 'shitty', 'bullshit', 'bitch', 'bitches', 'asshole', 'bastard', 'dick', 'dickhead', 'cunt', 'slut', 'whore', 'stfu', 'idiot', 'idiots', 'moron', 'dumbass',
];

/** What the AI says about a remark. */
export interface Tone {
  /** Swear words and insults, as they are written in the remark and in its translations. */
  rude: string[];
  /** Aimed at a person, not at an idea. */
  attack: boolean;
}

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');

/** Returns a function that writes "f•••" for every rude word: the common ones and the ones given. */
export function masker(found: Iterable<string>): (text: string) => string {
  const words = [...new Set([...COMMON, ...found].map((w) => w.normalize('NFC').trim()).filter((w) => w.length > 1))].sort((a, b) => b.length - a.length);
  // Scripts without spaces between words have no word edges to look for.
  const spaced = words.filter((w) => !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u.test(w));
  const dense = words.filter((w) => !spaced.includes(w));
  const pattern = new RegExp([`(?<![\\p{L}\\p{M}\\p{N}])(?:${spaced.map(escape).join('|')})(?![\\p{L}\\p{M}\\p{N}])`, ...dense.map(escape)].join('|'), 'giu');
  return (text) => text.normalize('NFC').replace(pattern, (word) => `${[...word][0]}•••`);
}
