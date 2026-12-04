import { chmodSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { hiveHome } from "../server/paths.ts";
import { TERMINAL_SESSION_ENV, terminalSessionName } from "../shared/terminal-session.ts";

/** A server origin without credentials, path or query; used to validate HIVEMIND_URL. */
export function identityOrigin(raw = process.env.HIVEMIND_URL ?? "http://127.0.0.1:7420"): string {
  const url = new URL(raw);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash || !["", "/"].includes(url.pathname))
    throw new Error("Expected a server origin without credentials, path or query");
  return url.origin;
}
/**
 * The per-terminal session key file, for agents whose shell does not persist (each Claude Bash call is a new shell).
 * Keyed by the Hivemind tmux session, so no terminal ever reads another's key; null outside one.
 */
export function sessionTokenFile(env: Readonly<Record<string, string | undefined>> = process.env): string | null {
  const session = terminalSessionName(env[TERMINAL_SESSION_ENV]);
  return session ? path.join(hiveHome(), "sessions", `${session}.json`) : null;
}

/** Store the session key for this terminal: directory 0700, file 0600, never through a symlink. */
export function saveSessionToken(token: string, env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  const file = sessionTokenFile(env);
  if (!file) return false;
  const dir = path.dirname(file);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!lstatSync(dir).isDirectory()) throw new Error(`${dir} is not a directory`);
  chmodSync(dir, 0o700);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ token, origin: identityOrigin() }), { mode: 0o600, flag: "wx" });
  renameSync(tmp, file); // replaces a symlink at `file` instead of following it
  return true;
}

/** Forget this terminal's stored key (`leave`). */
export function clearSessionToken(env: Readonly<Record<string, string | undefined>> = process.env): void {
  const file = sessionTokenFile(env);
  if (file) rmSync(file, { force: true });
}

function storedToken(): string | undefined {
  const file = sessionTokenFile();
  if (!file) return undefined;
  try {
    if (!lstatSync(file).isFile()) return undefined; // symlinks and anything else are ignored
    const saved = JSON.parse(readFileSync(file, "utf8")) as { token?: unknown; origin?: unknown };
    return typeof saved.token === "string" && saved.origin === identityOrigin() ? saved.token : undefined;
  } catch {
    return undefined;
  }
}

export function currentToken(cliToken?: string): string | undefined {
  // An explicit shell token belongs to that shell. The stored key belongs to this Hivemind terminal session only:
  // never fall back to another terminal's last join, even if its server/project happens to match.
  return cliToken || process.env.HIVEMIND_TOKEN || storedToken();
}
