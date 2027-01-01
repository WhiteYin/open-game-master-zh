// Issue 668: the "Previously" recap that opens a session was posted as a
// system line and took the faint italic system style, lighter than the
// narration, so it was easy to miss. It stays a system line (the recap
// filter, the export and the voice read it as one) but the table draws it
// as a card at narration weight under a "Previously" heading.
import assert from "node:assert/strict";
import { register } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

register("./lib/register-jsx.mjs", import.meta.url);

const { SystemMessage } = await import("../src/app/campaigns/[campaignId]/MessageParts.tsx");
const { RECAP_PREFIX, systemNoteWords } = await import("../src/lib/campaign-types.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const recap = `${RECAP_PREFIX}You crossed the ford at dusk and the miller's daughter vanished from the mill.`;

test("the recap is drawn as its own card under a Previously heading", () => {
  const html = renderToStaticMarkup(createElement(SystemMessage, { content: recap, glyph: "cue-bell" }));
  assert.match(html, /session-recap/);
  assert.match(html, /aria-label="Previously"/);
  assert.match(html, />Previously</, "a visible heading");
  assert.match(html, /session-recap-text/);
  assert.match(html, /You crossed the ford at dusk/);
  assert.doesNotMatch(html, /Previously: You crossed/, "the prefix is the heading, not printed twice");
  assert.doesNotMatch(html, /session-sysline/, "not the faint system line");
});

test("any other system line keeps the system style", () => {
  const html = renderToStaticMarkup(createElement(SystemMessage, { content: "Seren walked out on the party.", glyph: "system-party" }));
  assert.match(html, /session-sysline/);
  assert.doesNotMatch(html, /session-recap/);
});

test("the recap keeps the words a stored line has always had", () => {
  // Older app shells draw it as a plain line; its text is unchanged.
  assert.equal(RECAP_PREFIX, "Previously: ");
  assert.equal(systemNoteWords(recap), recap);
});

// A system line reads as the server wrote it in English, and in French as
// the same facts (translateSystemNote). "1 hour passes:" lost its "es" in
// English when the French sync matched both verbs with one key.
const { translateSystemNote } = await import("../src/app/campaigns/[campaignId]/MessageParts.tsx");
const { translate } = await import("../src/lib/i18n/translate.ts");
const { SEASONS_CALENDAR } = await import("../src/lib/dm/calendar.ts");
await import("../src/lib/i18n/fr-catalog.ts");
await import("../src/lib/i18n/zh-catalog.ts");
const zh = Object.assign((key, vars) => translate("zh", key, vars), { locale: "zh" });
const en = (key, vars) => translate("en", key, vars);
const fr = (key, vars) => translate("fr", key, vars);
const { translateEmptyTurn, TABLE_CHANGED_LINE, RESOLVED_TURN_LINE, EMPTY_TURN_LINE } = await import("../src/lib/dm/empty-turn-lines.ts");
test("only the fixed English lines left behind after silent turns are translated", () => {
  for (const line of [TABLE_CHANGED_LINE, RESOLVED_TURN_LINE, EMPTY_TURN_LINE]) {
    assert.equal(translateEmptyTurn(line, en), line);
    assert.match(translateEmptyTurn(line, zh), /\p{Script=Han}/u);
  }
  assert.match(translateEmptyTurn(TABLE_CHANGED_LINE, zh), /无需重复操作/);
  assert.equal(translateEmptyTurn("Roll", () => assert.fail("free prose is not a message key")), "Roll");
});

const lines = [
  "1 hour passes: The storm blows itself out. It is now Firstday 3 Thaw, year 1492, morning, spring.",
  "10 minutes pass: They wait. It is now Firstday 3 Thaw, year 1492, morning, spring.",
  "1 hour passes. It is now Firstday 3 Thaw, year 1492, morning, spring.",
  "Mira death save: rolled 12, success (1 success, 2 failures).",
  "The party splits up: Bram goes to The Docks, and Mira and Tovin stay behind.",
  "Meanwhile, at The Docks: Bram, Mira and Tovin.",
  "Bram and Mira join the others at The Inn.",
  "The goblin boss is knocked out of the saddle; Wolf stays.",
  "Bram is knocked prone and falls from Riding Horse.",
  "Bram is thrown from Riding Horse.",
  "Wolf goes down; The goblin boss jumps clear and lands on its feet.",
  "Riding Horse goes down; Bram jumps clear and lands on their feet.",
  "Riding Horse goes down and Bram falls with it.",
];

test("an English table reads every system line exactly as the server wrote it", () => {
  for (const line of lines) {
    assert.equal(translateSystemNote(en, line), line);
  }
});

test("a stored long rest lists the names once per reason in the reader's language", () => {
  const names = ["Mira", "Tovin", "Dr. Vale"];
  const missed = names.map(name => `${name} (finished a long rest less than 24 hours ago)`).join("; ");
  const line = `The party takes a long rest (8 hours). It is now Fourthday, Greening 2, year 1 (17:10), evening, spring. No benefit from it for ${missed}.`;
  assert.equal(translateSystemNote(en, line), line);
  const said = translateSystemNote(zh, line, SEASONS_CALENDAR);
  assert.match(said, /Mira、Tovin和Dr\. Vale 距上次完成长休不足 24 小时，无法从本次长休中获益。$/);
  assert.doesNotMatch(said, /finished|long rest|Greening|evening/);
});

test("a semicolon inside a long rest reason does not split the party list", () => {
  const line = "The party takes a long rest (8 hours). No benefit from it for Mira (at 0 hit points; a long rest needs at least 1 to begin with); Tovin (dead); Vale (cursed: horrible images and dreams, no benefit from finishing a rest).";
  assert.equal(translateSystemNote(en, line), line);
  const said = translateSystemNote(zh, line);
  assert.match(said, /Mira.*生命值为 0.*至少需要 1 点生命值.*Tovin 已死亡.*Vale 受诅咒影响.*噩梦/);
  assert.doesNotMatch(said, /hit points|dead|cursed|rest/);
});

test("a single clock update can mix waking up, expired conditions and concentration", () => {
  const line = [
    "Mira comes round with 1 hit point.",
    "Mira is no longer shepherded (the effect ran its course).",
    "Mira is no longer enlarged (the effect ran its course).",
    "Vale comes round with 2 hit points.",
    "Tovin Grey's Guidance has run its course; their concentration on it ends.",
    "O'Neil's Enlarge/Reduce has run its course; their concentration on it ends.",
  ].join(" ");
  assert.equal(translateSystemNote(en, line), line);
  assert.equal(translateSystemNote(zh, line), [
    "Mira 恢复了意识，剩余 1 点生命值。",
    "Mira 的「群牧者庇护」效果已结束。",
    "Mira 的变大效果已结束。",
    "Vale 恢复了意识，剩余 2 点生命值。",
    "Tovin Grey 施放的「神导术」持续时间已到，专注结束。",
    "O'Neil 施放的「变巨术/缩小术」持续时间已到，专注结束。",
  ].join(" "));
});

test("expired enemy spells and custom effects retain their own names", () => {
  const line = "Vale is no longer Moonlit (the effect ran its course). Wolf's Silver Echo has run its course; the spell's effects end.";
  assert.equal(translateSystemNote(en, line), line);
  assert.equal(translateSystemNote(zh, line), "Vale 的「Moonlit」效果已结束。 Wolf 施放的「Silver Echo」持续时间已到，法术效果结束。");
});

test("a French table reads the clock, a death save, a split party and a fall from the saddle in French", () => {
  const said = (line) => translateSystemNote(fr, line);
  assert.match(said(lines[0]), /^1 heure s’écoule : /, "one hour, singular");
  assert.match(said(lines[1]), /^10 minutes s’écoulent : /);
  assert.match(said(lines[2]), /^1 heure s’écoule\. Nous sommes/, "no reason given");
  assert.equal(said(lines[3]), "Jet de sauvegarde contre la mort de Mira : 12, réussite (1 réussite, 2 échecs).");
  assert.equal(said(lines[4]), "Le groupe se sépare. Vers The Docks : Bram. Restés en arrière : Mira et Tovin.");
  assert.equal(said(lines[5]), "Pendant ce temps, à The Docks : Bram, Mira et Tovin.");
  assert.equal(said(lines[6]), "Rejoignent les autres à The Inn : Bram et Mira.");
  assert.equal(said(lines[7]), "The goblin boss vide les étriers ; Wolf reste sur place.");
  assert.equal(said(lines[8]), "Bram tombe de Riding Horse et se retrouve à terre.");
  assert.equal(said(lines[9]), "Riding Horse désarçonne Bram.");
  assert.equal(said(lines[10]), "Wolf s’effondre ; The goblin boss saute à temps et retombe sur ses pieds.");
  assert.equal(said(lines[12]), "Riding Horse s’effondre et Bram tombe avec sa monture.");
});

// Play-test 2026-12-18: once a halted turn was retried, its notice stayed in
// the chronicle as a plain system line, all English at a German table.
test("a halted turn's notice, once retried, reads in the table's language, and in English as written", () => {
  const notice = "The GM ran into a problem: The model began repeating the same long passage, so generation was stopped. Retry the turn.";
  assert.equal(translateSystemNote(en, notice), notice);
  const french = translateSystemNote(fr, notice);
  assert.doesNotMatch(french, /ran into a problem|began repeating/, french);
  assert.match(french, /MJ/);
  // A reason the server builds around a number is read back into its parts.
  // (The translator a screen holds knows its language: locale.tsx useT.)
  const failed = translateSystemNote(Object.assign((key, vars) => translate("fr", key, vars), { locale: "fr" }), "The GM ran into a problem: Backend request failed (500).");
  assert.doesNotMatch(failed, /ran into a problem|request failed/, failed);
  assert.match(failed, /\(500\)/);
  // A reason no catalog carries is shown as written behind the translated lead.
  const odd = translateSystemNote(fr, "The GM ran into a problem: something odd.");
  assert.doesNotMatch(odd, /ran into a problem/);
  assert.match(odd, /something odd\./);
});

console.log(`system lines: ${passed} checks passed`);
