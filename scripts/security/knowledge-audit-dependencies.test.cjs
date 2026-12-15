"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createRequire } = require("node:module");
const path = require("node:path");
const { test } = require("node:test");

const repo = path.resolve(__dirname, "../..");
// Strapi type-only packages and the SDK deliberately have no root JS export.
// Follow actual consumer links without importing an application entrypoint.
function consumer(workspace, names) {
  let directory = path.join(repo, workspace);
  for (const name of names) {
    const resolver = createRequire(path.join(directory, "package.json"));
    const packageFile = (resolver.resolve.paths(name) || [])
      .map((root) => path.join(root, name, "package.json"))
      .find((file) => fs.existsSync(file));
    assert.ok(packageFile, `Missing consumer dependency ${name}`);
    directory = fs.realpathSync(path.dirname(packageFile));
  }
  return directory;
}
const shell = require(consumer("", ["concurrently", "shell-quote"]));
const sharpRoot = consumer("apps/cms", [
  "@strapi/strapi",
  "@strapi/upload",
  "sharp",
]);
const sharp = require(sharpRoot);
const semver = require(
  createRequire(path.join(sharpRoot, "package.json")).resolve("semver"),
);
const strapiCore = consumer("apps/cms", ["@strapi/strapi", "@strapi/core"]);
const mcpServerPackage = require(path.join(
  consumer("apps/cms", ["@strapi/strapi", "@strapi/core", "@modelcontextprotocol/server"]),
  "package.json",
));
const mcpServer = createRequire(path.join(strapiCore, "package.json")).resolve("@modelcontextprotocol/server");

test("locked concurrently consumer rejects line terminators after shell comments", () => {
  for (const separator of ["\n", "\r", "\u2028", "\u2029"]) {
    assert.throws(
      () =>
        shell.quote([
          "echo",
          "fixture",
          { comment: "fixture" },
          `a${separator}b`,
        ]),
      TypeError,
    );
  }
  const args = ["node", "--", "hello world", "a'b", "$(fixture)"];
  assert.deepEqual(shell.parse(shell.quote(args)), args);
});

test("Strapi sharp consumer uses the patched native SVG library and still transforms images", async () => {
  assert.ok(semver.gte(sharp.versions.sharp, "0.35.5"));
  assert.ok(semver.gte(sharp.versions.rsvg, "2.63.2"));
  const svg = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="red"/></svg>',
  );
  const { data, info } = await sharp(svg)
    .resize(2, 2)
    .png()
    .toBuffer({ resolveWithObject: true });
  assert.equal(info.width, 2);
  assert.equal(info.height, 2);
  assert.equal(info.format, "png");
  assert.equal((await sharp(data).metadata()).width, 2);
});

test("Strapi moved off the v1 MCP client SDK and uses the pinned split server", () => {
  const lock = fs.readFileSync(path.join(repo, "pnpm-lock.yaml"), "utf8");
  assert.doesNotMatch(lock, /^ {2}['"]?@modelcontextprotocol\/sdk@\d/m);
  assert.equal(mcpServerPackage.version, "2.3.1");
});

test("the installed MCP server refuses credentials outside its resource or scope", async () => {
  const { requireBearerAuth } = require(mcpServer);
  const resource = new URL("https://fixture.example.invalid/mcp");
  let authInfo;
  const gate = requireBearerAuth({
    expectedResource: resource,
    requiredScopes: ["mcp"],
    verifier: { verifyAccessToken: async () => authInfo },
  });
  assert.equal((await gate(new Request(resource))).status, 401);
  const authorization = new Request(resource, {
    headers: { authorization: "Bearer fixture-only" },
  });
  const valid = {
    token: "fixture-only",
    clientId: "fixture-client",
    scopes: ["mcp"],
    expiresAt: Math.floor(Date.now() / 1000) + 120,
    resource,
  };
  authInfo = { ...valid, resource: new URL("https://other.example.invalid/mcp") };
  assert.equal((await gate(authorization)).status, 401);
  authInfo = { ...valid, scopes: [] };
  assert.equal((await gate(authorization)).status, 403);
  authInfo = valid;
  assert.deepEqual(await gate(authorization), valid);
});

test("Strapi's installed MCP server serves an in-memory tool without HTTP or OAuth", async () => {
  const { McpServer, InMemoryTransport, LATEST_PROTOCOL_VERSION } = require(mcpServer);
  const z = require(createRequire(path.join(strapiCore, "package.json")).resolve("zod"));
  const server = new McpServer({ name: "fixture-server", version: "1" });
  server.registerTool(
    "reference_fixture",
    { inputSchema: z.object({ topic: z.string() }) },
    async ({ topic }) => ({
      content: [{ type: "text", text: `Reference: ${topic}` }],
    }),
  );
  const [client, serverTransport] = InMemoryTransport.createLinkedPair();
  let nextId = 1;
  const rpc = (method, params) =>
    new Promise((ok, bad) => {
      const id = nextId++;
      const deadline = setTimeout(() => bad(Error("Timed out: " + method)), 3000);
      client.onmessage = (response) => {
        if (response.id !== id) return;
        clearTimeout(deadline);
        if (response.error) bad(Error(response.error.message));
        else ok(response.result);
      };
      client.send({ jsonrpc: "2.0", id, method, params }).catch((e) => {
        clearTimeout(deadline);
        bad(e);
      });
    });
  try {
    await server.connect(serverTransport);
    await client.start();
    const init = await rpc("initialize", {
      protocolVersion: LATEST_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "fixture-client", version: "1" },
    });
    assert.equal(init.serverInfo.name, "fixture-server");
    await client.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    const output = await rpc("tools/call", {
      name: "reference_fixture",
      arguments: { topic: "variant unknown" },
    });
    assert.deepEqual(output.content, [
      { type: "text", text: "Reference: variant unknown" },
    ]);
  } finally {
    await client.close();
    await server.close();
  }
});

test("Next.js and its MDX integration are on the advisory patch release", () => {
  const next = JSON.parse(
    fs.readFileSync(
      path.join(consumer("apps/storefront-v3", ["next"]), "package.json"),
    ),
  );
  const mdx = JSON.parse(
    fs.readFileSync(
      path.join(consumer("apps/storefront-v3", ["@next/mdx"]), "package.json"),
    ),
  );
  assert.ok(semver.gte(next.version, "16.4.1"));
  assert.equal(mdx.version, next.version);
});
