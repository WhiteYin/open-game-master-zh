import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/zh-catalog.ts");
const { RESOURCE_DEFS } = await import("../src/lib/srd/class-resources.ts");
const { resourceGuidance } = await import("../src/lib/srd/class-resources-fr.ts");
const { formatPrice } = await import("../src/lib/srd/currency.ts");
const { damageTypeWord } = await import("../src/lib/dm/damage-logic.ts");
const { subclassChoiceSummary } = await import("../src/lib/content/subclass-choices.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { owedPickLabel } = await import("../src/lib/srd/owed-choices.ts");
const { parseBook } = await import("../src/lib/rulebook/markdown.ts");

function chinese(value, where) {
  assert.match(value, /\p{Script=Han}/u, where);
  assert.doesNotMatch(value, /[a-z_]{3,}|\{\w+\}/i, where);
}

for (const { id } of RESOURCE_DEFS) chinese(resourceGuidance(id, "zh") ?? "", id);
assert.equal(formatPrice(123, " ", "zh"), "1 金币 2 银币 3 铜币");
assert.equal(formatPrice(123), "1 gp 2 sp 3 cp");
assert.equal(damageTypeWord("piercing", "zh"), "穿刺");
assert.equal(damageTypeWord("custom", "zh"), "custom");
assert.equal(contentName("items", { source: "homebrew", name: "Greataxe" }, "zh"), "Greataxe");
const grants = {
  damageType: "fire", resistances: ["cold", "lightning"],
  skills: ["survival", "animal_handling"], languages: ["Common"],
  spells: { 5: ["Fireball"] },
};
const summary = subclassChoiceSummary(grants, "zh");
chinese(summary, summary);
assert.match(summary, /求生.*驯兽.*火球/);
assert.match(subclassChoiceSummary(grants), /Survival.*Animal Handling.*Fireball/);
for (const line of [
  "2 Ranger skills", "a fighting style", "2 fighting styles",
  "1 Ability Score Improvement (two points, or a feat)",
  "expertise in 2 more proficiencies", "a subclass for Cleric (due at Cleric level 1)",
  "3 still to choose", "1 still to choose and one more humanoid race to pair",
  "Favored Enemy: one more humanoid race to pair",
  "Favored Enemy: 2 to choose and one more humanoid race to pair",
]) {
  assert.equal(owedPickLabel(line, "en"), line);
  chinese(owedPickLabel(line, "zh"), line);
}

// Exercise the rendered chips, not just their translation keys. The second
// plus sign once caused the entire choice to bypass the catalog.
const { createElement } = await import("react");
const { renderToReadableStream } = await import("react-dom/server");
const { LocaleProvider } = await import("../src/lib/locale.tsx");
const { CardText } = await import("../src/app/characters/builder/CardText.tsx");
const { purseViewFor } = await import("../src/app/characters/builder/derivedReasons.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
const t = Object.assign((key, vars) => translate("zh", key, vars), { locale: "zh" });
for (const [text, expected] of [["Choose +1 / +1", "选择 +1 / +1"], ["CON +2", "体质 +2"]]) {
  const stream = await renderToReadableStream(createElement(
    LocaleProvider, { initialLocale: "zh" }, createElement(CardText, { text }),
  ));
  await stream.allReady;
  const rendered = await new Response(stream).text();
  assert.ok(rendered.replaceAll("<!-- -->", "").includes(expected), rendered);
}
const purse = purseViewFor(t, {
  purse: { gold: 0, copper: 0, spentCopper: 0, problems: [], method: "kit" },
  keepsStoredGear: false, backgroundName: "chosen", backgroundPurse: 0,
  classId: "barbarian", className: "Barbarian", table: {},
});
assert.match(purse.source, /所选背景提供 0 金币/);

// Book links and dice must survive translation, even inside sidebars.
const pages = (suffix) => JSON.parse(readFileSync(
  new URL("../src/lib/rulebook/srd-5.1" + suffix + ".json", import.meta.url), "utf8",
)).pages;
const en = pages("");
const zh = pages("-zh");
const anchors = (blocks) => blocks.flatMap((block) => [
  ...(block.anchor ? [block.anchor] : []), ...anchors(block.blocks ?? []),
]);
assert.deepEqual(zh.map(p => p.id), en.map(p => p.id));
for (const [index, page] of zh.entries()) {
  const original = en[index].md;
  assert.deepEqual(anchors(parseBook(page.md)), anchors(parseBook(original)), page.id);
  for (const pattern of [/\d*d\d+/gi, /\]\(page:[^)]+\)/g, /^\|/gm]) {
    assert.deepEqual((page.md.match(pattern) ?? []).sort(), (original.match(pattern) ?? []).sort(), page.id);
  }
  if (page.id !== "legal-information") {
    const visible = page.md.replace(/\{#[a-z0-9-]+\}|\]\(page:[^)]+\)|https?:\/\/\S+/g, "");
    assert.doesNotMatch(visible, /[A-Za-z]{4,}|\{v\d+\}/, page.id);
  }
}
const gear = zh.find(page => page.id === "adventuring-gear");
assert.equal(gear.title, "冒险装备");
assert.match(gear.md, /奥术法器[\s\S]+滚珠.*敏捷豁免/);
assert.doesNotMatch(gear.md, /省钱|节省投球/);
console.log("Chinese dynamic text checked for", RESOURCE_DEFS.length, "resources and", zh.length, "pages.");
