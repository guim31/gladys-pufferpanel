// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `servers`.
//
// The use case: the tablet of the living room shows whether the Minecraft
// server of the kids is up, who plays on it, and starts it with one tap. So:
//   - every server (the default): a tile "running / total", and a status
//     list of the servers (ten rows at most) with their state, CPU, memory
//     and players;
//   - one server (chosen in the widget settings): tiles for its state, CPU,
//     memory and players, a row with the names of the players, and the
//     buttons that fit its state: Start, or Restart and Stop (confirmed),
//     Kill when allowed and a stop is slow to end. The buttons and
//     the names each have a setting to hide them.
//
// Budget (8 components, 6 tiles, 1 status, 4 buttons): at most 4 tiles,
// 1 status list and 2 buttons. The values are sent as values, not bound to
// device features, so the widget works before the devices are added.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { WIDGET_KEY } from './hub.js';
import {
  ACTION_TEXT,
  ActionFailure,
  CONNECTION_TEXT,
  DONE_TEXT,
  ERROR_TEXT,
  fill,
  formatBytes,
  labelled,
  pick,
  stateText,
} from './texts.js';

export const TEXT = {
  connect: {
    en: 'Enter the address of your panel and an OAuth2 client in the configuration of the integration.',
    fr: "Saisissez l'adresse de votre panneau et un client OAuth2 dans la configuration de l'intégration.",
    de: 'Gib die Adresse deines Panels und einen OAuth2-Client in der Konfiguration der Integration ein.',
    es: 'Introduzca la dirección de su panel y un cliente OAuth2 en la configuración de la integración.',
  },
  unknown: {
    en: 'This server is no longer on the panel: choose another one in the widget settings.',
    fr: "Ce serveur n'est plus sur le panneau : choisissez-en un autre dans les réglages du widget.",
    de: 'Dieser Server ist nicht mehr im Panel: Wähle einen anderen in den Widget-Einstellungen.',
    es: 'Este servidor ya no está en el panel: elija otro en la configuración del widget.',
  },
  running: { en: 'Running', fr: 'Démarrés', de: 'Laufen', es: 'En marcha' },
  state: { en: 'State', fr: 'État', de: 'Zustand', es: 'Estado' },
  cpu: { en: 'CPU', fr: 'CPU', de: 'CPU', es: 'CPU' },
  memory: { en: 'Memory', fr: 'Mémoire', de: 'Speicher', es: 'Memoria' },
  players: { en: 'Players', fr: 'Joueurs', de: 'Spieler', es: 'Jugadores' },
  nobody: { en: 'nobody', fr: 'personne', de: 'niemand', es: 'nadie' },
  more: { en: 'Others', fr: 'Autres', de: 'Weitere', es: 'Otros' },
  start: { en: 'Start', fr: 'Démarrer', de: 'Starten', es: 'Arrancar' },
  stop: { en: 'Stop', fr: 'Arrêter', de: 'Stoppen', es: 'Detener' },
  restart: { en: 'Restart', fr: 'Redémarrer', de: 'Neu starten', es: 'Reiniciar' },
  kill: { en: 'Kill', fr: "Forcer l'arrêt", de: 'Abwürgen', es: 'Forzar' },
};

const t = (text, language) => pick(text, language);
const fit = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

function message(text, language) {
  return {
    ttl_seconds: 300,
    components: [
      {
        type: 'text',
        variant: 'body',
        text: fit(typeof text === 'string' ? text : t(text, language), 300),
      },
    ],
  };
}

const COLORS = {
  running: WIDGET_COLORS.SUCCESS,
  starting: WIDGET_COLORS.WARNING,
  stopping: WIDGET_COLORS.WARNING,
  offline: WIDGET_COLORS.NEUTRAL,
  unreachable: WIDGET_COLORS.DANGER,
};
const colorOf = (state) => COLORS[state] ?? WIDGET_COLORS.INFO;

const ICONS = {
  running: 'check-circle',
  starting: 'loader',
  stopping: 'loader',
  offline: 'stop-circle',
  unreachable: 'x-circle',
};
const iconOf = (state) => ICONS[state] ?? 'info';

/** The running figures of a server: null when stopped or unknown. */
const live = (record) =>
  record.state === 'running' && record.shownState !== 'unreachable' && record.stats
    ? record.stats
    : null;

/** A setting that shows a block unless it is switched off. */
const shownSetting = (value) => value !== false && value !== 'false';

/** "2/20" players of a running server, null when the panel gives none. */
const playersText = (record) =>
  live(record) && record.players ? `${record.players.online}/${record.players.max}` : null;

function stateRow(hub, record, language) {
  const state = record.shownState;
  const r = live(record);
  const text = state === null ? '…' : stateText(state, language);
  const players = playersText(record);
  const value =
    r && state === 'running'
      ? [
          text,
          `${Math.round(r.cpuPercent)} %`,
          formatBytes(r.memoryBytes, language),
          ...(players ? [`${players} ${t(TEXT.players, language).toLowerCase()}`] : []),
        ].join(' · ')
      : text;
  return {
    label: fit(hub.displayName(record), 40),
    icon: iconOf(state),
    value: fit(value, 40),
    color: colorOf(state),
  };
}

function overview(hub, records, language) {
  const running = records.filter(
    (record) => record.state === 'running' && record.shownState !== 'unreachable',
  ).length;
  const rows = records.map((record) => stateRow(hub, record, language));
  const items =
    rows.length > 10
      ? [
          ...rows.slice(0, 9),
          {
            label: t(TEXT.more, language),
            icon: 'more-horizontal',
            value: `+${rows.length - 9}`,
            color: WIDGET_COLORS.NEUTRAL,
          },
        ]
      : rows;
  return {
    ttl_seconds: 60,
    components: [
      {
        type: 'value',
        value: `${running}/${records.length}`,
        label: t(TEXT.running, language),
        icon: 'server',
        color: running > 0 ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
      },
      { type: 'status', items },
    ],
  };
}

const button = (key, record, language, extra = {}) => ({
  type: 'button',
  label: t(TEXT[key], language),
  action: { key, params: { server: record.server.id }, ...extra.action },
  ...extra.button,
});

function single(hub, record, language, settings) {
  const state = record.shownState;
  const r = live(record);
  const components = [
    {
      type: 'value',
      value: fit(state === null ? '…' : stateText(state, language), 12),
      label: t(TEXT.state, language),
      icon: iconOf(state),
      color: colorOf(state),
    },
  ];
  if (r) {
    components.push(
      {
        type: 'value',
        value: Math.round(r.cpuPercent),
        unit: '%',
        label: t(TEXT.cpu, language),
        icon: 'cpu',
      },
      {
        type: 'value',
        value: fit(formatBytes(r.memoryBytes, language), 12),
        label: t(TEXT.memory, language),
        icon: 'database',
      },
    );
    const players = playersText(record);
    if (players) {
      components.push({
        type: 'value',
        value: players,
        label: t(TEXT.players, language),
        icon: 'users',
      });
      if (shownSetting(settings?.show_players)) {
        const { names, online } = record.players;
        // The panel lists a sample of the players (12 at most on Minecraft).
        const list = names.length > 0 ? names.join(', ') : t(TEXT.nobody, language);
        components.push({
          type: 'status',
          items: [
            {
              label: t(TEXT.players, language),
              icon: 'users',
              value: fit(online > 0 ? list : t(TEXT.nobody, language), 40),
              color: online > 0 ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
            },
          ],
        });
      }
    }
  }
  if (!shownSetting(settings?.show_buttons)) {
    return { ttl_seconds: 30, components };
  }
  if (state === 'offline') {
    components.push(
      button('start', record, language, { button: { icon: 'play', style: 'primary' } }),
    );
  } else if (state === 'running' || state === 'starting') {
    components.push(
      button('restart', record, language, {
        button: { icon: 'refresh-cw', style: 'secondary' },
        action: { confirm: true },
      }),
      button('stop', record, language, {
        button: { icon: 'square', style: 'danger' },
        action: { confirm: true },
      }),
    );
  } else if (state === 'stopping' && record.state === 'running' && hub.config.allowKill) {
    components.push(
      button('kill', record, language, {
        button: { icon: 'zap-off', style: 'danger' },
        action: { confirm: true },
      }),
    );
  }
  return { ttl_seconds: 30, components };
}

async function get(hub, { settings, language = 'en' } = {}) {
  const status = hub.connectionStatus();
  if (!hub.client) {
    return message(status.message ?? TEXT.connect, language);
  }
  if (hub.panel.down || hub.panel.reachable !== true) {
    const error = hub.panel.error ? pick(ERROR_TEXT[hub.panel.error.kind], language) : '…';
    return message(labelled(hub.client.host, error, language), language);
  }
  if (hub.records.size === 0) {
    return message(CONNECTION_TEXT.noServer, language);
  }
  if (settings?.device) {
    const [record] = hub.view(settings.device);
    return record ? single(hub, record, language, settings) : message(TEXT.unknown, language);
  }
  return overview(hub, hub.view(), language);
}

/** A button of the widget: a power order, then a toast. */
async function action(hub, actionKey, params = {}) {
  if (!Object.keys(DONE_TEXT).includes(actionKey)) {
    throw new ActionFailure(ACTION_TEXT.unknownAction);
  }
  const record = await hub.power(params.server, actionKey, 'widget');
  const toast = {};
  for (const [language, text] of Object.entries(DONE_TEXT[actionKey])) {
    toast[language] = fit(fill(text, { server: hub.displayName(record) }), 200);
  }
  return toast;
}

export const WIDGETS = {
  [WIDGET_KEY]: { get, action },
};
