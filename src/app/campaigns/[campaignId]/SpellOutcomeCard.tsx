"use client";

import { CheckFrame } from "@/app/campaigns/[campaignId]/SkillCheckCard";
import { GameIcon } from "@/components/ui/GameIcon";
import { contentName } from "@/lib/content/names";
import type { CastProblem, SpellOutcome } from "@/lib/dm/spell-outcome-logic";
import { useT } from "@/lib/locale";

type T = ReturnType<typeof useT>;

function explanation(t: T, caster: string, problem: CastProblem) {
  switch (problem.code) {
    case "hands": {
      const held = contentName("items", problem.held, t.locale);
      const weapon = contentName("items", problem.weapon, t.locale);
      return [
        t("{caster} holds {held} in one hand and {weapon} in the other.", { caster, held, weapon }),
        problem.material ? t("A free hand is needed for the material component.") : t("The gestures require a free hand."),
        t("Open {caster}’s sheet, unequip {weapon} under Equipment and try again.", { caster, weapon }),
      ];
    }
    case "targets":
      return [
        t("Targets selected: {count}. Maximum for this cast: {max}.", { count: problem.count, max: problem.max }),
        "", t("Choose who should receive the spell first, then cast again within the limit."),
      ];
    case "slot": {
      const alt = problem.alternative;
      return [
        t("{caster} has no level {level} spell slot available.", { caster, level: problem.level }),
        alt ? t("Level {level} slots available: {left}.", { level: alt.level, left: alt.left }) : "",
        alt ? t("Cast using a level {level} slot or wait for slots to recover.", { level: alt.level }) : t("Wait for spell slots to recover before casting again."),
      ];
    }
    case "voice": return [t("The spell requires spoken words."), "", t("Wait until the caster can speak again.")];
    case "armor": return [t("The caster lacks proficiency with the armor worn."), "", t("Unequip the untrained armor or shield on the sheet.")];
    case "rage": return [t("Rage prevents spellcasting."), "", t("Wait until the rage ends.")];
    case "form": return [t("This form prevents spellcasting."), "", t("Return to your usual form first.")];
    case "unprepared": return [t("The caster does not know or have this spell prepared."), "", t("Choose a ready spell on the character sheet.")];
    case "dead": return [t("This spell cannot affect the dead."), "", t("Choose a living target.")];
    case "focus": return [t("The caster lacks a suitable focus or component pouch."), "", t("Add a component pouch or a suitable focus to the sheet.")];
    case "material": return [t("The required costly material is unavailable."), "", t("Obtain the listed component and record its value on the sheet.")];
    case "living": return [t("This spell only restores the dead."), "", t("Choose a healing spell for a living target.")];
    case "expired": return [t("Too much time has passed since death."), "", t("Choose a revival spell with a longer time limit.")];
    case "rules": return [t("The rules prevented this cast."), "", t("Check the spell requirements on the character sheet with the GM.")];
  }
}

function describe(t: T, o: SpellOutcome) {
  const list = (names: string[]) => names.join(t.locale === "zh" ? "、" : ", ");
  switch (o.kind) {
    case "applied":
    case "cast": {
      const info = [];
      if (o.kind === "applied" && o.healed !== undefined) info.push(t("HP restored: {amount}.", { amount: o.healed }));
      if (o.ended) info.push(t("{caster} shifted concentration. {spell} ended on {targets}.", {
        caster: o.caster, spell: contentName("spells", o.ended.spell, t.locale), targets: list(o.ended.targets),
      }));
      return { label: o.kind === "cast" ? t("Spell cast") : t("In effect"), info, next: "" };
    }
    case "refused": {
      const [reason, rule, next] = explanation(t, o.caster, o.problem);
      return { label: t("Casting failed"), info: [reason, rule], next };
    }
    case "unconfirmed":
      return {
        label: t("Unresolved cast"),
        info: [t("This cast has not been confirmed."), o.stillOn?.length
          ? t("{caster}’s {spell} was still on {targets}.", { caster: o.caster, spell: contentName("spells", o.spell, t.locale), targets: list(o.stillOn) }) : ""],
        next: t("Check Story → Log or the sheet. Before retrying, check for an active effect, pending roll or target choice."),
      };
    case "waiting-roll": return { label: t("Waiting for a roll"), info: [], next: "" };
    case "waiting-target": return { label: t("Waiting for a target"), info: [], next: t("Choose a target for the spell.") };
    case "waiting-choice": return {
      label: t("Waiting for a choice"), info: [],
      next: o.choice === "creature" ? t("Choose a creature or form for the spell.") :
        o.choice === "healing" ? t("Specify how many hit points each target should regain.") :
          t("Choose the spell variant to use."),
    };
    case "resisted": {
      const ability = { str: t("Strength"), dex: t("Dexterity"), con: t("Constitution"), int: t("Intelligence"), wis: t("Wisdom"), cha: t("Charisma") }[o.ability];
      return { label: t("Target resisted"), info: [
        t("The target succeeded on its {ability} saving throw.", { ability }),
        o.spentSlot ? t("Spent one level {level} spell slot.", { level: o.spentSlot }) : "",
      ], next: "" };
    }
    case "no-effect": return { label: t("Cast without effect"), info: [], next: "" };
  }
}

export function SpellOutcomeCard({ outcome }: { outcome: SpellOutcome }) {
  const t = useT();
  const { label, info, next } = describe(t, outcome);
  const success = outcome.kind === "applied" || outcome.kind === "cast";
  const targets = outcome.targets.join(t.locale === "zh" ? "、" : ", ");
  return (
    <CheckFrame className="my-2 flex w-fit max-w-full items-start gap-2 px-5 py-2.5 text-sm">
      <GameIcon icon={{ kind: "action", key: "cast" }} size="size-5" className="shrink-0" />
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <p>
          <strong style={{ color: success ? "var(--check-pass)" : "var(--check-fail)" }}>
            {contentName("spells", outcome.spell, t.locale)} · {label}
          </strong>{"　"}
          {outcome.caster}{targets ? <> → {targets}</> : null}
        </p>
        {info.some(Boolean) && <p>{info.filter(Boolean).join(t.locale === "zh" ? "" : " ")}</p>}
        {next && <p><strong>{t("What you can do")}</strong>{"　"}{next}</p>}
      </div>
    </CheckFrame>
  );
}
