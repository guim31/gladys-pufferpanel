// -----------------------------------------------------------------------------
// The panel hub: reads the panel on a timer of the container (the interval
// chosen in the configuration), keeps one record per server, publishes the
// states that changed (and every few hours, the heartbeat), fires the scene
// events (started, crashed), and sends the power orders and console commands
// of the switch, the scene actions and the widget.
//
// A crash, as PufferPanel shows it: the API only says whether the process
// runs, so the integration reads the console of a running server since its
// previous reading (only the new lines). The daemon writes there, in lines
// starting with [DAEMON], every start ("Starting server"), every exit
// ("Running post-execution steps") and every order of the panel ("Server was
// told to stop", "Server killed"), whoever sent it (checked on a real
// PufferPanel 3.0.9). An exit without an order since the start of that run
// is a crash, even when the panel restarted the server at once
// ("autorecover"). A stop command typed in the console counts as an order.
// Without the console permission, a stop counts as a crash unless Gladys
// ordered it.
//
// Gladys never polls these devices (should_poll: false, see
// GladysAssistant/Gladys#3198): every server is read here, the scene events
// fire even for a server whose device was not added, and the states only go
// to the devices added to Gladys.
// -----------------------------------------------------------------------------

import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import { isIP } from 'node:net';
import {
  buildDevice,
  deviceIds,
  featureStates,
  NOISY_KEYS,
  serverIdOf,
  structureKey,
} from './devices.js';
import { ERROR_KINDS, PanelClient, PanelError } from './panel.js';
import {
  ACTION_TEXT,
  ActionFailure,
  CONNECTION_TEXT,
  ERROR_TEXT,
  REPORT_TEXT,
  formatBytes,
  labelled,
  pick,
  stateText,
} from './texts.js';

const logger = createLogger({ name: 'pufferpanel-hub' });

export const WIDGET_KEY = 'servers';

// Scene trigger keys (manifest `scene_triggers`): permanent once published.
export const TRIGGERS = Object.freeze({
  SERVER_STARTED: 'server_started',
  SERVER_CRASHED: 'server_crashed',
});

export const HUB_TIMINGS = {
  // A panel that fails once is read again this soon, to tell a blip from an outage.
  retryMs: 15_000,
  // Failures in a row before the panel counts as unreachable.
  downAfterFailures: 2,
  // An unchanged value is sent again this often ("no recent value" after 48 h).
  heartbeatMs: 6 * 60 * 60_000,
  // CPU and memory move at every reading: sent at most this often.
  noisyMs: 60_000,
  // Readings after a power order.
  followUpMs: [5_000, 20_000],
  // The state shown after an order ("Starting", "Stopping") until a reading
  // confirms it, at most this long.
  pendingMs: 90_000,
  // An order of Gladys this much older than the previous reading still
  // explains a stop (clock and cycle margins).
  orderMarginMs: 60_000,
  // A start the panel ignored is sent again after this long (see retryStart).
  retryStartMs: 4_000,
  // Servers read at the same time.
  concurrency: 4,
};

// "time" far in the future: the console answers no line, only its epoch.
const CONSOLE_NOW = 9e15;
// The daemon lines of the console (checked on PufferPanel 3.0.9).
// src/panel.js puts every daemon message at the start of its own line.
const START_LINE = /^\[DAEMON\] Starting server\s*$/;
const EXIT_LINE = /^\[DAEMON\] (Running|Failed to run) post-execution steps\s*$/;
const ORDER_LINE = /^\[DAEMON\] (Server was told to stop|Server killed)\s*$/;
// A stop command typed in the console (echoed alone on its line, maybe after
// the prompt of the game): Minecraft, Source, Rust, Terraria, Valheim...
const STOP_COMMAND = /^(?:[>:]\s*)?\/?(stop|quit|exit|end|shutdown|restart)\s*$/i;
// Panel errors that are no blip: no retry needed to call the panel down.
const LASTING = new Set([
  ERROR_KINDS.AUTH,
  ERROR_KINDS.FORBIDDEN,
  ERROR_KINDS.TLS,
  ERROR_KINDS.PROTOCOL,
  ERROR_KINDS.NOT_FOUND,
]);
const LANGUAGES = ['en', 'fr', 'de', 'es'];

// A panel at home or on the Internet (a rented server), for the transport badge.
export const isLocalHost = (host) =>
  host === 'localhost' ||
  host.endsWith('.local') ||
  host.endsWith('.lan') ||
  host.endsWith('.home.arpa') ||
  (isIP(host) === 4 &&
    /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/u.test(host)) ||
  (isIP(host) === 6 && /^(::1$|fe80:|f[cd])/iu.test(host)) ||
  (isIP(host) === 0 && !host.includes('.'));

const clientSignature = (config) =>
  JSON.stringify([config.url, config.clientId, config.clientSecret, config.allowSelfSigned]);

/** The four languages of a text built from a picker. */
const everyLanguage = (build) => Object.fromEntries(LANGUAGES.map((l) => [l, build(l)]));

export class PanelHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {Function} [options.request] httpRequest seam (tests)
   * @param {boolean} [options.timers] periodic timers (off in tests)
   * @param {object} [options.timings] HUB_TIMINGS overrides
   * @param {() => number} [options.now]
   */
  constructor({ gladys, request, timers = true, timings, now }) {
    this.gladys = gladys;
    this.request = request;
    this.timersEnabled = timers;
    this.timings = { ...HUB_TIMINGS, ...timings };
    this.now = now ?? (() => Date.now());
    this.config = null;
    this.client = null;
    this.signature = null;
    /** @type {Map<string, object>} server records, by server id */
    this.records = new Map();
    this.panel = this.newPanelState();
    this.devicesKey = null;
    this.transports = new Map();
    this.connection = null;
    this.pollTimer = null;
    this.followUps = new Set();
    this.cycle = null;
    this.stopped = false;
    /** Records of the servers that left the panel, to mark unreachable. */
    this.gone = [];
    /** Problems already logged, by key: repeats go to debug. */
    this.warned = new Set();
  }

  newPanelState() {
    return {
      reachable: null,
      down: false,
      failures: 0,
      error: null,
      downSince: null,
      retryTimer: null,
    };
  }

  // --- Logs ------------------------------------------------------------------
  // Info keeps the lifecycle only: panel connected, lost, back; servers
  // added, removed, crashed; the orders of the user. A problem that repeats
  // is logged once, then at debug until it clears.

  problem(key, message, err, level = 'warn') {
    const args = err === undefined ? [message] : [message, err];
    if (this.warned.has(key)) {
      logger.debug(...args);
      return;
    }
    this.warned.add(key);
    logger[level](...args);
  }

  resolved(key) {
    this.warned.delete(key);
  }

  label(record) {
    return `Server "${record.server.name}" (${record.server.id})`;
  }

  get language() {
    return this.config?.language ?? 'fr';
  }

  // --- Lifecycle -------------------------------------------------------------

  async start(config) {
    await this.reconfigure(config);
  }

  /** Gladys reconnected (it restarted): send everything again. */
  async resync(config) {
    this.gladys.forgetPublishedStates();
    this.transports.clear();
    this.connection = null;
    this.devicesKey = null;
    for (const record of this.records.values()) {
      record.noisyAt = null;
    }
    await this.reconfigure(config);
  }

  async reconfigure(config) {
    // A reading in progress belongs to the old configuration: let it end
    // before replacing the client, so it cannot write into the new state.
    await this.cycle?.catch(() => {});
    const languageChanged = this.config !== null && this.config.language !== config.language;
    this.config = config;
    const signature = clientSignature(config);
    if (signature !== this.signature) {
      // Another panel or another client: other servers, a fresh start.
      this.signature = signature;
      clearTimeout(this.panel.retryTimer);
      this.panel = this.newPanelState();
      this.records.clear();
      this.devicesKey = null;
      this.client =
        config.url && config.clientId && config.clientSecret
          ? new PanelClient({
              url: config.url,
              clientId: config.clientId,
              clientSecret: config.clientSecret,
              insecure: config.allowSelfSigned,
              request: this.request,
              now: this.now,
            })
          : null;
    }
    if (languageChanged) {
      // The state text is worded in the configured language.
      this.gladys.forgetPublishedStates();
      this.devicesKey = null;
    }
    // The timer starts whatever happens: a refused discovery must not stop
    // the readings and the scene events.
    try {
      await this.pollAll();
    } finally {
      this.schedulePoll();
    }
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.pollTimer);
    clearTimeout(this.panel.retryTimer);
    for (const timer of this.followUps) {
      clearTimeout(timer);
    }
    this.followUps.clear();
  }

  schedulePoll() {
    clearTimeout(this.pollTimer);
    if (!this.timersEnabled || this.stopped || !this.client) {
      return;
    }
    this.pollTimer = setTimeout(async () => {
      try {
        await this.pollAll();
        this.resolved('poll');
      } catch (err) {
        this.problem('poll', 'Reading cycle failed', err, 'error');
      }
      this.schedulePoll();
    }, this.config.pollIntervalMs);
  }

  later(ms, fn) {
    if (!this.timersEnabled || this.stopped) {
      return;
    }
    const timer = setTimeout(() => {
      this.followUps.delete(timer);
      fn().catch((err) => this.problem('follow-up', 'Reading failed', err, 'error'));
    }, ms);
    timer.unref?.();
    this.followUps.add(timer);
  }

  // --- Reading the panel -------------------------------------------------------

  /** One reading of the panel and of every server. Concurrent calls share it. */
  pollAll() {
    this.cycle ??= this.readAll().finally(() => {
      this.cycle = null;
    });
    return this.cycle;
  }

  async readAll() {
    if (!this.client) {
      await this.publishDevices([]);
      await this.publishConnectionStatus();
      return;
    }
    let servers;
    try {
      servers = await this.client.listServers();
    } catch (err) {
      if (!(err instanceof PanelError)) {
        throw err;
      }
      await this.panelFailure(err);
      return;
    }
    const changed = this.panelSuccess(servers.length);
    const synced = this.syncRecords(servers);
    let widget = changed || synced;
    const records = [...this.records.values()];
    for (let i = 0; i < records.length; i += this.timings.concurrency) {
      const results = await Promise.all(
        records.slice(i, i + this.timings.concurrency).map((record) => this.readServer(record)),
      );
      widget ||= results.some(Boolean);
    }
    await this.publishGone();
    await this.publishDevices();
    await this.afterChanges(widget);
  }

  panelSuccess(count) {
    const { panel } = this;
    clearTimeout(panel.retryTimer);
    const wasDown = panel.down;
    const changed = panel.reachable !== true;
    if (wasDown) {
      const minutes = Math.round((this.now() - panel.downSince) / 60_000);
      logger.info(`Panel ${this.client.host} answers again after ${minutes} min`);
    } else if (panel.error) {
      logger.info(`Panel ${this.client.host} answers again`);
    } else if (panel.reachable === null) {
      logger.info(`Connected to the panel ${this.client.host}: ${count} server(s)`);
    }
    this.resolved('panel');
    Object.assign(panel, {
      reachable: true,
      down: false,
      failures: 0,
      error: null,
      downSince: null,
    });
    return changed;
  }

  async panelFailure(err) {
    const { panel } = this;
    const kindChanged = panel.error?.kind !== err.kind;
    panel.error = { kind: err.kind, message: err.message };
    panel.reachable = false;
    if (kindChanged) {
      this.resolved('panel');
    }
    this.problem('panel', `Panel ${this.client.host}: ${err.message}`);
    panel.failures += 1;
    if (panel.failures === 1) {
      panel.downSince = this.now();
      if (!LASTING.has(err.kind)) {
        clearTimeout(panel.retryTimer);
        if (this.timersEnabled && !this.stopped) {
          panel.retryTimer = setTimeout(() => {
            this.pollAll().catch((e) => this.problem('retry', 'Retry failed', e, 'error'));
          }, this.timings.retryMs);
          panel.retryTimer.unref?.();
        }
      }
    }
    let changed = kindChanged;
    if (
      !panel.down &&
      (panel.failures >= this.timings.downAfterFailures || LASTING.has(err.kind))
    ) {
      panel.down = true;
      changed = true;
    }
    if (panel.down) {
      for (const record of this.records.values()) {
        // Whatever happens meanwhile, the next reading is a new starting point.
        record.state = null;
        record.shownState = 'unreachable';
        await this.publishStates(record);
      }
    }
    await this.afterChanges(changed);
  }

  /** The records follow the list of the panel. @returns {boolean} a server came or went */
  syncRecords(servers) {
    let changed = false;
    const seen = new Set();
    for (const server of servers) {
      seen.add(server.id);
      const record = this.records.get(server.id);
      if (record) {
        changed ||= record.server.name !== server.name;
        record.server = { ...server, queryable: record.server.queryable };
      } else {
        this.records.set(server.id, this.newRecord({ ...server, queryable: null }));
        if (this.devicesKey !== null) {
          logger.info(`${this.label({ server })}: new on the panel`);
        }
        changed = true;
      }
    }
    for (const [id, record] of this.records) {
      if (!seen.has(id)) {
        logger.info(`${this.label(record)}: no longer on the panel`);
        this.records.delete(id);
        this.gone.push(record);
        changed = true;
      }
    }
    return changed;
  }

  /** A device whose server left the panel shows it, instead of its last state. */
  async publishGone() {
    for (const record of this.gone.splice(0)) {
      record.state = null;
      record.shownState = 'unreachable';
      await this.publishStates(record);
      const externalId = deviceIds(this.gladys, record.server.id).device;
      if (this.createdDevices().has(externalId)) {
        try {
          await this.gladys.publishTransports([
            { external_id: externalId, transport: DEVICE_TRANSPORTS.UNREACHABLE },
          ]);
        } catch (err) {
          this.problem('transports', `Transports refused: ${err.message}`);
        }
      }
      this.transports.delete(externalId);
    }
  }

  newRecord(server) {
    return {
      /** `queryable`: whether the panel can query its players, null until asked. */
      server,
      /** The last state read (running, offline, installing), null: no starting point. */
      state: null,
      readAt: null,
      stats: null,
      players: null,
      /** What the device and the widget show (a state, or "unreachable"). */
      shownState: null,
      error: null,
      /** The last order sent from Gladys: { signal, at }. */
      order: null,
      /** An order not confirmed yet: { signal, shown, until }. */
      pending: null,
      noisyAt: null,
      noisyState: null,
      /** The console: the epoch to read from, and whether the current run was ordered to stop. */
      consoleEpoch: null,
      /** Whether the console of this server can be read: null until tried. */
      console: null,
      runOrdered: false,
      runEnded: false,
    };
  }

  /** Read one server and apply what changed. @returns {Promise<boolean>} the widget changed */
  async readServer(record) {
    const before = record.shownState;
    const { id } = record.server;
    let state;
    try {
      if (record.server.queryable === null) {
        // Asked once: a server does not change its template.
        record.server.queryable = await this.client.canQuery(id).catch((err) => {
          if (err instanceof PanelError && err.kind === ERROR_KINDS.FORBIDDEN) {
            return false;
          }
          throw err;
        });
      }
      state = await this.client.status(id);
      // Without the permission for the figures, the state is still worth having.
      const allowed = (err) => {
        if (err instanceof PanelError && err.kind === ERROR_KINDS.FORBIDDEN) {
          return null;
        }
        throw err;
      };
      record.stats = state === 'running' ? await this.client.stats(id).catch(allowed) : null;
      record.players =
        state === 'running' && record.server.queryable
          ? await this.client.query(id).catch(allowed)
          : null;
    } catch (err) {
      if (!(err instanceof PanelError)) {
        throw err;
      }
      return this.serverFailure(record, err, before);
    }
    if (record.error) {
      logger.info(`${this.label(record)}: readable again`);
      record.error = null;
    }
    this.resolved(`server-${id}`);
    await this.applyState(record, state);
    await this.retryStart(record, state);
    await this.publishStates(record);
    return record.shownState !== before;
  }

  async serverFailure(record, err, before) {
    record.error = { kind: err.kind, message: err.message };
    this.problem(`server-${record.server.id}`, `${this.label(record)}: ${err.message}`);
    // The node is down, or the server is gone: the next reading is a new start.
    record.state = null;
    record.stats = null;
    record.players = null;
    record.shownState = 'unreachable';
    await this.publishStates(record);
    return record.shownState !== before;
  }

  async applyState(record, state) {
    const now = this.now();
    const previous = record.state;
    const previousAt = record.readAt;
    record.state = state;
    record.readAt = now;

    // The console tells what happened since the previous reading: read it
    // while the server runs, and once when it is seen stopped.
    let exits = null;
    let starts = 0;
    if (state === 'running' || (previous === 'running' && state !== 'running')) {
      const lines = await this.consoleSince(record);
      if (lines !== null) {
        ({ exits, starts } = this.scan(record, lines));
        if (state !== 'running' && previous === 'running' && !record.runEnded) {
          // The process is gone but the daemon has not written its exit line
          // yet (it comes a moment later, checked): this run ended now, with
          // the orders seen so far; its late exit line will be skipped.
          exits.push({ ordered: record.runOrdered });
          record.runOrdered = false;
          record.runEnded = true;
        }
      }
    }
    if (previous !== null) {
      // The console shows every order, whoever sent it; without it, only
      // the orders of Gladys are known. A recent stop, kill or restart of
      // Gladys explains the first end after it, once, even when a prompt of
      // the game hid the line of the daemon.
      const gladysOrder = () => {
        const { order } = record;
        if (
          order === null ||
          order.used ||
          order.signal === 'start' ||
          order.at < previousAt - this.timings.orderMarginMs
        ) {
          return false;
        }
        order.used = true;
        return true;
      };
      const ended =
        exits ?? (previous === 'running' && state === 'offline' ? [{ ordered: false }] : []);
      let crashed = false;
      for (const exit of ended) {
        const byGladys = gladysOrder();
        crashed ||= !exit.ordered && !byGladys;
      }
      const restarted = state === 'running' && (exits?.length ?? 0) > 0 && starts > 0;
      if (crashed) {
        logger.info(
          `${this.label(record)}: stopped unexpectedly${state === 'running' && starts > 0 ? ', restarted by the panel' : ''}`,
        );
        await this.fire(TRIGGERS.SERVER_CRASHED, record);
      }
      if (state === 'running' && (previous !== 'running' || restarted)) {
        await this.fire(TRIGGERS.SERVER_STARTED, record);
      }
    }
    record.shownState = this.shown(record, state, now, starts);
  }

  /**
   * PufferPanel 3.0.9 answers 202 to a start (or the start of a restart) sent
   * while it is still ending the previous run, then does nothing ("Error
   * restarting server: server running", checked): a start or restart of
   * Gladys still not running a few seconds later is sent again, once.
   */
  async retryStart(record, state) {
    const { pending, order } = record;
    if (
      state !== 'offline' ||
      !pending ||
      pending.retried ||
      !['start', 'restart'].includes(pending.signal) ||
      this.now() - order.at < this.timings.retryStartMs
    ) {
      return;
    }
    pending.retried = true;
    try {
      await this.client.power(record.server.id, 'start');
      logger.info(`${this.label(record)}: start sent again (the panel ignored the first one)`);
    } catch (err) {
      this.problem(`retry-${record.server.id}`, `${this.label(record)}: ${err.message}`);
    }
  }

  /** The new console lines of a server, null when the console cannot be read. */
  async consoleSince(record) {
    if (record.console === false) {
      return null;
    }
    const first = record.consoleEpoch === null;
    let page;
    try {
      page = await this.client.console(record.server.id, first ? CONSOLE_NOW : record.consoleEpoch);
      record.console = true;
      this.resolved('console');
    } catch (err) {
      if (!(err instanceof PanelError)) {
        throw err;
      }
      if (err.kind === ERROR_KINDS.FORBIDDEN) {
        // No console permission on this server: orders of Gladys only.
        record.console = false;
      }
      this.problem('console', `Console not readable: ${err.message}`);
      return null;
    }
    record.consoleEpoch = page.epoch;
    // The first reading is the starting point: nothing happened before it.
    return first ? null : page.lines;
  }

  /** The starts and exits in console lines, in order, each exit with whether it was ordered. */
  scan(record, lines) {
    const exits = [];
    let starts = 0;
    for (const line of lines) {
      if (START_LINE.test(line)) {
        starts += 1;
        record.runOrdered = false;
        record.runEnded = false;
      } else if (ORDER_LINE.test(line) || STOP_COMMAND.test(line)) {
        record.runOrdered = true;
      } else if (EXIT_LINE.test(line) && !record.runEnded) {
        // Once per run: a "Failed to run post-execution steps" after the
        // "Running..." line, or the late line of a run already counted
        // (see applyState), is the same end.
        exits.push({ ordered: record.runOrdered });
        record.runOrdered = false;
        record.runEnded = true;
      }
    }
    return { exits, starts };
  }

  /** The state to show: the reading, or the order sent while the panel does not show it yet. */
  shown(record, state, now, starts) {
    const { pending } = record;
    if (!pending) {
      return state;
    }
    const done =
      now >= pending.until ||
      state === 'installing' ||
      (pending.signal === 'start' && state === 'running') ||
      (['stop', 'kill'].includes(pending.signal) && state === 'offline') ||
      (pending.signal === 'restart' &&
        state === 'running' &&
        (starts > 0 || record.console === false));
    if (done) {
      record.pending = null;
      return state;
    }
    return pending.shown;
  }

  async fire(key, record) {
    try {
      await this.gladys.publishSceneEvent(key, {
        device: deviceIds(this.gladys, record.server.id).device,
        // The name the user knows, as the widget shows it.
        server: this.displayName(record),
        node: record.server.node,
      });
      this.resolved('scene-event');
    } catch (err) {
      this.problem('scene-event', `Scene event ${key} refused: ${err.message}`);
    }
  }

  // --- Devices -----------------------------------------------------------------

  /** The devices of the Discovery tab, sent again when a server comes, goes or changes. */
  async publishDevices(list) {
    // A server not asked yet whether it has players waits for its next reading.
    const servers = (list ?? [...this.records.values()].map((record) => record.server)).filter(
      (server) => server.queryable !== null,
    );
    const key = JSON.stringify([this.language, servers.map(structureKey)]);
    if (key === this.devicesKey) {
      return;
    }
    try {
      await this.gladys.publishDiscoveredDevices(
        servers.map((server) => buildDevice(this.gladys, server, this.language)),
      );
      this.devicesKey = key;
      this.resolved('discovery');
    } catch (err) {
      this.problem('discovery', `Devices refused by Gladys: ${err.message}`);
    }
  }

  /** "Search" in the Discovery tab: read the panel, send the devices again. */
  async rediscover() {
    this.devicesKey = null;
    await this.pollAll();
  }

  createdDevices() {
    return new Set((this.gladys.devices ?? []).map((device) => device.external_id));
  }

  /** The name the user gave the device in Gladys, else the name on the panel. */
  displayName(record) {
    const externalId = deviceIds(this.gladys, record.server.id).device;
    const device = (this.gladys.devices ?? []).find((d) => d.external_id === externalId);
    return typeof device?.name === 'string' && device.name.trim()
      ? device.name
      : record.server.name;
  }

  recordOf(externalId) {
    const id = serverIdOf(this.gladys, externalId);
    return id === null ? null : (this.records.get(id) ?? null);
  }

  /** The user added (or updated) a device: the SDK forgot its states, send them again now. */
  async onDeviceCreated(device) {
    const record = this.recordOf(device.external_id);
    if (!record) {
      return;
    }
    await this.publishStates(record, { created: true });
    this.transports.delete(device.external_id);
    await this.publishTransports();
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  /** Gladys asks for a refresh (onPoll, a fallback): read the panel now. */
  async pollDevice(device) {
    if (this.recordOf(device.external_id)) {
      await this.pollAll();
    }
  }

  // --- Publishing to Gladys ----------------------------------------------------------

  async publishStates(record, { created = false } = {}) {
    const externalId = deviceIds(this.gladys, record.server.id).device;
    if (!created && !this.createdDevices().has(externalId)) {
      return;
    }
    const now = this.now();
    // A start or a stop shows its figures at once; a running server once a minute.
    const noisy =
      created ||
      record.noisyAt === null ||
      record.noisyState !== record.state ||
      now - record.noisyAt >= this.timings.noisyMs;
    const entries = featureStates(this.gladys, record, this.language).filter(
      (entry) => noisy || !NOISY_KEYS.includes(entry.key),
    );
    if (entries.length === 0) {
      return;
    }
    if (noisy && entries.some((entry) => NOISY_KEYS.includes(entry.key))) {
      record.noisyAt = now;
      record.noisyState = record.state;
    }
    const states = entries.map(({ externalId: id, state, text }) =>
      text === undefined
        ? { device_feature_external_id: id, state }
        : { device_feature_external_id: id, text },
    );
    try {
      await this.gladys.publishChangedStates(states, { heartbeat: this.timings.heartbeatMs });
      this.resolved('states');
    } catch (err) {
      this.problem('states', `States of ${this.label(record)} refused: ${err.message}`);
    }
  }

  async afterChanges(widgetChanged) {
    await this.publishTransports();
    await this.publishConnectionStatus();
    if (widgetChanged) {
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
    }
  }

  async publishTransports() {
    if (!this.client) {
      return;
    }
    const local = isLocalHost(new URL(this.client.url).hostname.replace(/^\[|\]$/g, ''));
    const entries = [];
    for (const record of this.records.values()) {
      if (record.shownState === null) {
        continue;
      }
      const externalId = deviceIds(this.gladys, record.server.id).device;
      const transport =
        this.panel.down || record.shownState === 'unreachable'
          ? DEVICE_TRANSPORTS.UNREACHABLE
          : local
            ? DEVICE_TRANSPORTS.LOCAL
            : DEVICE_TRANSPORTS.CLOUD;
      if (this.transports.get(externalId) !== transport) {
        entries.push({ external_id: externalId, transport });
      }
    }
    if (entries.length === 0) {
      return;
    }
    try {
      // The SDK takes 100 entries per call.
      for (let i = 0; i < entries.length; i += 100) {
        await this.gladys.publishTransports(entries.slice(i, i + 100));
      }
      for (const entry of entries) {
        this.transports.set(entry.external_id, entry.transport);
      }
      this.resolved('transports');
    } catch (err) {
      this.problem('transports', `Transports refused: ${err.message}`);
    }
  }

  /** "panel.example.com: client ID or secret refused", in the four languages. */
  panelErrorText() {
    return everyLanguage((language) =>
      labelled(this.client.host, pick(ERROR_TEXT[this.panel.error.kind], language), language),
    );
  }

  /** The status under the integration name. */
  connectionStatus() {
    const config = this.config;
    if (config.invalidUrl) {
      return { connected: false, message: { ...CONNECTION_TEXT.invalidUrl } };
    }
    if (!this.client) {
      return { connected: false, message: { ...CONNECTION_TEXT.noPanel } };
    }
    if (this.panel.reachable === null) {
      return { connected: false };
    }
    if (this.panel.down || (this.panel.reachable === false && this.records.size === 0)) {
      return { connected: false, message: this.panelErrorText() };
    }
    if (this.records.size === 0) {
      return { connected: true, message: { ...CONNECTION_TEXT.noServer } };
    }
    return { connected: true };
  }

  async publishConnectionStatus() {
    const status = this.connectionStatus();
    const key = JSON.stringify(status);
    if (key === this.connection) {
      return;
    }
    try {
      await this.gladys.setConnectionStatus(status.connected, status.message);
      this.connection = key;
      this.resolved('connection-status');
    } catch (err) {
      this.problem('connection-status', `Connection status refused: ${err.message}`);
    }
  }

  // --- Orders: switch, scene actions, widget ----------------------------------------

  /** The record of a device (or of a server id), or an ActionFailure. */
  require(deviceExternalId) {
    if (!this.client || this.panel.reachable === null) {
      throw new ActionFailure(ACTION_TEXT.noPanel);
    }
    const record =
      this.recordOf(deviceExternalId) ??
      (typeof deviceExternalId === 'string' ? this.records.get(deviceExternalId) : null);
    if (!record) {
      throw new ActionFailure(ACTION_TEXT.unknownServer);
    }
    return record;
  }

  /** A panel error, worded for the user in the four languages. */
  orderError(record, err) {
    if (!(err instanceof PanelError)) {
      return err;
    }
    return new ActionFailure(
      everyLanguage((language) =>
        labelled(
          record.server.name,
          ERROR_TEXT[err.kind] ? pick(ERROR_TEXT[err.kind], language) : err.message,
          language,
        ),
      ),
    );
  }

  /**
   * Send a power signal to a server (switch, scene action, widget button).
   * @param {string} id the device external id (or the server id)
   * @param {'start'|'stop'|'restart'|'kill'} signal
   * @param {string} source who asked, for the log
   */
  async power(id, signal, source) {
    const record = this.require(id);
    if (signal === 'kill' && !this.config.allowKill) {
      throw new ActionFailure(ACTION_TEXT.killDisabled);
    }
    if (record.state === 'installing') {
      throw new ActionFailure(ACTION_TEXT.installing);
    }
    try {
      await this.client.power(record.server.id, signal);
    } catch (err) {
      throw this.orderError(record, err);
    }
    const now = this.now();
    logger.info(`${this.label(record)}: ${signal} sent (${source})`);
    record.order = { signal, at: now };
    const shown = signal === 'stop' || signal === 'kill' ? 'stopping' : 'starting';
    record.pending = { signal, shown, until: now + this.timings.pendingMs };
    record.shownState = shown;
    await this.publishStates(record);
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
    for (const ms of this.timings.followUpMs) {
      this.later(ms, () => this.pollAll());
    }
    return record;
  }

  /** Send a console command (scene action), if the configuration allows it. */
  async command(id, command) {
    const record = this.require(id);
    if (!this.config.allowConsole) {
      throw new ActionFailure(ACTION_TEXT.consoleDisabled);
    }
    const text = typeof command === 'string' ? command.trim() : '';
    if (!text) {
      throw new ActionFailure(ACTION_TEXT.emptyCommand);
    }
    try {
      await this.client.command(record.server.id, text);
    } catch (err) {
      throw this.orderError(record, err);
    }
    // The command itself may hold a password (`op`, `rcon`...): not logged.
    logger.info(`${this.label(record)}: console command sent`);
    if (STOP_COMMAND.test(text)) {
      record.order = { signal: 'stop', at: this.now() };
    }
    return record;
  }

  /** "Read a server": read the panel now, and return what a scene message needs. */
  async readForScene(deviceExternalId) {
    this.require(deviceExternalId);
    await this.pollAll();
    const record = this.require(deviceExternalId);
    const language = this.language;
    // A panel or a node that does not answer: nothing current to hand on (red).
    if (this.panel.reachable !== true) {
      throw new ActionFailure(this.panelErrorText());
    }
    if (record.error) {
      throw this.orderError(record, new PanelError(record.error.kind, record.error.message));
    }
    const live = record.state === 'running';
    return {
      running: live,
      state: record.shownState === null ? '' : stateText(record.shownState, language),
      cpu: live && record.stats ? Math.round(record.stats.cpuPercent * 10) / 10 : 0,
      memory_mb: live && record.stats ? Math.round(record.stats.memoryBytes / (1024 * 1024)) : 0,
      players: live && record.players ? record.players.online : 0,
      server: record.server.name,
    };
  }

  /** "Test the connection": read the panel now, one line per server. Fails in red. */
  async testConnection() {
    await this.pollAll();
    if (!this.client) {
      throw new ActionFailure(this.connectionStatus().message);
    }
    if (this.panel.reachable !== true) {
      throw new ActionFailure(this.panelErrorText());
    }
    // Tells whether crashes can be told apart from stops (see consoleSince),
    // without moving the point the console is read from.
    for (const record of this.records.values()) {
      if (record.console === null && !record.error) {
        try {
          await this.client.console(record.server.id, CONSOLE_NOW);
          record.console = true;
        } catch (err) {
          if (!(err instanceof PanelError)) {
            throw err;
          }
          if (err.kind === ERROR_KINDS.FORBIDDEN) {
            record.console = false;
          }
        }
      }
    }
    const consoles = [...this.records.values()].map((record) => record.console);
    const message = {};
    for (const [language, words] of Object.entries(REPORT_TEXT)) {
      const lines = [labelled(this.client.host, words.servers(this.records.size), language)];
      for (const record of this.records.values()) {
        const parts = [
          record.error
            ? pick(ERROR_TEXT[record.error.kind], language)
            : stateText(record.shownState ?? 'offline', language),
        ];
        if (record.state === 'running' && record.stats && !record.error) {
          parts.push(
            words.cpu(Math.round(record.stats.cpuPercent)),
            words.memory(formatBytes(record.stats.memoryBytes, language)),
          );
          if (record.players) {
            parts.push(words.players(record.players.online, record.players.max));
          }
        }
        lines.push(labelled(record.server.name, parts.join(', '), language));
      }
      if (consoles.includes(false)) {
        lines.push(words.noConsole);
      } else if (consoles.includes(true)) {
        lines.push(words.crashDetection);
      }
      message[language] = lines.join('\n');
    }
    return message;
  }

  /** What the widget shows, for one server or all of them. */
  view(deviceExternalId) {
    if (!deviceExternalId) {
      return [...this.records.values()];
    }
    const record = this.recordOf(deviceExternalId);
    return record ? [record] : [];
  }
}
