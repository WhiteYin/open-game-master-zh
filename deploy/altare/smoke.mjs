// Run this separately from the regular test suite. Only the Docker engine
// and the local image are needed, with no exposed port or external network.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const docker = (...args) => execFileSync("docker", args, { encoding: "utf8" }).trim();
const volume = "ogm-altare-check-" + randomUUID();
// Two different tags exercise an in-place upgrade with the old database.
const first = process.argv[2] ?? "ogm-zh:altare";
const replacement = process.argv[3] ?? first;
const check = `
  const assert = require("node:assert/strict");
  const fs = require("node:fs");
  const path = require("node:path");
  const env = process.env;
  assert.equal(env.ODM_SETUP_PRESET, "zh-deepseek");
  assert.equal(env.COOKIE_SECURE, "1");
  const fresh = process.argv[1] === "first";
  for (const dir of ["data", "public/uploads", "public/generated", "public/generated-audio", "models/speech"]) {
    assert.equal(fs.realpathSync(dir), "/persist/" + path.basename(dir));
    const marker = path.join(dir, "test-marker");
    if (fresh) fs.writeFileSync(marker, "saved");
    else assert.equal(fs.readFileSync(marker, "utf8"), "saved");
  }
  assert.ok(fs.statSync("data/local-roleplay.sqlite").size > 0);
  const key = fs.readFileSync("data/.db-key", "utf8");
  assert.match(key, /^[a-f0-9]{64}$/);
  const fingerprint = require("node:crypto").createHash("sha256").update(key).digest("hex");
  if (fresh) fs.writeFileSync("/persist/key-check", fingerprint);
  else assert.equal(fs.readFileSync("/persist/key-check", "utf8"), fingerprint);
`;

docker("volume", "create", volume);
try {
  for (const stage of ["first", "redeploy"]) {
    const id = docker("run", "--detach", "--pull=never", "--network=none",
      "--memory=4g", "--cpus=1.25", "-v", volume + ":/persist", stage === "first" ? first : replacement);
    try {
      for (let n = 0; ; n++) {
        assert.equal(docker("inspect", "--format", "{{.State.Running}}", id), "true");
        if (docker("exec", id, "node", "-e",
          "fetch('http://127.0.0.1:3005/api/health').then(r=>console.log(r.status)).catch(()=>{})") === "200") break;
        if (n >= 45) throw new Error("Health check timed out");
        await delay(1000);
      }
      docker("exec", id, "node", "-e", check, stage);
      console.log(stage, "HTTP 200, storage and database key verified");
    } finally {
      docker("stop", "-t", "15", id);
      docker("rm", id);
    }
  }
} finally {
  docker("volume", "rm", volume);
}
