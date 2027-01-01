import { z } from "zod";
import { textKey } from "@/lib/language/text-logic";

const label = z.string().trim().min(1).max(200);
const names = z.array(label).max(32);
const level = z.number().int().min(1).max(9);

// Only these facts may cross into the shared transcript. In particular an
// engine error can name secret creatures, internal tools and unplayed spells.
export const castProblem = z.discriminatedUnion("code", [
  z.object({ code: z.literal("hands"), material: z.boolean(), held: label, weapon: label }),
  z.object({ code: z.literal("targets"), max: z.number().int().positive(), count: z.number().int().positive() }),
  z.object({ code: z.literal("slot"), level, alternative: z.object({ level, left: z.number().int().positive() }).optional() }),
  z.object({ code: z.enum(["voice", "armor", "rage", "form", "unprepared", "dead", "living", "expired", "focus", "material", "rules"]) }),
]);
export type CastProblem = z.infer<typeof castProblem>;

export const spellChoice = z.enum(["variant", "creature", "healing"]);
export type SpellChoice = z.infer<typeof spellChoice>;

const fields = { caster: label, spell: label, targets: names };
const ended = z.object({ spell: label, targets: names }).optional();
const outcome = z.discriminatedUnion("kind", [
  z.object({ ...fields, kind: z.literal("applied"), ended, healed: z.number().int().nonnegative().optional() }),
  z.object({ ...fields, kind: z.literal("cast"), ended }),
  z.object({ ...fields, kind: z.literal("refused"), problem: castProblem }),
  z.object({ ...fields, kind: z.literal("unconfirmed"), stillOn: names.optional() }),
  z.object({ ...fields, kind: z.literal("waiting-choice"), choice: spellChoice }),
  z.object({ ...fields, kind: z.literal("resisted"), ability: z.enum(["str", "dex", "con", "int", "wis", "cha"]), spentSlot: level.optional() }),
  z.object({ ...fields, kind: z.enum(["waiting-roll", "waiting-target", "no-effect"]) }),
]);
export type SpellOutcome = z.infer<typeof outcome>;

export function readSpellOutcomes(value: unknown): SpellOutcome[] {
  return Array.isArray(value) ? value.slice(0, 48).flatMap((entry) => {
    const parsed = outcome.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  }).slice(0, 24) : [];
}

// A direct order may follow an action or address a companion. Keep
// qualifications with the order: "if ... then cast" is still only a plan.
export function spellOrders(line: string): string[] {
  if (line.length > 1200 || /^\s*(?:[(（]?\s*ooc\b|场外|题外|规则|\/\/)/iu.test(line)) return [];
  // Punctuation inside a title belongs to it ("Not This Day!" has
  // two exclamations in Chinese). Keep it intact when separating actions.
  return line.split(/(?<=[。！？.!?])(?![^\n「【《」】》]*[」】》]|\s*(?:on |at |for ))\s*|[\n;；]+/iu).flatMap((part) => {
    const text = part.trim().replace(/[。.!！]+$/u, "").trim();
    if (!text || text.length > 360 || /[?？](?!\s*(?:on |at |for |[」】》]))|[“”"]|如果|要是|假如|假设|能不能|是否|可以吗|先不|不要|别给|打算|准备好后|计划|待会|等到|之前|上次|刚才|我说|问道|(?:吗|么)$|\b(?:if|unless|when|later|would|could|should|might|plan|don't|said|yesterday|previously)\b/iu.test(text)) return [];
    // Keep an address such as "Aylin, please cast ..." with its command.
    return text.split(/\s*(?:[，,]?\s*(?:然后|接着|随后)|[，,]再|\band\s+then\b)\s*/iu);
  });
}

const quotePattern = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function declaredSpell(line: string, caster: string, names: string[], requireName = false): string | null {
  const who = quotePattern(caster);
  const address = "(?:(?:我)?(?:请|让|麻烦)?\\s*" + who + "(?:[，,]|\\s)*|(?:please\\s+)?ask\\s+" + who + "\\s+to\\s+)";
  for (let text of spellOrders(line)) {
    const named = new RegExp("^" + address, "iu").exec(text);
    if (requireName && !named) continue;
    if (named) text = text.slice(named[0].length);
    text = text.replace(/^(?:我|本人|I\s+)?(?:现在|再次|再|先|直接|请|麻烦|帮忙|please\s+|now\s+|then\s+)*/iu, "").trim();
    const touch = /^(?:touch|tap)\s+(.+?)\s+and\s+cast\s+/iu.exec(text);
    if (touch) text = "cast " + text.slice(touch[0].length);
    for (const name of new Set(names)) {
      if (!name || !text.toLowerCase().includes(name.toLowerCase())) continue;
      const spell = "[「【《]?" + quotePattern(name) + "[」】》]?";
      const action = "(?:施放|施展|释放|使用|施法|放|用|上|补|加|来)(?:一个|一次|一道|个|下)?";
      const order = new RegExp("^(?:(?:给|对|向)\\s*(.{1,100}?)\\s*)?(?:再)?" + action + "\\s*" + spell + "(?:\\s*(?:给|在|于|到|对|向)\\s*(.+?)(?:身上)?)?(?:吧|！)?$", "iu").exec(text);
      if (order) return (order[1] ?? order[2] ?? "").trim();
      const move = new RegExp("^(?:把|将)\\s*" + spell + "\\s*(?:转给|换给|转移到|施放给|给|用在|放在)\\s*(.+?)(?:身上)?(?:吧)?$", "iu").exec(text);
      if (move) return move[1].trim();
      const english = new RegExp("^(?:cast|recast|use)\\s+" + spell + "(?:\\s+(?:on|at|for)\\s+(.+?))?(?:,? please)?$", "iu").exec(text);
      if (english) return touch && /^(?:him|her|them)$/iu.test(english[1] ?? "") ? touch[1] : english[1] ?? "";
    }
  }
  return null;
}

// The leveled-spell narration guard cannot catch a cantrip. Only remove
// clear present-tense claims about a named, unconfirmed recipient. Preserve
// questions, dialogue, other actions, and any dice markers on their own lines.
export function withoutUnsupportedGuidance(text: string, receipts: SpellOutcome[], engineName: (name: string) => string = (name) => name): string {
  const claims: RegExp[] = [];
  for (const receipt of receipts) {
    if (receipt.kind !== "unconfirmed" && receipt.kind !== "refused") continue;
    const { spell } = receipt;
    if (!receipt.targets.length || textKey(engineName(spell)) !== "guidance") continue;
    // A copy shares the mechanics, but one casting never proves that a
    // different copy landed. Match the exact printed name as literal text.
    const title = quotePattern(spell);
    for (const target of receipt.targets) {
      if (receipts.some((r) => r.kind === "applied" && r.spell === spell && r.targets.includes(target))) continue;
      const who = quotePattern(target);
      const receives = who + "\\s*(?:也|已经|已|成功|现在|同样|又|再次){0,3}\\s*(?:获得|得到|受到|享有|被施加)了?(?:[^，。！？\\n]{0,18}的)?(?:" + title + "|神导术|加护)";
      const gains = who + " (?:also )?(?:receives|gains|has received|is granted) (?:the benefit of )?" + title + "(?![\\p{L}\\p{N}_])";
      claims.push(new RegExp("(?:" + receives + "|" + gains + ")", "iu"));
    }
  }
  if (!claims.length) return text;
  return text.replace(/[^。！？.!?\n]+[。！？.!?]?/gu, (sentence) => {
    if (/[?？“”「」"[\]]|如果|假如|是否|可以|没有|并未|未能|之前|上次|\b(?:if|unless|previously)\b/iu.test(sentence)) return sentence;
    return claims.some((claim) => claim.test(sentence)) ? "" : sentence;
  }).trim();
}

export type Attempt = { casterId: string; targetIds: string[]; requestedIds?: string[]; outcome: SpellOutcome };

// Keep separate successful castings even for the same targets. A later
// correction replaces only its own unresolved attempt, never an earlier hit.
export function finalAttempts(attempts: Attempt[]): SpellOutcome[] {
  const kept: Attempt[] = [];
  for (const attempt of attempts) {
    const { casterId, targetIds, outcome } = attempt;
    const replaces = (prev: Attempt) => {
      if (prev.casterId !== casterId || textKey(prev.outcome.spell) !== textKey(outcome.spell)) return false;
      const same = prev.targetIds.length === targetIds.length && targetIds.every((id) => prev.targetIds.includes(id));
      if (prev.outcome.kind === "waiting-target" && !prev.targetIds.length) return true;
      if (prev.outcome.kind === "refused" && prev.outcome.problem.code === "targets" && outcome.kind === "applied") {
        return targetIds.length > 0 && targetIds.every((id) => prev.targetIds.includes(id));
      }
      return same && ["unconfirmed", "refused", "waiting-roll", "waiting-target", "waiting-choice"].includes(prev.outcome.kind);
    };
    if (outcome.kind === "unconfirmed" && kept.some((prev) => prev.outcome.kind !== "unconfirmed" && replaces(prev))) continue;
    // A single retry can correct both an excessive target list and a
    // later refusal for the corrected target. Keep neither draft.
    for (let i = kept.length - 1; i >= 0; i--) {
      if (replaces(kept[i])) kept.splice(i, 1);
    }
    kept.push(attempt);
  }
  return readSpellOutcomes(kept.map(({ outcome }) => outcome));
}
