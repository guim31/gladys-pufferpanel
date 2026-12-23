// -----------------------------------------------------------------------------
// The PufferPanel client on the real answers of PufferPanel 3.0.9
// (test/fixtures/real): the server list, status, stats, players, console,
// the OAuth2 token, every error kind, and never the secret in an error.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig } from '../src/config.js';
import {
  ERROR_KINDS,
  PanelClient,
  PanelError,
  normalizePanelUrl,
  parseConsole,
  parseQuery,
  parseServer,
  parseStats,
  parseStatus,
} from '../src/panel.js';
import { fixture } from './helpers/fakePanel.js';

const reply = (name) => {
  const { status, body } = fixture(name);
  return { status, headers: {}, body: typeof body === 'string' ? body : JSON.stringify(body) };
};

/** A client whose requests get the given answers, in order. */
function client(answers, options = {}) {
  const requests = [];
  const queue = [...answers];
  const request = async (url, init) => {
    requests.push({ url, ...init });
    const next = queue.shift();
    if (next instanceof Error) {
      throw next;
    }
    return typeof next === 'string' ? reply(next) : next;
  };
  let time = Date.UTC(2026, 11, 23, 15, 0);
  const c = new PanelClient({
    url: 'http://192.0.2.20:8080',
    clientId: 'id',
    clientSecret: 'SuperSecret42',
    request,
    now: () => time,
    ...options,
  });
  return { c, requests, advance: (ms) => (time += ms) };
}

test('the server list: id, name, node, template', () => {
  const servers = fixture('list-three').body.servers.map(parseServer);
  assert.deepEqual(servers[0], {
    id: 'c9d0e1f2',
    name: 'Minecraft lobby',
    node: 'LocalNode',
    type: 'test',
  });
  assert.equal(parseServer({ name: 'no id' }), null);
  assert.equal(parseServer({ id: '../etc' }), null);
});

test('status, stats and players as the panel gives them', () => {
  assert.equal(parseStatus(fixture('status-running').body), 'running');
  assert.equal(parseStatus(fixture('status-stopped').body), 'offline');
  assert.equal(parseStatus({ running: false, installing: true }), 'installing');
  assert.throws(() => parseStatus({}), PanelError);
  assert.deepEqual(parseStats(fixture('stats-running').body), {
    cpuPercent: 99.9041746131238,
    memoryBytes: 1019904,
  });
  assert.deepEqual(parseQuery(fixture('query-minecraft').body), {
    online: 2,
    max: 20,
    names: ['Steve', 'Alex'],
    version: '1.21.4',
  });
  assert.equal(parseQuery(null), null);
});

test('the console: base64 lines, carriage returns removed, the next epoch', () => {
  const page = parseConsole(fixture('console').body);
  assert.equal(page.epoch, fixture('console').body.epoch);
  assert.deepEqual(page.lines.slice(0, 6), [
    '[DAEMON] Starting server',
    '[DAEMON] Starting process: sh game.sh',
    'Game ready',
    'burn',
    '[DAEMON] Server killed',
    '[DAEMON] Running post-execution steps',
  ]);
  assert.ok(page.lines.includes('[DAEMON] Server was told to stop'));
  assert.deepEqual(parseConsole({ epoch: 1, logs: '' }).lines, []);
  const prompt = Buffer.from('> [DAEMON] Server killed\r\n\x1b[32m> stop\x1b[0m\r\n').toString(
    'base64',
  );
  assert.deepEqual(parseConsole({ epoch: 1, logs: prompt }).lines, [
    '> ',
    '[DAEMON] Server killed',
    '> stop',
  ]);
});

test('a token is asked once, renewed before it expires, and once more on a 401', async () => {
  const { c, requests, advance } = client([
    'token',
    'status-running',
    'status-running',
    'token',
    'status-stopped',
    'bad-token',
    'token',
    'status-running',
  ]);
  assert.equal(await c.status('a1b2c3d4'), 'running');
  assert.equal(await c.status('a1b2c3d4'), 'running');
  advance(3600_000);
  assert.equal(await c.status('a1b2c3d4'), 'offline', 'a new token after an hour');
  assert.equal(await c.status('a1b2c3d4'), 'running', 'a token refused is renewed');
  const tokenCalls = requests.filter((r) => r.url.endsWith('/oauth2/token'));
  assert.equal(tokenCalls.length, 3);
  assert.equal(
    tokenCalls[0].body,
    'grant_type=client_credentials&client_id=id&client_secret=SuperSecret42',
  );
  assert.equal(requests[1].headers.authorization, 'Bearer eyJ.test.token');
  assert.equal(requests[1].url, 'http://192.0.2.20:8080/api/servers/a1b2c3d4/status');
});

test('every error of the panel has its kind, and never the secret', async () => {
  const cases = [
    [['token-bad-secret'], ERROR_KINDS.AUTH],
    [['token-unknown-client'], ERROR_KINDS.AUTH],
    [['token', 'bad-token', 'token', 'bad-token'], ERROR_KINDS.AUTH],
    [['token', { status: 403, headers: {}, body: '' }], ERROR_KINDS.FORBIDDEN],
    [['token', 'unknown-server'], ERROR_KINDS.NOT_FOUND],
    [['token', 'console-offline'], ERROR_KINDS.NOT_RUNNING],
    [
      ['token', { status: 500, headers: {}, body: '{"error":{"code":"ErrGeneric"}}' }],
      ERROR_KINDS.NODE,
    ],
    [['token', { status: 200, headers: {}, body: '<html>login</html>' }], ERROR_KINDS.PROTOCOL],
    [[{ status: 404, headers: {}, body: '' }], ERROR_KINDS.PROTOCOL],
  ];
  for (const [answers, kind] of cases) {
    const { c } = client(answers);
    const call = answers.includes('console-offline') ? c.command('a1b2c3d4', 'hi') : c.status('x');
    await assert.rejects(call, (err) => {
      assert.ok(err instanceof PanelError, String(err));
      assert.equal(err.kind, kind, `${answers.join(',')}: ${err.message}`);
      assert.ok(!err.message.includes('SuperSecret42'));
      return true;
    });
  }
});

test('network failures: unreachable, unknown name, certificate', async () => {
  const failure = (code) => Object.assign(new Error(`failed ${code}`), { code });
  for (const [code, kind] of [
    ['ECONNREFUSED', ERROR_KINDS.UNREACHABLE],
    ['ENOTFOUND', ERROR_KINDS.UNREACHABLE],
    ['DEPTH_ZERO_SELF_SIGNED_CERT', ERROR_KINDS.TLS],
  ]) {
    const { c } = client([failure(code)]);
    await assert.rejects(c.listServers(), (err) => err.kind === kind);
  }
});

test('the list is read page by page, 500 servers at most', async () => {
  const page = (count, total) => ({
    status: 200,
    headers: {},
    body: JSON.stringify({
      servers: Array.from({ length: count }, (_, i) => ({ id: `s${total}-${i}`, name: 'x' })),
      paging: { total },
    }),
  });
  const { c, requests } = client(['token', page(100, 150), page(50, 150)]);
  assert.equal((await c.listServers()).length, 150);
  assert.deepEqual(
    requests.slice(1).map((r) => new URL(r.url).search),
    ['?limit=100&page=1', '?limit=100&page=2'],
  );
  const many = client(['token', ...Array.from({ length: 6 }, () => page(100, 900))]);
  assert.equal((await many.c.listServers()).length, 500);
});

test('the players, the power orders and the console of the API', async () => {
  const { c, requests } = client([
    'token',
    { status: 202, headers: {}, body: '' },
    'query-minecraft',
    'start',
    'kill',
    'console-sent',
    'console',
  ]);
  assert.equal(await c.canQuery('c9d0e1f2'), true);
  assert.equal((await c.query('c9d0e1f2')).online, 2);
  await c.power('a1b2c3d4', 'start');
  await c.power('a1b2c3d4', 'kill');
  await c.command('a1b2c3d4', 'say hi');
  await c.console('a1b2c3d4', 1798040402636926.5);
  await assert.rejects(c.power('a1b2c3d4', 'explode'), PanelError);
  assert.deepEqual(
    requests.slice(1).map((r) => `${r.method} ${new URL(r.url).pathname}${new URL(r.url).search}`),
    [
      'HEAD /api/servers/c9d0e1f2/query',
      'GET /api/servers/c9d0e1f2/query',
      'POST /api/servers/a1b2c3d4/start',
      'POST /api/servers/a1b2c3d4/kill',
      'POST /api/servers/a1b2c3d4/console',
      'GET /api/servers/a1b2c3d4/console?time=1798040402636926',
    ],
  );
  assert.equal(requests[5].body, 'say hi');
});

test('the panel address as typed', () => {
  assert.equal(normalizePanelUrl('192.168.1.20:8080'), 'http://192.168.1.20:8080');
  assert.equal(normalizePanelUrl('https://panel.example.com/'), 'https://panel.example.com');
  assert.equal(
    normalizePanelUrl('http://192.168.1.20:8080/server/a1b2c3d4'),
    'http://192.168.1.20:8080',
  );
  assert.equal(normalizePanelUrl('https://example.com/panel/api'), 'https://example.com/panel');
  assert.equal(normalizePanelUrl('ftp://x'), null);
  assert.equal(normalizePanelUrl('http://user:pw@host'), null);
  assert.equal(normalizePanelUrl(''), null);
});

test('the configuration: defaults, trimmed client, intervals', () => {
  const config = normalizeConfig({
    panel_url: ' 192.168.1.20:8080 ',
    client_id: ' id ',
    client_secret: ' secret\n',
    poll_interval: '120',
    allow_kill: 'true',
  });
  assert.equal(config.url, 'http://192.168.1.20:8080');
  assert.equal(config.clientId, 'id');
  assert.equal(config.clientSecret, 'secret');
  assert.equal(config.pollIntervalMs, 120_000);
  assert.equal(config.allowKill, true);
  assert.equal(config.allowConsole, false);
  assert.equal(config.language, 'fr');
  assert.equal(normalizeConfig({ poll_interval: '7' }).pollIntervalMs, 30_000);
  assert.equal(normalizeConfig({ panel_url: 'http://' }).invalidUrl, true);
});
