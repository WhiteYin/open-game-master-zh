// The client uses this list to avoid fetching translations a language
// does not ship. Loaders stay server-side in publication-catalogs.ts.
export const publicationLocales = ["ru", "zh"] as const;
export type PublicationLocale = (typeof publicationLocales)[number];
export const chineseBooks = [
  "classes", "archetypes", "spells", "items", "monsters",
  "conditions", "races", "backgrounds", "feats", "hazards",
] as const;
export function hasPublicationCatalog(locale: string, kind?: string): locale is PublicationLocale {
  // Don't replace existing local help with a network fetch for untranslated books.
  if (locale === "zh" && kind && !chineseBooks.some(book => book === kind)) return false;
  return publicationLocales.some(code => code === locale);
}
