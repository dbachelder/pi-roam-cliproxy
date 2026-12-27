# CLIProxy

A [Pi Roam](https://pi.dev/roam) plugin that shows how every subscription behind a
[CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI) is doing, says which ones need you to sign in again, and sets
the proxy up as this Pi's model provider.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/dbachelder/pi-roam-cliproxy/main/screenshots/board-light.png">
  <img alt="The CLIProxy page: two subscriptions that need a sign-in, and the limits of every other one" src="https://raw.githubusercontent.com/dbachelder/pi-roam-cliproxy/main/screenshots/board-dark.png" width="860">
</picture>

## Install

```sh
pi-roam plugin install npm:@dbachelder/pi-roam-cliproxy
```

Or from git: `pi-roam plugin install git:github.com/dbachelder/pi-roam-cliproxy`.

Built against Pi Roam 1.12.0; it needs that or a newer 1.x. Then open **CLIProxy** from Home and connect your proxy in its
Settings, or let Pi make one.

## What it shows

The page **CLIProxy** (Home has a tile for it, which counts the subscriptions that need you):

- **Needs you**: subscriptions only a person can bring back, with the reason given and a button to sign in again.
  - *Sign in again*: the sign-in was refused, or the proxy stopped renewing it.
  - *On hold*: the proxy turned it off. Check the account with the provider first.
  - *Subscription ended*: the provider says it isn't active. Check its billing.
- **Every subscription**: its limits (session, week, single models) with when they reset, plan, extra usage, when it
  renews or ends, requests done and failed, and when its sign-in was last renewed.
- **All of a provider's together**: how many are usable now, and the average used over all in use.

**Below a session's composer**, where the session's model goes through the proxy, the limits take the cost's place:
how much of the session and the week is used over all of that provider's subscriptions together. A press lists every
subscription of every provider with its limits and resets. The average counts each subscription the same, whatever its
plan. One at a limit counts as a full session; ones that need you or are turned off aren't counted. The model's name
goes without its provider there. Sessions on other models, and people who aren't Admins, keep the cost.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/dbachelder/pi-roam-cliproxy/main/screenshots/composer-light.png">
  <img alt="The limits below a session's composer, open on every subscription" src="https://raw.githubusercontent.com/dbachelder/pi-roam-cliproxy/main/screenshots/composer-dark.png" width="640">
</picture>

A subscription turned off by hand is shown as turned off, and doesn't ask for you.

While someone has the page, Home or a session on one of the proxy's models open, the proxy is asked every minute and
the providers every 10 minutes. The refresh button asks everything at once. With none of them open, nothing is asked,
so nothing alerts you either.

## Setting it up

Everything is in the thing's Settings. Only Admins of this Pi see it.

**A proxy that runs already**: enter its address and management key. The key is the one you typed under
`remote-management.secret-key` in its `config.yaml`; the file itself holds only a hash after the first start. The key is
kept in Pi's vault, goes only to that address, and is never shown again. An address on another device needs `https://`.

**A new one on this device** (owners only, needs Docker with Compose): name a new folder. Pi writes `compose.yaml` and
`config.yaml` there, starts CLIProxyAPI v8.1.34 on `127.0.0.1` and connects to it. The key is in `management-key.txt`.
Requests go to the subscription with the highest priority until it is used up, then to the next, and a conversation
stays where it started. The folder is yours from then on: Pi doesn't change it again.

Then add subscriptions on the page. The provider's sign-in ends at an address on `localhost` that may not load: copy it
from the address bar into Pi. Signing in anywhere else (Claude Code, Codex) doesn't reach the proxy.

**Models** (owners only): choose which of the proxy's models this Pi offers. They go into Pi's `models.json` as the
providers `cliproxy-claude` and `cliproxy-gpt`, with a context of at most 272,000 tokens. Everything else in the file
stays as it is, but a file with comments isn't rewritten.

**From your other devices**: the proxy itself listens on this device only. To reach it over Tailscale:

```sh
tailscale serve --bg --https=8317 http://127.0.0.1:8317
```

Leave the port in `compose.yaml` on `127.0.0.1`: bound to the Tailscale address, the proxy fails to start whenever
Tailscale comes up after it.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm run test:page` runs the whole app in a real browser: it needs Chrome or Chromium (`CHROMIUM_BIN` names one it
doesn't find by itself). To photograph every screen into `/tmp/cliproxy-shots`:

```sh
node --import @earendil-works/pi-roam/v1/testing/register --test test/look.e2e.ts
```
