# PufferPanel for Gladys Assistant

An external integration for [Gladys Assistant](https://gladysassistant.com) that brings the game
servers of a [PufferPanel](https://www.pufferpanel.com/) into Gladys, at home or on a rented
server.

Not affiliated with PufferPanel.

## Features

- **One device per server** of your account: a **Power** switch (on starts the server, off stops
  it cleanly), its **State** (running, starting, stopping, stopped, installing, unreachable),
  **CPU** (as the panel counts it, 100 % per core), **Memory**, and its **Players** when the panel
  can query them (Minecraft). Its id, node and template are in the device parameters.
- **Scene triggers**: a game server **started**, a game server **stopped unexpectedly** (a crash,
  even when the panel restarted it at once).
- **Scene actions**: start, stop, restart, read a server; kill it and send a console command only
  when allowed in the configuration (both off by default).
- **Dashboard widget**: every server with its state, or one server with its figures, its players
  and the Start / Restart / Stop buttons that fit its state.
- Four languages: English, French, German, Spanish.

## Requirements

- Gladys Assistant 5.1 or later.
- **PufferPanel 3** that Gladys can reach (PufferPanel 2 is not supported).
- An **OAuth2 client** of your account (Account → OAuth2 clients on the panel): its client ID and
  secret.

## Installation

1. In Gladys, open **Integrations** → **Install from GitHub** and enter the address of this
   repository: `https://github.com/guim31/gladys-pufferpanel` (or install **PufferPanel** from the
   catalog once it is listed).
2. In **Configuration**, enter the address of your panel (port included, `8080` by default), the
   client ID and its secret. Save, then click **Test the connection**.
3. Open the **Discover** tab and add the servers.

The user guide is in [`docs/en.md`](docs/en.md) (also in [French](docs/fr.md),
[German](docs/de.md) and [Spanish](docs/es.md)); Gladys links it from the Configuration screen.

## How it works

The container asks the panel a token (`POST /oauth2/token`, OAuth2 client credentials, valid one
hour) and reads it on its own timer (30 s by default): the list of the servers
(`GET /api/servers`), then for each one its state (`…/status`), and for a running one its CPU and
memory (`…/stats`), its players (`…/query`, only where `HEAD …/query` answers 202) and the new
lines of its console (`…/console?time=`). The devices are published with `should_poll: false`.
Orders go through `POST …/start`, `…/stop`, `…/restart`, `…/kill` and `…/console`.

An unexpected stop is recognized in the console: the daemon of PufferPanel writes there every
start, every end of the process and every order ("Server was told to stop", "Server killed"),
whoever sent it. A run that ends without an order since its start is a crash, even when the panel
restarted it at once. Without the console permission, only the orders of Gladys are known.

## Checked on a real panel, and what was not

Checked on a real **PufferPanel 3.0.9** (the official Docker image, on a test machine), with two
tiny test "games" (a console loop that answers `stop` and `crash`) and a "Minecraft" server whose
players come from a fake Server List Ping: the OAuth2 token and a wrong secret, the list, status,
stats and players, the switch, every scene action, a console command (and to a stopped server), a
stop typed in the console, a restart, a kill, and a **real crash** (the process exiting with an
error code), told apart from all of these. The answers are kept, anonymized, in
[`test/fixtures/real`](test/fixtures/real). [`tools/setup-real-panel.sh`](tools/setup-real-panel.sh)
builds the same panel in Docker, and `npm run test:real` replays the whole scenario against it
(see [`test/real/real-panel.test.js`](test/real/real-panel.test.js)).

Not checked: a real game server (Minecraft and its players for real), a remote node, an account
with restricted permissions on a server, PufferPanel behind a reverse proxy in HTTPS, and a real
Gladys instance (the tests use the fake Gladys of the SDK). Feedback welcome in the
[issues](https://github.com/guim31/gladys-pufferpanel/issues).

## Limitations

- PufferPanel 3 only.
- Players only for the servers the panel can query (Minecraft).
- A game shut down from inside (an admin in the game, a plugin) counts as an unexpected stop;
  without the console permission, a stop from the panel too.
- PufferPanel 3.0.9 sometimes ignores a start (or the start of a restart) sent while it ends the
  previous run, answering 202 all the same: the integration sends it again once, 4 s later.
- Up to 500 servers per client. No files, backups, schedules or users.

## Development

```bash
npm install
npm test                 # node --test, against the SDK's fake Gladys and a fake panel
npm run lint
npm run format:check
sh tools/setup-real-panel.sh > real.env   # a throwaway PufferPanel in Docker
set -a; . ./real.env; set +a
npm run test:real        # starts, stops, restarts, kills and crashes its test server
```

## Credits

- [PufferPanel](https://github.com/pufferpanel/pufferpanel) (Apache 2.0), whose API this
  integration uses (no code of theirs is included).
- Cover: the PufferPanel logo, from the
  [official repository](https://github.com/pufferpanel/pufferpanel).
- The structure, tests and widget follow the other integrations of guim31, starting with
  [gladys-pterodactyl](https://github.com/guim31/gladys-pterodactyl).

## License

[Apache 2.0](LICENSE).
