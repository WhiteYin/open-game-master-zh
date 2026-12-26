// A reader's card, the intent sent to the table and the chronicle after
// refresh should all mean the same thing, including when the pack is offline.
import assert from "node:assert/strict";
import { register } from "node:module";
import { readFileSync } from "node:fs";

register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/zh-catalog.ts");
const { deriveHand, FRESH_TURN } = await import("../src/lib/battlemap/hand.ts");
const { reactionCards } = await import("../src/lib/battlemap/hand-react.ts");
const { translate } = await import("../src/lib/messages-logic.ts");
const { cardDisplayName } = await import("../src/lib/battlemap/hand-display.ts");
const { composeSentence, composeDisplaySentence, intentBody } = await import("../src/lib/battlemap/hand-play.ts");
const { playedSentenceWords } = await import("../src/lib/battlemap/played-sentence-words.ts");
const { TRIGGERED_COUNTERS, triggerSpecFor } = await import("../src/lib/srd/trigger-table.ts");
const { factFor } = await import("../src/lib/battlemap/hand-spells.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const t = Object.assign((key, vars) => translate("zh", key, vars), { locale: "zh" });

function sheet(overrides = {}) {
  return {
    id: "s1", campaignId: "c1", userId: "u1", libraryCharacterId: null,
    name: "小林", race: "human", class: "fighter", subclass: "", background: "", alignment: "", gender: "",
    level: 4, xp: 0,
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 10 },
    maxHp: 36, currentHp: 36, tempHp: 0, ac: 16, acOverride: false, speed: 30,
    hitDice: { die: "d10", total: 4, spent: 0 }, classes: [], hitDicePools: null,
    proficiencies: { saves: ["str", "con"], skills: ["athletics"], expertise: [], languages: [], tools: [], armor: [], weapons: ["simple", "martial"] },
    equipment: [], gold: 0, copper: 0, feats: [], features: [], spellcasting: null,
    conditions: [], conditionMeta: {}, resources: {}, wildShape: null, pets: [], exhaustion: 0,
    deathSaves: null, concentratingOn: null, portrait: null, notes: "", backstory: "",
    isCompanion: false, companionKind: null, personality: "", createdAt: "", updatedAt: "",
    ...overrides,
  };
}


function readable(value, where) {
  if (!value) return;
  assert.doesNotMatch(value, /[a-z]{3,}|\{\w+\}/i, `${where}: ${value}`);
}

function check(card, choices = {}, aim = null) {
  assert.ok(card);
  const label = cardDisplayName(card, "zh");
  for (const part of [label, card.rules, card.resource, card.dice, card.roll, card.disabled, card.targetWords, card.prompt]) {
    readable(part, card.id);
  }
  for (const option of card.choice?.options ?? []) {
    readable(option.label, card.id);
    readable(option.note, card.id);
  }
  const sent = composeSentence(card, aim, [], choices);
  const display = composeDisplaySentence(card, aim, [], choices, t, "zh");
  const intent = intentBody(card, aim, [], choices);
  readable(display, card.id);
  const read = playedSentenceWords(t, "zh", sent, intent);
  readable(read, sent);
  return { label, sent, display, intent, read };
}

const spells = ["Fireball", "Magic Missile", "Shield", "Hold Person", "Witch Bolt"];
const magic = {
  ability: "int", slots: { 1: { max: 4, used: 0 }, 2: { max: 3, used: 0 }, 3: { max: 3, used: 0 } },
  prepared: spells, spellbook: spells, cantrips: ["Fire Bolt"], known: [],
};
const ring = {
  name: "Ring of Spell Storing", attuned: true, equipped: true, qty: 1,
  storedSpells: ["Shield", "Fireball"].map((spell) => ({
    spell, level: spell === "Fireball" ? 3 : 1, attackBonus: 7, saveDc: 15, abilityMod: 4, by: "法师",
  })),
};
const equipment = [
  ring,
  { name: "Spell Scroll (Fireball)", qty: 1, spell: "Fireball", tags: ["consumable", "scroll", "carried"] },
  { name: "Wand of Magic Missiles", attuned: true, equipped: true, qty: 1, charges: 2 },
  { name: "Staff of Fire", attuned: false, qty: 1, charges: 0 },
];
const caster = sheet({ class: "wizard", level: 14, spellcasting: magic, equipment, feats: ["War Caster", "Telekinetic"] });
const cards = (hero, options = {}) => deriveHand(hero, FRESH_TURN, options, t, "zh");
const wizard = cards(caster);
const by = (id) => wizard.find((c) => c.id === id);
const goblin = { name: "Goblin", kind: "enemy", id: "foe" };
for (const card of wizard.filter((c) => c.id.startsWith("spell:"))) {
  const { sent, read, intent } = check(card, {}, card.target === "enemy" ? goblin : null);
  if (card.fromItem) {
    assert.ok(sent.includes(intent.item));
    assert.ok(read);
    assert.ok(!read.includes(intent.item));
  }
}
const stored = by("spell:ring:ring of spell storing:fireball");
assert.match(stored.rules, /法术储存戒指.*不消耗法术位/);
assert.match(stored.dice, /8d6.*火焰.*敏捷/);
assert.equal(stored.intent.item, ring.name);
assert.equal(stored.save.dc, 15);
assert.match(by("spell:item:staff of fire:fireball").disabled, /火焰法杖.*同调/);
assert.match(by("spell:witch bolt").description, /1d12/);
readable(by("spell:witch bolt").description, "offline");
assert.match(check(by("basic:ready"), { choice: "Fireball", trigger: "地精冲过来" }).display, /火球术/);
const hero = sheet({ class: "warlock", features: [{ name: "Pact Boon: Pact of the Blade", source: "choice", description: "" }] });
const pact = check(cards(hero).find((c) => c.id === "feature:pact-of-the-blade"), { choice: "Rapier" });
assert.match(pact.display, /刃之契约.*刺剑/);
assert.equal(pact.display, pact.read);
assert.match(pact.sent, /Pact of the Blade \(Rapier\)/);
assert.equal(pact.intent.variant, "Rapier");
assert.equal(contentName("weapons", "Pact Rapier", "zh"), "契约刺剑");
assert.equal(contentName("items", "Spell Scroll (My Custom Spell)", "zh"), "Spell Scroll (My Custom Spell)");
const war = check(by("feature:war-caster"), { choice: "Fire Bolt" });
assert.equal(war.read, war.display);
assert.match(war.sent, /War Caster \(Fire Bolt\)/);
const shove = check(by("feature:telekinetic"), {}, goblin);
assert.equal(shove.display, shove.read);
assert.equal(shove.intent.targetId, goblin.id);
assert.equal(shove.intent.targetName, "Goblin");

for (const [key, spell] of [["restrained", "Web"], ["dancing", "Irresistible Dance"], ["mazed", "Maze"]]) {
  const held = sheet({ conditions: [key], conditionMeta: { [key]: { spell } } });
  const result = check(cards(held).find((c) => c.id === "basic:escape"));
  assert.equal(result.display, result.read);
  assert.match(result.display, /挣脱「/);
  assert.ok(result.sent.includes(spell));
}

const hit = {
  id: "hit", characterId: caster.id, hit: true, damage: 9, attack: "Shortsword",
  attacker: "Goblin", attackerId: goblin.id, answered: [], source: "attack", type: "piercing",
};
const reactions = reactionCards(t, { ...caster, conditions: ["mantle's stride", "bastion of law (2d8)"] }, FRESH_TURN, [hit], []);
assert.ok(reactions.some((c) => c.id.startsWith("reaction:ring:")));
assert.ok(reactions.some((c) => c.id.startsWith("reaction:bastion-of-law:")));
for (const card of reactions) check(card);
for (const id of TRIGGERED_COUNTERS) {
  const spec = triggerSpecFor(id, { counterId: id });
  if (spec) readable(t(spec.what), id);
}

// A localized reading can have completely different prose without changing
// the original parser inputs, target, spell slot or dice.
const source = factFor("Witch Bolt", {});
const reading = { locale: "zh", desc: "巫术箭的本地说明", higherLevel: "升环说明" };
const book = { spells: { "witch bolt": { ...source, reading } } };
const spell = cards(caster, book).find((c) => c.id === "spell:witch bolt");
const original = deriveHand(caster, FRESH_TURN, book).find((c) => c.id === spell.id);
assert.match(spell.description, /本地说明[\s\S]*升环说明/);
assert.ok(original.description.includes(source.desc));
for (const field of ["intent", "toHit", "damage", "target", "cost", "save"]) assert.deepEqual(spell[field], original[field], field);
const authored = JSON.parse(readFileSync(new URL("../src/lib/srd/authored-spells.json", import.meta.url), "utf8"));
for (const row of authored.spells) {
  for (const part of [row.desc, row.higher_level]) if (part) readable(t(part), row.name);
}
const { attackNote } = await import("../src/lib/battlemap/hand-attack-lines.ts");
for (const [note, expected] of [
  ["Archery: +2 to hit", /箭术.*命中.*\+2/],
  ["Martial Arts: 1d6 with DEX", /武艺.*1d6/],
  ["Two-Weapon Fighting: off-hand keeps its modifier", /双武器.*副手/],
  ["Bless: +1d4 to the attack roll", /祝福.*\+1d4/],
  ["Dueling: +2 damage", /\+2.*伤害/],
]) {
  const zh = attackNote(note, t);
  readable(zh, note);
  assert.match(zh, expected);
  assert.equal(attackNote(note, (key) => key), `${note}.`);
}
assert.equal(attackNote("My custom item: +2 to hit", t).includes("My custom item"), true);

console.log("test-zh-hand-actions: spells, reactions, item casts, ready, escape and feature actions passed");
