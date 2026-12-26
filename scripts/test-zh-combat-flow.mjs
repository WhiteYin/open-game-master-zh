// Exercise the same display functions as the hand, map, chronicle and level
// dialog. Their inputs remain the English identifiers the engine understands.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/zh-catalog.ts");
const { entryRerollNotes } = await import("../src/lib/dice.ts");
const { playedSentenceWords } = await import("../src/lib/battlemap/played-sentence-words.ts");
const { spellSupportFor, spellSupportWord } = await import("../src/lib/srd/spell-support.ts");
const { translate } = await import("../src/lib/messages-logic.ts");
const { combatantName, classFeatureName, contentName, subclassName } = await import("../src/lib/content/names.ts");
const { conditionNote } = await import("../src/lib/battlemap/condition-notes.ts");
const { conditionWord } = await import("../src/lib/battlemap/hand-display.ts");
const { SPELL_GLYPHS, spellGlyphLabel, spellTargetWords } = await import("../src/lib/battlemap/spell-glyph-logic.ts");
const { characterStageRows } = await import("../src/lib/battlemap/view-stage.ts");
const { levelProgressionRows } = await import("../src/app/characters/builder/levelProgression.ts");
const { composeSentence, composeDisplaySentence, intentBody } = await import("../src/lib/battlemap/hand-play.ts");
const { handTargets, actionTargets } = await import("../src/app/campaigns/[campaignId]/handTargets.ts");
const { forPlayers } = await import("../src/lib/language/player-text.ts");
const { MECH_OVERRIDES } = await import("../src/lib/srd/spell-mech-overrides.ts");
const { CONDITION_EFFECTS } = await import("../src/lib/srd/condition-effects.ts");
const { SRD_CLASSES } = await import("../src/lib/srd/index.ts");
const { CUSTOM_CLASSES } = await import("../src/lib/classes/index.ts");
const { describeGrantT, multiclassGrantsFor } = await import("../src/lib/srd/multiclass.ts");
const { classSpellGrants } = await import("../src/lib/srd/class-spell-grants.ts");
const { classFeaturesFor, subclassNamesFor } = await import("../src/lib/srd/features.ts");
const { filterCards, groupHand, NO_FILTER, sectionLine } = await import("../src/lib/battlemap/hand-groups.ts");
const { anyListTiles, spellPickRooms } = await import("../src/lib/srd/any-list-picks-logic.ts");
const { attackParts, featureParts } = await import("../src/lib/roll-parts.ts");
const { rollWords } = await import("../src/lib/roll-words.ts");
const { personsNoteWords } = await import("../src/lib/roll-labels.ts");
const t = Object.assign((key, vars) => translate("zh", key, vars), { locale: "zh" });
const english = Object.assign((key, vars) => translate("en", key, vars), { locale: "en" });

function localized(s, where) {
  assert.match(s, /\p{Script=Han}/u, where + " → " + s);
  assert.doesNotMatch(s, /[a-z_]{3,}|\{\w+\}/i, where + " → " + s);
}

const goblin = { kind: "enemy", name: "Goblin 2", id: "foe" };
assert.equal(combatantName(goblin, "zh"), "地精 2");
assert.equal(combatantName(goblin, "en"), "Goblin 2");
assert.equal(combatantName({ kind: "pc", name: "Goblin" }, "zh"), "Goblin");
assert.equal(combatantName({ kind: "enemy", name: "Captain Wren 2" }, "zh"), "Captain Wren 2");
assert.equal(combatantName({ kind: "enemy", name: "someone unseen" }, "zh"), "某个看不见的人");
assert.equal(combatantName({ kind: "pc", name: "the enemy" }, "zh"), "the enemy");
const single = "I cast Magic Missile at 地精 (3 darts) using a level 1 slot.";
const intent = { card: "spell", spell: "Magic Missile", targetName: "地精", targetKind: "enemy", shares: [{ id: "foe", name: "地精", count: 3 }] };
const played = playedSentenceWords(t, "zh", single, intent);
localized(played, "single recipient");
assert.match(played, /1 环法术位.*地精.*3 枚飞弹.*魔法飞弹/);
assert.equal(playedSentenceWords(t, "zh", single, null), null);
assert.equal(playedSentenceWords(t, "zh", single.replace("3 darts", "2 darts"), intent), null);
assert.equal(playedSentenceWords(english, "en", single, intent), null);
assert.match(entryRerollNotes("1d20r1+3", t)[0], /d20.*1 点.*重掷一次/);
assert.match(entryRerollNotes("2d20kh1r1", t)[0], /只能选其中一枚/);
assert.match(entryRerollNotes("2d6r2+3", t)[0], /d6.*2 点或更低/);
assert.deepEqual(entryRerollNotes("1d20r1+3", english), entryRerollNotes("1d20r1+3"));
for (const name of ["Light", "Wish", "Teleport", "Detect Thoughts", "Dimension Door", "Time Stop"]) {
  const support = spellSupportFor(name);
  const { manual } = support;
  localized(t(spellSupportWord(support)), name);
  localized(t(manual), name);
  assert.deepEqual(t(manual).match(/\d+d\d+/g), manual.match(/\d+d\d+/g));
}
const enemy = { ...goblin, health: "unhurt", status: "alive", conditions: ["witch bolt"] };
const [target] = handTargets(t, [enemy], [], undefined, undefined);
assert.equal(target.name, "地精 2");
assert.match(target.note, /巫术箭/);
assert.deepEqual(target.conditions, ["witch bolt"]);
assert.equal(conditionWord("bardic inspiration (d8)", t, "zh"), "诗人激励 (d8)");
const { aim, choices } = actionTargets([enemy], target, { shares: [{ id: "foe", name: "地精 2", count: 1 }] });
assert.equal(aim.name, "Goblin 2");
assert.equal(target.name, "地精 2");
assert.equal(choices.shares[0].name, "Goblin 2");
const player = { id: "pc", name: "Goblin", kind: "ally" };
assert.equal(actionTargets([enemy], player, {}).aim, player);
const missile = {
  id: "spell:magic-missile", name: "Magic Missile", cost: "action", target: "enemy", options: [],
  intent: { card: "spell", spell: "Magic Missile", slotLevel: 1 },
  shares: { count: 3, stack: true, unit: "dart" },
};
const cards = [
  { ...missile, level: 1, damageType: "force" },
  { ...missile, id: "spell:fireball", name: "Fireball", level: 3, damageType: "fire" },
  { ...missile, id: "spell:shield", name: "Shield", level: 1 },
  { ...missile, id: "spell:sleep", name: "Sleep", level: 1, condition: "unconscious" },
];
const find = (query) => filterCards(cards, { ...NO_FILTER, query }, t).map((card) => card.name);
assert.deepEqual(find("飞弹"), ["Magic Missile"]);
assert.deepEqual(find("火球"), ["Fireball"]);
assert.deepEqual(find("火焰"), ["Fireball"]);
assert.deepEqual(find("missi"), ["Magic Missile"]);
assert.deepEqual(find("昏迷"), ["Sleep"]);
assert.equal(sectionLine(groupHand(cards, null, t).groups[0], t), "1环 3 · 3环 1");
assert.equal(sectionLine(groupHand(cards, null).groups[0]), "L1 3 · L3 1");
const logged = composeSentence(missile, aim);
assert.equal(logged, "I cast Magic Missile at Goblin 2 (3 darts) using a level 1 slot.");
const action = intentBody(missile, aim);
assert.equal(action.targetName, "Goblin 2");
assert.equal(action.targetId, enemy.id);
const display = composeDisplaySentence(missile, target, [], {}, t, "zh");
assert.equal(playedSentenceWords(t, "zh", logged, action), display);
assert.match(display, /地精 2（3 枚飞弹）/);
const stage = characterStageRows({ id: "hero", currentHp: 6, conditions: [], concentratingOn: "Witch Bolt", exhaustion: 3 }, () => null, t);
assert.match(stage.find((row) => row.id === "concentrating").label, /巫术箭/);
localized(stage.find((row) => row.id === "exhaustion").note, "exhaustion");
const levels = levelProgressionRows({ classId: "cleric", subclass: "Life Domain", level: 2, baseAbilities: null, asiSlotLevels: [], asiChoices: [] }, t, "zh");
assert.match(levels[0].subclass.pick, /生命领域/);
assert.match(levels[1].features.join(" "), /引导神力.*驱散亡灵.*维持生命/);
const effect = conditionNote("witch bolt", { spell: "Witch Bolt", source: "caster" }, () => "Sera", "foe", t);
assert.match(effect.source, /Sera.*巫术箭/);
assert.equal(conditionWord("homebrew effect", t, "zh"), "homebrew effect");

const parts = attackParts({ name: "Rapier", base: "Rapier" }, goblin);
const raw = rollWords(english, parts);
assert.match(raw, /Rapier vs Goblin 2/);
assert.match(rollWords(t, parts), /刺剑.*地精 2/);
assert.match(rollWords(t, featureParts("Second Wind")), /回气/);
const roll = { id: "roll", characterId: "kestra", kind: "attack", requestedBy: "dm", detail: raw, parts };
const line = "Kestra rolls to hit (" + raw + "). Goblin 2 falls.";
const note = personsNoteWords(t, line, [roll], () => "Kestra");
assert.match(note, /Kestra.*刺剑.*地精 2.*地精 2.*倒下/);
assert.equal(personsNoteWords(t, line, [], () => "Kestra"), line);
assert.equal(personsNoteWords(t, "My custom scene", [roll], () => "Kestra"), "My custom scene");
assert.equal(rollWords(english, parts), raw);

for (const glyph of SPELL_GLYPHS) {
  if (glyph !== "unknown") localized(spellGlyphLabel(glyph, t), glyph);
}
for (const unit of ["dart", "ray", "beam", "creature"]) {
  localized(spellTargetWords({ target: "enemy", shares: { count: 3, unit } }, t), unit);
}
assert.equal(spellTargetWords({ target: "enemy" }, t), "一个生物");
assert.equal(spellTargetWords({ target: "enemy" }), "1 creature");
for (const row of Object.values(MECH_OVERRIDES)) {
  // Mechanics may contain only engine instructions, deliberately omitted
  // from the player-facing note.
  const note = forPlayers(row.note ?? "");
  if (note) localized(t(note), row.note);
}
for (const row of CONDITION_EFFECTS) {
  const summary = forPlayers(row.summary?.trim() ?? "");
  if (summary) localized(t(summary), row.summary);
}
for (const klass of [...SRD_CLASSES, ...CUSTOM_CLASSES]) {
  localized(describeGrantT(t, multiclassGrantsFor(klass.id)), klass.id);
  localized(contentName("classes", klass.name, "zh"), klass.name);
  const features = new Set();
  for (const sub of ["", ...subclassNamesFor(klass.id)]) {
    if (sub) localized(subclassName(klass.id, sub, "zh"), sub);
    for (const feature of classFeaturesFor(klass.id, sub, 20)) features.add(feature.name);
  }
  for (const name of features) {
    const shown = classFeatureName(klass.id, name, "zh");
    localized(shown.replace(/\b(?:[IXV]+|STR|INT|WIS|DEX|CON|CHA)\b/g, ""), name);
  }
}
const grantsAt = (level) => classSpellGrants({ classId: "bard", level, subclass: "", features: [] });
const group = spellPickRooms({
  grants: grantsAt(10), before: grantsAt(9), keptOff: 0, spells: 2, cantrips: 1, picks: [],
  own: "吟游诗人", maxLevel: 5, t, featureLabel: (name) => classFeatureName("bard", name, "zh"),
}).group;
assert.equal(group.feature, "Magical Secrets");
localized(group.featureLabel, "Magical Secrets");
localized(group.title, "Magical Secrets");
localized(group.hint, "Magical Secrets");
assert.match(group.title, /2/);
assert.match(group.hint, /5 环/);
const selection = {
  group, pool: [{ name: "Fireball", level: 3 }], picks: ["Fireball"],
  held: () => false, elsewhere: () => null, refusal: () => null,
};
assert.equal(anyListTiles({ ...selection, t })[0].note, "新学会");
assert.equal(anyListTiles(selection)[0].note, "New");
console.log("test-zh-combat-flow: hand, rolls, conditions, multiclass and spell choices passed");
