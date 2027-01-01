// PR 1254: a ritual the server finished, or one the rules refused, leaves a
// receipt under the GM's passage, apart from the prose: who cast what, the
// minutes that went by, and that no slot was spent. The card wears the roll
// card's frame, which is night violet by night and pale lilac by day, and it
// was first written in a fixed pale green, amber and grey that could not be
// read on the lilac. Its words are the frame's own inks now, and this reads
// them against the frame in both themes, at the desk and on a phone, where
// the card must also stay inside the transcript.
import { check, eventually, untilStill } from "../lib.mjs";

// [red, green, blue] of each ink and of the two ends of the frame's wash.
const inks = (card) => card.evaluate((node) => {
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  // A canvas reads any colour the browser reports (oklab, a custom property).
  const parts = (text) => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = "#000";
    context.fillStyle = text;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const frame = getComputedStyle(node);
  return {
    wash: [parts(frame.getPropertyValue("--check-bg-a")), parts(frame.getPropertyValue("--check-bg-b"))],
    lines: [...node.querySelectorAll("p")].map((line) => ({ text: line.textContent.trim(), color: parts(getComputedStyle(line).color) })),
  };
});
const lit = ([r, g, b]) => {
  const channel = (value) => (value / 255 <= 0.03928 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};
const ratio = (one, two) => (Math.max(lit(one), lit(two)) + 0.05) / (Math.min(lit(one), lit(two)) + 0.05);

export default {
  name: "ritual-receipt",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids } = t;
    const setLanguage = (value) => page.evaluate(async (locale) => {
      // The app stays mounted between routes, so use its language switch.
      if (window.odmGame?.setAppLocaleChoice) await window.odmGame.setAppLocaleChoice(locale);
      localStorage.setItem("odm.locale", locale);
      document.cookie = `odm_locale=${locale}; path=/; max-age=3600; SameSite=Lax`;
    }, value);
    const setTheme = (mode) => page.evaluate((choice) => {
      window.localStorage.setItem("odm.theme", choice);
      // What applyTheme does: the app's screens do not reload between pages.
      document.documentElement.dataset.theme = choice;
      document.documentElement.style.colorScheme = choice;
    }, mode);
    try {
      for (const mode of ["dark", "light"]) {
        await t.open(`/campaigns/${ids.receiptsId}`);
        // The host can default to Chinese even with an English browser.
        await setLanguage("en");
        await setTheme(mode);
        await t.open(`/campaigns/${ids.receiptsId}`);
        const log = page.locator(`${root}.session-transcript`).locator("visible=true").first();
        await log.waitFor({ state: "visible", timeout: 30_000 });
        const cards = log.locator(".check-card").filter({ hasText: "Rowan Ashby" });
        await eventually(async () => (await cards.count()) === 2, { timeoutMs: 30_000, label: `the two receipts (${mode})` });
        await untilStill(page).catch(() => undefined);

        const done = await inks(cards.nth(0));
        check(
          JSON.stringify(done.lines.map((line) => line.text)) === JSON.stringify(["Ritual completed", "Rowan Ashby · Detect Magic", "10 minutes elapsed · No spell slot spent"]),
          `the finished ritual's receipt says what the server did (${JSON.stringify(done.lines.map((line) => line.text))})`,
        );
        const refused = await inks(cards.nth(1));
        check(
          JSON.stringify(refused.lines.map((line) => line.text)) === JSON.stringify(["Ritual not performed", "Rowan Ashby · Mage Armor"]),
          `the refused ritual's receipt claims no time and no cost (${JSON.stringify(refused.lines.map((line) => line.text))})`,
        );
        for (const { wash, lines } of [done, refused]) {
          for (const line of lines) {
            for (const behind of wash) {
              check(behind[3] > 0.9 && ratio(line.color, behind) >= 4.5, `"${line.text}" reads in the ${mode} theme (${line.color} on ${behind})`);
            }
          }
        }
        // On a phone the card stays inside the transcript, however long the names.
        const pane = await log.boundingBox();
        for (const index of [0, 1]) {
          const box = await cards.nth(index).boundingBox();
          check(box.x >= pane.x - 1 && box.x + box.width <= pane.x + pane.width + 1, `receipt ${index + 1} stays inside the transcript (${Math.round(box.x)}..${Math.round(box.x + box.width)} in ${Math.round(pane.x)}..${Math.round(pane.x + pane.width)})`);
        }
        await cards.nth(0).scrollIntoViewIfNeeded();
        await t.shot(`receipts-${mode}`);
        const spells = log.locator(".check-card").filter({ hasText: "艾林" });
        check(await spells.count() === 8, "each cast has its own receipt");
        check((await spells.nth(2).textContent()).includes("艾林’s 星引术 was still on Kara."), "the previous effect keeps its workshop name");
        for (const card of await spells.all()) {
          const box = await card.boundingBox();
          check(box.x >= pane.x - 1 && box.x + box.width <= pane.x + pane.width + 1, "spell receipt fits the transcript");
          check(await card.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), "spell receipt wraps inside its frame");
        }
        try {
          await setLanguage("zh");
          await t.open(`/campaigns/${ids.receiptsId}`);
          await eventually(async () => (await spells.count()) === 8 && (await spells.first().innerText()).includes("神导术"), { label: "Chinese spell receipts" });
          const lines = await spells.allTextContents();
          check(lines[0].includes("转移了专注") && lines[0].includes("Fish"), "previous recipient is visible");
          check(lines[1].includes("盾牌") && lines[1].includes("取消装备钉头锤"), "the sheet action names the weapon");
          check(lines[2].includes("未结算") && lines[2].includes("艾林的星引术仍在Kara身上"), "a missing result stays unconfirmed");
          check(lines[3].includes("目标抵抗") && lines[3].includes("感知") && lines[3].includes("已消耗 1 个 1 环法术位"), "a resisted spell reports the actual save and payment");
          check(lines[4].includes("等待选择目标"), "a target choice is pending");
          check(lines[7].includes("等待选择") && lines[7].includes("效果"), "a spell choice is pending");
          check(!lines.slice(3).join("").includes("未结算"), "a saved or paid spell is distinct from a missing result");
          await eventually(async () => await page.getByText(/命令术 · 等待掷骰/).first().isVisible(), { label: "live roll card" });
          await spells.nth(4).scrollIntoViewIfNeeded();
          await t.shot(`saves-${mode}`);
          await spells.nth(1).scrollIntoViewIfNeeded();
          await t.shot(`casts-${mode}`);
        } finally {
          await setLanguage("en");
        }
      }
    } finally {
      await setTheme("dark").catch(() => undefined);
    }
  },
};
