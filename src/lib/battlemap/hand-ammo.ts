// The Hand's pick of magic ammunition on a weapon's card (SRD 5.1,
// Ammunition, +1, +2, or +3: "You have a bonus to attack and damage rolls
// made with this piece of magic ammunition"). A shot fires ordinary
// ammunition unless it names the magic line (pc_attack `ammo`,
// src/lib/srd/ammunition.ts namedAmmo), so the card asks only when the hero
// carries magic ammunition the weapon can fire, ordinary first. The pick
// rides the intent's `item`, which the attack card sends as `ammo`
// (src/lib/dm/intent-logic.ts).
//
// Pure, so the Hand and the test scripts read the same pick.

import { contentName } from "@/lib/content/names";
import { englishHand, type HandTranslator, type HandChoice } from "@/lib/battlemap/hand-core";
import { AMMO_LABELS, ammoKindForWeapon, magicAmmoFor } from "@/lib/srd/ammunition";
import type { CharacterSheet } from "@/lib/schemas/sheet";

export function ammoChoice(equipment: CharacterSheet["equipment"], weaponBase: string | undefined, t: HandTranslator = englishHand): HandChoice | null {
  const kind = ammoKindForWeapon(weaponBase);
  const magic = magicAmmoFor(equipment, weaponBase);
  if (!kind || !magic.length) {
    return null;
  }
  return {
    arg: "item",
    label: t("Ammunition"),
    options: [
      { value: "", label: t("Ordinary {ammo}", { ammo: t(AMMO_LABELS[kind]) }), note: t("Fire ordinary {ammo}.", { ammo: t(AMMO_LABELS[kind]) }) },
      ...magic.map((line) => ({
        value: line.name,
        label: `${contentName("items", line.name, t.locale ?? "en")} (${line.count})`,
        note: t("+{bonus} to hit and damage on this shot. One is spent.", { bonus: line.bonus }),
      })),
    ],
    fallback: "",
  };
}
