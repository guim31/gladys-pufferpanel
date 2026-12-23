// -----------------------------------------------------------------------------
// An in-memory PufferPanel 3, behind the `request` seam of src/http.js. Its
// answers are the real ones recorded on PufferPanel 3.0.9
// (test/fixtures/real), with the values of the servers it holds: a server
// starts, stops, restarts, is killed and crashes on demand, and the daemon
// writes in its console what the real one writes; the panel or a node can
// go down, a token can expire.
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';

export const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`../fixtures/real/${name}.json`, import.meta.url), 'utf8'));

export const CLIENT_ID = '00000000-0000-4000-8000-00000000c1d0';
export const CLIENT_SECRET = 'TestSecretNotARealOne0000000000000000000000000000';
export const PANEL_URL = 'http://192.0.2.20:8080';

const SERVER_TEMPLATE = fixture('list-three').body.servers[1];

let counter = 0;

/** A server of the fake panel. */
export function makeServer(overrides = {}) {
  counter += 1;
  return {
    id: (0xa0000000 + counter).toString(16),
    name: `Server ${counter}`,
    node: 'LocalNode',
    type: 'minecraft-java',
    queryable: false,
    state: 'offline',
    cpu: 12.345,
    memoryBytes: 512 * 1024 * 1024,
    players: { online: 2, max: 20, names: ['Steve', 'Alex'] },
    /** Console lines: { at (µs), text } */
    console: [],
    ...overrides,
  };
}

const json = (status, body) => ({ status, headers: {}, body: JSON.stringify(body) });
const empty = (status) => ({ status, headers: {}, body: '' });

export class FakePanel {
  /**
   * @param {object} options
   * @param {object[]} [options.servers] makeServer() entries
   * @param {() => number} options.now the clock of the test (ms)
   */
  constructor({ servers = [makeServer({ name: 'Survival' })], now }) {
    this.servers = servers;
    this.now = now;
    this.clientId = CLIENT_ID;
    this.clientSecret = CLIENT_SECRET;
    /** Tokens handed out and still valid. */
    this.tokens = new Set();
    this.tokenCount = 0;
    /** No answer at all (ECONNREFUSED). */
    this.down = false;
    /** The node of the servers is down: the panel answers 500 to what it proxies. */
    this.nodeDown = false;
    /** The HTTP status of the console, 200 when readable (403 without the permission). */
    this.consoleStatus = 200;
    this.requests = [];
    this.tick = 0;
    this.request = this.request.bind(this);
  }

  find(id) {
    return this.servers.find((server) => server.id === id);
  }

  /** Microseconds, strictly increasing: two lines never share a time. */
  micros() {
    this.tick += 1;
    return this.now() * 1000 + this.tick;
  }

  write(server, ...lines) {
    for (const text of lines) {
      server.console.push({ at: this.micros(), text });
    }
  }

  // --- What happens on the node (the daemon lines are the real ones) -----------

  start(server) {
    if (server.state === 'running') {
      return;
    }
    this.write(server, '[DAEMON] Starting server', '[DAEMON] Starting process: sh game.sh');
    this.write(server, 'Game ready\r');
    server.state = 'running';
  }

  exit(server) {
    this.write(server, '[DAEMON] Running post-execution steps');
    server.state = 'offline';
  }

  /** A stop asked on the panel (or by the API): the game saves and leaves. */
  stop(server) {
    if (server.state !== 'running') {
      return;
    }
    this.write(server, '[DAEMON] Server was told to stop', 'stop\r', 'Saving and leaving\r');
    this.exit(server);
  }

  kill(server) {
    this.write(server, '[DAEMON] Server killed');
    if (server.state === 'running') {
      this.exit(server);
    }
  }

  /** A stop typed in the console of the panel. */
  typedStop(server) {
    this.write(server, 'stop\r', 'Saving and leaving\r');
    this.exit(server);
  }

  /** The process exits on its own; with autorecover the panel starts it again. */
  crash(server, { autorecover = false } = {}) {
    this.write(server, 'Boom\r');
    this.exit(server);
    if (autorecover) {
      this.start(server);
    }
  }

  // --- The HTTP API --------------------------------------------------------------

  async request(url, { method = 'GET', headers = {}, body } = {}) {
    const target = new URL(url);
    this.requests.push({ method, path: `${target.pathname}${target.search}`, headers, body });
    if (this.down) {
      const err = new Error('connect ECONNREFUSED');
      err.code = 'ECONNREFUSED';
      throw err;
    }
    if (target.pathname === '/oauth2/token' && method === 'POST') {
      return this.token(new URLSearchParams(body));
    }
    const token = (headers.authorization ?? '').replace(/^Bearer /, '');
    if (!this.tokens.has(token)) {
      return empty(401);
    }
    if (target.pathname === '/api/servers' && method === 'GET') {
      return this.list(target);
    }
    const match = target.pathname.match(
      /^\/api\/servers\/([^/]+)\/(status|stats|query|console|start|stop|restart|kill)$/,
    );
    const server = match && this.find(decodeURIComponent(match[1]));
    if (!server) {
      return empty(404);
    }
    if (this.nodeDown) {
      return json(500, { error: { msg: 'dial tcp: connection refused', code: 'ErrGeneric' } });
    }
    const what = match[2];
    if (what === 'status') {
      return json(200, {
        running: server.state === 'running',
        installing: server.state === 'installing',
      });
    }
    if (what === 'stats' && server.statsStatus) {
      return empty(server.statsStatus);
    }
    if (what === 'stats') {
      const running = server.state === 'running';
      return json(200, { cpu: running ? server.cpu : 0, memory: running ? server.memoryBytes : 0 });
    }
    if (what === 'query') {
      if (method === 'HEAD') {
        return empty(server.queryable ? 202 : 204);
      }
      if (!server.queryable || server.state !== 'running') {
        return empty(204);
      }
      const p = server.players;
      return json(200, {
        minecraft: { numPlayers: p.online, maxPlayers: p.max, version: '1.21.4', players: p.names },
      });
    }
    if (what === 'console') {
      return method === 'POST' ? this.command(server, body) : this.consoleLog(server, target);
    }
    if (server.state === 'installing') {
      return empty(202);
    }
    if (what === 'start') {
      this.start(server);
    } else if (what === 'stop') {
      this.stop(server);
    } else if (what === 'restart') {
      this.stop(server);
      this.start(server);
    } else {
      this.kill(server);
      return empty(204);
    }
    return empty(202);
  }

  token(form) {
    if (form.get('grant_type') !== 'client_credentials') {
      return json(400, { error: 'unsupported_grant_type' });
    }
    if (form.get('client_id') !== this.clientId) {
      return json(400, fixture('token-unknown-client').body);
    }
    if (form.get('client_secret') !== this.clientSecret) {
      return json(400, fixture('token-bad-secret').body);
    }
    this.tokenCount += 1;
    const token = `token-${this.tokenCount}`;
    this.tokens.add(token);
    return json(200, { ...fixture('token').body, access_token: token });
  }

  /** Every token stops working (a panel restart, an expiry). */
  expireTokens() {
    this.tokens.clear();
  }

  list(target) {
    const limit = Number(target.searchParams.get('limit') ?? 20);
    const page = Number(target.searchParams.get('page') ?? 1);
    const slice = this.servers.slice((page - 1) * limit, page * limit);
    return json(200, {
      servers: slice.map((server) => ({
        ...SERVER_TEMPLATE,
        id: server.id,
        name: server.name,
        node: { ...SERVER_TEMPLATE.node, name: server.node },
        type: server.type,
      })),
      paging: { page, pageSize: limit, maxSize: 100, total: this.servers.length },
    });
  }

  consoleLog(server, target) {
    const status = server.consoleStatus ?? this.consoleStatus;
    if (status !== 200) {
      return empty(status);
    }
    const since = Number(target.searchParams.get('time') ?? 0);
    const text = server.console
      .filter((line) => line.at > since)
      .map((line) => `${line.text}\n`)
      .join('');
    return json(200, { epoch: this.micros(), logs: Buffer.from(text).toString('base64') });
  }

  command(server, command) {
    if (server.state !== 'running') {
      return json(500, fixture('console-offline').body);
    }
    if (command === 'stop') {
      this.typedStop(server);
      return empty(204);
    }
    this.write(server, `${command}\r`);
    return empty(204);
  }
}
