// Also run with CONTENT_DB_PATH pointing at the pack from the deployed image.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { register } from "node:module";
import { DatabaseSync } from "node:sqlite";

register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/zh-catalog.ts");
const { chineseBooks } = await import("../src/lib/content/publication-locales.ts");
const { publicationCatalog } = await import("../src/lib/content/publication-catalogs.ts");
const { contentReadingData, readingPrinted } = await import("../src/lib/content/published-reading-logic.ts");
const { describeContentEntry } = await import("../src/lib/help/index.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
const t = Object.assign(key => translate("zh", key), { locale: "zh" });
const reader = publicationCatalog("zh");
const chinese = (text, where) => {
  assert.match(text, /\p{Script=Han}/u, where);
  assert.doesNotMatch(text, /<unk>|[a-z]{3,}/i, where);
};
const dice = text => (text.replace(/([a-z])([13]\/day)/g, "$1 $2").toLowerCase().match(/\d*d\d+/g) ?? []).sort();
const numbers = text => (text.replace(/https?:\/\/[^\s)]+|<\/?h[1-6]>/g, "").match(/\d+/g) ?? []).sort();
const at = (data, path) => path.reduce((current, key) => current?.[key], data);
const check = (source, translation, where) => {
  chinese(translation, where);
  // Isolate printing errors to the affected records. "mount1s" is a possessive.
  let original = source;
  if (where.includes("copper-dragon-wyrmling")) original = original.replace("a 1 5-foot cone", "a 15-foot cone");
  if (where === "spells/symbol/desc") original = original.replace("10d 10 necrotic", "10d10 necrotic");
  if (where === "items/esquires-rowels/desc") original = original.replace("mount1s Armor Class", "mount's Armor Class");
  assert.deepEqual(dice(translation), dice(original), where);
  assert.deepEqual(numbers(translation), numbers(original), where);
};
let fields = 0;
// Numbers alone cannot catch reversed exceptions or the wrong turn boundary.
const examples = new Map([
  ["wotc-srd:prone/desc", /5尺.*优势.*更远.*劣势/],
  ["wotc-srd:petrified/desc", /毒素和疾病.*暂停.*无法.*清除/],
  ["wotc-srd:werewolf/damage_immunities", /非魔法攻击.*钝击.*穿刺.*挥砍.*镀银武器除外/],
  ["wotc-srd:hunters-mark/higher_level", /专注8小时.*专注24小时/],
  ["wotc-srd:chill-touch/desc", /下一回合开始.*无法恢复生命值.*不死生物.*下一回合结束.*劣势/s],
  ["odm-expanded:booming-blade/desc", /主动移动.*5尺.*1d8点雷鸣伤害/],
  ["srd-2014:srd_burnt-othur-fumes/desc", /每个回合开始.*重复豁免.*累计成功三次/],
  ["srd-2014:srd_wyvern-poison/desc", /双足飞龙.*24（7d6）点毒素伤害.*成功者伤害减半/],
  ["wotc-srd:trap-falling_net/desc", /束缚.*力量豁免.*倒地.*力量检定.*解救/],
  ["wotc-srd:disease-sewer_plague/desc", /生命骰.*减半.*长休无法恢复生命值.*失败.*增加.*成功.*降低/],
  ["o5e:college-of-skalds/desc", /诗人激励骰.*伤害.*反应.*护甲等级.*这次攻击/s],
  ["wotc-srd:symbol/desc", /10d10点黯蚀伤害/],
  ["toh:esquires-rowels/desc", /先攻检定获得\+1加值.*护甲等级提高2点/],
]);
const divineFury = "The first creature you hit each turn while raging takes an extra 1d6 + half your barbarian level radiant or necrotic damage.";
let copies = 0;
for (const kind of chineseBooks) {
  const file = new URL("../src/lib/content/reading-zh/books/" + kind + ".json", import.meta.url);
  for (const [id, record] of Object.entries(JSON.parse(readFileSync(file, "utf8")))) {
    for (const field of record.fields) {
      const key = id + "/" + field.path.join(".");
      chinese(field.translated, key);
      assert.doesNotMatch(field.translated, /◆[A-Z]{2}◆|【\+?\d+d?\d*】|\d+(?:st|nd|rd|th)\b/, key);
      if (kind === "items") assert.doesNotMatch(field.translated, /\\[nr]/, key);
      if (kind === "spells" && field.path[0] === "duration") assert.doesNotMatch(field.translated, /浓度/, key);
      if (examples.has(key)) {
        assert.match(field.translated, examples.get(key), key);
        examples.delete(key);
      }
      fields++;
    }
    for (const field of record.formFields ?? []) {
      check(field.english, field.translated, id + "/" + field.path.join("."));
      // The reference, workshop and builder read different copies of these rules.
      if (field.english === divineFury) {
        assert.match(field.translated, /狂暴.*每回合.*1d6.*野蛮人.*一半.*光耀.*黯蚀/);
        assert.equal(t(divineFury), field.translated);
        copies++;
      }
      if (id === "wotc-srd:trap-falling_net" && field.path.join(".") === "trap.summary") {
        assert.equal(field.translated, record.fields.find(f => f.path.join(".") === "desc").translated);
      }
    }
  }
}
assert.ok(fields > 70000);
assert.deepEqual([...examples.keys()], []);
assert.equal(copies, 2);

const file = process.env.CONTENT_DB_PATH || "data/content/open5e.sqlite";
if (existsSync(file)) {
  const db = new DatabaseSync(file, { readOnly: true });
  const paths = {
    spells: ["desc", "higher_level", "material", "material_specified", "reaction_condition"],
    items: ["desc", "requires_attunement"],
    monsters: ["desc", "legendary_desc", "actions", "special_abilities", "bonus_actions", "reactions", "legendary_actions"],
    classes: ["desc", "features"], archetypes: ["desc", "features"],
    feats: ["desc", "effects_desc", "benefits", "prerequisite"], conditions: ["desc"],
    races: ["desc", "traits", "age", "vision", "alignment", "languages", "size", "speed_desc", "asi_desc"],
    backgrounds: ["desc", "benefits", "feature", "feature_desc", "suggested_characteristics", "equipment"],
  };
  try {
    for (const [kind, columns] of Object.entries(paths)) {
      let count = 0;
      for (const row of db.prepare("SELECT slug, document_slug, name, data_json FROM " + kind).iterate()) {
        const { slug, document_slug: documentSlug, name } = row;
        const data = JSON.parse(row.data_json);
        const raw = { source: "open5e", name, documentSlug, slug, data };
        const entry = await reader.entry(kind, raw);
        assert.equal(entry.data, data);
        const display = contentReadingData(entry);
        if (["spells", "items", "monsters"].includes(kind)) chinese(contentName(kind, raw, "zh"), name);
        const verify = (value, path) => {
          if (Array.isArray(value)) return value.forEach((child, i) => verify(child, [...path, String(i)]));
          if (value && typeof value === "object") {
            for (const key of ["name", "desc", "description", "text"]) verify(value[key], [...path, key]);
          }
          if (typeof value !== "string" || !/[a-z]/i.test(value)) return;
          const where = kind + "/" + slug + "/" + path.join(".");
          if (["classes", "archetypes"].includes(kind) && path.length === 1) chinese(at(display, path), where);
          else check(value, at(display, path), where);
          count++;
        };
        for (const key of columns) verify(data[key], [key]);
        if (kind === "spells" && slug === "fireball") {
          const text = describeContentEntry(display, undefined, t);
          assert.match(text, /8d6点火焰伤害/);
          assert.match(text, /增加1d6/);
          assert.match(text, /蝙蝠粪/);
          const custom = { ...raw, source: "homebrew" };
          assert.equal(await reader.entry(kind, custom), custom);
          const edited = { ...raw, data: { ...data, desc: "My own spell" } };
          assert.equal(contentReadingData(await reader.entry(kind, edited)).desc, edited.data.desc);
        }
        if (kind === "monsters" && slug === "goblin") {
          const [mechanical] = await reader.entries(kind, [raw], true, true);
          assert.equal(mechanical.data, data);
          const original = { ...data.actions[0], engine: "runs" };
          const block = { source: { name }, actions: [original], traits: [], reactions: [], legendary: [] };
          const localized = readingPrinted(block, entry.reading);
          assert.equal(localized.actions[0].engine, "runs");
          assert.match(localized.actions[0].desc, /近战武器攻击/);
          assert.match(original.desc, /Melee Weapon Attack/);
          original.desc = "Edited";
          assert.equal(readingPrinted(block, entry.reading).actions[0].desc, "Edited");
        }
      }
      console.log(kind, count, "source fields checked");
    }
  } finally {
    db.close();
  }
}
