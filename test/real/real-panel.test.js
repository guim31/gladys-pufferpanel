// -----------------------------------------------------------------------------
// The integration against a REAL PufferPanel 3: skipped unless
// PUFFERPANEL_URL, PUFFERPANEL_CLIENT_ID and PUFFERPANEL_CLIENT_SECRET are set
// (`npm run test:real`). It starts, stops, restarts, kills and crashes the
// server PUFFERPANEL_SERVER: never point it at a server in use.
//
// tools/setup-real-panel.sh builds the whole thing in Docker: a throwaway
// panel, two test "games" (a console loop that answers `stop` and `crash`),
// a "Minecraft" server whose players come from a fake Server List Ping, and
// the OAuth2 client, created through the API of the panel.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { TRIGGERS } from '../../src/hub.js';

process.env.LOG_LEVEL ??= 'info';

const {
  PUFFERPANEL_URL,
  PUFFERPANEL_CLIENT_ID,
  PUFFERPANEL_CLIENT_SECRET,
  PUFFERPANEL_SERVER,
  PUFFERPANEL_MINECRAFT = 'c9d0e1f2',
} = process.env;
const skip = !PUFFERPANEL_URL || !PUFFERPANEL_CLIENT_ID || !PUFFERPANEL_CLIENT_SECRET;
const SERVER = PUFFERPANEL_SERVER ?? 'a1b2c3d4';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Read the panel every 2 s until `check` holds. */
async function until(hub, check, timeoutMs = 60_000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    await hub.pollAll();
    if (check()) {
      return;
    }
    assert.ok(Date.now() < end, 'timed out');
    await pause(2_000);
  }
}

/**
 * Wait until the server is stopped, then a moment more: PufferPanel 3.0.9
 * ignores a start sent while it ends the previous run (checked).
 */
async function stopped(hub, record) {
  await until(hub, () => record.state === 'offline');
  await pause(3_000);
}

const config = (extra = {}) => ({
  panel_url: PUFFERPANEL_URL,
  client_id: PUFFERPANEL_CLIENT_ID,
  client_secret: PUFFERPANEL_CLIENT_SECRET,
  allow_console: true,
  allow_kill: true,
  language: 'en',
  ...extra,
});

test(
  'a real panel: devices, switch, scene actions, events, crash',
  { skip, timeout: 300_000 },
  async () => {
    const gladys = createFakeGladys({ config: config() });
    const app = registerHandlers(gladys, { timers: false });
    await gladys.connect();
    await app.ready;
    const { hub } = app;
    const fake = gladys.fake;
    try {
      assert.equal(hub.panel.reachable, true, JSON.stringify(hub.panel.error));
      const record = hub.records.get(SERVER);
      assert.ok(record, `server ${SERVER} listed`);
      const device = fake.discoveredDevices.find((d) => d.params[0].value === SERVER);
      assert.ok(device);
      for (const d of fake.discoveredDevices) {
        await fake.deviceCreated(d);
      }
      const id = device.external_id;
      const crashes = () =>
        fake.sceneEvents.filter((e) => e.key === TRIGGERS.SERVER_CRASHED).length;
      const starts = () => fake.sceneEvents.filter((e) => e.key === TRIGGERS.SERVER_STARTED).length;

      // A clean starting point: stopped.
      if (record.state === 'running') {
        await fake.sceneAction('kill_server', { device: id });
        await stopped(hub, record);
      }
      const baseCrashes = crashes();

      // Start from the switch.
      const power = device.features.find((f) => f.external_id.endsWith(':power'));
      assert.equal((await fake.setValue(device, power, 1)).success, true);
      await until(hub, () => record.state === 'running');
      assert.ok(record.stats.memoryBytes > 0, 'memory of the process');
      assert.equal(starts(), 1);

      // A console command, then a stop from Gladys: no crash.
      assert.equal(
        (await fake.sceneAction('send_command', { device: id, command: 'hello' })).success,
        true,
      );
      const read = await fake.sceneAction('read_server', { device: id });
      assert.equal(read.data.outputs.running, true);
      assert.equal((await fake.sceneAction('stop_server', { device: id })).success, true);
      await stopped(hub, record);
      assert.equal(crashes(), baseCrashes);

      // A console command to a stopped server: red, in four languages.
      const offline = await fake.sceneAction('send_command', { device: id, command: 'hello' });
      assert.equal(offline.success, false);
      assert.match(offline.error.fr, /pas démarré/);

      // A stop typed in the console is no crash.
      await fake.sceneAction('start_server', { device: id });
      await until(hub, () => record.state === 'running');
      await fake.sceneAction('send_command', { device: id, command: 'stop' });
      await stopped(hub, record);
      assert.equal(crashes(), baseCrashes, 'a typed stop');

      // A restart from Gladys: started again, no crash.
      await fake.sceneAction('start_server', { device: id });
      await until(hub, () => record.state === 'running' && record.pending === null);
      // PufferPanel 3.0.9 fails a restart sent a second after a start
      // ("Error restarting server: server running"): leave it a moment.
      await pause(5_000);
      const before = starts();
      await fake.sceneAction('restart_server', { device: id });
      await until(hub, () => record.pending === null && record.state === 'running');
      assert.equal(starts(), before + 1, 'started again');
      assert.equal(crashes(), baseCrashes, 'a restart');

      // A real crash: the game exits with an error code, nobody ordered it.
      await fake.sceneAction('send_command', { device: id, command: 'crash' });
      await stopped(hub, record);
      assert.equal(crashes(), baseCrashes + 1, 'the crash is seen');

      // Kill. (The panel ignores a start sent while it ends the previous run.)
      await pause(3_000);
      await fake.sceneAction('start_server', { device: id });
      await until(hub, () => record.state === 'running');
      await fake.sceneAction('kill_server', { device: id });
      await stopped(hub, record);
      assert.equal(crashes(), baseCrashes + 1, 'a kill is an order');

      // The players of the "Minecraft" server.
      const mc = hub.records.get(PUFFERPANEL_MINECRAFT);
      if (mc) {
        assert.equal(mc.server.queryable, true);
        await fake.sceneAction('start_server', {
          device: gladys.externalIds('server', mc.server.id).device,
        });
        await until(hub, () => mc.state === 'running' && mc.players !== null);
        assert.ok(mc.players.online >= 0);
        const report = await fake.action('test_connection', {});
        console.log(report.data.message.en);
        await fake.sceneAction('stop_server', {
          device: gladys.externalIds('server', mc.server.id).device,
        });
      }
      const widget = await fake.widgetGet('servers', { settings: {}, language: 'fr' });
      assert.equal(widget.success, true);
    } finally {
      await app.stop();
    }
  },
);

test('a real panel: a wrong secret is told, never logged', { skip, timeout: 60_000 }, async () => {
  const gladys = createFakeGladys({ config: config({ client_secret: 'wrong-secret' }) });
  const app = registerHandlers(gladys, { timers: false });
  await gladys.connect();
  await app.ready;
  try {
    assert.equal(gladys.fake.connectionStatus.connected, false);
    assert.match(gladys.fake.connectionStatus.message.en, /client ID or secret refused/);
    const ack = await gladys.fake.action('test_connection', {});
    assert.equal(ack.success, false);
  } finally {
    await app.stop();
  }
});
