import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { register } from "node:module";
import { DatabaseSync } from "node:sqlite";

register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/zh-catalog.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
const { classFeatureName, subclassName, contentName } = await import("../src/lib/content/names.ts");
const { describeContentEntry, describeFeature } = await import("../src/lib/help/index.ts");
const { publicationCatalog } = await import("../src/lib/content/publication-catalogs.ts");
const { hasPublicationCatalog } = await import("../src/lib/content/publication-locales.ts");
const { contentReadingData, projectReading } = await import("../src/lib/content/published-reading-logic.ts");
const read = path => JSON.parse(readFileSync(new URL("../src/lib/" + path, import.meta.url), "utf8"));
const core = read("srd/class-features.json").classes;
const more = read("srd/subclasses.json").classes;
const chinese = (text, source) => assert.match(text, /[\u3400-\u9fff]/u, source);

for (const [id, row] of Object.entries(core)) {
  for (const sub of [...(row.subclasses ?? []), ...(more[id] ?? [])]) {
    chinese(subclassName(id, sub.name, "zh"), sub.name);
    assert.equal(subclassName(id, sub.name, "en"), sub.name);
    chinese(translate("zh", sub.desc), sub.name);
    for (const feature of Object.values(sub.levels).flat()) {
      const name = typeof feature === "string" ? feature : feature.n;
      chinese(classFeatureName(id, name, "zh"), name);
    }
  }
  for (const name of Object.values(row.levels).flat()) {
    chinese(classFeatureName(id, name, "zh"), name);
    chinese(describeFeature(id, "", name, "zh"), id + "/" + name);
  }
}
const { kinds, options } = read("srd/options.json");
for (const { label } of Object.values(kinds)) chinese(translate("zh", label), label);
for (const { n, d, req } of options) {
  for (const line of [n, d, req].filter(Boolean)) chinese(translate("zh", line), line);
}
assert.equal(subclassName("cleric", "Life Domain", "zh"), "生命领域");
assert.equal(subclassName("cleric", "Knowledge Domain", "zh"), "知识领域");
assert.equal(subclassName("cleric", "My own domain", "zh"), "My own domain");
const classes = read("content/reading-zh/classes.json");
const archetypes = read("content/reading-zh/archetypes.json");
assert.equal(hasPublicationCatalog("zh", "classes"), true);
assert.equal(hasPublicationCatalog("zh", "archetypes"), true);
assert.equal(publicationCatalog("en"), undefined);
const reader = publicationCatalog("zh");
assert.ok(reader);
const cleric = classes["wotc-srd:cleric"].fields[0].translated;
assert.match(cleric, /准备与施展法术/);
assert.match(cleric, /施法属性/);
assert.match(cleric, /8 \+ 熟练加值 \+ 感知调整值/);
assert.doesNotMatch(cleric, /[a-z]{4}/i);
assert.equal(Object.keys(classes).length, 12);

// A checkout without the optional pack still exercises the bundled tables.
const file = process.env.CONTENT_DB_PATH || "data/content/open5e.sqlite";
if (existsSync(file)) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    for (const [kind, table] of Object.entries({ classes, archetypes })) {
      for (const row of db.prepare("SELECT * FROM " + kind).all()) {
        const { slug, document_slug: documentSlug, name } = row;
        if (kind === "archetypes") chinese(subclassName(row.class_slug, name, "zh"), name);
        if (!table[documentSlug + ":" + slug]) continue;
        const entry = { source: "open5e", name, documentSlug, slug, data: JSON.parse(row.data_json) };
        const original = entry.data.desc;
        const detail = await reader.entry(kind, entry);
        const [option] = await reader.entries(kind, [entry]);
        for (const result of [detail, option]) {
          assert.equal(result.data.desc, original);
          const text = describeContentEntry(contentReadingData(result));
          chinese(text, name);
          if (slug === "cleric") assert.match(text, /准备与施展法术/);
        }
        assert.equal(entry.data.desc, original);
        const changed = { ...entry, data: { desc: original + " edited" } };
        assert.equal(contentReadingData(projectReading(changed, table, true)).desc, changed.data.desc);
        const custom = { ...entry, source: "homebrew" };
        assert.equal(projectReading(custom, table, true), custom);
      }
    }
    for (const kind of ["feats", "backgrounds", "conditions", "races"]) {
      for (const row of db.prepare("SELECT name, slug FROM " + kind).all()) {
        chinese(contentName(kind === "races" ? "species" : kind, row, "zh"), row.name);
      }
    }
  } finally {
    db.close();
  }
}
console.log("Chinese character names, descriptions, source matching and fallbacks passed.");
