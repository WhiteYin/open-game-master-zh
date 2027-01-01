import { z } from "zod";
import { allPackSpells, spellFactsFor } from "@/lib/content";
import { contentName } from "@/lib/content/names";
import type { DmTurn } from "@/lib/db/dm-turns";
import type { CampaignMessage } from "@/lib/db/messages";
import { listSheets } from "@/lib/db/sheets";
import { instancesOf } from "@/lib/dm/condition-logic";
import type { TurnCall } from "@/lib/dm/intent-logic";
import { readRitualOutcomes } from "@/lib/dm/ritual-outcome";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { castProblem, declaredSpell, finalAttempts, spellChoice, spellOrders, type Attempt, type SpellOutcome } from "@/lib/dm/spell-outcome-logic";
import type { TurnContext } from "@/lib/dm/turn-context";
import { textKey } from "@/lib/language/text-logic";
import { bundledSpellNames } from "@/lib/srd/spell-facts";
import { allSpellNames } from "@/lib/srd/spell-lists";

const saveResult = z.object({ saveAbility: z.enum(["str", "dex", "con", "int", "wis", "cha"]), spentSlot: z.number().int().min(1).max(9).optional() });
const tools = new Set(["cast_buff", "heal", "use_spell_slot"]);

// The public catalogue also covers direct requests for spells that are
// not prepared. A mention alone never proves why a call was missing.
let catalogue: Map<string, string[]> | undefined;
function orderNames() {
  if (!catalogue) {
    catalogue = new Map();
    for (const name of bundledSpellNames()) catalogue.set(name, [name, contentName("spells", name, "zh")]);
    for (const row of allPackSpells()) catalogue.set(row.name, [row.name, contentName("spells", row.name, "zh"), ...row.aliases]);
  }
  return catalogue;
}

// The caller excludes combat, split parties and whispered turns. Resolve
// names only against the common roster, never against an NPC or roll note.
export function sharedSpellOutcomes(context: TurnContext, turn: DmTurn, calls: TurnCall[], inputs: CampaignMessage[]): SpellOutcome[] {
  const publicLines = inputs.filter((line) => line.characterId && !line.content.startsWith("(ooc)") && Date.parse(line.createdAt) <= Date.parse(turn.createdAt));
  if (!publicLines.length) return [];
  const casts = calls.filter(({ name, args, result }) => tools.has(name) && typeof args.spell === "string" &&
    !args.ritual && !args.storeIn && !args.dryRun && !result?.dryRun && !result?.ritualOutcome);
  if (!casts.length && !publicLines.some((line) => line.intent?.card === "spell" || /放|施展|用|施法|上|补|加|来|给|转移|换|把|将|\b(?:recast|cast|use)\b/iu.test(line.content))) return [];

  const sheets = listSheets(context.campaign.id).filter((s) => context.sheetsById.has(s.id));
  const find = (ref: unknown) => {
    if (typeof ref !== "string" || !ref.trim()) return undefined;
    const matches = sheets.filter((s) => s.id === ref || textKey(s.name) === textKey(ref));
    return matches.length === 1 ? matches[0] : undefined;
  };
  const visible = (refs: unknown) => Array.isArray(refs) ? refs.flatMap((ref) => find(ref) ?? []) : [];
  const authors = spellAuthorsFor(context.campaign);
  const attempts: Attempt[] = [];
  // A ritual has its own card. An ordinary-language request for that
  // casting must not also leave an unresolved non-ritual receipt.
  const rituals = readRitualOutcomes(calls.flatMap(({ result }) => result?.ritualOutcome ? [result.ritualOutcome] : []));
  for (const { name, args, result } of casts) {
    const healing = name === "heal";
    const caster = find(healing ? args.casterId ?? args.characterId : args.characterId);
    const facts = typeof args.spell === "string" ? spellFactsFor(args.spell, authors) : null;
    if (!caster || !facts || args.targetEnemyId || args.ritual || args.storeIn) continue;
    const spell = facts.name;
    const refs = healing ? (Array.isArray(args.targets) ? args.targets.map((t) => t?.characterId ?? t) : [args.characterId]) : args.targetCharacterIds ?? [args.targetCharacterId];
    const requested = visible(refs);
    const base = { caster: caster.name, spell, targets: requested.map((s) => s.name) };
    const record = (outcome: SpellOutcome, targets = requested) =>
      attempts.push({ casterId: caster.id, targetIds: targets.map((s) => s.id),
        requestedIds: requested.map((s) => s.id), outcome });

    if (typeof result?.error === "string") {
      const problem = castProblem.safeParse(result.castProblem);
      const choice = spellChoice.safeParse(result.needsChoice);
      if (result.needsTarget === true) record({ ...base, kind: "waiting-target" });
      else if (choice.success && result.retry === true) record({ ...base, kind: "waiting-choice", choice: choice.data });
      else if (problem.success || result.refused === "rules") {
        record({ ...base, kind: "refused", problem: problem.data ?? { code: "rules" } });
      }
      // A malformed call, a cap or a missing reply proves no rules failure.
      continue;
    }
    if (!result || result.error || result.dryRun) continue;
    if (healing) {
      const special = find(result.healedId);
      if (special && result.ok === true && result.casterId === caster.id && (result.noEffect || result.revived || result.stabilized)) {
        record({ ...base, kind: result.noEffect ? "no-effect" : "applied", targets: [special.name] }, [special]);
        continue;
      }
      const parts = Array.isArray(result.targets) ? result.targets : [result];
      const healed = parts.flatMap((part) => {
        const target = find(part?.healedId);
        return target && part.ok === true && !part.error && part.casterId === caster.id && typeof part.healed === "number"
          ? [{ target, amount: part.healed as number }] : [];
      });
      if (healed.length) record({ ...base, kind: "applied", targets: healed.map((h) => h.target.name),
        ...(healed.length === 1 ? { healed: healed[0].amount } : {}) }, healed.map((h) => h.target));
      continue;
    }
    if (result.ok !== true || result.casterId !== caster.id || result.spell !== spell) continue;
    const old = result.ended as { spell?: unknown; ids?: unknown } | undefined;
    const cleared = visible(old?.ids).map((s) => s.name);
    const ended = typeof old?.spell === "string" && cleared.length ? { spell: old.spell, targets: cleared } : undefined;
    const applied = visible(result.appliedIds);
    if (result.clearedTargetId) {
      const target = find(result.clearedTargetId);
      if (target) record({ ...base, kind: result.removedEffect ? "applied" : "no-effect", targets: [target.name] }, [target]);
    } else if (applied.length && result.applied) {
      record({ ...base, kind: "applied", targets: applied.map((s) => s.name), ended }, applied);
    } else if (result.saveTargetId && name === "use_spell_slot") {
      const target = find(result.saveTargetId);
      if (!target || !requested.some((s) => s.id === target.id)) continue;
      const save = saveResult.safeParse(result);
      if (result.saved === true && save.success) {
        record({ ...base, kind: "resisted", ability: save.data.saveAbility, spentSlot: save.data.spentSlot });
      } else if (result.noEffect) record({ ...base, kind: "no-effect" });
      else record({ ...base, kind: "cast", ended });
    } else if (result.noEffect) {
      record({ ...base, kind: "no-effect" });
    } else if ((name === "use_spell_slot" || name === "cast_buff") && !result.applied) {
      // A plain cast proves the casting only. It says nothing about a
      // creature failing its save or a condition landing on a sheet.
      record({ ...base, targets: [], kind: "cast", ended });
    }
  }

  // A missing call can only produce an unconfirmed receipt. Never make a
  // second cast to try to reconcile the player's words with the narration.
  for (const line of publicLines) {
    const actor = find(line.characterId);
    if (!actor || (line.intent && line.intent.card !== "spell")) continue;
    const intent = line.intent;
    if (intent?.targetKind === "enemy") continue;
    for (const order of intent ? [""] : spellOrders(line.content)) {
      const lower = order.toLowerCase();
      const candidates = intent ? [actor] : [actor, ...sheets.filter((s) =>
        s.isCompanion && s !== actor && lower.includes(s.name.toLowerCase()))];
      const mentioned = intent ? [] : [...orderNames()].filter(([, names]) =>
        names.some((name) => name && lower.includes(name.toLowerCase())));
      for (const caster of candidates) {
        const spells = new Map<string, string[]>();
        const own = intent ? (intent.spell ? [intent.spell] : []) : allSpellNames(caster.spellcasting);
        for (const name of own) {
          spells.set(name, intent ? [name] : orderNames().get(name) ?? [name, contentName("spells", name, "zh")]);
        }
        // Two distinct spells can share a translation. Prefer the caster’s
        // verified call, then their own entry. Never issue two receipts for one
        // phrase or guess between equally plausible translated names.
        for (const [name, names] of mentioned) if (!spells.has(name)) spells.set(name, names);
        const matches = [];
        for (const [name, names] of spells) {
          const target = intent ? intent.targetId ?? intent.targetName ?? "" :
            declaredSpell(order, caster.name, names, caster !== actor);
          if (target === null) continue;
          // An intent or stale sheet alone cannot publish a private workshop
          // name. A listed pack spell can still be unavailable at this table.
          const facts = spellFactsFor(name, authors);
          if (!facts && !orderNames().has(name)) continue;
          const spell = facts?.name ?? name;
          const answered = attempts.some((a) => a.casterId === caster.id && textKey(a.outcome.spell) === textKey(spell));
          matches.push({ spell, target, rank: answered ? 2 : own.includes(name) ? 1 : 0 });
        }
        const best = Math.max(...matches.map((m) => m.rank));
        const preferred = matches.filter((m) => m.rank === best);
        if (new Set(preferred.map((m) => m.spell)).size !== 1) continue;
        const { target, spell } = preferred[0];
        const refs = intent?.shares?.length ? intent.shares.map((s) => s.id)
          : intent?.targetKind === "self" ? [caster.id] : find(target) ? [target]
          : target.split(/\s*(?:、|和|与|以及|[，,]|\band(?: then on)?\b)\s*/iu);
        const targets = visible(refs.map((ref) => /^(?:我自己|自己|自身|本人|self|myself)$/iu.test(ref) ? caster.id :
          /^(?:我|me)$/iu.test(ref) ? actor.id : ref));
        // A private or ambiguous name must never be echoed. If the
        // server already answered this casting, keep its actual targets.
        const known = attempts.some((a) => a.casterId === caster.id && textKey(a.outcome.spell) === textKey(spell) &&
          (!targets.length || !a.targetIds.length || targets.some((s) => a.targetIds.includes(s.id) || a.requestedIds?.includes(s.id))));
        if (known || rituals.some((r) => r.casterId === caster.id && textKey(r.spell) === textKey(spell))) continue;
        // The condition records the name the player used, even for a copy.
        const stillOn = sheets.filter((s) => s.conditions.some((condition) =>
          instancesOf(s.conditionMeta?.[condition]).some((m) => m.source === caster.id && m.spell === spell))).map((s) => s.name);
        attempts.push({ casterId: caster.id, targetIds: targets.map((s) => s.id),
          outcome: { kind: "unconfirmed", caster: caster.name, spell, targets: targets.map((s) => s.name),
            ...(stillOn.length ? { stillOn } : {}) } });
      }
    }
  }
  return finalAttempts(attempts);
}
