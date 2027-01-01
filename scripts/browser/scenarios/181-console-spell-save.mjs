// The human GM needs a character's save on the same casting as the slot.
// Exercise the live picker without spending a slot on the shared Clock Table.
import { axeViolations, check, eventually, openPanelTab, untilStill } from "../lib.mjs";

const scenario = {
  name: "console-spell-save",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    const table = ids.clockTables[viewport];
    const open = () => t.open(`/campaigns/${table.id}`);
    const button = (name) => page.getByRole("button", { name, exact: true }).locator("visible=true").first();
    await open();
    await page.evaluate(async () => {
      if (window.odmGame?.setAppLocaleChoice) await window.odmGame.setAppLocaleChoice("en");
      localStorage.setItem("odm.locale", "en");
      document.cookie = "odm_locale=en; path=/; max-age=3600; SameSite=Lax";
    });
    await open();
    await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table's stage" });
    await openPanelTab(t, "dm");
    const party = page.locator(`${root}[data-tour="dm-console-tabs"] button`).filter({ hasText: /^party$/i }).locator("visible=true").first();
    await eventually(() => party.count(), { label: "the Party tab" });
    await t.tap(party);
    const spend = button(/^Spend a slot\b/);
    await eventually(() => spend.count(), { label: "Spend a slot" });
    await t.tap(spend);
    const spell = page.getByRole("textbox", { name: "Spell", exact: true }).locator("visible=true").first();
    await eventually(() => spell.count(), { label: "spell field" });
    const target = button("Character making the save");
    check(!(await target.count()), "a slot alone has no saving throw");
    await spell.fill("Command");
    await eventually(() => target.count(), { label: "the saving throw target" });
    await target.scrollIntoViewIfNeeded();
    await untilStill(page);
    check((await target.innerText()).includes("Pick a character"), "no automatic recipient");
    if (viewport === "phone") check((await target.boundingBox()).height >= 39.5, "phone target size");
    const was = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
    try {
      for (const theme of ["dark", "light"]) {
        await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
        await untilStill(page);
        const issues = await axeViolations(page, `${root}[data-tour="dm-console-tabs"] + .motion-tab`);
        check(!issues.length, JSON.stringify(issues).slice(0, 500));
        await t.shot(`save-${theme}`);
      }
    } finally {
      await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), was);
    }
    await target.focus();
    await target.press("Enter");
    const hero = page.getByRole("menuitemradio", { name: table.heroName, exact: true }).locator("visible=true").first();
    await eventually(() => hero.count(), { label: "the live roster" });
    await t.tap(hero);
    await eventually(async () => (await target.innerText()).includes(table.heroName), { label: "selected recipient" });
    await spell.fill("Frost Edict");
    await eventually(async () => (await target.innerText()).includes("Pick a character"), { label: "a new spell clears the old target" });
    const npc = page.getByRole("textbox", { name: "Cast on someone with no sheet", exact: true }).locator("visible=true").first();
    await npc.fill("The porter");
    await eventually(async () => !(await target.count()), { label: "a named NPC excludes a sheet save" });
  },
};
export default scenario;
