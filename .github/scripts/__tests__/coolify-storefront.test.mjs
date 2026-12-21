import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { test } from 'node:test';

const read = (path) =>
  readFileSync(new URL('../../../' + path, import.meta.url), 'utf8');

test('split staging watches route storefront changes independently and cover shared builds', () => {
  const web = read('deploy/coolify/storefront.watch').trim().split('\n');
  const core = read('deploy/coolify/compose.watch').trim().split('\n');
  const common = [
    'packages/**',
    'patches/**',
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    'turbo.json',
    '.dockerignore',
    '.node-version',
    '.nvmrc',
  ];
  assert.deepEqual(web.sort(), ['apps/storefront-v3/**', ...common].sort());
  assert.deepEqual(
    core.sort(),
    [
      'apps/backend/**',
      'apps/cms/**',
      'docker/**',
      'docker-compose.yml',
      ...common,
    ].sort()
  );
});

test('standalone image only becomes healthy on a valid storefront response', async (t) => {
  const dockerfile = read('apps/storefront-v3/Dockerfile');
  const probe = 'apps/storefront-v3/scripts/healthcheck.mjs';
  assert.ok(dockerfile.includes('COPY ' + probe + ' ./healthcheck.mjs'));
  assert.match(
    dockerfile,
    /^HEALTHCHECK .*CMD \["node", "healthcheck.mjs"\]$/m
  );
  let status = 200;
  const data = { status: 'ok', service: 'storefront', releaseSha: 'abc' };
  const server = createServer((req, res) => {
    res.writeHead(req.url === '/api/health' ? status : 404);
    res.end(JSON.stringify(data));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const check = () =>
    promisify(execFile)(
      process.execPath,
      [fileURLToPath(new URL('../../../' + probe, import.meta.url))],
      {
        env: {
          PORT: String(server.address().port),
          STOREFRONT_RELEASE_SHA: 'abc',
        },
      }
    );
  await check();
  status = 503;
  await assert.rejects(check(), { code: 1 });
  status = 200;
  data.releaseSha = 'old';
  await assert.rejects(check(), { code: 1 });
  data.releaseSha = 'abc';
  data.service = 'cms';
  await assert.rejects(check(), { code: 1 });
});
