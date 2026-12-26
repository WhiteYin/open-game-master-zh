// The choices a character's levels have earned and not yet made
// (docs/dnd-rules-audit-2026-10-09-extent.md, F24): the class's skill picks,
// an Ability Score Improvement, the expertise a rogue or bard picks, a
// subclass at its class's level, and the picks a class feature opens (a
// dragon ancestor, invocations, a fighting style: owed-picks-logic.ts, which
// the sheet takes outside a level-up, issue #833). Level-up leaves them open
// rather than refusing the level (a companion levels without them); the
// class's own carry to the next level-up, which takes them, a class
// feature's are made on the sheet, and the sheet shows both until then.
//
// Pure: the sheet dialog asks the same as the server.

import { contentName } from "@/lib/content/names";
import { translate, type Locale } from "@/lib/i18n/translate";
import { asiOwed } from "@/lib/srd/asi-ledger";
import { expertiseAllowed, expertiseSlotsFor, subclassLevelFor, THIEVES_TOOLS } from "@/lib/srd/features";
import { classListFor } from "@/lib/srd/multiclass";
import { SRD_CLASSES } from "@/lib/srd";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { classWords } from "@/lib/sheet-words";
import { owedPickLines, type OwedContext } from "@/lib/srd/owed-picks-logic";
import { classOptionOf, grantedSkillsOf } from "@/lib/srd/owed-languages";

type Owing = Pick<CharacterSheet, "class" | "subclass" | "level" | "classes" | "features" | "proficiencies"> &
  Partial<Pick<CharacterSheet, "feats" | "spellcasting" | "featChoices" | "race" | "campaignId" | "background">> & {
    racialChoices?: { skills?: string[] } | null;
    backgroundChoices?: { skills?: string[] } | null;
  };

export function owedChoices(sheet: Owing, context: OwedContext = {}): string[] {
  const groups = owedChoiceGroups(sheet, context);
  return [...groups.levelUp, ...groups.onSheet];
}

// The owed choices by where they are made: the next level-up takes the
// skills, improvements, expertise and a subclass (its own pickers); a class
// feature's picks (a dragon ancestor, an invocation, a fighting style, a
// language) are made on the character sheet, since a level-up may never
// offer them (POST /sheet/owed). The sheet and the join confirmation say each
// where it is made (owedChoicesSentences, joinOwedNote).
export type OwedChoiceGroups = { levelUp: string[]; onSheet: string[] };

export function owedChoiceGroups(sheet: Owing, context: OwedContext = {}): OwedChoiceGroups {
  const classes = classListFor(sheet);
  const out: string[] = [];
  // The first class's skill picks: as many of its list as it offers (a
  // setting class's as an SRD one's). The skills the species and background
  // give are theirs, not class picks: counted as picks, a soldier fighter's
  // Athletics and Intimidation hid the two the class still owed.
  const first = SRD_CLASSES.find((entry) => entry.id === (classes[0]?.id ?? sheet.class)) ?? classOptionOf(classes[0]?.id ?? sheet.class);
  if (first?.skillChoices?.count) {
    const offered = new Set(first.skillChoices.from.map((id) => id.replace(/_/g, " ")));
    const granted = grantedSkillsOf(sheet);
    const held = sheet.proficiencies.skills.filter(
      (skill) => offered.has(skill.toLowerCase().replace(/_/g, " ")) && !granted.has(skill.toLowerCase().replace(/[^a-z0-9]+/g, "_")),
    ).length;
    if (held < first.skillChoices.count) {
      const left = first.skillChoices.count - held;
      out.push(`${left} ${first.name} skill${left === 1 ? "" : "s"}`);
    }
  }
  const asi = asiOwed(sheet, classes);
  if (asi > 0) {
    out.push(`${asi} Ability Score Improvement${asi === 1 ? "" : "s"} (two points, or a feat)`);
  }
  const held = sheet.proficiencies.expertise ?? [];
  const slots = classes.reduce((sum, entry) => sum + expertiseSlotsFor(entry.id, entry.level), 0);
  const classIds = classes.map((entry) => entry.id);
  const open = [...sheet.proficiencies.skills, THIEVES_TOOLS].filter((pick) => expertiseAllowed(pick, sheet.proficiencies.skills, classIds) && !held.includes(pick)).length;
  const expertise = Math.min(Math.max(0, slots - held.length), open);
  if (expertise > 0) {
    out.push(`expertise in ${expertise} more ${expertise === 1 ? "proficiency" : "proficiencies"}`);
  }
  for (const entry of classes) {
    if (subclassOwed(entry, entry.level)) {
      // The class by its words: the sheet dialog and the join confirmation
      // read this line, and printed "a subclass for plague_doctor".
      out.push(`a subclass for ${classWords(entry.id)} (due at ${classWords(entry.id)} level ${subclassLevelFor(entry.id)})`);
    }
  }
  return { levelUp: out, onSheet: owedPickLines(sheet, context) };
}

// Where the sheet's reader makes the class feature's picks: right there
// (their own sheet, on a host that takes them), on the player's own sheet
// (anyone else reading it), or at a level-up that offers them (a host older
// than the sheet's owed picks, which has no route for them).
export type OwedPicksWhere = "here" | "owner" | "level-up";

// Older hosts send the same English pick summaries as current ones. Only
// display the known formats in translation. The originals identify the
// picks that belong on the sheet, even when two labels translate alike.
export function owedPickLabel(line: string, locale: Locale): string {
  if (locale === "en") return line;
  const t = (key: string, vars?: Record<string, string>) => translate(locale, key, vars);
  let m = /^(\d+) (.+) skills?$/.exec(line);
  if (m) return t("{count} skills for {class}", { count: m[1], class: contentName("classes", m[2], locale) });
  m = /^(\d+) Ability Score Improvements? \(two points, or a feat\)$/.exec(line);
  if (m) return t("{count} ability score improvements (two points, or a feat)", { count: m[1] });
  m = /^expertise in (\d+) more proficienc(?:y|ies)$/.exec(line);
  if (m) return t("Expertise in {count} more proficiencies", { count: m[1] });
  m = /^a subclass for (.+) \(due at .+ level (\d+)\)$/.exec(line);
  if (m) return t("Choose a {class} subclass at level {level}", { class: contentName("classes", m[1], locale), level: m[2] });
  m = /^(\d+) fighting styles$/.exec(line);
  if (m) return t("{count} fighting styles", { count: m[1] });
  m = /^(.+): (a|\d+) languages?$/.exec(line);
  if (m) return t("{name}: choose {count} languages", { name: t(m[1]), count: m[2] === "a" ? "1" : m[2] });
  // A ranger may spend half a pick on each of two humanoid races.
  // The sheet omits the feature name, while the join dialog includes it.
  m = /^(?:(.+): )?(?:(\d+) (?:still )?to choose and )?one more humanoid race to pair$/.exec(line);
  if (m) {
    const value = m[2]
      ? t("{count} still to choose", { count: m[2] }) + " " + t("and one more humanoid race to pair")
      : t("one more humanoid race to pair");
    return m[1] ? t("{label}: {value}", { label: t(m[1]), value }) : value;
  }
  m = /^(.+): (\d+) to choose$/.exec(line);
  if (m) return t("{label}: choose {count}", { label: t(m[1]), count: m[2] });
  m = /^(\d+) still to choose$/.exec(line);
  if (m) return t("{count} still to choose", { count: m[1] });
  return t(line);
}

function choiceList(lines: string[], locale: Locale) {
  return lines.map((line) => owedPickLabel(line, locale)).join(translate(locale, "; "));
}

// The "Choices owed" lines, each true for what it lists: one for what the
// next level-up takes, one for the class feature's picks, saying where those
// are made. "The next level-up takes them" once closed a list whose picks
// the sheet itself offered just below.
export function owedChoicesSentences(groups: OwedChoiceGroups, where: OwedPicksWhere, locale: Locale = "en"): string[] {
  const lines: string[] = [];
  if (groups.levelUp.length) {
    lines.push(translate(locale, "Earned and not yet made: {choices}. The next level-up takes them.", { choices: choiceList(groups.levelUp, locale) }));
  }
  if (groups.onSheet.length) {
    const lead = groups.levelUp.length ? "A class feature's picks, also owed" : "Earned and not yet made";
    const list = translate(locale, "{lead}: {choices}.", { lead: translate(locale, lead), choices: choiceList(groups.onSheet, locale) });
    lines.push(
      where === "here"
        ? translate(locale, "{list} Made below, now, without waiting for a level-up.", { list })
        : where === "owner"
          ? translate(locale, "{list} Made on the player's own sheet, without waiting for a level-up.", { list })
          : translate(locale, "{list} Made when a level-up offers the choice.", { list }),
    );
  }
  return lines;
}

// The join confirmation's word on the choices the seat leaves open, said
// where each is made. `onSheet` is the part the character sheet makes (a
// host older than it sends none, so all are the level-up's, as there).
export function joinOwedNote(name: string, owed: string[], onSheet: string[] = [], locale: Locale = "en"): string {
  const sheetSide = owed.filter((line) => onSheet.includes(line));
  const levelUp = owed.filter((line) => !onSheet.includes(line));
  const lead = translate(locale, "This level earned them and {name} has not made them yet.", { name });
  if (!sheetSide.length) {
    return translate(locale, "{lead} The first level-up at this table offers every one, with the usual pickers, and the character sheet lists them until then.", { lead });
  }
  if (!levelUp.length) {
    return translate(locale, "{lead} Once seated, they are made on the character sheet under Choices owed, without waiting for a level-up.", { lead });
  }
  return translate(locale, "{lead} The first level-up at this table offers {levelUp}. The rest ({sheetSide}) are made on the character sheet under Choices owed once seated, without waiting for a level-up.", { lead, levelUp: choiceList(levelUp, locale), sheetSide: choiceList(sheetSide, locale) });
}

// After the confirm sheet's own pickers: what stays for the first level-up,
// and what the character sheet makes once seated.
export function joinOwedLeft(owed: string[], onSheet: string[] = [], locale: Locale = "en"): string[] {
  const levelUp = owed.filter((line) => !onSheet.includes(line));
  const sheetSide = owed.filter((line) => onSheet.includes(line));
  return [
    ...(levelUp.length ? [translate(locale, "Left for the first level-up: {levelUp}.", { levelUp: choiceList(levelUp, locale) })] : []),
    ...(sheetSide.length ? [translate(locale, "Made on the character sheet once seated: {sheetSide}.", { sheetSide: choiceList(sheetSide, locale) })] : []),
  ];
}

// Whether a class at this class level owes its subclass: it has none, and it
// stands at its subclass level or past it. Past it too, because a character
// gets there without one (a level 1 build seated at a level 5 table), and the
// server takes the pick late. The level-up dialog asks this of the level it
// is about to give, so it offers the step whenever the sheet lists the pick
// as owed; it used to ask only at the exact level, which left such a
// character without a subclass for good, since once play starts the
// level-up is a player's only door to one.
export function subclassOwed(entry: { id: string; subclass?: string }, classLevel: number): boolean {
  const at = subclassLevelFor(entry.id);
  return at !== null && !(entry.subclass ?? "").trim() && at <= classLevel;
}
