// -----------------------------------------------------------------------------
// One Gladys device per server of the panel.
//
// Identity: the id PufferPanel gives the server (8 hex digits), never its
// name. Features (category/type couples of the core table, see
// test/gladys-rules.test.js):
//   - power: switch/binary, 1 while the server runs or starts, 0 when it is
//     stopped or stopping; turning it on starts the server, off stops it
//     (a clean stop: the stop command of its template, never a kill);
//   - state: text/text (running, starting, stopping, stopped, installing...);
//   - CPU: level-sensor/liquid-level-percent, as the panel counts it: 100 %
//     is one core, shown up to 400 % (four cores);
//   - memory: data/size in megabytes (the memory of the process);
//   - players: counter-sensor/integer, only for a server whose players the
//     panel can query (a Minecraft one), 0 when it is stopped.
//
// Published with should_poll: false: the integration reads the panel on its
// own timer (src/hub.js), Gladys never polls these devices
// (GladysAssistant/Gladys#3198).
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as CATEGORY,
  DEVICE_FEATURE_TYPES as TYPE,
  DEVICE_FEATURE_UNITS as UNIT,
} from '@gladysassistant/integration-sdk';
import { stateText } from './texts.js';

export const DEVICE_TYPE = 'server';

// Suffixes of the feature external ids: permanent once published.
export const FEATURE_KEYS = Object.freeze({
  POWER: 'power',
  STATE: 'state',
  CPU: 'cpu',
  MEMORY: 'memory',
  PLAYERS: 'players',
});

// Features whose value moves at every reading: published at most once a
// minute (src/hub.js), every state counts in the 300 a minute of the core.
export const NOISY_KEYS = [FEATURE_KEYS.CPU, FEATURE_KEYS.MEMORY];

// Feature names, in the language chosen in the configuration (Gladys does not
// tell a device integration the user's language). Frozen at creation in Gladys.
export const NAMES = {
  en: {
    [FEATURE_KEYS.POWER]: 'Power',
    [FEATURE_KEYS.STATE]: 'State',
    [FEATURE_KEYS.CPU]: 'CPU',
    [FEATURE_KEYS.MEMORY]: 'Memory',
    [FEATURE_KEYS.PLAYERS]: 'Players',
  },
  fr: {
    [FEATURE_KEYS.POWER]: 'Marche',
    [FEATURE_KEYS.STATE]: 'État',
    [FEATURE_KEYS.CPU]: 'CPU',
    [FEATURE_KEYS.MEMORY]: 'Mémoire',
    [FEATURE_KEYS.PLAYERS]: 'Joueurs',
  },
  de: {
    [FEATURE_KEYS.POWER]: 'Betrieb',
    [FEATURE_KEYS.STATE]: 'Zustand',
    [FEATURE_KEYS.CPU]: 'CPU',
    [FEATURE_KEYS.MEMORY]: 'Arbeitsspeicher',
    [FEATURE_KEYS.PLAYERS]: 'Spieler',
  },
  es: {
    [FEATURE_KEYS.POWER]: 'Encendido',
    [FEATURE_KEYS.STATE]: 'Estado',
    [FEATURE_KEYS.CPU]: 'CPU',
    [FEATURE_KEYS.MEMORY]: 'Memoria',
    [FEATURE_KEYS.PLAYERS]: 'Jugadores',
  },
};

// Display bounds (the core never applies them on write).
export const BOUNDS = Object.freeze({
  CPU_MAX_PERCENT: 400,
  // 1 TB in MB: the memory has no useful upper bound.
  SIZE_MAX_MB: 1_048_576,
  PLAYERS_MAX: 100_000,
});

const MB = 1024 * 1024;

/** External ids of a server's device and features. */
export const deviceIds = (gladys, id) => gladys.externalIds(DEVICE_TYPE, id);

/** The server id of a device external id, null when it is not one of ours. */
export function serverIdOf(gladys, externalId) {
  if (typeof externalId !== 'string') {
    return null;
  }
  const prefix = gladys.externalIds(DEVICE_TYPE, '').device;
  if (!externalId.startsWith(prefix)) {
    return null;
  }
  const id = externalId.slice(prefix.length);
  return /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : null;
}

const sensor = { read_only: true, has_feedback: false };

function features(server) {
  const list = [
    {
      key: FEATURE_KEYS.POWER,
      category: CATEGORY.SWITCH,
      type: TYPE.SWITCH.BINARY,
      read_only: false,
      has_feedback: true,
      keep_history: true,
      min: 0,
      max: 1,
    },
    {
      key: FEATURE_KEYS.STATE,
      category: CATEGORY.TEXT,
      type: TYPE.TEXT.TEXT,
      ...sensor,
      // Gladys keeps no history of a text; min/max are NOT NULL columns: 0/0.
      keep_history: false,
      min: 0,
      max: 0,
    },
    {
      key: FEATURE_KEYS.CPU,
      category: CATEGORY.LEVEL_SENSOR,
      type: TYPE.LEVEL_SENSOR.LIQUID_LEVEL_PERCENT,
      unit: UNIT.PERCENT,
      ...sensor,
      keep_history: true,
      min: 0,
      max: BOUNDS.CPU_MAX_PERCENT,
    },
    {
      key: FEATURE_KEYS.MEMORY,
      category: CATEGORY.DATA,
      type: TYPE.DATA.SIZE,
      unit: UNIT.MEGABYTE,
      ...sensor,
      keep_history: true,
      min: 0,
      max: BOUNDS.SIZE_MAX_MB,
    },
  ];
  if (server.queryable) {
    list.push({
      key: FEATURE_KEYS.PLAYERS,
      category: CATEGORY.COUNTER_SENSOR,
      type: TYPE.SENSOR.INTEGER,
      ...sensor,
      keep_history: true,
      min: 0,
      max: BOUNDS.PLAYERS_MAX,
    });
  }
  return list;
}

/**
 * The discovery payload of a server.
 * @param {object} gladys SDK client
 * @param {object} server a server of the list (src/panel.js parseServer) + `queryable`
 * @param {string} language feature names language
 */
export function buildDevice(gladys, server, language = 'fr') {
  const ids = deviceIds(gladys, server.id);
  const names = NAMES[language] ?? NAMES.en;
  return {
    name: server.name,
    external_id: ids.device,
    model: 'PufferPanel',
    should_poll: false,
    params: [
      { name: 'SERVER_ID', value: server.id },
      { name: 'NODE', value: server.node || '-' },
      { name: 'TEMPLATE', value: server.type || '-' },
    ],
    features: features(server).map(({ key, ...definition }) => ({
      ...definition,
      name: names[key],
      external_id: ids.feature(key),
    })),
  };
}

/** What makes the structure of a device: a change shows "Update" in Gladys. */
export const structureKey = (server) => `${server.id}|${server.name}|${server.queryable === true}`;

const round = (value, digits = 0) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

/** Running or about to: what the power switch shows. */
export const isOn = (state) => state === 'running' || state === 'starting';

/**
 * The value of every feature of a server record.
 * @param {object} record { server, shownState, state, stats, players } (src/hub.js)
 * @returns {Array<{ key: string, externalId: string, state?: number, text?: string }>}
 */
export function featureStates(gladys, record, language) {
  const ids = deviceIds(gladys, record.server.id);
  const shown = record.shownState;
  const values = {};
  if (shown !== null) {
    values[FEATURE_KEYS.STATE] = { text: stateText(shown, language) };
    if (shown !== 'unreachable') {
      values[FEATURE_KEYS.POWER] = { state: isOn(shown) ? 1 : 0 };
    }
  }
  if (shown !== null && shown !== 'unreachable' && record.state !== null) {
    const live = record.state === 'running';
    const s = record.stats;
    if (!live || s) {
      values[FEATURE_KEYS.CPU] = {
        state: live ? Math.min(BOUNDS.CPU_MAX_PERCENT, round(s.cpuPercent, 1)) : 0,
      };
      values[FEATURE_KEYS.MEMORY] = {
        state: live ? Math.min(BOUNDS.SIZE_MAX_MB, round(s.memoryBytes / MB)) : 0,
      };
    }
    if (record.server.queryable && (!live || record.players)) {
      values[FEATURE_KEYS.PLAYERS] = {
        state: live ? Math.min(BOUNDS.PLAYERS_MAX, record.players.online) : 0,
      };
    }
  }
  return Object.values(FEATURE_KEYS)
    .filter((key) => values[key] !== undefined)
    .map((key) => ({ key, externalId: ids.feature(key), ...values[key] }));
}
