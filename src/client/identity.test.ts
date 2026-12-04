import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { clearSessionToken, currentToken, identityOrigin, saveSessionToken, sessionTokenFile } from "./identity.ts";

test("a shell only uses its own session key and never another terminal's join", t => {
  const old = process.env.HIVEMIND_TOKEN;
  t.after(() => { if (old === undefined) delete process.env.HIVEMIND_TOKEN; else process.env.HIVEMIND_TOKEN = old; });
  delete process.env.HIVEMIND_TOKEN;
  assert.equal(currentToken(), undefined);
  assert.equal(currentToken("explicit-terminal"), "explicit-terminal");
  process.env.HIVEMIND_TOKEN = "shell-session";
  assert.equal(currentToken(), "shell-session");
});

test("server origins reject credentials, paths and queries", () => {
  assert.equal(identityOrigin("http://127.0.0.1:7420/"), "http://127.0.0.1:7420");
  for (const bad of ["http://user:pass@127.0.0.1:7420", "http://127.0.0.1:7420/api", "http://127.0.0.1:7420?x=1", "ftp://127.0.0.1"])
    assert.throws(() => identityOrigin(bad));
});

test("a stored session key is private, per terminal, and ignores symlinks", t => {
  const keys = ["HIVEMIND_TOKEN", "HIVEMIND_HOME", "HIVEMIND_TMUX_SESSION"] as const;
  const old = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  t.after(() => { for (const k of keys) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } });
  delete process.env.HIVEMIND_TOKEN;
  process.env.HIVEMIND_HOME = mkdtempSync(path.join(tmpdir(), "hm-id-"));
  delete process.env.HIVEMIND_TMUX_SESSION;
  assert.equal(saveSessionToken("outside"), false);
  assert.equal(currentToken(), undefined);

  process.env.HIVEMIND_TMUX_SESSION = "hm-one";
  assert.equal(saveSessionToken("tok-one"), true);
  const file = sessionTokenFile()!;
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(statSync(path.dirname(file)).mode & 0o777, 0o700);
  assert.equal(currentToken(), "tok-one");
  process.env.HIVEMIND_TOKEN = "env-wins";
  assert.equal(currentToken(), "env-wins");
  delete process.env.HIVEMIND_TOKEN;

  process.env.HIVEMIND_TMUX_SESSION = "hm-two";
  assert.equal(currentToken(), undefined, "another terminal never reads this key");

  process.env.HIVEMIND_TMUX_SESSION = "hm-one";
  process.env.HIVEMIND_URL = "http://127.0.0.1:9999";
  assert.equal(currentToken(), undefined, "a key for another server is ignored");
  delete process.env.HIVEMIND_URL;
  clearSessionToken();
  assert.equal(currentToken(), undefined);

  // a symlink planted at the key path is replaced on save and ignored on read
  const target = path.join(process.env.HIVEMIND_HOME, "target.json");
  writeFileSync(target, JSON.stringify({ token: "planted", origin: identityOrigin() }));
  mkdirSync(path.dirname(file), { recursive: true });
  symlinkSync(target, file);
  assert.equal(currentToken(), undefined);
  saveSessionToken("real");
  assert.equal(currentToken(), "real");
  assert.match(String(readFileSync(target, "utf8")), /planted/);
});
