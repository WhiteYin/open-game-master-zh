// What an attack card says it rolls, read from the helpers pc_attack applies
// and never worked out here: the damage riders the sheet carries
// (src/lib/dm/attack-damage-riders.ts: Rage, Aura of Hate, Hex, Improved
// Divine Smite, Divine Strike, Divine Fury), the conditions on the attack
// roll (src/lib/dm/attack-roll-extras.ts: Bless, Bane, True Strike), and the
// ranges a ranged or thrown attack reaches (src/lib/dm/attack-rules.ts).
// Every attack card goes through here (hand.ts attackCards, hand-class.ts
// bonusStrikeCards, hand-spells.ts spellCard), so a card cannot drift from the
// roll again: the cards had their own sums, and left out the dice the engine
// added on its own.
//
// Pure; scripts/test-hand-attack-lines.mjs drives it.
import type { AttackProfile } from "@/lib/dm/attack-logic";
import { attackDamageRiders, attackOnHitDice } from "@/lib/dm/attack-damage-riders";
import { attackAuraExtras, attackRollExtras, splitRollSuffix, type AttackAura } from "@/lib/dm/attack-roll-extras";
import { longRangeTilesOf } from "@/lib/dm/attack-rules";
import type { AttackKind } from "@/lib/dm/pc-attack-profile";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { CombatRiders } from "@/lib/srd/feature-effects";
import { damageTypeWord } from "@/lib/dm/damage-logic";
import { contentName } from "@/lib/content/names";
import { chipName, conditionWord } from "@/lib/battlemap/hand-display";
import { addFlat, englishHand as enT, type HandTranslator as T, type HandCard, type HandTurn } from "@/lib/battlemap/hand-core";

// The engine also writes these notes to the GM's tool result. Read its
// known forms on the card without rewriting homebrew labels or dice.
function attackSource(t: T, source: string): string {
  if (t.locale !== "zh") return source;
  const item = contentName("items", source, "zh");
  if (item !== source) return item;
  const condition = conditionWord(source, t, "zh");
  return condition !== source ? condition : t(chipName(source, "zh"));
}

export function attackNote(note: string, t: T): string {
  if (t.locale !== "zh") return `${note}.`;
  const hit = /^(?:(.+): )?([+-]\d+(?:d\d+)?) to (hit and damage|hit|the attack roll)$/.exec(note);
  if (hit) {
    const source = hit[1] ? hit[1].split(", ").map((name) => attackSource(t, name)).join("、") : "";
    const value = hit[3] === "hit and damage" ? t("Hit and damage {bonus}", { bonus: hit[2] }) : t("{bonus} to hit", { bonus: hit[2] });
    return source ? t("{source}: {effect}.", { source, effect: value }) : t("{effect}.", { effect: value });
  }
  const advantage = /^(.+): (advantage|disadvantage) on this attack$/.exec(note);
  if (advantage) return t("{source}: {edge} on this attack.", { source: attackSource(t, advantage[1]), edge: t(advantage[2]) });
  const damage = /^(.+): ([+-]?\d+(?:d\d+)?)(?: ([a-z]+))? damage$/.exec(note);
  if (damage) return t("{source}: {dice}{type} damage.", {
    source: attackSource(t, damage[1]), dice: damage[2], type: damage[3] ? " " + damageTypeWord(damage[3], "zh") : "",
  });
  const staff = /^Shillelagh: (.+) deals 1d8 with the spellcasting ability, and is magical$/.exec(note);
  if (staff) return t("Shillelagh: {weapon} deals 1d8 with the spellcasting ability, and is magical.", { weapon: contentName("weapons", staff[1], "zh") });
  const monk = /^Martial Arts: (\d+d\d+)( with DEX)?$/.exec(note);
  if (monk) return monk[2] ? t("Martial Arts: {dice} with DEX.", { dice: monk[1] }) : t("Martial Arts: {dice}.", { dice: monk[1] });
  const brawler = /^Tavern Brawler: the unarmed strike deals (.+)$/.exec(note);
  if (brawler) return t("Tavern Brawler: the unarmed strike deals {dice}.", { dice: brawler[1] });
  const both = /^two-handed: (.+)$/.exec(note);
  if (both) return t("Two-handed: {dice}.", { dice: both[1] });
  const spent = /^(.+) is spent by this roll$/.exec(note);
  if (spent) return t("{source} is spent by this roll.", { source: attackSource(t, spent[1]) });
  return t(`${note}.`);
}

export type AttackDamageLine = {
  // The expression the hit rolls, before Sneak Attack and a target's own
  // riders (Colossus Slayer), which the notes name.
  damage: string;
  notes: string[];
};

// The damage a hit rolls with what the sheet adds to it. A once-a-turn rider
// (Divine Strike, Divine Fury) rides the next hit while the turn has not
// spent it, so it is in the line until the turn's mark says it landed.
export function attackDamageLine(
  input: {
    sheet: CharacterSheet;
    turn: HandTurn;
    profile: AttackProfile;
    riders: CombatRiders;
    kind: AttackKind;
    // The weapon thrown past its reach: a ranged attack, so Rage and the
    // riders of a melee hit stay off it (attack-damage-riders.ts).
    atRange?: boolean;
  },
  t: T = enT,
): AttackDamageLine {
  const { turn, profile } = input;
  const read = attackDamageRiders(input);
  let damage = addFlat(profile.damageExpression, read.rageBonus);
  const notes: string[] = [];
  if (read.rageBonus) notes.push(t("Rage +{bonus}.", { bonus: read.rageBonus }));
  for (const rider of read.abilityRiders) {
    damage = addFlat(damage, rider.amount);
    notes.push(`${attackSource(t, rider.feature)} +${rider.amount}${t.locale === "zh" ? "。" : "."}`);
  }
  damage = `${damage}${read.onHit.suffix}`;
  notes.push(...read.onHit.notes.map((note) => attackNote(note, t)));
  const spent = new Set(turn.marks ?? []);
  for (const rider of read.featureRiders) {
    if (rider.oncePerTurn && spent.has(`rider:${rider.feature.toLowerCase()}`)) continue;
    damage = `${damage}+${rider.dice}`;
    notes.push(
      rider.oncePerTurn
        ? t("{feature} +{dice}{type} on the first hit this turn.", {
            feature: attackSource(t, rider.feature),
            dice: rider.dice,
            type: rider.type ? ` ${t.locale === "zh" ? damageTypeWord(rider.type, "zh") : t(rider.type)}` : "",
          })
        : `${attackSource(t, rider.feature)} +${rider.dice}${rider.type ? ` ${t.locale === "zh" ? damageTypeWord(rider.type, "zh") : t(rider.type)}` : ""}.`,
    );
  }
  return { damage, notes };
}

// The to-hit line: the profile's bonus with the flat part of the held
// conditions, and their dice beside it (Bless's +1d4), with the advantage
// they give, as the roll is made.
// `aura`: what an ally's aura adds where this character stands, as the board
// view sends it (HandBoardFacts.attackAura: Warlord of the Wastes' +1).
// `swing`: the weapon the card swings, for a feature's die on a weapon's roll.
export function attackRollLine(sheet: CharacterSheet, toHit: number, aura?: AttackAura | null, swing?: { base?: string }, t: T = enT): Pick<HandCard, "toHit" | "toHitDice" | "rollAdvantage"> & { notes: string[] } {
  const extras = attackRollExtras(sheet, null, swing);
  const split = splitRollSuffix(extras.diceSuffix);
  const shed = attackAuraExtras(aura);
  return {
    toHit: toHit + split.flat + (shed?.flat ?? 0),
    ...(split.dice ? { toHitDice: split.dice } : {}),
    ...(extras.advantageSources.length ? { rollAdvantage: extras.advantageSources } : {}),
    notes: [...extras.notes, ...(shed ? [shed.note] : [])].map((note) => attackNote(note, t)),
  };
}

// A spell attack's lines: the roll as a weapon's (Bless), and the dice a
// held condition rides on its hit (Hex), which pc_attack adds to a spell
// attack too. Chill Touch's card said 4d8 while the hexed target took 4d8+1d6.
export function spellAttackLines(sheet: CharacterSheet, toHit: number, melee: boolean, aura?: AttackAura | null, t: T = enT): ReturnType<typeof attackRollLine> & { onHit: string } {
  const rolled = attackRollLine(sheet, toHit, aura, undefined, t);
  const onHit = attackOnHitDice(sheet, "spell", melee);
  return { ...rolled, notes: [...rolled.notes, ...onHit.notes.map((note) => attackNote(note, t))], onHit: onHit.suffix };
}

// How far a weapon reaches, in the card's range line, and the feet the
// preview reads: a thrown weapon reaches in melee and is thrown out to its
// long range ("5 ft / 20/60 ft"), a ranged one shoots to its long range
// ("80/320 ft"). The card printed the normal range alone, and pc_attack took
// a dagger thrown 30 feet that the card said reached 20.
export function attackReach(profile: AttackProfile, t: T = enT): Pick<HandCard, "range" | "shot"> {
  const reachFt = profile.reachTiles * 5;
  if (!profile.ranged && !profile.thrown) return { range: t("{feet} ft", { feet: reachFt }) };
  const normalFt = profile.rangeTiles * 5;
  const longFt = longRangeTilesOf(profile) * 5;
  const span = longFt > normalFt ? t("{range}/{long} ft", { range: normalFt, long: longFt }) : t("{feet} ft", { feet: normalFt });
  return {
    range: profile.ranged ? span : t("{reach} ft / {span}", { reach: reachFt, span }),
    shot: { reachFt: profile.ranged ? 0 : reachFt, normalFt, longFt, thrown: !profile.ranged },
  };
}
