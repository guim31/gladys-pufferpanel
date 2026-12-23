// -----------------------------------------------------------------------------
// The hub against the fake panel: discovery, states, the two scene events
// (started, crashed) and how a crash is told from a stop through the console,
// the power orders of the switch and the scene actions, a panel or a node
// going down, a token that expires, the configuration mistakes.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRIGGERS } from '../src/hub.js';
import {
  CONFIG,
  createAll,
  createWorld,
  deviceId,
  events,
  featureId,
  makeServer,
  tick,
} from './helpers/world.js';

async function world(t, { servers, config = {} } = {}) {
  const server = makeServer({ name: 'Survival' });
  const w = await createWorld({
    servers: servers ?? [server],
    config: { ...CONFIG, ...config },
  });
  t.after(() => w.app.stop());
  await createAll(w);
  return { ...w, server: servers?.[0] ?? server };
}

const state = (w, key, server = w.server) => w.fake.lastState(featureId(w.gladys, server, key));
const crashes = (w) => events(w, TRIGGERS.SERVER_CRASHED).length;
const starts = (w) => events(w, TRIGGERS.SERVER_STARTED).length;

/** Start the server on the panel and read it. */
async function running(w) {
  w.panel.start(w.server);
  await tick(w);
}

test('one device per server, the players only where the panel can query them', async (t) => {
  const w = await world(t, {
    servers: [
      makeServer({ name: 'Survival', queryable: true }),
      makeServer({ name: 'Valheim', type: 'valheim' }),
    ],
  });
  const devices = w.fake.discoveredDevices;
  assert.deepEqual(
    devices.map((d) => d.name),
    ['Survival', 'Valheim'],
  );
  const [survival, valheim] = devices;
  assert.equal(survival.external_id, deviceId(w.gladys, w.panel.servers[0]));
  assert.equal(survival.should_poll, false);
  assert.deepEqual(
    survival.params.map((p) => [p.name, p.value]),
    [
      ['SERVER_ID', w.panel.servers[0].id],
      ['NODE', 'LocalNode'],
      ['TEMPLATE', 'minecraft-java'],
    ],
  );
  const keys = (device) => device.features.map((f) => f.external_id.split(':').pop());
  assert.deepEqual(keys(survival), ['power', 'state', 'cpu', 'memory', 'players']);
  assert.deepEqual(keys(valheim), ['power', 'state', 'cpu', 'memory']);
  assert.equal(state(w, 'state'), 'Stopped');
  assert.equal(state(w, 'power'), 0);
  assert.equal(state(w, 'players'), 0);
});

test('the states of a running server: CPU, megabytes, players', async (t) => {
  const w = await world(t, { servers: [makeServer({ name: 'Survival', queryable: true })] });
  await running(w);
  assert.equal(state(w, 'state'), 'Running');
  assert.equal(state(w, 'power'), 1);
  assert.equal(state(w, 'cpu'), 12.3);
  assert.equal(state(w, 'memory'), 512);
  assert.equal(state(w, 'players'), 2);
  assert.equal(starts(w), 1);
});

test('the first reading is a starting point: an old crash in the console is no event', async (t) => {
  const server = makeServer({ name: 'Survival' });
  const w = await createWorld({ servers: [server], connect: false });
  t.after(() => w.app.stop());
  w.panel.start(server);
  w.panel.crash(server, { autorecover: true });
  await w.gladys.connect();
  await w.app.ready;
  await tick(w);
  assert.equal(crashes(w), 0);
  assert.equal(starts(w), 0);
});

test('started then stopped from the panel: started, no crash', async (t) => {
  const w = await world(t);
  await running(w);
  assert.equal(starts(w), 1);
  w.panel.stop(w.server);
  await tick(w);
  assert.equal(state(w, 'state'), 'Stopped');
  assert.equal(crashes(w), 0);
});

test('a stop typed in the console of the panel is no crash', async (t) => {
  const w = await world(t);
  await running(w);
  w.panel.typedStop(w.server);
  await tick(w);
  assert.equal(crashes(w), 0);
});

test('a stop ordered before a reading and done after it is no crash', async (t) => {
  const w = await world(t);
  await running(w);
  // The order is in the console, the game is still saving at the reading.
  w.panel.write(w.server, '[DAEMON] Server was told to stop', 'stop\r');
  await tick(w);
  assert.equal(state(w, 'state'), 'Running');
  w.panel.exit(w.server);
  await tick(w);
  assert.equal(crashes(w), 0);
});

test('a crash that stops the server', async (t) => {
  const w = await world(t);
  await running(w);
  w.panel.crash(w.server);
  await tick(w);
  assert.equal(crashes(w), 1);
  const [event] = events(w, TRIGGERS.SERVER_CRASHED);
  assert.deepEqual(event, {
    device: deviceId(w.gladys, w.server),
    server: 'Survival',
    node: 'LocalNode',
  });
  assert.equal(state(w, 'state'), 'Stopped');
});

test('a stop seen before the daemon writes its exit line: counted once, at once', async (t) => {
  const w = await world(t);
  await running(w);
  // Crash: the process is gone, the exit line comes a moment later.
  w.panel.write(w.server, 'Boom\r');
  w.server.state = 'offline';
  await tick(w);
  assert.equal(crashes(w), 1);
  w.panel.write(w.server, '[DAEMON] Running post-execution steps');
  w.panel.start(w.server);
  await tick(w);
  assert.equal(crashes(w), 1, 'the late exit line is not a second crash');
  // An ordered stop, seen the same way: no crash.
  w.panel.write(w.server, '[DAEMON] Server was told to stop', 'stop\r');
  w.server.state = 'offline';
  await tick(w);
  w.panel.write(w.server, '[DAEMON] Running post-execution steps');
  w.panel.start(w.server);
  await tick(w);
  assert.equal(crashes(w), 1);
  assert.equal(starts(w), 3);
});

test('the end written between the status and the console of one reading is counted once', async (t) => {
  const w = await world(t);
  await running(w);
  // The status still says running; the console already has the whole stop.
  w.panel.write(
    w.server,
    '[DAEMON] Server was told to stop',
    'stop\r',
    '[DAEMON] Running post-execution steps',
  );
  await tick(w);
  w.server.state = 'offline';
  await tick(w);
  assert.equal(crashes(w), 0, 'an ordered stop');
  w.panel.start(w.server);
  await tick(w);
  w.panel.write(w.server, 'Boom\r', '[DAEMON] Running post-execution steps');
  await tick(w);
  w.server.state = 'offline';
  await tick(w);
  assert.equal(crashes(w), 1, 'a crash, once');
});

test('a prompt of the game glued to the daemon lines hides no order', async (t) => {
  const w = await world(t);
  await running(w);
  // A Minecraft console leaves "> " without a newline (JLine).
  w.panel.write(w.server, '> [DAEMON] Server was told to stop', '> stop\r');
  w.panel.write(w.server, '> [DAEMON] Running post-execution steps');
  w.server.state = 'offline';
  await tick(w);
  assert.equal(crashes(w), 0);
  w.panel.start(w.server);
  await tick(w);
  // A stop typed after the prompt is an order too.
  w.panel.write(w.server, '> stop\r', '[DAEMON] Running post-execution steps');
  w.server.state = 'offline';
  await tick(w);
  assert.equal(crashes(w), 0);
});

test('a stop of Gladys hidden from the console still is no crash, once', async (t) => {
  const w = await world(t);
  await running(w);
  w.panel.stop = (server) => {
    // The game garbles the daemon line: only the end is seen.
    w.panel.write(server, 'Saving\r');
    w.panel.exit(server);
  };
  await w.fake.sceneAction('stop_server', { device: deviceId(w.gladys, w.server) });
  await tick(w);
  assert.equal(crashes(w), 0);
  w.panel.start(w.server);
  await tick(w);
  w.panel.crash(w.server);
  await tick(w);
  assert.equal(crashes(w), 1, 'the order explained one end only');
});

test('a failed post-execution step is the same end, not a second crash', async (t) => {
  const w = await world(t);
  await running(w);
  w.panel.write(w.server, 'Boom\r', '[DAEMON] Running post-execution steps');
  w.panel.write(w.server, '[DAEMON] Failed to run post-execution steps');
  w.server.state = 'offline';
  await tick(w);
  assert.equal(crashes(w), 1);
});

test('the console permission is per server', async (t) => {
  const open = makeServer({ name: 'Open' });
  const closed = makeServer({ name: 'Closed', consoleStatus: 403 });
  const w = await world(t, { servers: [open, closed] });
  w.panel.start(open);
  w.panel.start(closed);
  await tick(w);
  w.panel.stop(open);
  w.panel.stop(closed);
  await tick(w);
  assert.deepEqual(
    events(w, TRIGGERS.SERVER_CRASHED).map((e) => e.server),
    ['Closed'],
    'only the server without console cannot tell a stop',
  );
  const ack = await w.fake.action('test_connection', {});
  assert.match(ack.data.message.en, /console not readable/);
});

test('no permission for the figures: the state is still read', async (t) => {
  const w = await world(t, { servers: [makeServer({ name: 'Survival', statsStatus: 403 })] });
  await running(w);
  assert.equal(state(w, 'state'), 'Running');
  assert.equal(state(w, 'power'), 1);
});

test('a server gone from the panel shows it is unreachable', async (t) => {
  const w = await world(t);
  await running(w);
  w.panel.servers.shift();
  await tick(w);
  assert.equal(state(w, 'state'), 'Unreachable');
  assert.deepEqual(w.fake.transports.at(-1), {
    device_external_id: deviceId(w.gladys, w.server),
    transport: 'unreachable',
  });
});

test('read_server is red when the panel or the node does not answer', async (t) => {
  const w = await world(t);
  await running(w);
  w.panel.nodeDown = true;
  const node = await w.fake.sceneAction('read_server', { device: deviceId(w.gladys, w.server) });
  assert.equal(node.success, false);
  assert.equal(node.error.fr, 'Survival : le panneau ne joint pas le nœud du serveur');
  w.panel.nodeDown = false;
  w.panel.down = true;
  await tick(w);
  const down = await w.fake.sceneAction('read_server', { device: deviceId(w.gladys, w.server) });
  assert.equal(down.success, false);
  assert.match(down.error.en, /panel unreachable/);
});

test('a crash the panel restarted at once (autorecover): crashed, then started', async (t) => {
  const w = await world(t);
  await running(w);
  w.panel.crash(w.server, { autorecover: true });
  await tick(w);
  assert.equal(state(w, 'state'), 'Running');
  assert.equal(crashes(w), 1);
  assert.equal(starts(w), 2);
});

test('a restart ordered from the panel is no crash', async (t) => {
  const w = await world(t);
  await running(w);
  w.panel.stop(w.server);
  w.panel.start(w.server);
  await tick(w);
  assert.equal(crashes(w), 0);
  assert.equal(starts(w), 2);
});

test('without the console permission, only the orders of Gladys tell a stop from a crash', async (t) => {
  const w = await world(t);
  w.panel.consoleStatus = 403;
  await running(w);
  w.panel.stop(w.server);
  await tick(w);
  assert.equal(crashes(w), 1, 'a stop from the panel cannot be told from a crash');
  await w.fake.sceneAction('start_server', { device: deviceId(w.gladys, w.server) });
  await tick(w);
  await w.fake.sceneAction('stop_server', { device: deviceId(w.gladys, w.server) });
  await tick(w);
  assert.equal(crashes(w), 1, 'a stop of Gladys is no crash');
});

test('the switch starts and stops the server, and shows the order at once', async (t) => {
  const w = await world(t);
  const device = w.fake.discoveredDevices[0];
  const power = device.features.find((f) => f.external_id.endsWith(':power'));
  // The server takes its time: the order is shown until a reading confirms it.
  const start = w.panel.start.bind(w.panel);
  w.panel.start = () => {};
  const ack = await w.fake.setValue(device, power, 1);
  assert.equal(ack.success, true, ack.error);
  assert.equal(state(w, 'power'), 1);
  assert.equal(state(w, 'state'), 'Starting');
  await tick(w);
  assert.equal(state(w, 'state'), 'Starting', 'a reading before the start does not undo the order');
  start(w.server);
  await tick(w);
  assert.equal(state(w, 'state'), 'Running');
  await w.fake.setValue(device, power, 0);
  assert.equal(state(w, 'power'), 0);
  await tick(w);
  assert.equal(state(w, 'state'), 'Stopped');
  assert.equal(crashes(w), 0);
  assert.deepEqual(
    w.panel.requests
      .filter((r) => r.method === 'POST' && /\/(start|stop)$/.test(r.path))
      .map((r) => r.path.split('/').pop()),
    ['start', 'start', 'stop'], // the first start, ignored, was sent again
  );
});

test('a start or restart the panel ignored is sent again, once', async (t) => {
  const w = await world(t);
  await running(w);
  // The panel stops the server but drops the start of the restart.
  w.panel.start = () => {};
  await w.fake.sceneAction('restart_server', { device: deviceId(w.gladys, w.server) });
  await tick(w, 5_000);
  assert.equal(state(w, 'state'), 'Starting');
  const starts = () =>
    w.panel.requests.filter((r) => r.method === 'POST' && r.path.endsWith('/start')).length;
  assert.equal(starts(), 1, 'sent again');
  await tick(w, 5_000);
  assert.equal(starts(), 1, 'once');
  assert.equal(crashes(w), 0);
});

test('an order that never shows is given up after 90 s', async (t) => {
  const w = await world(t);
  w.panel.start = () => {};
  await w.fake.sceneAction('start_server', { device: deviceId(w.gladys, w.server) });
  await tick(w, 60_000);
  assert.equal(state(w, 'state'), 'Starting');
  await tick(w, 60_000);
  assert.equal(state(w, 'state'), 'Stopped');
});

test('a restart from Gladys: started again, no crash, the order shown until done', async (t) => {
  const w = await world(t);
  await running(w);
  const ack = await w.fake.sceneAction('restart_server', { device: deviceId(w.gladys, w.server) });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.equal(state(w, 'state'), 'Starting');
  await tick(w);
  assert.equal(state(w, 'state'), 'Running');
  assert.equal(crashes(w), 0);
  assert.equal(starts(w), 2);
});

test('kill and console commands are refused unless allowed, in red and in four languages', async (t) => {
  const w = await world(t);
  await running(w);
  const device = deviceId(w.gladys, w.server);
  const kill = await w.fake.sceneAction('kill_server', { device });
  assert.equal(kill.success, false);
  assert.match(kill.error.fr, /désactivé/);
  const command = await w.fake.sceneAction('send_command', { device, command: 'say hi' });
  assert.equal(command.success, false);
  assert.match(command.error.de, /deaktiviert/);
  assert.ok(!w.panel.requests.some((r) => r.method === 'POST' && /\/(console|kill)$/.test(r.path)));

  await w.fake.configUpdated({ ...CONFIG, allow_kill: true, allow_console: true });
  const sent = await w.fake.sceneAction('send_command', { device, command: 'say hi' });
  assert.equal(sent.success, true);
  const empty = await w.fake.sceneAction('send_command', { device, command: '  ' });
  assert.equal(empty.success, false);
  assert.equal(empty.error.fr, 'La commande est vide.');
  assert.equal((await w.fake.sceneAction('kill_server', { device })).success, true);
  await tick(w);
  assert.equal(crashes(w), 0, 'a kill is an order');
  const offline = await w.fake.sceneAction('send_command', { device, command: 'say hi' });
  assert.equal(offline.success, false);
  assert.equal(offline.error.en, 'Survival: the server is not running');
  assert.equal(offline.error.fr, "Survival : le serveur n'est pas démarré");
});

test('every power action: green on success, red with four languages on failure', async (t) => {
  const w = await world(t);
  for (const key of ['start_server', 'restart_server', 'stop_server']) {
    const ok = await w.fake.sceneAction(key, { device: deviceId(w.gladys, w.server) });
    assert.equal(ok.success, true, key);
    const unknown = await w.fake.sceneAction(key, { device: 'ext:other:server:1' });
    assert.equal(unknown.success, false, key);
    assert.match(unknown.error.fr, /n'est plus sur le panneau/);
    assert.deepEqual(Object.keys(unknown.error).sort(), ['de', 'en', 'es', 'fr']);
  }
  w.panel.nodeDown = true;
  const node = await w.fake.sceneAction('start_server', { device: deviceId(w.gladys, w.server) });
  assert.equal(node.success, false);
  assert.equal(node.error.fr, 'Survival : le panneau ne joint pas le nœud du serveur');
});

test('read_server hands the state to the next actions', async (t) => {
  const w = await world(t, { servers: [makeServer({ name: 'Survival', queryable: true })] });
  await running(w);
  const ack = await w.fake.sceneAction('read_server', { device: deviceId(w.gladys, w.server) });
  assert.deepEqual(ack.data.outputs, {
    running: true,
    state: 'Running',
    cpu: 12.3,
    memory_mb: 512,
    players: 2,
    server: 'Survival',
  });
  const unknown = await w.fake.sceneAction('read_server', { device: 'ext:other:server:1' });
  assert.equal(unknown.success, false);
  assert.ok(unknown.error.es);
});

test('CPU and memory are sent at most once a minute', async (t) => {
  const w = await world(t);
  await running(w);
  const cpuId = featureId(w.gladys, w.server, 'cpu');
  const count = () => w.fake.states.filter((s) => s.device_feature_external_id === cpuId).length;
  const before = count();
  w.server.cpu = 50;
  await tick(w, 30_000);
  assert.equal(count(), before, 'not yet');
  w.server.cpu = 60;
  await tick(w, 30_000);
  assert.equal(count(), before + 1);
  assert.equal(state(w, 'cpu'), 60);
});

test('an installing server shows it, and refuses the orders', async (t) => {
  const w = await world(t);
  w.server.state = 'installing';
  await tick(w);
  assert.equal(state(w, 'state'), 'Installing');
  assert.equal(state(w, 'power'), 0);
  const ack = await w.fake.sceneAction('start_server', { device: deviceId(w.gladys, w.server) });
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /installing/);
});

test('a node down: unreachable, then a new starting point without events', async (t) => {
  const w = await world(t);
  await running(w);
  w.panel.nodeDown = true;
  await tick(w);
  assert.equal(state(w, 'state'), 'Unreachable');
  w.panel.crash(w.server);
  w.panel.nodeDown = false;
  await tick(w);
  assert.equal(state(w, 'state'), 'Stopped');
  assert.equal(crashes(w), 0, 'what happened while the node was away is no event');
});

test('a panel down then back: connection status and transports', async (t) => {
  const w = await world(t);
  assert.equal(w.fake.connectionStatus.connected, true);
  w.panel.down = true;
  await tick(w);
  assert.equal(w.fake.connectionStatus.connected, true, 'one failure is no outage');
  await tick(w);
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.equal(
    w.fake.connectionStatus.message.en,
    '192.0.2.20:8080: panel unreachable (address, port, network?)',
  );
  assert.deepEqual(Object.keys(w.fake.connectionStatus.message).sort(), ['de', 'en', 'es', 'fr']);
  assert.equal(state(w, 'state'), 'Unreachable');
  w.panel.down = false;
  await tick(w);
  assert.equal(w.fake.connectionStatus.connected, true);
  assert.equal(state(w, 'state'), 'Stopped');
});

test('an expired token is renewed once, and the reading goes on', async (t) => {
  const w = await world(t);
  const tokens = w.panel.tokenCount;
  w.panel.expireTokens();
  await tick(w);
  assert.equal(w.panel.tokenCount, tokens + 1);
  assert.equal(w.fake.connectionStatus.connected, true);
  // A token is asked once, not at every call.
  await tick(w);
  assert.equal(w.panel.tokenCount, tokens + 1);
});

test('servers added and removed on the panel follow', async (t) => {
  const w = await world(t);
  const added = makeServer({ name: 'New' });
  w.panel.servers.push(added);
  await tick(w);
  assert.deepEqual(
    w.fake.discoveredDevices.map((d) => d.name),
    ['Survival', 'New'],
  );
  w.panel.servers.shift();
  await tick(w);
  assert.deepEqual(
    w.fake.discoveredDevices.map((d) => d.name),
    ['New'],
  );
});

test('configuration mistakes are told in the connection status', async (t) => {
  const cases = [
    [{ panel_url: '', client_id: '' }, /Enter the address of your panel/],
    [{ panel_url: 'http://' }, /Panel address not understood/],
    [{ client_secret: 'wrong' }, /client ID or secret refused/],
    [{ client_id: 'unknown' }, /client ID or secret refused/],
  ];
  for (const [config, message] of cases) {
    const w = await createWorld({ config: { ...CONFIG, ...config } });
    t.after(() => w.app.stop());
    assert.equal(w.fake.connectionStatus.connected, false);
    assert.match(w.fake.connectionStatus.message.en, message);
    const report = await w.fake.action('test_connection', {});
    assert.equal(report.success, false, 'a failed test is red');
    assert.match(report.error.en, message);
    assert.ok(report.error.fr);
  }
});

test('a panel with no server for this client says so', async (t) => {
  const w = await world(t, { servers: [] });
  assert.equal(w.fake.connectionStatus.connected, true);
  assert.match(w.fake.connectionStatus.message.en, /sees no server/);
  const report = await w.fake.action('test_connection', {});
  assert.match(report.data.message.en, /0 server/);
});

test('"Test the connection" lists every server, in the four languages', async (t) => {
  const w = await world(t, {
    servers: [
      makeServer({ name: 'Survival', state: 'running', queryable: true }),
      makeServer({ name: 'Creative' }),
    ],
  });
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, true, ack.error);
  const { message } = ack.data;
  assert.equal(
    message.en,
    [
      '192.0.2.20:8080: 2 server(s)',
      'Survival: Running, CPU 12 %, memory 512 MB, 2/20 players',
      'Creative: Stopped',
      'console readable: crashes told apart from stops',
    ].join('\n'),
  );
  assert.match(
    message.fr,
    /^192\.0\.2\.20:8080 : 2 serveur\(s\)\nSurvival : Démarré, CPU 12 %, mémoire 512 MB, 2\/20 joueurs/,
  );
  assert.deepEqual(Object.keys(message).sort(), ['de', 'en', 'es', 'fr']);
});

test('Gladys restarted: everything is sent again', async (t) => {
  const w = await world(t);
  await running(w);
  const before = w.fake.states.length;
  await w.hub.resync(w.hub.config);
  assert.ok(w.fake.states.length - before >= 4);
});

test('a PufferPanel 2 (no server routes): each server says PufferPanel 3 is needed', async (t) => {
  const w = await world(t);
  const request = w.panel.request;
  w.hub.client.request = async (url, options) =>
    /\/api\/servers\/[^/]+\//.test(new URL(url).pathname)
      ? { status: 404, headers: {}, body: '404 page not found' }
      : request(url, options);
  const ack = await w.fake.action('test_connection', {});
  assert.match(ack.data.message.en, /Survival: not found on the panel \(PufferPanel 3 needed\)/);
});
