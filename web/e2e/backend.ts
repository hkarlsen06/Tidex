/**
 * The throwaway Convex backend the e2e suite runs against, started by playwright.config.ts.
 *
 * Runs the same Convex release as production (backend/ops/convex-runtime/release.json) as a
 * native arm64 binary, on the ports e2e/env.ts picked for this run. A template (database plus
 * files) with the functions deployed, the env vars set and the superadmin seeded is built once per
 * content hash of backend/convex and cached in web/.e2e/backend. The deployed copy also trusts e2e
 * tokens (e2e/fakeAuth.ts); backend/convex itself stays as it is. Every run starts from a fresh
 * copy of the template in the system temp directory, so no test data outlives a run and the
 * shared dev backend is never touched.
 */
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKEND_PORT, BACKEND_SITE_PORT, CLERK_PUBLISHABLE_KEY, clerkSecretKey } from "./env";
import { E2E_ISSUER, e2eAuthProvider } from "./fakeAuth";

const WEB = fileURLToPath(new URL("..", import.meta.url));
const BACKEND = join(WEB, "../backend");
const CACHE = join(WEB, ".e2e/backend");
const RELEASE = JSON.parse(readFileSync(join(BACKEND, "ops/convex-runtime/release.json"), "utf8")) as { release: string };
const BINARY = join(homedir(), ".cache/convex/binaries", RELEASE.release, "convex-local-backend");
const BINARY_ZIP = "convex-local-backend-aarch64-apple-darwin.zip";
const INSTANCE = "tidex-e2e";
const ORIGIN = `http://127.0.0.1:${BACKEND_PORT}`;
const SITE = `http://127.0.0.1:${BACKEND_SITE_PORT}`;
const SUPERADMIN = { id: "032d8c2a-9af6-4777-99f0-24e2c4058bf3", clerk: process.env.E2E_SUPERADMIN_CLERK_ID ?? "user_3KxjwECIchQJibGNM074P22RnQx" };
/** Bump when the seed or the way the template is built changes. */
const TEMPLATE_VERSION = 2;

const log = (message: string) => console.log(`[e2e backend] ${message}`);

function persisted(name: string, make: () => string): string {
  const file = join(CACHE, name);
  if (existsSync(file)) return readFileSync(file, "utf8");
  mkdirSync(CACHE, { recursive: true });
  const value = make();
  writeFileSync(file, value, { mode: 0o600 });
  return value;
}

function ensureBinary() {
  if (existsSync(BINARY)) return;
  log(`downloading the Convex ${RELEASE.release} binary`);
  const dir = join(BINARY, "..");
  mkdirSync(dir, { recursive: true });
  const zip = join(dir, BINARY_ZIP);
  execFileSync("curl", ["-fsSL", "-o", zip, `https://github.com/convex/convex-backend/releases/download/${RELEASE.release}/${BINARY_ZIP}`]);
  execFileSync("unzip", ["-o", "-q", zip, "-d", dir]);
  rmSync(zip);
  execFileSync("chmod", ["+x", BINARY]);
}

function vapid() {
  const pair = JSON.parse(
    persisted("vapid.json", () => {
      const jwk = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ format: "jwk" });
      const publicKey = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, "base64url"), Buffer.from(jwk.y!, "base64url")]);
      return JSON.stringify({ publicKey: publicKey.toString("base64url"), privateKey: jwk.d });
    }),
  ) as { publicKey: string; privateKey: string };
  return pair;
}

/** The env vars the deployment needs; the Clerk ones come from the dev instance, as in the shared dev backend. */
function deploymentEnv(): Record<string, string> {
  const keys = vapid();
  return {
    CLERK_JWT_ISSUER_DOMAIN: `https://${atob(CLERK_PUBLISHABLE_KEY.split("_")[2]).replace(/\$$/, "")}`,
    CLERK_SECRET_KEY: clerkSecretKey(),
    VAPID_PUBLIC_KEY: keys.publicKey,
    VAPID_PRIVATE_KEY: keys.privateKey,
    VAPID_SUBJECT: "mailto:e2e@example.com",
  };
}

/** e2e:createUser, the e2e token's stand-in for users:ensureCurrent, which asks Clerk for the user. */
const E2E_MODULE = `import { v } from "convex/values";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";

export const createUser = action({
  args: { email: v.string(), name: v.string() },
  handler: async (ctx, { email, name }): Promise<string> => {
    const identity = await ctx.auth.getUserIdentity();
    if (identity?.issuer !== ${JSON.stringify(E2E_ISSUER)}) throw new Error("e2e:createUser takes e2e tokens only");
    return await ctx.runMutation(internal.users.linkOrCreate, { clerk_user_id: identity.subject, email: email.toLowerCase(), name, accounts: [] });
  },
});
`;

/** Adds the e2e sign-in to the scratch copy that is deployed; backend/convex itself never trusts it. */
function addE2eAuth(convexDir: string) {
  const file = join(convexDir, "auth.config.ts");
  const source = readFileSync(file, "utf8");
  if (!source.includes("providers: [")) throw new Error("backend/convex/auth.config.ts has no `providers: [` to add the e2e provider to");
  writeFileSync(file, source.replace("providers: [", `providers: [\n    ${JSON.stringify(e2eAuthProvider())},`));
  writeFileSync(join(convexDir, "e2e.ts"), E2E_MODULE);
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? filesUnder(join(dir, e.name)) : [join(dir, e.name)]))
    .sort();
}

/** Identifies a template: the backend source, the runtime, the env and the seed. */
function templateKey(env: Record<string, string>): string {
  const hash = createHash("sha256");
  hash.update(`${TEMPLATE_VERSION}\n${RELEASE.release}\n${SUPERADMIN.id}\n${SUPERADMIN.clerk}\n${JSON.stringify(env)}\n`);
  hash.update(`${JSON.stringify(e2eAuthProvider())}\n${E2E_MODULE}\n`);
  for (const file of [...filesUnder(join(BACKEND, "convex")), join(BACKEND, "package.json")]) {
    hash.update(`${relative(BACKEND, file)}\n`);
    hash.update(readFileSync(file));
  }
  return hash.digest("hex").slice(0, 16);
}

function dbArgs(dir: string) {
  return [
    join(dir, "db.sqlite3"),
    "--interface=127.0.0.1",
    `--port=${BACKEND_PORT}`,
    `--site-proxy-port=${BACKEND_SITE_PORT}`,
    `--convex-origin=${ORIGIN}`,
    `--convex-site=${SITE}`,
    `--instance-name=${INSTANCE}`,
    `--instance-secret=${persisted("instance-secret", () => randomBytes(32).toString("hex"))}`,
    `--local-storage=${join(dir, "storage")}`,
    "--disable-beacon",
  ];
}

function start(dir: string): ChildProcess {
  mkdirSync(join(dir, "storage"), { recursive: true });
  // Every write bumps the one revision_counter document, so parallel tests conflict on it far more often
  // than people do; more retries keep a test's write from failing on that alone.
  // A function may run for 1 second, which a query overran on a Mac busy with Xcode builds. The app
  // then showed its error screen and the test failed, so the limit is higher here.
  const env = { ...process.env, RUST_LOG: "warn", UDF_EXECUTOR_OCC_MAX_RETRIES: "20", DATABASE_UDF_USER_TIMEOUT_SECONDS: "10" };
  return spawn(BINARY, dbArgs(dir), { stdio: ["ignore", "ignore", "inherit"], env });
}

async function waitUntilUp(child: ChildProcess) {
  for (let i = 0; i < 400; i++) {
    if (child.exitCode !== null) throw new Error(`the backend exited with ${child.exitCode}`);
    if (await fetch(`${ORIGIN}/version`).then((r) => r.ok, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("the backend did not come up");
}

async function stop(child: ChildProcess) {
  if (child.exitCode !== null) return;
  const exited = new Promise((resolve) => child.once("exit", resolve));
  child.kill("SIGINT");
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 10_000))]);
  if (child.exitCode === null) child.kill("SIGKILL");
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function adminKey(): string {
  const secret = persisted("instance-secret", () => randomBytes(32).toString("hex"));
  return execFileSync(BINARY, ["keygen", "admin-key", `--instance-name=${INSTANCE}`, `--instance-secret=${secret}`], { encoding: "utf8" }).trim();
}

/**
 * Deploys backend/convex to the throwaway backend from a scratch project. Every CLI call names its
 * target with --env-file and runs without any inherited CONVEX_* variable, so nothing can redirect it.
 */
function deploy(scratch: string, env: Record<string, string>) {
  const project = join(scratch, "project");
  mkdirSync(project, { recursive: true });
  cpSync(join(BACKEND, "convex"), join(project, "convex"), { recursive: true });
  addE2eAuth(join(project, "convex"));
  cpSync(join(BACKEND, "package.json"), join(project, "package.json"));
  symlinkSync(join(BACKEND, "node_modules"), join(project, "node_modules"));
  const target = join(scratch, "target.env");
  writeFileSync(target, `CONVEX_SELF_HOSTED_URL=${ORIGIN}\nCONVEX_SELF_HOSTED_ADMIN_KEY=${adminKey()}\n`, { mode: 0o600 });
  const cliEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("CONVEX_")));
  const convex = join(BACKEND, "node_modules/.bin/convex");
  const run = (...args: string[]) => {
    try {
      execFileSync(convex, [...args, "--env-file", target], { cwd: project, env: cliEnv, stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      throw new Error(`convex ${args[0]} failed:\n${(error as { stderr?: Buffer }).stderr?.toString() ?? error}`);
    }
  };

  const vars = join(scratch, "vars.env");
  writeFileSync(vars, Object.entries(env).map(([k, v]) => `${k}=${JSON.stringify(v)}\n`).join(""), { mode: 0o600 });
  run("env", "set", "--from-file", vars);
  run("deploy", "--yes", "--typecheck", "disable", "--codegen", "disable");

  const now = new Date().toISOString();
  const seed = join(scratch, "users.jsonl");
  writeFileSync(
    seed,
    `${JSON.stringify({ id: SUPERADMIN.id, clerk_user_id: SUPERADMIN.clerk, email: "superadmin@example.com", name: "Superadmin", role: "admin", terms_accepted_at: now, finished_onboarding: true, created_at: now, revision: 1 })}\n`,
  );
  run("import", "--table", "users", "--append", "--yes", seed);
}

async function buildTemplate(key: string, env: Record<string, string>) {
  const target = join(CACHE, "templates", key);
  const scratch = join(CACHE, `building-${process.pid}`);
  rmSync(scratch, { recursive: true, force: true });
  mkdirSync(join(scratch, "data"), { recursive: true });
  log("building the template (deploy and seed)");
  const child = start(join(scratch, "data"));
  try {
    await waitUntilUp(child);
    deploy(scratch, env);
  } finally {
    await stop(child);
  }
  rmSync(join(CACHE, "templates"), { recursive: true, force: true });
  mkdirSync(join(CACHE, "templates"), { recursive: true });
  renameSync(join(scratch, "data"), target);
  rmSync(scratch, { recursive: true, force: true });
}

async function main() {
  const started = Date.now();
  ensureBinary();
  const env = deploymentEnv();
  const key = templateKey(env);
  const template = join(CACHE, "templates", key);
  if (!existsSync(template) || !statSync(template).isDirectory()) await buildTemplate(key, env);
  else log(`template ${key} is current`);

  for (const stale of readdirSync(tmpdir()).filter((d) => /^tidex-e2e-convex-\d+$/.test(d))) {
    const pid = Number(stale.split("-").pop());
    if (pid !== process.pid && !alive(pid)) rmSync(join(tmpdir(), stale), { recursive: true, force: true });
  }
  const run = join(tmpdir(), `tidex-e2e-convex-${process.pid}`);
  rmSync(run, { recursive: true, force: true });
  execFileSync("cp", ["-cR", template, run]);
  const child = start(run);
  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    await stop(child);
    rmSync(run, { recursive: true, force: true });
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  child.on("exit", (code) => {
    if (stopping) return;
    rmSync(run, { recursive: true, force: true });
    process.exit(code ?? 1);
  });
  // A killed test runner cannot send SIGTERM, so leave when the runner that started this process is gone.
  const parent = process.ppid;
  setInterval(() => {
    if (process.ppid !== parent) void shutdown();
  }, 2_000).unref();
  await waitUntilUp(child);
  log(`ready on ${ORIGIN} after ${((Date.now() - started) / 1000).toFixed(1)}s, data in ${run}`);
}

await main();
