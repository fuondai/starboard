// Meeting IDs look like KTM-4827-QX. Characters that are easy to confuse (0 O 1 I L) are not used.
export const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_DIGITS = '23456789';

export function generateRoomCode(randomInt: (max: number) => number): string {
  const pick = (set: string, n: number) => Array.from({ length: n }, () => set[randomInt(set.length)]).join('');
  return `${pick(CODE_LETTERS, 3)}-${pick(CODE_DIGITS, 4)}-${pick(CODE_LETTERS, 2)}`;
}

/** Accepts any case, spaces, any kind of dash, or a pasted invite link. Returns null if it cannot be a meeting ID. */
export function normalizeRoomCode(input: string): string | null {
  const fromLink = /\/r\/([^/?#\s]+)/i.exec(input);
  const raw = (fromLink ? fromLink[1] : input).toUpperCase().replace(/[\s\-_.\u2010-\u2015\u2212]/g, '');
  const match = new RegExp(`^([${CODE_LETTERS}]{3})([${CODE_DIGITS}]{4})([${CODE_LETTERS}]{2})$`).exec(raw);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
}
