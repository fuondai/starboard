// Flags come as files, because Windows shows no flag emoji.
const files = import.meta.glob<string>('/../node_modules/flag-icons/flags/4x3/??.svg', { eager: true, query: '?url&no-inline', import: 'default' });
const urls = new Map(Object.entries(files).map(([path, url]) => [path.slice(-6, -4), url]));
/** Groups of countries and reserved codes, which nobody comes from. */
const NOT_COUNTRIES = ['ac', 'cp', 'dg', 'ea', 'eu', 'ic', 'pc', 'ta', 'un', 'xx'];

export const flagUrl = (country: string): string | undefined => urls.get(country);

export const countryName = (country: string, ui: 'vi' | 'en'): string => {
  try {
    return new Intl.DisplayNames([ui], { type: 'region' }).of(country.toUpperCase()) ?? country;
  } catch {
    return country.toUpperCase();
  }
};

export const countries = (ui: 'vi' | 'en'): { code: string; name: string }[] =>
  [...urls.keys()].filter((code) => !NOT_COUNTRIES.includes(code)).map((code) => ({ code, name: countryName(code, ui) }))
    .sort((a, b) => a.name.localeCompare(b.name, ui));
