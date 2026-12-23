# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes.

What the integration holds and where:

- **Secrets**: the client ID and secret of a PufferPanel OAuth2 client, kept
  by Gladys in the configuration of the integration; the bearer token the
  panel gives in exchange (one hour), in memory only. Neither is written to
  `/data` nor to the logs, nor are the console commands sent from scenes
  (they may hold a password).
- **`/data`**: nothing.
- **Network**: only the panel address entered in the configuration
  (`/oauth2/token` and `/api/servers/…`), in HTTP or HTTPS; a self-signed
  certificate is accepted only when the option is on. The client acts with
  the permissions of its account: it can start, stop and restart its
  servers, and kill them or type console commands only when the
  configuration allows it.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)),
and the third-party services and devices the integration talks to.
