<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Contributing

Before writing code here, read [.github/CONTRIBUTING.md](.github/CONTRIBUTING.md):
the conventions the code keeps (pure `*-logic.ts` modules, zod at every
route, tool errors that say retry or refused, comments that say why), the
checks to run, and short guides for a new DM tool, route or test suite. The
sections below cover the areas with rules of their own.

## Claim an issue before you work on it

Before you start work on a GitHub issue or bug report, in this repository or
the client's, comment on it first to say you are working on it, so nobody
else starts the same fix. Check its comments and linked pull requests first;
if someone has already claimed it, ask them before you start. Link the pull
request once it is open.

## 汉化仓库的 Issue 与 PR 处理规范

以下规则仅适用于 `WhiteYin/open-game-master-zh`。操作前核对目标仓库，
不要假定 `origin` 指向汉化仓库。维护者授权的自动化助手按以下流程处理任务。

**仓库规范更新。** 仅修改 `AGENTS.md` 等仓库规范文档时，同步汉化仓库的
`main` 并检查差异后，直接提交并推送到该分支，无需创建 PR。涉及代码或运行配置的改动仍走 PR 流程。

1. **核对并认领 Issue。** 每次处理时检查标签、类别（Issue Type）、分配人、
   Issue 的开放或关闭状态，以及可用的项目状态。可按问题内容、实际负责人和进度合理调整这些字段。
   按上文要求先查看评论和关联 PR，尊重已有认领，再留言认领。
2. **为自动回复署名。** GPT 在 Issue 下发布的每条回复，包括认领、进度、
   PR 链接和结案说明，末尾都要另起一行写 `来源于 GPT 自动回复（模型版本）`。
   将括号内的占位文字替换为当前会话可确认的模型名称和版本。例如，只能确认
   GPT-6 时写 `来源于 GPT 自动回复（GPT-6）`。无法确认版本时写“版本未知”，
   不猜测小版本或代号。
3. **验证并提交修复。** 处理缺陷时先复现问题。确认后从汉化仓库最新的 `main` 创建分支，
   补充回归测试，提交以该仓库 `main` 为目标的 PR，并立即在 Issue 下留言关联。
4. **自行审查并合并。** 助手对自己为维护者提交的 PR 检查完整差异、测试结果、
   CI 状态和审查意见，解决发现的问题。确认待合并的提交与审查版本一致，
   且满足仓库合并要求后，自行将草稿转为待审并合并，无需再次请求维护者确认。
   自审不能代替仓库要求的独立审批，不得绕过分支保护。
5. **合并后再关闭 Issue。** 修复 PR 合并前保持 Issue 开放。遇到阻塞时说明原因。
   可在 PR 描述中使用 `Fixes #编号`，由 GitHub 在合并到默认分支时自动关闭。
   确认 PR 已合并且问题已解决后，核对 Issue 状态，必要时手动关闭为已完成，
   并在 Issue 下回复修复结果、验证情况和 PR 链接。

## Token artwork

Before creating or replacing monster, NPC or character artwork, read
[docs/art/token-readability.md](docs/art/token-readability.md). These images also
appear as small round tokens: review the shipped asset at 96px and 40px, preserve
existing paths for repaints, and reuse approved art that already reads well.

## Creature artwork and content sources

Before creating or replacing creature art, adding bestiary content, or changing
image prompts, read [docs/art/creature-art-guidance.md](docs/art/creature-art-guidance.md).
Use a named SRD creature, an original design, or a separately licensed subject
with recorded permission. Do not let a generic prompt such as "aberration"
introduce a beholder or mind flayer. Inspect the rendered anatomy as well as the
prompt, and preserve the source and edit history with each art change.

## Addon framework

Before changing anything under `src/lib/addons/`, the addon routes, or the
board view bridge, read [docs/addons/framework.md](docs/addons/framework.md):
the code map, the rules every change keeps (addons propose and the server
disposes, no secrets in an addon's environment, sandboxed board views), and
the steps for a new manifest field, bridge message or extension point.
Regenerate `docs/addons/addon.schema.json` with
`node scripts/build-addon-schema.mjs` whenever the manifest schema changes.

## Sharing

Players share what happens at their table as pictures and files (share
cards, PDFs, Discord recaps). Before changing anything under
`src/lib/share/`, `src/components/share/` or the Discord routes, and when a
new feature makes something players would want to show off (a moment, a
creation, a place, an export), read [docs/sharing.md](docs/sharing.md):
give it a Share button in the same change, built from what the viewer can
already see, with the quiet credit every share carries.

## Settings, options and toggles

Every control is paid for by everyone who meets it: a setting by every
player who sets up a campaign, a field by every author who fills the form.
Add one when the feature needs it, and earn its place first. Before adding a
setting, option, toggle, picker, button or field anywhere (the campaign
creator, a campaign's panels, the sheet, the admin console, the workshop),
and when reviewing an issue or pull request that asks for one:

1. Ship a good default first. If one default serves most tables, the feature
   needs no setting. A default that is only "off" or "same as before" means
   the feature is not finished.
2. Keep it out of the campaign creator unless it must be decided before the
   first scene and has no safe default (today: the setting, who runs the
   story, the players, safety). Everything else starts from its default and
   is changed later in the campaign's own settings.
3. One control per idea. A preset picker beats several toggles; "Custom"
   opens the detailed fields.
4. Show a control only when it can matter: no art style while pictures are
   off.
5. Someone who always customizes the same way saves it once as their
   personal defaults (`src/app/create-campaign/defaults.ts`); that is not a
   reason for another toggle.
6. Stop and justify it before building. Write down what goes wrong without
   the control, why a good default or a control that already exists cannot
   cover it, and who will use it. If that holds, build it; if it does not,
   the feature needs no control. The pull request carries the justification
   and a screenshot of the control where it lives, with its default (the
   feature request and pull request templates ask for these).
7. Make it accessible and easy to understand:
   - a visible label in plain words that says what it does, and a short
     hint or an ⓘ glossary where the choice or its terms are not obvious;
   - named for screen readers (a real label, `aria-label` on an icon-only
     button, a group or dialog role for a question it asks), reachable and
     usable by keyboard with a visible focus ring, never only on hover;
   - a finger-sized target on phones (at least 40px, the size of the kit's
     own controls), readable at phone width, and legible in the day and
     night themes;
   - moving and placed like the controls around it, so it looks like it
     belongs there;
   - checked on the website and in the app shells (`--app` in the browser
     harness), with axe where a page has a scenario for it
     (`32-builder-a11y`).

## Releases

Before cutting, promoting or fixing a release of the server or the apps, read
[docs/releases.md](docs/releases.md). Versions are plain `x.y.z`; whether a
release is a beta or stable is only its GitHub prerelease flag. Once betas
have started (the client repository's `PUBLISH_AS_BETA` variable is `true`),
publish every server release with `--prerelease`, never `--latest`, and make
a release stable only by promoting a beta that meets the doc's checks. Never
promote a release, or set that variable, unless the maintainer asks for it.

## Appearance themes

Before changing app themes, read [docs/appearance-themes.md](docs/appearance-themes.md).
Use the central catalog, neutral theme hooks and shared ThemeOrnaments renderer.
Run npm run test:appearance and the documented disposable browser preview.

## Translations

Before changing a catalog (`src/lib/i18n/*.json`), a translated rulebook, a
name table, or adding a language, read [docs/translation.md](docs/translation.md).
English is the key and the fallback; a machine translation with a glossary of
the SRD's terms comes first and a person's line always wins over it; a
translation changes words, not code; and no release waits on one. Run
`npx vitest run scripts/test-i18n-gettext.mjs` after any catalog change.
