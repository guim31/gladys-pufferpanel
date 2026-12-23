# PufferPanel

Your game servers of a [PufferPanel](https://www.pufferpanel.com/) in Gladys: their state, CPU,
memory and players, a switch to start and stop them, scene events when a server starts or stops
unexpectedly, scene actions and a dashboard widget. At home or on a rented server: the API is the
same.

Tested against a real PufferPanel 3.0.9 (start, stop, restart, kill, console, a real crash, the
players of a Minecraft server simulated by a fake game, not a real one). Feedback welcome on
[GitHub](https://github.com/guim31/gladys-pufferpanel/issues).

## Requirements

- Gladys Assistant 5.1 or later.
- **PufferPanel 3** that Gladys can reach (PufferPanel 2 uses other routes and is not supported).
- An **OAuth2 client** of your account: in the panel, **Account → OAuth2 clients → Create**. Note
  the **client ID** and the **secret**: the secret is shown only once. The client acts as your
  account: it sees your servers and the ones shared with you, with your permissions on each (view,
  status, stats, start, stop, kill, console).

## Configuration

### Panel and client

- **Panel address**: the address you open in your browser, port included, e.g.
  `http://192.168.1.20:8080` or `https://panel.example.com`.
- **Client ID** and **Client secret**: the OAuth2 client created above.
- **Accept a self-signed certificate**: only for a panel in HTTPS without a public certificate.

Save: each server of your account appears in the **Discovery** tab, ready to be added. Use **Test
the connection** to list your servers and their state.

### Control

Start, stop and restart are always allowed, as on the panel. Two risky orders are off by default:

- **Allow killing a server**: kills the process at once, the game loses what it did not save.
- **Allow console commands**: a scene can then type any command in the console of a server, as an
  admin would.

### Readings

- **Reading interval**: 30 seconds by default. Each reading asks the panel the list of servers and,
  for each server, its state; for a running server also its CPU and memory, the new lines of its
  console and its players. PufferPanel sets no request limit; the token of the client is renewed
  every hour.
- **Language of the names**: of the device features and of the texts the integration writes.

## Devices

One device per server, with:

- **Power**: a switch. On while the server runs or starts; turning it on starts the server,
  turning it off stops it cleanly (the stop command of its template, never a kill). After an
  order, the switch and the state show it at once, until the panel confirms it.
- **State**: Running, Starting, Stopping, Stopped, Installing, Unreachable (the panel or the node of
  the server does not answer).
- **CPU**: as the panel counts it, 100 % being one core, shown up to 400 %.
- **Memory**: the memory of the server process, in megabytes.
- **Players**: only for a server whose players the panel can query (a Minecraft server with its
  address and port); 0 when it is stopped.

CPU and memory are sent to Gladys at most once a minute, and at once on a start or a stop. The id
of the server, its node and its template are in the parameters of the device. The badge of the
device tells a panel at home from a panel on the Internet, and shows a red dot when the panel or the
node does not answer.

## Dashboard widget

**Game servers**: without a server chosen, a tile with the servers running and a list of your
servers with their state, CPU, memory and players (nine of them, then a count). With one server
chosen in the widget settings: its state, CPU, memory and players, the names of the players, and the
buttons that fit its state: **Start**, or **Restart** and **Stop** (confirmed). **Kill** appears
when allowed in the configuration and a stop is slow to end. Two settings hide the buttons (a
display-only tablet) and the names of the players.

## Scene triggers

Each one can be limited to one server, and gives the name of the server, its node and its device.

- **A game server started**: it runs, after a start, a restart or a crash.
- **A game server stopped unexpectedly**: its process ended without any stop order (a crash), even
  if the panel restarted it at once (automatic restart after a crash). The panel's restart then
  fires **A game server started** too.

How it is recognized: the panel writes in the console of the server every start, every end and
every order (stop, kill, restart), whoever sent it: Gladys, the panel, a schedule. A run that ends
with no order since its start is unexpected. A stop command typed in the console (`stop`, `quit`,
`exit`...) counts as an order; a game shut down from inside (an admin in the game, a plugin) counts
as unexpected. Without the console permission, a stop counts as unexpected unless Gladys ordered
it: **Test the connection** says which case you are in.

## Scene actions

- **Start a game server**, **Stop a game server** (clean stop), **Restart a game server**.
- **Kill a game server**: only if allowed in the configuration.
- **Send a console command**: only if allowed in the configuration, to a running server, e.g.
  `say Dinner is ready!`.
- **Read a game server**: reads it now and gives the next steps whether it runs, its state, CPU,
  memory and players, e.g. for a message or a "Continue only if" on running.

A refused order (server unknown, not running, option off, panel unreachable) shows its reason in
red.

## Scene examples

- **The kids' server at bedtime**: at 9 pm on school days, **Send a console command**
  `say The server stops in 5 minutes!`, wait 5 minutes, **Stop a game server**.
- **Crash alert**: trigger **A game server stopped unexpectedly** → send me a message with the name
  of the server.
- **Ready to play**: a button on the dashboard starts the server; trigger **A game server
  started** → turn the desk lights green and send a message with the name of the server.

## Troubleshooting

- **"client ID or secret refused"**: the client was deleted, or the secret was mistyped: create a
  new client in **Account → OAuth2 clients**.
- **"panel unreachable"**: check the address and the port (8080 by default) from the Gladys
  machine; a panel behind a login page cannot be read.
- **"HTTPS failed"**: a panel in plain HTTP (the default) needs an address in `http://`; a panel
  in HTTPS without a public certificate needs **Accept a self-signed certificate**.
- **"not found on the panel (PufferPanel 3 needed)"**: a PufferPanel 2, or a server deleted.
- **State "Unreachable"**: the panel answers but cannot reach the node of the server.
- **No server in the Discovery tab**: your account sees no server.
- PufferPanel sometimes ignores a start, or the start of a restart, sent while it is still ending
  the previous run: the integration sends it again once, a few seconds later. If the server still
  does not start, the state goes back to **Stopped** after 90 seconds.
- The logs of the integration (Integrations → PufferPanel → Logs) say what failed;
  `LOG_LEVEL=debug` shows every reading.

## Limits

- Readings every 30 seconds at best: the events come at the next reading.
- Players only where the panel can query them (Minecraft); the names are the sample the game gives
  (up to 12).
- Up to 500 servers per client.
- No files, backups, schedules or users: the panel does that.
- Not affiliated with PufferPanel.

## Credits

PufferPanel is the work of the PufferPanel team (Apache 2.0). The API was read from its source and
checked against a real panel. Code under the Apache 2.0 license, in the
[repository of the integration](https://github.com/guim31/gladys-pufferpanel).
