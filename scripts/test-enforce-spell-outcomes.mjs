import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { cleric } from "./lib/enforce-spells.mjs";
import { call as routeCall } from "./lib/enforce-campaign.mjs";
import { call, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { setMemberRealDice } = await import("../src/lib/db/campaigns.ts");
const { listOpenPendingRolls, publicPendingRoll } = await import("../src/lib/db/dm-turns.ts");
const { getCampaignMessage, listRecentMessages } = await import("../src/lib/db/messages.ts");
const { runTurnRevert } = await import("../src/lib/dm/turn-revert-run.ts");
const { declaredSpell, readSpellOutcomes, finalAttempts, withoutUnsupportedGuidance } = await import("../src/lib/dm/spell-outcome-logic.ts");
const { sharedSpellOutcomes } = await import("../src/lib/dm/spell-outcomes.ts");
const { loadContext } = await import("../src/lib/dm/turn-context.ts");
const { listAuditForTurn } = await import("../src/lib/db/sheet-audit.ts");
const world = await openWorld({ gameSettings: { ttsEnabled: false, dicePolicy: "real_allowed" } });
const model = await fakeModel();
await model.pointAt(world);
const priest = cleric(3, { name: "Aylin" });
priest.proficiencies.armor = ["light", "medium", "shield"];
const caster = world.addHero(priest);
const [fish, kara, brakk] = ["Fish", "Kara", "Brakk"].map((name) => world.addHero({ name }));
const guide = (...targets) => call("cast_buff", { characterId: caster.id, spell: "Guidance", targetCharacterIds: targets.map((t) => t.id) });
async function play(line, calls, text = "Aylin raises a hand in prayer.") {
  model.script([...(calls.length ? [reply({ calls })] : []), reply({ text })]);
  const turn = await model.turn(world, line, caster.id, caster.userId);
  assert.ok(turn, line);
  return getCampaignMessage(turn.id);
}

try {
  const names = ["Guidance", "神导术"];
  for (const line of ["(ooc) 我给Kara施放神导术", "我计划给Fish施放神导术。", "为什么神导术没放出来？", "Can I cast Guidance?", "I will cast Guidance on Fish later."]) {
    assert.equal(declaredSpell(line, caster.name, names), null, line);
  }
  assert.equal(declaredSpell("我对 Brakk 施放神导术。", caster.name, names), "Brakk");
  for (const line of ["我先收起钉头锤，然后给 Brakk 补个神导术。", "Aylin，麻烦给 Brakk 上个神导术吧", "我把神导术转给 Brakk", "I touch Brakk and cast Guidance on him."]) {
    assert.equal(declaredSpell(line, caster.name, names), "Brakk", line);
  }
  for (const line of ["如果能成功，然后给 Fish 补个神导术", "别给 Brakk 上神导术", "我说“给 Kara 上个神导术”", "If we leave, I cast Guidance on Fish.", "I don't cast Guidance on Fish.", "OOC: cast Guidance on Fish"]) {
    assert.equal(declaredSpell(line, caster.name, names), null, line);
  }
  const base = { caster: caster.name, spell: "Guidance" };
  const applied = (name) => ({ ...base, kind: "applied", targets: [name] });
  const ends = (name) => ({ spell: "Guidance", targets: [name] });
  const holds = (target) => world.sheet(target.id).conditionMeta.guidance?.source === caster.id;
  assert.deepEqual(readSpellOutcomes([{ ...applied("Fish"), debug: "private" }, { ...applied("Fish"), targets: [12] }]), [applied("Fish")]);
  const attempt = (kind, target) => ({ casterId: caster.id, targetIds: [target], outcome: { ...applied(target), kind, ability: "wis" } });
  assert.deepEqual(finalAttempts([attempt("waiting-roll", "Fish"), attempt("waiting-target", "Kara"), attempt("resisted", "Fish")])
    .map((o) => o.kind), ["waiting-target", "resisted"]);
  const excessive = { ...attempt("refused", "Fish"), targetIds: ["Fish", "Kara"],
    outcome: { ...base, kind: "refused", targets: ["Fish", "Kara"], problem: { code: "targets", count: 2, max: 1 } } };
  const noVoice = { ...attempt("refused", "Kara"), outcome: { ...base, kind: "refused", targets: ["Kara"], problem: { code: "voice" } } };
  assert.deepEqual(finalAttempts([excessive, noVoice, attempt("applied", "Kara")]), [applied("Kara")]);
  const context = loadContext(world.campaign());
  const now = new Date().toISOString();
  const collect = (result, content = "I try a spell.") => sharedSpellOutcomes(context, { id: "test", createdAt: now },
    [{ name: "cast_buff", args: guide(fish).args, result }], [{ characterId: caster.id, content, createdAt: now }]);
  assert.deepEqual(collect(null, "我先收起盾牌，然后给 Brakk 补个神导术。"), [{ ...base, kind: "unconfirmed", targets: ["Brakk"] }]);
  assert.deepEqual(collect(null, "我给 Fish、Kara 和 Brakk 上个神导术。")[0].targets, ["Fish", "Kara", "Brakk"]);
  assert.deepEqual(collect(null, "我给自己上个神导术")[0].targets, [caster.name]);
  assert.deepEqual(collect(null, "我给 Fish 上个神导术。再给 Kara 上个神导术。").map((o) => o.targets), [["Fish"], ["Kara"]]);
  assert.deepEqual(collect(null, "I cast Guidance on Secret Person.")[0].targets, []);
  assert.equal(collect(null, "I cast Command on Fish.")[0].kind, "unconfirmed");
  const ritual = { name: "use_spell_slot", args: { characterId: caster.id, spell: "Detect Magic", ritual: true },
    result: { ok: true, ritualOutcome: { kind: "ritual-completed", spell: "Detect Magic", casterId: caster.id, caster: caster.name, minutes: 10 } } };
  const ask = (content, overrides = {}) => ({ characterId: caster.id, content, createdAt: now, ...overrides });
  const receiptFor = (calls, ...lines) => sharedSpellOutcomes(context, { id: "test", createdAt: now }, calls, lines);
  assert.deepEqual(receiptFor([ritual], ask("I cast Detect Magic.")), [], "the ritual already has a receipt");
  assert.deepEqual(receiptFor([], ask("I cast Guidance on Fish.", { createdAt: "2099-01-01T00:00:00Z" })), []);
  assert.deepEqual(receiptFor([], ask("Guidance", { intent: { card: "spell", spell: "Guidance", targetKind: "self" } }))[0].targets, [caster.name]);
  assert.deepEqual(receiptFor([], ask("I cast Guidance on Fish.", { intent: { card: "gear" } })), []);
  assert.deepEqual(receiptFor([], ask("I cast Guidance on Fish and then cast Guidance on Kara.")).map((x) => x.targets), [["Fish"], ["Kara"]]);
  const valid = { ok: true, spell: "Guidance", casterId: caster.id, applied: "guidance", appliedIds: [kara.id] };
  assert.deepEqual(collect(valid), [{ ...applied("Kara"), ended: undefined }], "the target actually affected wins over the requested one");
  assert.deepEqual(collect(valid, "I cast Guidance on Fish."), [{ ...applied("Kara"), ended: undefined }]);
  assert.deepEqual(collect(valid, "I cast Guidance on Brakk.").map((o) => o.kind), ["applied", "unconfirmed"]);
  assert.deepEqual(collect({ ...valid, dryRun: true }), []);
  assert.deepEqual(collect({ ...valid, appliedIds: ["hidden-id"], targets: ["Secret"] }), []);
  assert.deepEqual(collect({ ...valid, casterId: "unknown" }), []);
  assert.deepEqual(collect({ ok: true }), []);
  const secret = { name: "use_spell_slot", args: { characterId: caster.id, spell: "Command", onNpc: "Secret stranger" },
    result: { ok: true, spell: "Command", casterId: caster.id, saved: true, target: "Secret stranger" } };
  assert.deepEqual(receiptFor([secret], ask("I cast Command.")), [{ spell: "Command", caster: caster.name, kind: "cast", targets: [], ended: undefined }]);
  assert.deepEqual(collect({ error: "private diagnostics", refused: "limit" }, "I cast Guidance on Fish."),
    [{ ...base, kind: "unconfirmed", targets: ["Fish"] }]);
  assert.deepEqual(collect(null, "I cast Guidance on Fish."), [{ ...base, kind: "unconfirmed", targets: ["Fish"] }]);
  assert.deepEqual(collect({ error: "internal details", retry: true, needsTarget: true }), [{ ...base, kind: "waiting-target", targets: ["Fish"] }]);
  const questionable = ["Brakk也获得了加护吗？", "如果Brakk获得了神导术，他就能试一试。", "Kara获得了神导术。", "Brakk没有获得神导术。"];
  for (const line of questionable) assert.equal(withoutUnsupportedGuidance(line, [attempt("unconfirmed", "Brakk").outcome]), line);
  assert.equal(withoutUnsupportedGuidance("Brakk gains Guidance.", [applied("Brakk")]), "Brakk gains Guidance.");
  const equipment = [{ name: "Shield", qty: 1, equipped: true }, { name: "Mace", qty: 1, equipped: true }];
  const arm = (held) => world.patch(caster.id, { equipment: [equipment[0], { ...equipment[1], equipped: held }] });
  arm(true);
  const refusal = await play("I cast Guidance on Fish.", [guide(fish)]);
  assert.deepEqual(refusal.spellOutcomes, [{ ...base, kind: "refused", targets: ["Fish"],
    problem: { code: "hands", held: "Shield", weapon: "Mace", material: false } }]);
  assert.equal(holds(fish), false);
  arm(false);
  const first = await play("I cast Guidance on Fish.", [guide(fish)]);
  assert.deepEqual(first.spellOutcomes, [applied("Fish")]);
  assert.ok(holds(fish));
  const next = await play("I cast Guidance on Kara.", [guide(kara)]);
  assert.deepEqual(next.spellOutcomes, [{ ...applied("Kara"), ended: ends("Fish") }]);
  assert.ok(!holds(fish) && holds(kara));
  assert.ok(listAuditForTurn(world.campaignId, next.dmTurnId).some((a) => a.characterId === fish.id && a.kind === "clear_condition"));
  arm(true);
  const blocked = await play("I cast Guidance on Brakk.", [guide(brakk)]);
  assert.equal(blocked.spellOutcomes[0].problem.code, "hands");
  arm(false);
  const missing = await play("我对 Brakk 施放神导术。", [], "Brakk举起了灯。Brakk也获得了加护。");
  assert.equal(missing.content, "Brakk举起了灯。");
  assert.deepEqual(missing.spellOutcomes, [{ ...base, kind: "unconfirmed", targets: ["Brakk"], stillOn: ["Kara"] }]);
  assert.ok(holds(kara) && !holds(brakk));
  const excess = await play("I cast Guidance on my friends.", [guide(fish, kara, brakk)]);
  assert.deepEqual(excess.spellOutcomes[0].problem, { code: "targets", count: 3, max: 1 });
  assert.ok(holds(kara) && !holds(brakk));
  const last = await play("I cast Guidance on Brakk.", [guide(brakk)]);
  assert.deepEqual(last.spellOutcomes, [{ ...applied("Brakk"), ended: ends("Kara") }]);
  assert.ok(holds(brakk) && !holds(kara));
  assert.deepEqual(getCampaignMessage(first.id).spellOutcomes, [applied("Fish")]);
  const revert = runTurnRevert(world.campaign(), world.owner.id, last.dmTurnId, { confirm: true, seesSecrets: true });
  assert.ok(revert.ok, JSON.stringify(revert));
  assert.equal(getCampaignMessage(last.id).spellOutcomes, undefined);
  assert.ok(holds(kara) && !holds(brakk));
  arm(true);
  world.patch(caster.id, { feats: ["War Caster"] });
  const exempt = await play("I cast Guidance on Fish.", [guide(fish, brakk), guide(fish)]);
  assert.deepEqual(exempt.spellOutcomes, [{ ...applied("Fish"), ended: ends("Kara") }]);
  const twice = await play("I cast Guidance on Kara and then on Brakk.", [guide(kara), guide(brakk)]);
  assert.deepEqual(twice.spellOutcomes, [{ ...applied("Kara"), ended: ends("Fish") }, { ...applied("Brakk"), ended: ends("Kara") }]);
  arm(false);
  world.patch(caster.id, { spellcasting: { ...world.sheet(caster.id).spellcasting, slots: { 1: { max: 4, used: 4 }, 2: { max: 2, used: 1 } } } });
  world.patch(fish.id, { currentHp: 1 });
  const heal = (level) => call("heal", { characterId: fish.id, casterId: caster.id, spell: "Cure Wounds", level });
  const empty = await play("I cast Cure Wounds on Fish.", [heal(1)]);
  assert.deepEqual(empty.spellOutcomes[0].problem, { code: "slot", level: 1, alternative: { level: 2, left: 1 } });
  const higher = await play("I cast Cure Wounds on Fish.", [heal(1), heal(2)]);
  assert.deepEqual(higher.spellOutcomes, [{ kind: "applied", spell: "Cure Wounds", caster: caster.name, targets: ["Fish"], healed: world.sheet(fish.id).currentHp - 1 }]);
  const none = await play("I cast Cure Wounds on Fish.", [heal(1)]);
  assert.deepEqual(none.spellOutcomes[0].problem, { code: "slot", level: 1 });
  world.patch(caster.id, { level: 5, spellcasting: { ...cleric(5).spellcasting, prepared: ["Command", "Dispel Magic", "Cure Wounds", "Enhance Ability"] } });
  const enhance = () => call("cast_buff", { characterId: caster.id, targetCharacterIds: [fish.id], spell: "Enhance Ability" });
  const missingFocus = await play("I cast Enhance Ability on Fish.", [enhance()]);
  assert.equal(missingFocus.spellOutcomes[0].problem.code, "focus", "check the caster before requesting a choice");
  world.patch(caster.id, { equipment: [{ name: "Component pouch", qty: 1 }] });
  const choice = await play("I cast Enhance Ability on Fish.", [enhance()]);
  assert.deepEqual(choice.spellOutcomes, [{ kind: "waiting-choice", caster: caster.name, targets: [fish.name], spell: "Enhance Ability", choice: "variant" }]);
  assert.equal(world.sheet(caster.id).spellcasting.slots[2].used, 0);
  const slotsUsed = () => world.sheet(caster.id).spellcasting.slots[1].used;
  const dispel = call("cast_buff", { characterId: caster.id, spell: "Dispel Magic" });
  const waiting = await play("I cast Dispel Magic.", [dispel]);
  assert.equal(waiting.spellOutcomes?.[0]?.kind, "waiting-target", JSON.stringify(waiting.spellOutcomes));
  assert.equal(world.sheet(caster.id).spellcasting.slots[3].used, 0);
  const command = () => call("use_spell_slot", { characterId: caster.id, targetCharacterId: fish.id, spell: "Command" });
  const resisted = { kind: "resisted", caster: caster.name, targets: [fish.name], spell: "Command", ability: "wis", spentSlot: 1 };
  world.dice(20);
  const saved = await play("I cast Command on Fish.", [command()]);
  assert.deepEqual(saved.spellOutcomes, [resisted]);
  assert.equal(slotsUsed(), 1);
  world.clearDice();
  world.dice(1);
  const failed = await play("I cast Command on Fish.", [command()]);
  assert.deepEqual(failed.spellOutcomes, [{ kind: "cast", caster: caster.name, targets: [fish.name], spell: "Command" }]);
  assert.equal(slotsUsed(), 2);
  world.clearDice();
  setMemberRealDice(world.campaignId, fish.userId, true);
  model.script([reply({ calls: [command()] }), reply({ text: "Fish stands firm." })]);
  await model.turn(world, "I cast Command on Fish.", caster.id, caster.userId);
  await settleQueue(world.campaignId);
  const [held] = listOpenPendingRolls(world.campaignId);
  assert.ok(held?.carry?.call);
  const card = publicPendingRoll(held);
  assert.equal(card.parts?.save?.from?.name, "Command", JSON.stringify(card));
  assert.equal(card.carry?.call, undefined);
  assert.equal(slotsUsed(), 2, "the charge is held with the roll");
  world.signIn({ id: fish.userId });
  const submit = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");
  const entered = await routeCall(submit, "POST", { dice: [20] }, { campaignId: world.campaignId, pendingRollId: held.id });
  assert.equal(entered.status, 200, JSON.stringify(entered.json));
  await settleQueue(world.campaignId);
  assert.equal(slotsUsed(), 3);
  assert.equal(listOpenPendingRolls(world.campaignId).length, 0);
  const resumed = listRecentMessages(world.campaignId).find((row) => row.dmTurnId === held.turnId && row.authorType === "dm");
  assert.deepEqual(resumed?.spellOutcomes, [resisted], JSON.stringify(held.turnId));
  console.log("Out-of-combat spell outcomes passed.");
} finally {
  await model.close();
  world.close();
}
