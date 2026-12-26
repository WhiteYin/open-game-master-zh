import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { chineseBooks, hasPublicationCatalog, type PublicationLocale } from "./publication-locales";
import type { ReadingRecord } from "./published-reading-logic";
import { publicationReaders } from "./published-text";
import { russianEntries, russianEntry, russianFeatures } from "./russian-text";

// Keep bulk readings out of the client and the JS compiler. Only the fixed
// book list supplies paths. publicationReaders caches each book on first use.
async function chineseBook(kind: typeof chineseBooks[number]) {
  const file = join(process.cwd(), "src/lib/content/reading-zh/books", kind + ".json");
  const table: Record<string, ReadingRecord> = JSON.parse(await readFile(file, "utf8"));
  // A reviewed paragraph wins over the machine draft for that exact source.
  const reviewed = kind === "classes" ? (await import("./reading-zh/classes.json")).default
    : kind === "archetypes" ? (await import("./reading-zh/archetypes.json")).default : {};
  for (const [key, record] of Object.entries<ReadingRecord>(reviewed)) {
    const draft = table[key];
    const rest = draft?.fields.filter(f => !record.fields.some(r =>
      f.source === r.source && JSON.stringify(f.path) === JSON.stringify(r.path))) ?? [];
    table[key] = { ...draft, ...record, fields: [...record.fields, ...rest] };
  }
  return { default: table };
}

const catalogs: Record<PublicationLocale, ReturnType<typeof publicationReaders>> = {
  // Monster action names and text are also parsed as combat rules.
  zh: publicationReaders(Object.fromEntries(chineseBooks.map(kind => [kind, () => chineseBook(kind)])), false),
  ru: { entry: russianEntry, entries: russianEntries, features: russianFeatures },
};

export function publicationCatalog(locale: string) {
  return hasPublicationCatalog(locale) ? catalogs[locale] : undefined;
}
