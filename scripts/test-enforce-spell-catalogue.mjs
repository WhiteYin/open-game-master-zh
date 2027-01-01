import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { cleric } from "./lib/enforce-spells.mjs";
import manifest from "../src/lib/srd/manifest/spells.json" with { type: "json" };

const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const { allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { insertCampaignMessage, getCampaignMessage } = await import("../src/lib/db/messages.ts");
const { allPackSpells, searchSpells, spellFactsFor, spellMechanicsFor } = await import("../src/lib/content/index.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { summonSpellFor } = await import("../src/lib/srd/summon-spells.ts");
const { applyDmMutation } = await import("../src/lib/dm/mutations.ts");
const { handleCastBuff } = await import("../src/lib/dm/cast-buff.ts");
const { sharedSpellOutcomes } = await import("../src/lib/dm/spell-outcomes.ts");
const { loadContext } = await import("../src/lib/dm/turn-context.ts");
const db = getDatabase();
const counts = {};
const problems = [];
try {
  const priest = world.addHero(cleric(20, { name: "Aylin" }));
  const target = world.addHero({ name: "Fish", maxHp: 90, currentHp: 10 });
  const campaign = world.campaign();
  const names = new Set([...manifest.spells.map((row) => row.n), ...allPackSpells().map((row) => row.name)]);
  // Each spell gets a fresh sheet and the same ordinary target. The
  // engine may require another choice, class, material or situation.
  // Assert what the message can say in that case too.
  for (const spell of names) {
    db.exec("SAVEPOINT spell_case");
    try {
      const facts = spellFactsFor(spell);
      // A pack can also catalogue an unavailable spell. Never bypass
      // its availability gate just to make a test cast it.
      if (!facts) {
        assert.ok(searchSpells({ q: spell, unoffered: true }).some((row) => row.name === spell && row.needs?.length), spell);
        assert.ok(!manifest.spells.some((row) => row.n === spell));
      }
      const { name, level } = facts ?? allPackSpells().find((row) => row.name === spell);
      const mech = spellMechanicsFor({ spell })?.mech;
      const healing = mech?.resolution === "heal";
      const buff = mech?.resolution === "buff" || mech?.resolution === "summon" || summonSpellFor(facts?.runsAs ?? name);
      const tool = healing ? "heal" : buff ? "cast_buff" : "use_spell_slot";
      const args = healing ? { casterId: priest.id, characterId: target.id, spell }
        : { characterId: priest.id, spell, ...(buff ? { targetCharacterIds: [mech?.buff?.target === "self" ? priest.id : target.id] } :
          mech?.resolution === "save" && mech.noDamage ? { targetCharacterId: target.id } : {}) };
      const casting = cleric(20).spellcasting;
      world.patch(priest.id, { spellcasting: { ...casting, prepared: level ? [name] : [], cantrips: level ? [] : [name] } });
      const context = loadContext(campaign);
      const turn = createDmTurn(campaign.id, [], "human_dm");
      const line = { createdAt: turn.createdAt, characterId: priest.id, content: "I cast " + spell + " on Fish." };
      const missing = (content) => sharedSpellOutcomes(context, turn, [], [{ ...line, content }]);
      for (const content of [line.content, "我给 Fish 施放【" + contentName("spells", spell, "zh") + "】。"]) {
        assert.deepEqual(missing(content), [{ kind: "unconfirmed", caster: priest.name, targets: ["Fish"], spell: name }], content);
      }
      const raw = JSON.stringify(args);
      const result = !facts ? null : buff ? handleCastBuff(campaign, turn, raw, context.sheets, context.sheetsById) :
        applyDmMutation(campaign, turn.id, tool, raw, context.sheets, context.sheetsById, turn).result;
      const before = world.sheet(priest.id).spellcasting.slots;
      const request = mech?.buff?.target === "self" ? { ...line, content: "I cast " + spell + " on myself." } : line;
      const receipts = sharedSpellOutcomes(context, turn, [{ name: tool, args, result }], [request]);
      const message = insertCampaignMessage({ campaignId: campaign.id, seq: allocateSeq(campaign.id), dmTurnId: turn.id,
        authorType: "dm", content: "A spell.", speech: [], spellOutcomes: receipts });
      const rows = getCampaignMessage(message.id).spellOutcomes;
      assert.equal(rows?.length, 1, JSON.stringify(rows));
      const [row] = rows;
      assert.equal(row.spell, name);
      assert.equal(row.caster, priest.name);
      if (!result) assert.equal(row.kind, "unconfirmed");
      else if (result.needsTarget) assert.equal(row.kind, "waiting-target");
      else if (result.needsChoice) {
        assert.equal(row.kind, "waiting-choice");
        assert.equal(row.choice, result.needsChoice);
      }
      else if (result.refused === "rules" || result.castProblem) assert.equal(row.kind, "refused");
      else if (result.error || !result.ok) assert.equal(row.kind, "unconfirmed");
      else if (result.saved) assert.equal(row.kind, "resisted");
      else if (result.noEffect) assert.equal(row.kind, "no-effect");
      else assert.ok(["applied", "cast", "no-effect"].includes(row.kind), JSON.stringify(result).slice(0, 260));
      assert.deepEqual(world.sheet(priest.id).spellcasting.slots, before);
      counts[row.kind] = (counts[row.kind] ?? 0) + 1;
    } catch (error) {
      problems.push(spell + " " + error.message.slice(0, 240));
    } finally {
      db.exec("ROLLBACK TO spell_case; RELEASE spell_case");
    }
  }
  console.log("Spell catalogue", names.size, "checklist", manifest.spells.length, counts, "errors", problems.length);
  assert.equal(problems.length, 0, problems.map((p) => p.replaceAll(/\s+/g, " ")).join("\n"));
} finally {
  world.close();
}
