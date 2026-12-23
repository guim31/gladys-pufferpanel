# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

### Added

- One device per game server of a PufferPanel 3: a **Power** switch (on
  starts the server, off stops it cleanly), its **State**, **CPU**,
  **Memory**, and its **Players** for a server whose players the panel can
  query (Minecraft).
- Scene triggers: a game server **started**, a game server **stopped
  unexpectedly** (a crash, even when the panel restarted it at once), told
  apart from the stops ordered from Gladys, the panel or the console.
- Scene actions: start, stop, restart and read a server; kill it and send a
  console command only when allowed in the configuration (both off by
  default).
- Dashboard widget: every server with its state, or one server with its
  figures, its players and the Start / Restart / Stop buttons, each block
  with a setting to hide it.
- "Test the connection", with the reason of a failure in red.
- English, French, German and Spanish.
