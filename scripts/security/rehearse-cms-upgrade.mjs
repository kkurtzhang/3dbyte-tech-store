#!/usr/bin/env node
// Usage: PG_BIN=/dir/containing/initdb-and-pg_ctl node scripts/security/rehearse-cms-upgrade.mjs OLD_WORKTREE NEW_WORKTREE
// Both checkouts must be built and must not have active local .env files.
// This creates a fresh PostgreSQL cluster and media directories under mkdtemp.
// Release data is seeded through the database model; no licensed features are enabled or tested.
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import net from "node:net";
import { tmpdir } from "node:os";
import { basename, join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const required = (a) => { if (!existsSync(a)) throw Error("Missing input: " + a); return realpathSync(a); };
const digest = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const shipping = "api::shipping.shipping";
const record = "Synthetic shipping text before upgrade";
const releaseName = "Synthetic held release";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR4nGPQaiwiCTGMahjVMHw1AAA8nB0QKoO56wAAAABJRU5ErkJggg==", "base64");

async function worker([mode, root, media]) {
  const normalConnect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (...args) {
    // Only numeric loopback is needed by this child: deny all other socket hosts.
    const options = net._normalizeArgs(args)[0];
    if (options.host !== "127.0.0.1") throw Error("Non-loopback connection not permitted in CMS fixture");
    return normalConnect.apply(this, args);
  };
  const appDir = join(root, "apps/cms");
  assert.ok(process.env.REHEARSE_SCOPE === "synthetic-local-cluster");
  assert.equal(process.env.DATABASE_HOST, "127.0.0.1");
  assert.equal(process.env.DATABASE_NAME, "postgres");
  for (const candidate of [".env", ".env.local", ".env.production"]) assert.ok(!existsSync(join(appDir, candidate)));
  const require = createRequire(join(appDir, "package.json"));
  const { createStrapi } = require("@strapi/strapi");
  const { version } = require("@strapi/strapi/package.json");
  const app = createStrapi({ appDir, distDir: join(appDir, "dist") });
  app.config.set("dirs.static.public", media);
  // Compiled project config loads during provider registration. Change only the
  // fixture's upload provider immediately before plugin registration, after that load.
  const lifecycles = app.runPluginsLifecycles.bind(app);
  app.runPluginsLifecycles = (phase) => {
    if (phase === "register") app.config.set("plugin::upload", {
      provider: "local", breakpoints: {}, responsiveDimensions: false,
    });
    return lifecycles(phase);
  };
  const stateFile = join(process.env.HOME, "expected.json");
  const releaseUID = "plugin::content-releases.release";
  const actionUID = "plugin::content-releases.release-action";
  const mediaUID = "plugin::upload.file";
  try {
    await app.load();
    assert.notEqual(app.ee.features.isEnabled("cms-content-releases"), true, "Requires no license; tests stored records only");
    const policy = app.documents(shipping);
    assert.equal(app.config.get("plugin::upload.provider"), "local");
    const release = app.db.query(releaseUID);
    const action = app.db.query(actionUID);
    const file = app.db.query(mediaUID);
    if (mode === "seed") {
      const doc = await policy.create({ data: { PageContent: record } });
      await policy.publish({ documentId: doc.documentId });
      const item = await release.create({ data: { name: releaseName, status: "ready", timezone: "Australia/Melbourne" } });
      await action.create({ data: { type: "publish", contentType: shipping, entryDocumentId: doc.documentId, isEntryValid: true, release: item.id } });
      const source = join(process.env.HOME, "synthetic.png");
      writeFileSync(source, png);
      const [asset] = await app.plugin("upload").service("upload").upload({
        data: {},
        files: { filepath: source, originalFilename: "synthetic.png", mimetype: "image/png", size: png.length },
      });
      assert.equal(asset.provider, "local");
      const name = basename(asset.url);
      writeFileSync(stateFile, JSON.stringify({ doc: doc.documentId, release: item.id, asset: asset.id, name, sha: digest(join(media, "uploads", name)) }));
    }
    const before = JSON.parse(readFileSync(stateFile, "utf8"));
    const doc = await policy.findOne({ documentId: before.doc, status: "published" });
    assert.equal(doc.PageContent, record);
    const linked = await release.findOne({ where: { id: before.release }, populate: ["actions"] });
    assert.equal(linked.name, releaseName);
    assert.equal(linked.status, "ready");
    assert.equal(linked.actions.length, 1);
    assert.equal(linked.actions[0].type, "publish");
    assert.equal(linked.actions[0].contentType, shipping);
    assert.equal(linked.actions[0].entryDocumentId, before.doc);
    const asset = await file.findOne({ where: { id: before.asset } });
    assert.equal(asset.provider, "local");
    assert.equal(basename(asset.url), before.name);
    assert.equal(digest(join(media, "uploads", before.name)), before.sha);
    if (mode === "candidate") {
      await policy.update({ documentId: before.doc, data: { PageContent: "Synthetic post-upgrade mutation" } });
      await policy.publish({ documentId: before.doc });
      assert.equal((await policy.findOne({ documentId: before.doc, status: "published" })).PageContent, "Synthetic post-upgrade mutation");
      await release.update({ where: { id: before.release }, data: { name: "Candidate-only release edit" } });
      writeFileSync(join(media, "uploads", before.name), "candidate-only file edit");
      assert.notEqual(digest(join(media, "uploads", before.name)), before.sha);
    }
    console.log("PASS " + mode + " Strapi " + version + ": published policy, linked Release action, and media SHA-256");
  } finally {
    await app.destroy();
  }
}

async function main([from, to]) {
  if (!from || !to || !process.env.PG_BIN || process.getuid?.() === 0) {
    throw Error("Provide two built worktrees and PG_BIN pointing at PostgreSQL executables; run as non-root");
  }
  const oldRoot = required(resolve(from)), newRoot = required(resolve(to));
  assert.notEqual(oldRoot, newRoot);
  for (const root of [oldRoot, newRoot]) {
    required(join(root, "apps/cms/dist/src/index.js"));
    for (const envFile of [".env", ".env.local", ".env.production"]) assert.ok(!existsSync(join(root, "apps/cms", envFile)));
  }
  const pgbin = required(resolve(process.env.PG_BIN));
  const home = mkdtempSync(join(tmpdir(), "commerce-cms-snapshot-"));
  process.env.TMPDIR = home;
  const marker = "127.0.0.1";
  const socket = createServer();
  const port = await new Promise((ok, bad) => {
    socket.once("error", bad);
    socket.listen(0, marker, () => { const port = socket.address().port; socket.close(() => ok(port)); });
  });
  const secret = () => randomBytes(24).toString("hex");
  const run = (prog, argv, env, timeout = 120000) => {
    const r = spawnSync(prog, argv, { cwd: home, stdio: "inherit", env, timeout });
    if (r.error || r.status !== 0) throw Error(basename(prog) + " failed (status " + r.status + ")", { cause: r.error });
  };
  const env = {
    PATH: pgbin + ":" + (process.env.PATH ?? ""), HOME: home, TMPDIR: home,
    LANG: "C", TZ: "UTC", NODE_ENV: "production", APP_ENV: "test",
    REHEARSE_SCOPE: "synthetic-local-cluster",
    HOST: marker, PORT: "0",
    STRAPI_TELEMETRY_DISABLED: "true", STRAPI_DISABLE_UPDATE_NOTIFICATION: "true",
    DATABASE_CLIENT: "postgres", DATABASE_HOST: marker, DATABASE_PORT: String(port),
    DATABASE_USERNAME: "snapshot_fixture", DATABASE_PASSWORD: "", DATABASE_NAME: "postgres",
    APP_KEYS: [secret(), secret()].join(","), ADMIN_JWT_SECRET: secret(),
    API_TOKEN_SALT: secret(), TRANSFER_TOKEN_SALT: secret(), ENCRYPTION_KEY: secret(), JWT_SECRET: secret(),
    OTEL_SDK_DISABLED: "true", AWS_EC2_METADATA_DISABLED: "true", MEILISEARCH_HOST: "http://127.0.0.1:1",
  };
  const tool = (name, args) => run(join(pgbin, name), args, env);
  const db = (stage) => join(home, stage, "pg");
  const media = (stage) => join(home, stage, "public");
  for (const stage of ["source", "candidate", "rollback"]) mkdirSync(join(home, stage), { recursive: true });
  mkdirSync(join(media("source"), "uploads"), { recursive: true });
  function boot(stage, mode, root) {
    tool("pg_ctl", ["-D", db(stage), "-l", join(home, stage, "postgres.log"), "-w", "-o", "-h 127.0.0.1 -p " + port + " -c unix_socket_directories=", "start"]);
    try {
      run(process.execPath, [fileURLToPath(import.meta.url), "--worker", mode, root, media(stage)], env);
    } finally {
      tool("pg_ctl", ["-D", db(stage), "-m", "fast", "-w", "stop"]);
    }
  }
  tool("initdb", ["-D", db("source"), "-U", "snapshot_fixture", "-A", "trust", "--locale=C", "--encoding=UTF8"]);
  boot("source", "seed", oldRoot);
  // Only copy a fully stopped cluster and its matching media. The source is not touched afterwards.
  for (const stage of ["candidate", "rollback"]) {
    cpSync(db("source"), db(stage), { recursive: true });
    chmodSync(db(stage), 0o700);
    cpSync(media("source"), media(stage), { recursive: true });
  }
  boot("candidate", "candidate", newRoot);
  boot("rollback", "rollback", oldRoot);
  console.log("PASS populated base-to-candidate boot and independent DB + media snapshot rollback to the base.");
  console.log("Synthetic scratch only: " + home);
}

if (args[0] === "--worker") await worker(args.slice(1));
else await main(args);
