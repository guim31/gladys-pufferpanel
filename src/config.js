// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
// -----------------------------------------------------------------------------

import { normalizePanelUrl } from './panel.js';

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Reading intervals, in seconds.
export const POLL_INTERVALS = ['30', '60', '120', '300'];

export const DEFAULT_CONFIG = {
  panel_url: '',
  client_id: '',
  client_secret: '',
  allow_self_signed: false,
  poll_interval: '30',
  allow_kill: false,
  allow_console: false,
  language: 'fr',
};

const bool = (value) => value === true || value === 'true';
const text = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const typedUrl = text(source.panel_url);
  const url = normalizePanelUrl(typedUrl);
  const interval = POLL_INTERVALS.includes(String(source.poll_interval))
    ? String(source.poll_interval)
    : DEFAULT_CONFIG.poll_interval;
  return {
    url,
    /** Something typed that is not an address. */
    invalidUrl: typedUrl !== '' && url === null,
    // Kept as typed, without the spaces of a copy and paste.
    clientId: text(source.client_id),
    clientSecret: text(source.client_secret),
    allowSelfSigned: bool(source.allow_self_signed),
    pollIntervalMs: Number(interval) * 1000,
    allowKill: bool(source.allow_kill),
    allowConsole: bool(source.allow_console),
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}
