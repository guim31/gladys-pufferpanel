// -----------------------------------------------------------------------------
// Client of the PufferPanel 3 API, with an OAuth2 client of the user
// (Account → OAuth2 clients: a client id and a secret). Every call below was
// checked against a real PufferPanel 3.0.9 (test/fixtures/real):
//
//   POST /oauth2/token                    client_credentials → a bearer token (1 h)
//   GET  /api/servers?limit=100&page=N    the servers the user can see
//   GET  /api/servers/<id>/status         { running, installing }
//   GET  /api/servers/<id>/stats          { cpu (% of one core), memory (RSS, bytes) }
//   HEAD /api/servers/<id>/query          202 when the panel can query the players (Minecraft)
//   GET  /api/servers/<id>/query          { minecraft: { numPlayers, maxPlayers, players } }, 204 when not
//   GET  /api/servers/<id>/console?time=  the console since `time` (µs, the epoch of the panel)
//   POST /api/servers/<id>/start | stop | restart (202) | kill (204)
//   POST /api/servers/<id>/console        a console command (500 when the server is stopped)
//
// The panel proxies these calls to the node (daemon) of the server. Errors
// keep no detail that could hold the secret or the token.
// -----------------------------------------------------------------------------

import { httpRequest } from './http.js';

export const ERROR_KINDS = Object.freeze({
  /** No answer: wrong address, panel down, DNS, timeout. */
  UNREACHABLE: 'unreachable',
  /** HTTPS failed: a certificate that does not verify, or a plain HTTP panel. */
  TLS: 'tls',
  /** The client id or secret is refused, or the token is. */
  AUTH: 'auth',
  /** 403: the user (or the client) lacks a permission on the server. */
  FORBIDDEN: 'forbidden',
  /** 404: unknown server, or a PufferPanel 2 (other routes). */
  NOT_FOUND: 'not_found',
  /** A console command to a stopped server. */
  NOT_RUNNING: 'not_running',
  /** Another 5xx: the panel cannot reach the node of the server. */
  NODE: 'node',
  /** An answer that is not the API of a PufferPanel 3. */
  PROTOCOL: 'protocol',
});

export const POWER_SIGNALS = ['start', 'stop', 'restart', 'kill'];

// The panel serves 100 servers a page at most: five pages.
export const MAX_SERVERS = 500;
const PER_PAGE = 100;
// A token is renewed this long before the panel says it expires.
const TOKEN_MARGIN_MS = 60_000;

export class PanelError extends Error {
  /**
   * @param {string} kind one of ERROR_KINDS
   * @param {string} message safe to log: never the secret nor the token
   * @param {number} [status] HTTP status
   */
  constructor(kind, message, status) {
    super(message);
    this.name = 'PanelError';
    this.kind = kind;
    this.status = status;
  }
}

const TLS_CODES = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'CERT_HAS_EXPIRED',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'ERR_SSL_WRONG_VERSION_NUMBER',
]);

/**
 * The panel address as typed (`panel.example.com:8080`, `http://192.168.1.20:8080/`)
 * made absolute, without its trailing slash. HTTP when no scheme is given: a
 * PufferPanel serves plain HTTP on port 8080 unless a reverse proxy is put
 * in front of it.
 * @returns {string|null} null when it is not an address
 */
export function normalizePanelUrl(typed) {
  const text = typeof typed === 'string' ? typed.trim() : '';
  if (!text) {
    return null;
  }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`;
  let url;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username) {
    return null;
  }
  // A panel served under a path (`/panel`) keeps it; the API path is added after.
  const path = url.pathname
    .replace(/\/+$/, '')
    .replace(/\/(api|servers|server\/[^/]*)(\/.*)?$/i, '')
    .replace(/\/+$/, '');
  return `${url.protocol}//${url.host}${path}`;
}

const finite = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** A server of the list, kept to what the integration uses. */
export function parseServer(item) {
  if (typeof item?.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(item.id)) {
    return null;
  }
  const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : item.id;
  return {
    id: item.id,
    name,
    node: typeof item.node?.name === 'string' ? item.node.name : '',
    type: typeof item.type === 'string' ? item.type : '',
  };
}

/** `status`: running, installing or offline. */
export function parseStatus(body) {
  if (typeof body?.running !== 'boolean') {
    throw new PanelError(ERROR_KINDS.PROTOCOL, 'Unexpected status answer');
  }
  if (body.installing === true) {
    return 'installing';
  }
  return body.running ? 'running' : 'offline';
}

/** `stats`, in the units of the integration. */
export function parseStats(body) {
  if (typeof body?.cpu !== 'number' || typeof body?.memory !== 'number') {
    throw new PanelError(ERROR_KINDS.PROTOCOL, 'Unexpected stats answer');
  }
  return {
    cpuPercent: Math.max(0, finite(body.cpu)),
    memoryBytes: Math.max(0, finite(body.memory)),
  };
}

/** `query`: the players, null when the panel has none to give. */
export function parseQuery(body) {
  const mc = body?.minecraft;
  if (!mc || typeof mc.numPlayers !== 'number') {
    return null;
  }
  return {
    online: Math.max(0, Math.round(finite(mc.numPlayers))),
    max: Math.max(0, Math.round(finite(mc.maxPlayers))),
    names: Array.isArray(mc.players)
      ? mc.players.filter((name) => typeof name === 'string').slice(0, 50)
      : [],
    version: typeof mc.version === 'string' ? mc.version : '',
  };
}

/** `console`: the lines since the asked time, and the epoch to ask from next. */
export function parseConsole(body) {
  if (typeof body?.epoch !== 'number') {
    throw new PanelError(ERROR_KINDS.PROTOCOL, 'Unexpected console answer');
  }
  // Go encodes the bytes of the console in base64. The console is a TTY: a
  // prompt left without a newline ("> " of a Minecraft server) glues the
  // next daemon message to it, so each one is put back on its own line;
  // colour codes and carriage returns go.
  const text =
    typeof body.logs === 'string' ? Buffer.from(body.logs, 'base64').toString('utf8') : '';
  return {
    epoch: body.epoch,
    lines: text
      .replace(/\[DAEMON\] /g, '\n[DAEMON] ')
      // eslint-disable-next-line no-control-regex
      .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
      .split('\n')
      .map((line) => line.replace(/\r/g, ''))
      .filter((line) => line !== ''),
  };
}

/** A network failure, as a PanelError that keeps no detail. */
export function toPanelError(err, host) {
  if (err instanceof PanelError) {
    return err;
  }
  const code = err?.code ?? err?.cause?.code;
  // EPROTO: HTTPS sent to a panel that speaks plain HTTP (checked).
  if (TLS_CODES.has(code) || code === 'EPROTO' || /certificate/i.test(String(err?.message))) {
    return new PanelError(ERROR_KINDS.TLS, `${host}: HTTPS failed (${code ?? 'certificate'})`);
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return new PanelError(ERROR_KINDS.UNREACHABLE, `${host}: name not found`);
  }
  return new PanelError(ERROR_KINDS.UNREACHABLE, `${host}: no answer (${code ?? 'error'})`);
}

function statusError(status, body) {
  let code = '';
  try {
    code = JSON.parse(body)?.error?.code ?? '';
  } catch {
    // Not JSON: a proxy page, a login page, an empty 401...
  }
  const where = `HTTP ${status}${code ? ` ${String(code).slice(0, 60)}` : ''}`;
  if (status === 401) {
    return new PanelError(ERROR_KINDS.AUTH, where, status);
  }
  if (status === 403) {
    return new PanelError(ERROR_KINDS.FORBIDDEN, where, status);
  }
  if (status === 404) {
    return new PanelError(ERROR_KINDS.NOT_FOUND, where, status);
  }
  if (code === 'ErrServerOffline') {
    return new PanelError(ERROR_KINDS.NOT_RUNNING, where, status);
  }
  if (status >= 500) {
    return new PanelError(ERROR_KINDS.NODE, where, status);
  }
  return new PanelError(ERROR_KINDS.PROTOCOL, where, status);
}

export class PanelClient {
  /**
   * @param {object} options
   * @param {string} options.url normalized panel URL (normalizePanelUrl)
   * @param {string} options.clientId OAuth2 client id
   * @param {string} options.clientSecret OAuth2 client secret
   * @param {boolean} [options.insecure] accept a self-signed certificate
   * @param {number} [options.timeoutMs]
   * @param {Function} [options.request] httpRequest seam (tests)
   * @param {() => number} [options.now] clock (tests)
   */
  constructor({
    url,
    clientId,
    clientSecret,
    insecure = false,
    timeoutMs = 10_000,
    request = httpRequest,
    now = () => Date.now(),
  }) {
    this.url = url;
    this.host = new URL(url).host;
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.insecure = insecure;
    this.timeoutMs = timeoutMs;
    this.request = request;
    this.now = now;
    this.token = null;
    this.tokenUntil = 0;
    this.tokenPromise = null;
  }

  async send(method, path, { headers = {}, body } = {}) {
    try {
      return await this.request(`${this.url}${path}`, {
        method,
        headers,
        body,
        insecure: this.insecure,
        timeoutMs: this.timeoutMs,
      });
    } catch (err) {
      throw toPanelError(err, this.host);
    }
  }

  /** A valid bearer token: the cached one, or a new one. Concurrent calls share it. */
  async bearer(renew = false) {
    if (!renew && this.token && this.now() < this.tokenUntil) {
      return this.token;
    }
    this.tokenPromise ??= this.fetchToken().finally(() => {
      this.tokenPromise = null;
    });
    return this.tokenPromise;
  }

  async fetchToken() {
    const form = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: this.clientId,
      client_secret: this.clientSecret,
    }).toString();
    const response = await this.send('POST', '/oauth2/token', {
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: form,
    });
    let parsed = null;
    try {
      parsed = JSON.parse(response.body);
    } catch {
      // handled below
    }
    if (response.status === 200 && typeof parsed?.access_token === 'string') {
      this.token = parsed.access_token;
      const lifetimeMs = Math.max(120, finite(parsed.expires_in) || 3600) * 1000;
      this.tokenUntil = this.now() + lifetimeMs - TOKEN_MARGIN_MS;
      return this.token;
    }
    this.token = null;
    // invalid_client: wrong secret; invalid_request "record not found": unknown id.
    if (parsed?.error === 'invalid_client' || parsed?.error === 'invalid_request') {
      throw new PanelError(
        ERROR_KINDS.AUTH,
        `HTTP ${response.status}: client refused (${parsed.error})`,
        response.status,
      );
    }
    if (response.status === 404) {
      throw new PanelError(ERROR_KINDS.PROTOCOL, 'HTTP 404: no OAuth2 token endpoint', 404);
    }
    throw response.status >= 200 && response.status < 300
      ? new PanelError(
          ERROR_KINDS.PROTOCOL,
          `HTTP ${response.status}: not a token`,
          response.status,
        )
      : statusError(response.status, response.body);
  }

  /** An API call with the token; a token refused once is renewed and the call made again. */
  async call(method, path, { body, raw = false } = {}) {
    let response;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const token = await this.bearer(attempt > 0);
      response = await this.send(method, path, {
        headers: {
          authorization: `Bearer ${token}`,
          accept: 'application/json',
          ...(body === undefined ? {} : { 'content-type': 'text/plain' }),
        },
        body,
      });
      if (response.status !== 401) {
        break;
      }
      this.token = null;
    }
    if (response.status < 200 || response.status >= 300) {
      throw statusError(response.status, response.body);
    }
    if (raw) {
      return response;
    }
    if (response.status === 204 || response.body === '') {
      return null;
    }
    try {
      return JSON.parse(response.body);
    } catch {
      throw new PanelError(
        ERROR_KINDS.PROTOCOL,
        `HTTP ${response.status}: not the API of a PufferPanel`,
        response.status,
      );
    }
  }

  /** Every server the client can see, MAX_SERVERS at most. */
  async listServers() {
    const servers = [];
    for (let page = 1; page <= MAX_SERVERS / PER_PAGE; page += 1) {
      const body = await this.call('GET', `/api/servers?limit=${PER_PAGE}&page=${page}`);
      if (!Array.isArray(body?.servers)) {
        throw new PanelError(ERROR_KINDS.PROTOCOL, 'Unexpected server list');
      }
      servers.push(...body.servers.map(parseServer).filter(Boolean));
      const total = finite(body.paging?.total);
      if (body.servers.length < PER_PAGE || servers.length >= total) {
        break;
      }
    }
    return servers;
  }

  path(id, what) {
    return `/api/servers/${encodeURIComponent(id)}/${what}`;
  }

  async status(id) {
    return parseStatus(await this.call('GET', this.path(id, 'status')));
  }

  async stats(id) {
    return parseStats(await this.call('GET', this.path(id, 'stats')));
  }

  /** Whether the panel can query the players of this server (a Minecraft one). */
  async canQuery(id) {
    const response = await this.call('HEAD', this.path(id, 'query'), { raw: true });
    return response.status === 202;
  }

  async query(id) {
    return parseQuery(await this.call('GET', this.path(id, 'query')));
  }

  /** The console since `since` (µs on the clock of the panel); a far future time gives the epoch only. */
  async console(id, since) {
    return parseConsole(
      await this.call('GET', `${this.path(id, 'console')}?time=${Math.max(0, Math.floor(since))}`),
    );
  }

  async power(id, signal) {
    if (!POWER_SIGNALS.includes(signal)) {
      throw new PanelError(ERROR_KINDS.PROTOCOL, `Unknown power signal ${signal}`);
    }
    await this.call('POST', this.path(id, signal));
  }

  async command(id, command) {
    await this.call('POST', this.path(id, 'console'), { body: command });
  }
}
