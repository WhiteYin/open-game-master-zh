// Item rules also answer the DM and the command log, which keep the
// engine's original refusal. Only the hand reads it in the player's words.
import type { HandTranslator } from "@/lib/battlemap/hand-core";
import type { EquipmentItem } from "@/lib/schemas/sheet";
import type { ChargeRule } from "@/lib/srd/magic-gear";
import { chargesLeft } from "@/lib/srd/item-charge-rules";
import { beadForSpell, beadsOf } from "@/lib/srd/prayer-beads";
import { contentName } from "@/lib/content/names";

export function itemBarrierWords<T extends string | null>(t: HandTranslator, reason: T, name: string, rawItem: string): T | string {
  if (!reason || t.locale !== "zh") return reason;
  const item = contentName("items", rawItem, t.locale);
  const text = reason.slice(rawItem.length);
  if (text.startsWith(" works only for someone attuned to it,")) {
    return t("{name} must attune to {item} during a short rest before using it. Nothing was spent.", { item, name });
  }
  if (text.startsWith(" can be attuned only by ")) {
    return t("{name} does not meet the attunement requirements for {item}. Nothing was spent.", { item, name });
  }
  if (text.startsWith(" works only while it is held,")) {
    return t("{name} must draw {item} first. This uses the turn's object interaction. Nothing was spent.", { item, name });
  }
  if (text.startsWith(" works only while it is worn,") || text.startsWith(" casts its spells only while it is worn,")) {
    return t("{name} must wear {item} before using it. Nothing was spent.", { item, name });
  }
  return reason;
}

export function beadWords(t: HandTranslator, reason: string, row: EquipmentItem, rawSpell: string): string {
  if (t.locale !== "zh") return reason;
  const kind = beadForSpell(rawSpell);
  if (!kind) return reason;
  const spell = contentName("spells", rawSpell, t.locale);
  return beadsOf(row.name)?.[kind]
    ? t("The beads for {spell} have all been used since dawn. Nothing was spent.", { spell })
    : t("This necklace holds no bead for {spell}. Nothing was spent.", { spell });
}

export function chargeWords(t: HandTranslator, reason: string, row: EquipmentItem, rule: ChargeRule, cost: number): string {
  if (t.locale !== "zh") return reason;
  const item = contentName("items", row.name, t.locale);
  const unit = t(rule.unit ?? "charge", { context: "table.hand.chargeUnit" });
  const left = chargesLeft(row, rule);
  const when = rule.regainDays ? t("{count} days after the last is spent", { count: rule.regainDays })
    : rule.regainHours ? t("{count} hours after the last is spent", { count: rule.regainHours })
    : !rule.regain ? ""
    : rule.regainOn === "long_rest" ? t("when its owner finishes a long rest")
    : rule.regainAtDusk ? t("at dusk") : t("at dawn");
  const regain = !when ? t("It cannot recharge.")
    : rule.regain && rule.regain !== "all" ? t("It regains {amount} {unit} {when}.", { amount: rule.regain, unit, when })
    : t("It fully recharges {when}.", { when });
  return t("{item} has {left} {unit} left and needs {cost}. {regain}", { item, left, unit, cost, regain });
}
