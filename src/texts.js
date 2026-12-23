// -----------------------------------------------------------------------------
// Texts the integration sends to Gladys outside the widget (src/widgets.js):
// connection status, errors, server states, the "Test the connection" report,
// scene action errors. Four languages, the four of the Gladys interface;
// German says "du", Spanish "usted". test/i18n.test.js checks every table.
// -----------------------------------------------------------------------------

import { ERROR_KINDS } from './panel.js';

/**
 * A refused order: Gladys shows the message of what a handler throws in red,
 * in the language of the user, and what it returns in green.
 */
export class ActionFailure extends Error {
  /** @param {{ en: string, fr: string, de: string, es: string }} text */
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

export const CONNECTION_TEXT = {
  noPanel: {
    en: 'Enter the address of your panel, a client ID and its secret in the configuration.',
    fr: "Saisissez l'adresse de votre panneau, un ID client et son secret dans la configuration.",
    de: 'Gib die Adresse deines Panels, eine Client-ID und ihr Secret in der Konfiguration ein.',
    es: 'Introduzca la dirección de su panel, un ID de cliente y su secreto en la configuración.',
  },
  invalidUrl: {
    en: 'Panel address not understood, e.g. http://192.168.1.20:8080',
    fr: 'Adresse du panneau incomprise, ex. http://192.168.1.20:8080',
    de: 'Panel-Adresse nicht verstanden, z. B. http://192.168.1.20:8080',
    es: 'Dirección del panel no válida, p. ej. http://192.168.1.20:8080',
  },
  noServer: {
    en: 'Connected, but this client sees no server.',
    fr: 'Connecté, mais ce client ne voit aucun serveur.',
    de: 'Verbunden, aber dieser Client sieht keinen Server.',
    es: 'Conectado, pero este cliente no ve ningún servidor.',
  },
};

// One short explanation per error kind (src/panel.js).
export const ERROR_TEXT = {
  [ERROR_KINDS.UNREACHABLE]: {
    en: 'panel unreachable (address, port, network?)',
    fr: 'panneau injoignable (adresse, port, réseau ?)',
    de: 'Panel nicht erreichbar (Adresse, Port, Netzwerk?)',
    es: 'panel inaccesible (¿dirección, puerto, red?)',
  },
  [ERROR_KINDS.TLS]: {
    en: 'HTTPS failed (an http:// panel? a self-signed certificate?)',
    fr: 'échec HTTPS (panneau en http:// ? certificat auto-signé ?)',
    de: 'HTTPS fehlgeschlagen (Panel mit http://? selbstsigniert?)',
    es: 'fallo HTTPS (¿panel en http://? ¿certificado autofirmado?)',
  },
  [ERROR_KINDS.AUTH]: {
    en: 'client ID or secret refused',
    fr: 'ID client ou secret refusé',
    de: 'Client-ID oder Secret abgelehnt',
    es: 'ID de cliente o secreto rechazado',
  },
  [ERROR_KINDS.FORBIDDEN]: {
    en: 'not allowed for this account',
    fr: 'non autorisé pour ce compte',
    de: 'für dieses Konto nicht erlaubt',
    es: 'no permitido para esta cuenta',
  },
  [ERROR_KINDS.NOT_FOUND]: {
    en: 'not found on the panel (PufferPanel 3 needed)',
    fr: 'introuvable sur le panneau (PufferPanel 3 requis)',
    de: 'im Panel nicht gefunden (PufferPanel 3 nötig)',
    es: 'no encontrado en el panel (se necesita PufferPanel 3)',
  },
  [ERROR_KINDS.NOT_RUNNING]: {
    en: 'the server is not running',
    fr: "le serveur n'est pas démarré",
    de: 'der Server läuft nicht',
    es: 'el servidor no está en marcha',
  },
  [ERROR_KINDS.NODE]: {
    en: 'the panel cannot reach the node of the server',
    fr: 'le panneau ne joint pas le nœud du serveur',
    de: 'das Panel erreicht den Node des Servers nicht',
    es: 'el panel no alcanza el nodo del servidor',
  },
  [ERROR_KINDS.PROTOCOL]: {
    en: 'unexpected answer: is it a PufferPanel 3?',
    fr: 'réponse inattendue : est-ce un PufferPanel 3 ?',
    de: 'unerwartete Antwort: Ist das ein PufferPanel 3?',
    es: 'respuesta inesperada: ¿es un PufferPanel 3?',
  },
};

// The "State" feature, the widget and the scene variables.
export const STATE_TEXT = {
  running: { en: 'Running', fr: 'Démarré', de: 'Läuft', es: 'En marcha' },
  starting: { en: 'Starting', fr: 'Démarrage', de: 'Startet', es: 'Arrancando' },
  stopping: { en: 'Stopping', fr: "S'arrête", de: 'Stoppt', es: 'Deteniéndose' },
  offline: { en: 'Stopped', fr: 'Arrêté', de: 'Gestoppt', es: 'Detenido' },
  installing: { en: 'Installing', fr: 'Installation', de: 'Installation', es: 'Instalando' },
  unreachable: {
    en: 'Unreachable',
    fr: 'Injoignable',
    de: 'Unerreichbar',
    es: 'Inaccesible',
  },
};

// Errors of the scene actions, the switch and the widget buttons.
export const ACTION_TEXT = {
  noPanel: {
    en: 'The integration is not connected to a panel.',
    fr: "L'intégration n'est connectée à aucun panneau.",
    de: 'Die Integration ist mit keinem Panel verbunden.',
    es: 'La integración no está conectada a ningún panel.',
  },
  unknownServer: {
    en: 'This server is no longer on the panel, or no longer shared with this account.',
    fr: "Ce serveur n'est plus sur le panneau, ou plus partagé avec ce compte.",
    de: 'Dieser Server ist nicht mehr im Panel oder nicht mehr mit diesem Konto geteilt.',
    es: 'Este servidor ya no está en el panel, o ya no se comparte con esta cuenta.',
  },
  killDisabled: {
    en: 'Killing a server is disabled in the configuration of the integration.',
    fr: "Forcer l'arrêt est désactivé dans la configuration de l'intégration.",
    de: 'Das Erzwingen des Stopps ist in der Konfiguration der Integration deaktiviert.',
    es: 'Forzar la detención está desactivado en la configuración de la integración.',
  },
  consoleDisabled: {
    en: 'Console commands are disabled in the configuration of the integration.',
    fr: "Les commandes console sont désactivées dans la configuration de l'intégration.",
    de: 'Konsolenbefehle sind in der Konfiguration der Integration deaktiviert.',
    es: 'Los comandos de consola están desactivados en la configuración de la integración.',
  },
  unknownAction: {
    en: 'Unknown button: refresh the dashboard.',
    fr: 'Bouton inconnu : rechargez le tableau de bord.',
    de: 'Unbekannte Taste: Lade das Dashboard neu.',
    es: 'Botón desconocido: recargue el panel de control.',
  },
  installing: {
    en: 'The server is installing: wait for the end of the installation.',
    fr: "Le serveur s'installe : attendez la fin de l'installation.",
    de: 'Der Server wird installiert: Warte das Ende der Installation ab.',
    es: 'El servidor se está instalando: espere al final de la instalación.',
  },
  emptyCommand: {
    en: 'The command is empty.',
    fr: 'La commande est vide.',
    de: 'Der Befehl ist leer.',
    es: 'El comando está vacío.',
  },
};

// Toasts of the widget buttons (≤ 200 characters).
export const DONE_TEXT = {
  start: {
    en: 'Start sent to {server}',
    fr: 'Démarrage envoyé à {server}',
    de: 'Start an {server} gesendet',
    es: 'Arranque enviado a {server}',
  },
  stop: {
    en: 'Stop sent to {server}',
    fr: 'Arrêt envoyé à {server}',
    de: 'Stopp an {server} gesendet',
    es: 'Detención enviada a {server}',
  },
  restart: {
    en: 'Restart sent to {server}',
    fr: 'Redémarrage envoyé à {server}',
    de: 'Neustart an {server} gesendet',
    es: 'Reinicio enviado a {server}',
  },
  kill: {
    en: 'Kill sent to {server}',
    fr: 'Arrêt forcé envoyé à {server}',
    de: 'Erzwungener Stopp an {server} gesendet',
    es: 'Detención forzada enviada a {server}',
  },
};

// The "Test the connection" report.
export const REPORT_TEXT = {
  en: {
    servers: (count) => `${count} server(s)`,
    cpu: (value) => `CPU ${value} %`,
    memory: (value) => `memory ${value}`,
    players: (online, max) => `${online}/${max} players`,
    crashDetection: 'console readable: crashes told apart from stops',
    noConsole: 'console not readable: a crash counts when Gladys did not order the stop',
  },
  fr: {
    servers: (count) => `${count} serveur(s)`,
    cpu: (value) => `CPU ${value} %`,
    memory: (value) => `mémoire ${value}`,
    players: (online, max) => `${online}/${max} joueurs`,
    crashDetection: 'console lisible : plantages distingués des arrêts',
    noConsole: "console illisible : un plantage compte quand Gladys n'a pas ordonné l'arrêt",
  },
  de: {
    servers: (count) => `${count} Server`,
    cpu: (value) => `CPU ${value} %`,
    memory: (value) => `Speicher ${value}`,
    players: (online, max) => `${online}/${max} Spieler`,
    crashDetection: 'Konsole lesbar: Abstürze von Stopps unterschieden',
    noConsole: 'Konsole nicht lesbar: Ein Absturz zählt, wenn Gladys den Stopp nicht befohlen hat',
  },
  es: {
    servers: (count) => `${count} servidor(es)`,
    cpu: (value) => `CPU ${value} %`,
    memory: (value) => `memoria ${value}`,
    players: (online, max) => `${online}/${max} jugadores`,
    crashDetection: 'consola legible: fallos distinguidos de las paradas',
    noConsole: 'consola ilegible: un fallo cuenta cuando Gladys no ordenó la parada',
  },
};

export const LANGUAGE_FALLBACK = 'en';

/** "Name: text", with the space French puts before a colon. */
export const labelled = (name, text, language) =>
  `${name}${language === 'fr' ? ' : ' : ': '}${text}`;
export const pick = (text, language) => text?.[language] ?? text?.[LANGUAGE_FALLBACK];
export const fill = (text, values) =>
  text.replace(/\{(\w+)\}/g, (match, key) => (key in values ? String(values[key]) : match));

/** The text of a state key, the key itself when the panel sends a new one. */
export const stateText = (state, language) =>
  STATE_TEXT[state] ? pick(STATE_TEXT[state], language) : String(state);

/** Bytes as "512 MB" or "1.5 GB", the decimal separator of the language. */
export function formatBytes(bytes, language) {
  const mb = bytes / (1024 * 1024);
  const text = mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`;
  return language === 'en' ? text : text.replace('.', ',');
}
