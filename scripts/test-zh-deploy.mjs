// A fresh deployment should reach the Chinese wizard without bringing in
// another world's settings. A later restart must keep the operator's edits.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { register } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = mkdtempSync(path.join(tmpdir(), "ogm-zh-deploy-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.ODM_SETUP_PRESET = "zh-deepseek";
register("./lib/register-alias.mjs", import.meta.url);

const { getGlobalConfig, saveGlobalConfig } = await import("../src/lib/db/app-settings.ts");
const { closeDatabaseForRestore } = await import("../src/lib/db/core.ts");
const { draftFromConfig } = await import("../src/app/setup/draft.ts");
const { countUsers } = await import("../src/lib/db/users.ts");
const { embeddingModelFor, MULTILINGUAL_EMBEDDING_MODEL } = await import("../src/lib/language/server-language.ts");
try {
  const config = getGlobalConfig();
  const draft = draftFromConfig(config, true);
  assert.equal(countUsers(), 0);
  assert.equal(draft.serverLanguage, "chinese");
  assert.equal(draft.story, "key");
  assert.equal(draft.key.provider, "deepseek");
  assert.equal(config.text.customApiKey, "");
  assert.equal(config.signupMode, "invite");
  const model = embeddingModelFor(config.serverLanguage, { model: "", dtype: "" });
  assert.equal(model.id, MULTILINGUAL_EMBEDDING_MODEL.id);
  assert.equal(model.dtype, "q8");
  saveGlobalConfig({ serverLanguage: "french", signupMode: "closed", text: { provider: "none" } });
  closeDatabaseForRestore();
  const saved = getGlobalConfig();
  assert.equal(saved.serverLanguage, "french");
  assert.equal(saved.signupMode, "closed");
  assert.equal(saved.text.provider, "none");
  console.log("Chinese first run and saved settings verified.");
} finally {
  closeDatabaseForRestore();
  removeTempDir(dir);
}
