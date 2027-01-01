// Exercise the workshop → learn_spell → GM turn → stored transcript path.
// Use a fresh table and create spells after the published catalogue is warm.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { cleric } from "./lib/enforce-spells.mjs";
import { call as routeCall } from "./lib/enforce-campaign.mjs";
import { call, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-homebrew-spell-outcomes");
const { draftFromCatalog } = await import("../src/app/workshop/homebrew/draft.ts");
const { getCampaignMessage, listRecentMessages } = await import("../src/lib/db/messages.ts");
const { setMemberRealDice } = await import("../src/lib/db/campaigns.ts");
const { listOpenPendingRolls, publicPendingRoll } = await import("../src/lib/db/dm-turns.ts");
const { runTurnRevert } = await import("../src/lib/dm/turn-revert-run.ts");
const { loadContext } = await import("../src/lib/dm/turn-context.ts");
const { sharedSpellOutcomes } = await import("../src/lib/dm/spell-outcomes.ts");
const world = await openWorld({ gameSettings: { ttsEnabled: false, dicePolicy: "real_allowed" } });
const model = await fakeModel();
await model.pointAt(world);
const caster = world.addHero(cleric(5, { name: "Aylin", spellcasting: { prepared: [], cantrips: ["Guidance"] } }));
const kara = world.addHero({ name: "Kara" });
const fish = world.addHero({ name: "Fish" });
const workshop = await world.route("homebrew");
const used = () => world.sheet(caster.id).spellcasting.slots[1].used;
const teach = (spell) => world.invoke("learn_spell", { characterId: caster.id, spell, action: "add" });
const buff = (spell, ...targets) => call("cast_buff", { characterId: caster.id, spell, targetCharacterIds: targets.map((s) => s.id) });
const receipt = (spell, kind, ...targets) => ({ spell, kind, caster: caster.name, targets: targets.map((s) => s.name) });
const missing = (content, intent) => {
  const createdAt = new Date().toISOString();
  return sharedSpellOutcomes(loadContext(world.campaign()), { createdAt }, [], [{ characterId: caster.id, content, intent, createdAt }]);
};

async function create(name, data, user = world.owner) {
  world.signIn(user);
  const out = await routeCall(workshop, "POST", { kind: "spell", name, data: { classes: ["cleric"], level: 1, ...data } });
  assert.equal(out.status, 201, JSON.stringify(out.json));
  return out.json.entry;
}

async function learn(name, data) {
  const entry = await create(name, data);
  const taught = await teach(name);
  assert.equal(taught.ok, true, JSON.stringify(taught));
  const list = entry.data.level ? "prepared" : "cantrips";
  assert.ok(world.sheet(caster.id).spellcasting[list].includes(name));
  return entry;
}

async function play(line, calls = [], text = "Aylin raises a hand.") {
  model.script([...(calls.length ? [reply({ calls })] : []), reply({ text })]);
  const turn = await model.turn(world, line, caster.id, caster.userId);
  assert.ok(turn, line);
  return getCampaignMessage(turn.id);
}

try {
  assert.deepEqual(missing("I cast Guidance on Fish."), [receipt("Guidance", "unconfirmed", fish)]);
  const catalog = await world.route("content/[kind]");
  world.signIn(world.owner);
  const query = new URLSearchParams({ q: "Guidance", mechanics: "1", campaign: world.campaignId });
  const rows = await routeCall(catalog, "GET", undefined, { kind: "spells" }, "http://test/api/content/spells?" + query);
  assert.equal(rows.status, 200);
  const source = rows.json.results.find((row) => row.name === "Guidance");
  assert.ok(source);
  const guide = "星引术";
  const draft = draftFromCatalog("spell", source);
  assert.equal(draft.data.runsAs, "Guidance");
  const copy = await learn(guide, draft.data);
  const holds = (s) => world.sheet(s.id).conditionMeta.guidance?.spell === guide;
  const first = await play("我给 Kara 施放星引术。", [buff(guide, kara)]);
  assert.deepEqual(first.spellOutcomes, [receipt(guide, "applied", kara)]);
  assert.ok(holds(kara));
  assert.equal(world.sheet(caster.id).concentratingOn, guide);

  await test("A missing cast under the new name identifies the original recipient, also for a spell card.", async () => {
    const before = used();
    const missed = await play("我给 Fish 施放星引术。");
    const expected = [{ ...receipt(guide, "unconfirmed", fish), stillOn: ["Kara"] }];
    assert.deepEqual(missed.spellOutcomes, expected, JSON.stringify(missed.spellOutcomes));
    assert.deepEqual(missing(guide, { card: "spell", spell: guide, targetId: fish.id }), expected);
    assert.deepEqual(missing("I cast Guidance on Fish."), [receipt("Guidance", "unconfirmed", fish)]);
    assert.equal(used(), before);
    assert.ok(holds(kara) && !holds(fish));
  });

  await test("Unsupported success prose cannot contradict a renamed cantrip's receipt.", async () => {
    const missed = await play("我给 Fish 施放星引术。", [], "Kara举起了灯。Fish获得了星引术。");
    assert.equal(missed.content, "Kara举起了灯。");
    assert.ok(holds(kara) && !holds(fish));
  });

  await test("A refused transfer keeps concentration. Retrying and undoing restores the exact copy.", async () => {
    const refused = await play("I cast 星引术 on Fish.", [buff(guide, fish, kara)]);
    assert.deepEqual(refused.spellOutcomes, [{ ...receipt(guide, "refused", fish, kara), problem: { code: "targets", count: 2, max: 1 } }]);
    assert.ok(holds(kara) && !holds(fish));
    const moved = await play("我把星引术转给 Fish。", [buff(guide, fish)]);
    assert.deepEqual(moved.spellOutcomes, [{ ...receipt(guide, "applied", fish), ended: { spell: guide, targets: ["Kara"] } }]);
    assert.ok(!holds(kara) && holds(fish));
    const undo = runTurnRevert(world.campaign(), world.owner.id, moved.dmTurnId, { confirm: true, seesSecrets: true });
    assert.ok(undo.ok, JSON.stringify(undo));
    assert.ok(holds(kara) && !holds(fish));
    assert.equal(getCampaignMessage(moved.id).spellOutcomes, undefined);
    assert.deepEqual(getCampaignMessage(first.id).spellOutcomes, [receipt(guide, "applied", kara)]);
  });

  await test("Renaming a live copy updates the active effect and future orders while history keeps its original title.", async () => {
    const entry = await world.route("homebrew/[id]");
    world.signIn(world.owner);
    const id = { id: copy.id };
    const name = "Path (East)+";
    const update = await routeCall(entry, "PATCH", { name }, id);
    assert.equal(update.status, 200, JSON.stringify(update.json));
    assert.equal(world.sheet(caster.id).concentratingOn, name);
    assert.equal(world.sheet(kara.id).conditionMeta.guidance?.spell, name);
    assert.deepEqual(missing("我给 Fish 施放星引术。"), []);
    const line = "I cast Path (East)+ on Fish.";
    const expected = [{ ...receipt(name, "unconfirmed", fish), stillOn: ["Kara"] }];
    assert.deepEqual(missing(line), expected);
    const missed = await play(line, [], "Fish gains Path (East)+. Kara gains Path (East)+.");
    assert.equal(missed.content, "Kara gains Path (East)+.");
    assert.deepEqual(missed.spellOutcomes, expected);
    assert.deepEqual(getCampaignMessage(first.id).spellOutcomes, [receipt(guide, "applied", kara)]);
    assert.equal((await routeCall(entry, "DELETE", undefined, id)).status, 200);
    assert.deepEqual(missing(line), expected, "archived entries still serve sheets that hold them");
    const landed = await play(line, [buff(name, fish)]);
    assert.deepEqual(landed.spellOutcomes, [{ ...receipt(name, "applied", fish), ended: { spell: name, targets: ["Kara"] } }]);
    assert.equal(world.sheet(fish.id).conditionMeta.guidance?.spell, name);
    assert.equal((await routeCall(entry, "POST", { restore: true }, id)).status, 200);
  });

  await test("Published names cannot be shadowed by workshop entries.", async () => {
    world.signIn(world.owner);
    const conflict = await routeCall(workshop, "POST", { kind: "spell", name: "Guidance", data: draft.data });
    assert.equal(conflict.status, 400, JSON.stringify(conflict.json));
    assert.deepEqual(missing("I cast Guidance on Fish."), [receipt("Guidance", "unconfirmed", fish)]);
  });

  await test("A new healing block uses the actual HP gain and pays only once.", async () => {
    const spell = "Ember (Dawn)+";
    // A player's private spell of the same name cannot change the table's healing.
    await create(spell, { desc: "Mark a page.", mech: { resolution: "utility" } }, { id: fish.userId });
    await learn(spell, { desc: "Restore five hit points.", mech: { resolution: "heal", healing: { flat: 5 } } });
    const line = "I cast " + spell + " on Fish.";
    assert.deepEqual(missing(line), [receipt(spell, "unconfirmed", fish)]);
    assert.deepEqual(missing("I cast Ember Dawn on Fish."), []);
    const before = used();
    world.patch(fish.id, { currentHp: world.sheet(fish.id).maxHp - 2 });
    const healed = await play(line, [call("heal", { casterId: caster.id, characterId: fish.id, spell })]);
    assert.deepEqual(healed.spellOutcomes, [{ ...receipt(spell, "applied", fish), healed: 2 }], JSON.stringify(healed.spellOutcomes));
    assert.equal(world.sheet(fish.id).currentHp, world.sheet(fish.id).maxHp);
    assert.equal(used(), before + 1);
  });

  await test("One group healing cast applies to both listed heroes for a single slot.", async () => {
    const spell = "Rain of Pearls";
    await learn(spell, { desc: "Restore three hit points to each.", level: 2, mech: { resolution: "heal", healing: { flat: 3 }, targets: { count: 2 } } });
    const heroes = [fish, kara];
    for (const hero of heroes) world.patch(hero.id, { currentHp: 1 });
    const slots = () => world.sheet(caster.id).spellcasting.slots[2].used;
    const before = slots();
    const cast = call("heal", { casterId: caster.id, spell, targets: heroes.map(({ id }) => ({ characterId: id })) });
    const healed = await play("I cast Rain of Pearls on Fish and Kara.", [cast]);
    assert.deepEqual(healed.spellOutcomes, [receipt(spell, "applied", fish, kara)], JSON.stringify(healed.spellOutcomes));
    assert.equal(slots(), before + 1);
    for (const hero of heroes) assert.equal(world.sheet(hero.id).currentHp, 4);
  });

  await test("An original utility spell confirms only the casting. A failed attempt never spends a slot.", async () => {
    const spell = "暮光书签";
    const cast = call("use_spell_slot", { characterId: caster.id, spell });
    await create(spell, { desc: "Mark a page.", mech: { resolution: "utility" } });
    const before = used();
    const no = await play("我施放暮光书签。", [cast]);
    assert.deepEqual(no.spellOutcomes, [{ ...receipt(spell, "refused"), problem: { code: "unprepared" } }]);
    assert.equal(used(), before);
    assert.equal((await teach(spell)).ok, true);
    const yes = await play("我施放暮光书签。", [cast]);
    assert.deepEqual(yes.spellOutcomes, [receipt(spell, "cast")]);
    assert.equal(used(), before + 1);
  });

  await test("A private player spell is unavailable to the table, including forged card intents.", async () => {
    const spell = "Silent Ledger";
    await create(spell, { desc: "Private notes.", mech: { resolution: "utility" } }, { id: fish.userId });
    world.signIn(world.owner);
    assert.ok((await teach(spell)).error);
    assert.deepEqual(missing("I cast Silent Ledger."), []);
    assert.deepEqual(missing("I use a card.", { card: "spell", spell, targetId: fish.id }), []);
  });

  await test("A healing pool asks for the amount before spending a slot.", async () => {
    const spell = "River Share";
    await learn(spell, { desc: "Divide eight hit points.", level: 2, mech: { resolution: "heal", healPool: 8 } });
    const slots = () => world.sheet(caster.id).spellcasting.slots[2].used;
    const before = slots();
    const waiting = await play("I cast River Share on Kara.", [call("heal", { casterId: caster.id, characterId: kara.id, spell })]);
    assert.deepEqual(waiting.spellOutcomes, [{ ...receipt(spell, "waiting-choice", kara), choice: "healing" }]);
    assert.equal(slots(), before);
  });

  const decree = "Frost Edict";
  await learn(decree, { desc: "Resist with Charisma.", mech: { resolution: "save", save: "cha", noDamage: true } });
  const save = call("use_spell_slot", { characterId: caster.id, targetCharacterId: fish.id, spell: decree });
  const line = "I cast Frost Edict on Fish.";
  const resisted = { ...receipt(decree, "resisted", fish), ability: "cha", spentSlot: 1 };
  await test("A homebrew save uses the declared ability and records resistance only on a successful save.", async () => {
    const before = used();
    world.dice(1);
    const failed = await play(line, [save]);
    world.clearDice();
    assert.deepEqual(failed.spellOutcomes, [receipt(decree, "cast", fish)]);
    assert.equal(used(), before + 1);
  });

  await test("A player's die holds payment and resumes the same custom spell once.", async () => {
    const before = used();
    setMemberRealDice(world.campaignId, fish.userId, true);
    model.script([reply({ calls: [save] }), reply({ text: "Fish stands firm." })]);
    await model.turn(world, line, caster.id, caster.userId);
    await settleQueue(world.campaignId);
    const [held] = listOpenPendingRolls(world.campaignId);
    assert.ok(held?.carry?.call);
    const card = publicPendingRoll(held);
    assert.equal(card.parts?.save?.from?.name, decree);
    assert.equal(card.carry?.call, undefined);
    assert.equal(card.carry?.answer, undefined);
    assert.equal(used(), before);
    world.signIn({ id: fish.userId });
    const submit = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");
    const entered = await routeCall(submit, "POST", { dice: [20] }, { campaignId: world.campaignId, pendingRollId: held.id });
    assert.equal(entered.status, 200, JSON.stringify(entered.json));
    await settleQueue(world.campaignId);
    assert.equal(listOpenPendingRolls(world.campaignId).length, 0);
    assert.equal(used(), before + 1);
    const resumed = listRecentMessages(world.campaignId).find((row) => row.dmTurnId === held.turnId && row.authorType === "dm");
    assert.deepEqual(resumed?.spellOutcomes, [resisted]);
  });
  finish();
} finally {
  await model.close();
  world.close();
}
