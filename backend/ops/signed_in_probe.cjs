const { readFileSync } = require("node:fs");
const { createRequire } = require("node:module");

async function verify() {
  const { app, jwt, url, path } = JSON.parse(readFileSync(0, "utf8"));
  const root = app === "tidex" ? "/srv/tidex/convex-cli" : "/srv/paeonia/cli";
  const { BaseConvexClient } = createRequire(root + "/package.json")("convex/browser");
  let query;
  let authenticated;
  let failed = false;
  const client = new BaseConvexClient(url, (updates) => {
    if (!updates.includes(query)) return;
    try {
      authenticated = client.localQueryResultByToken(query);
    } catch {
      failed = true;
    }
  }, { logger: false, webSocketConstructor: WebSocket });
  const deadline = Date.now() + 5000;
  async function expectState(expected) {
    while (authenticated !== expected) {
      if (failed || Date.now() >= deadline) throw new Error("Missing subscription update");
      await new Promise((done) => setTimeout(done, 25));
    }
  }
  try {
    query = client.subscribe(path, {}).queryToken;
    await expectState(false);
    client.setAuth(async () => jwt, () => {});
    await expectState(true);
    process.stdout.write("authenticated");
  } finally {
    await client.close();
  }
}

verify().catch(() => { process.exitCode = 1; });
