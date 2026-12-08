# Spicy Lyrics — Standalone Web

A self-hostable web version of the Spicy Lyrics **fullscreen lyrics page**, built
to run anywhere a browser does (desktop, iPad, …) instead of inside the Spotify
desktop client.

It **reuses the real rendering engine** from the extension — the exact same
syllable animator, springs/splines, virtualizer and CSS — and only swaps the
`window.Spicetify` runtime for a browser-friendly Spotify adapter. So the lyrics
look and animate identically to the extension.

|                | Source |
|----------------|--------|
| Lyrics         | the official Spicy Lyrics API (`GET /v1/lyrics/{trackId}`), through the bundled proxy |
| Auth           | Spotify OAuth 2.0 **PKCE** (no secret — safe for a static site) |
| Playback/sync  | **Web Playback SDK** on desktop · **Spotify Connect mirror** on iPad |

## 1. Create a Spotify app

1. Go to the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard)
   and **Create app**.
2. Copy the **Client ID**.
3. In the app settings, add your site URL as a **Redirect URI** — exactly, with
   no trailing slash, e.g.
   - `http://127.0.0.1:5173` for local dev, and/or
   - `https://yourname.github.io/spicy-lyrics/` for your hosted copy.

> The Web Playback SDK (in-tab audio) requires **Spotify Premium**. Free accounts
> can still use the **Connect mirror** mode (see below).

## 2. Configure

Either edit `web/src/config.ts` (set `CLIENT_ID`), or provide build-time env vars:

```bash
VITE_SPOTIFY_CLIENT_ID=xxxxxxxx
VITE_SPOTIFY_REDIRECT_URI=https://yourname.github.io/spicy-lyrics/   # optional, defaults to the page's own URL
VITE_LYRICS_API=https://lyrics.example.com                           # your proxy, see below
```

## 3. Run / build

From the repo root:

```bash
bun install
bun run web:dev        # local dev server (http://127.0.0.1:5173)
bun run web:build      # static production build -> web/dist/
bun run web:preview    # preview the production build
```

Deploy the contents of `web/dist/` to any static host (GitHub Pages, Netlify,
Cloudflare Pages, an S3 bucket, your own server…). The build uses relative asset
paths, so it works from a sub-path too.

## Playback modes

- **Spotify Connect mirror** (the default): the page *mirrors* whatever is
  playing on another device (your phone, desktop app, …) by polling
  `/me/player`. Start playback there and the lyrics follow in real time. The
  chip under the cover's controls says which device it is.
- **Web Playback SDK** (desktop, Premium): the page becomes its own Spotify
  device and plays audio in the tab. Choose *Ce navigateur* in the **devices
  panel** (speaker icon on the cover), which also moves playback between
  devices and sets the volume.

## Auto-deploy (GitHub Pages)

`.github/workflows/deploy-web.yml` builds `web/` and publishes `web/dist/` to
GitHub Pages on every push to `main`. One-time setup:

1. **Settings → Pages → Source: GitHub Actions.**
2. **Settings → Secrets and variables → Actions → Variables**, add:
   - `VITE_SPOTIFY_CLIENT_ID` — your Spotify Client ID
   - `VITE_SPOTIFY_REDIRECT_URI` — your Pages URL, e.g.
     `https://<user>.github.io/<repo>/` (**with** the trailing slash)
   - `VITE_LYRICS_API` — (optional) your proxy URL, see below
3. Add that same redirect URI in your Spotify app settings.

Then push to `main` (or run the workflow manually) and it deploys itself.

## Demo mode

Append `?demo` to the URL to preview the animated lyrics with a built-in sample —
no Spotify login required. Handy for checking your deployment.

## Queue and search

The cover's controls have a **music panel** (`web/src/music.ts`): what plays
next (and from which album or playlist), the recently played and Liked Songs,
and a search over tracks, artists, albums and playlists — tap a result to play
it, **+** to queue a track — so choosing music no longer means leaving for
Spotify. The queue is read-only: the Web API can neither reorder it nor jump to
an entry. The recently played and Liked Songs need two permissions added in
this version: a session from before asks to log in again once.

## Keyboard shortcuts

Space play/pause · ←/→ ±5 s · Shift+←/→ previous/next · F full screen ·
C compact/wide · R romanization · T translations · / search · ? the list ·
Esc closes the open panel (`web/src/shortcuts.ts`).

## Apple Music view

Settings → **Affichage Apple Music** swaps the Spicy Lyrics look for Apple
Music's. It is off by default, and switching is live.

- **Lyrics**: lines blurred by their distance from the active one, spring-driven
  scrolling, a word-by-word wipe, background vocals, duet lines, interlude dots.
  The active line sits level with the centre of the cover.
- **Background**: the animated mesh gradient of the cover, in place of the Spicy
  background (which is stopped meanwhile, not left rendering underneath).
  Settings → **Fond Apple Music** turns just this off, for Apple Music's lyrics
  over the Spicy background.
- **Cover and titles**: the cover takes Apple Music's size and shadow and steps
  back when playback pauses; title and artist are set left under it.
- **Phone layout**: a small cover with title and artist beside it, the lyrics
  across the full width, and Apple Music's transport underneath — scrubber,
  elapsed and remaining time, previous / play / next. A tap on the cover or the
  title still opens the card with every other control.

The rendering is [AMLL](https://github.com/amll-dev/applemusic-like-lyrics)'s
`@applemusic-like-lyrics/core` (AGPL-3.0, like this project), loaded on demand so
the default view doesn't pay for it. Sizes, weights, fades and the 45/55 split
are those of AMLL's own Apple Music player (`packages/react-full`), kept in
`web/src/styles.css`; `web/src/lyrics/apple.ts` converts the API payload to
AMLL's line model and drives it from the same playback clock.

- The typeface is San Francisco where the system has it (iOS, iPadOS, macOS).
  Apple doesn't license it for the web, so elsewhere it is Inter, bundled and
  only downloaded when needed.
- In the side-by-side layout the playback controls stay the extension's, on
  the cover; Apple Music's transport is only reproduced in the phone layout.
- AMLL's mesh folds over itself as it flows, which now and then shows as a hard
  curved edge sweeping across the screen. Apple Music's background has none, so
  the canvas is rendered small, blurred and scaled up (`.sl-amll-bg`).
- Unsynced lyrics have no timings to animate and stay on the Spicy renderer.
- Romanization is shown under each word or line instead of replacing it.

### Lines that ignore the pointer

Settings → **Lignes interactives** (on by default). Turned off, lyric lines stop
reacting to the pointer in both views: no hover highlight, no un-blur on hover,
and a tap no longer seeks. Scrolling through the lyrics still works.

AMLL un-blurs its lines on hover with an `!important` rule that no stylesheet
can override, so `vite.config.ts` rewrites that one selector at build time
(`amllHoverOptOut`) and fails the build if an AMLL upgrade moves it.

## Installing on iPad / iPhone (PWA)

Safari → Share → **Add to Home Screen**. The installed app runs edge-to-edge:
`apple-mobile-web-app-status-bar-style: black-translucent` plus
`viewport-fit=cover` put the lyrics under the status bar instead of below it.

That combination has a well-known iOS side effect: the web view is drawn from the
physical top of the screen, but the *layout viewport* keeps the height it would
have had underneath the status bar. The document ends up shifted up, and the
strip it no longer covers at the bottom shows the manifest `background_color` —
the black bar. `styles.css` grows the fixed page host by that inset, so the page
reaches the real bottom edge again. A window that is not the whole screen (Split
View, Slide Over, Stage Manager) has nothing missing, so `web/src/viewport.ts`
turns the correction off there. Scoped to installed iOS/iPadOS apps; nothing
changes in a Safari tab or on any other platform.

### Android: the system bars

An installed app on Android is not drawn under the status bar or the gesture
bar; Chrome paints both in a flat colour taken from the page. `web/src/systembars.ts`
makes that colour follow the background — its top edge for the status bar
(`theme-color`), its bottom edge for the page background — re-read every second
as the background flows, so the bars blend into the page instead of framing it
in black. The page still stops at the bars: only Chrome can draw under them.

That is what a browser tab gets. Installed, the manifest's `"display":
"fullscreen"` hides both bars instead (iOS has no such mode and stays
standalone); set it back to `"standalone"` to keep the clock and battery in
sight. To have the bars *and* the background under them, use the Android app.

## Android app

`android/` is a small native shell: the hosted page in a WebView drawn edge to
edge, under transparent system bars and into the camera cutout. It loads the
page from your web deploy, so the lyrics side updates with every deploy and
needs no new APK. Around the page, the shell (`MainActivity.java`, reached from
the page as `window.SpicyNative`, see `web/src/native.ts`) adds what a page
cannot do:

- **Floating lyrics.** Leave the app while a song plays and it shrinks to a
  picture-in-picture window that stays on top — over Spotify, for instance —
  showing only the lyrics, with previous / play-pause / next buttons. Paused,
  the app just leaves. Settings → *Fenêtre flottante* turns it off.
- **Direct link with Spotify** (Settings → *Lien direct avec Spotify*). The app
  reads Spotify's media session on the phone: play state and position arrive
  the moment they change instead of once a second from Spotify's servers, and
  play / pause / skip / seek act on the session directly. The Web API is still
  what says *which* track is playing. Android grants this through "notification
  access"; the app's listener (`MediaLink.java`) is empty and reads none. On
  Android 13+, an app installed from a downloaded APK has that switch greyed
  out until you open the app's info page → ⋮ → *Allow restricted settings*.
- The screen stays on while something plays (a WebView has no Wake Lock API),
  and the lyrics stay up over the lock screen while a song plays (Settings →
  *Sur l'écran verrouillé*).
- Android's back button closes the open panel first. Sharing a Spotify track
  link to the app plays it; a long press on the icon offers *Rechercher* and
  *Synchro*. Offline at launch, it shows a page with a retry button.
- Haptic feedback on the controls; outside links open in the browser.

`.github/workflows/android.yml` builds it on every push to `main` that touches
`android/`, and publishes the APK as the release `android-v<run number>`.
Install the first one by hand from the repo's Releases page; from then on the
app updates itself: at launch it looks for a newer `android-v…` release, offers
it, downloads it and hands it to Android's installer. Android asks for
confirmation the first time (and to allow the app to install updates); on
Android 12+ later updates go through without a prompt.

One-time setup — the signing key. Android only installs an update signed with
the same key as the app it replaces, so the key lives in two repository
secrets and must never change:

```bash
openssl req -x509 -newkey rsa:2048 -nodes -days 10000 -subj "/CN=Spicy Lyrics" \
  -keyout key.pem -out cert.pem
openssl pkcs12 -export -inkey key.pem -in cert.pem -name spicy \
  -out release.p12 -passout pass:YOUR_PASSWORD
gh secret set ANDROID_KEYSTORE_B64 < <(base64 -w0 release.p12)
gh secret set ANDROID_KEYSTORE_PASSWORD --body YOUR_PASSWORD
```

Keep `release.p12` and its password somewhere safe: lose them and the installed
app can no longer be updated, only uninstalled and reinstalled.

The page it opens is the `VITE_SPOTIFY_REDIRECT_URI` Actions variable, already
set for the web deploy. Requires Android 11+.

- Signing in to Spotify opens in the browser (a Custom Tab), since Google and
  Apple refuse to sign in inside a WebView. Spotify sends the browser back to
  the page with `state=app`, which hands the code to the app through
  `spicylyrics://auth?…` (`returnToApp` in `web/src/spotify/auth.ts`); the app
  loads it in its WebView, which holds the PKCE verifier and finishes the login.

### Keeping the screen on

The page holds a **Screen Wake Lock** while something is playing, so the iPad
doesn't dim and lock mid-song — it has no `<video>` of its own, and in Connect
mirror mode the audio is coming out of a different device entirely, so iOS would
otherwise treat it as an idle tab.

The lock is re-acquired on `visibilitychange` (the system drops it whenever the
document is hidden and never restores it), and released as soon as playback
pauses. Settings → **Garder l'écran allumé** turns it off; the row only appears
where the API exists (Safari 16.4+ / iOS 16.4+, current Chromium).

## Lyrics API access — the key and the proxy

Lyrics come from the official Spicy Lyrics developer API:

```http
GET https://api.spicylyrics.org/v1/lyrics/{trackId}
Authorization: Bearer sl_sk_…
```

It answers `{ "Body": <lyrics>, "Status": 200, "Type": "object" }`, where the
body is the single best sync for the track (`Type` is `Syllable`, `Line` or
`Static`) in the same shape the extension's engine already renders. Errors use
the same envelope with `Body.error` (`lyrics_not_found`, `rate_limited`, …).

The API needs a key, and a **secret key (`sl_sk_…`) must never reach a
browser** — anything in the page's bundle is public. The API also sends no CORS
headers for a secret key, so the page could not use one anyway. So the page
talks to the included **proxy** (`web/server/`), which holds the key
server-side:

```bash
cd web/server
cp .env.example .env     # put SPICY_API_KEY=sl_sk_… in it
docker compose up -d     # see "Running the proxy" below
```

Then set `VITE_LYRICS_API` to the proxy's public URL (as a GitHub Actions
Variable, or in your local build env) and rebuild. The page asks
`GET {VITE_LYRICS_API}/v1/lyrics/{trackId}` — the API's own path — and the proxy
forwards it with the key and adds CORS. The key is never logged or returned.

> The build **refuses** to run if any `VITE_*` variable holds an `sl_sk_` key,
> since it would be published in the bundle.

> **Without a proxy:** create a *publishable* key (`sl_pk_…`) with your site's
> origin on its allowlist, set it as `VITE_SPICY_PUBLISHABLE_KEY`, and leave
> `VITE_LYRICS_API` unset (it defaults to `https://api.spicylyrics.org`). The
> page then sends that key itself. You lose the shared cache below, and a
> publishable key also has a per-viewer IP limit.

### One request per song, however many devices

The key has a request window per application (the `RateLimit-*` headers — 60
per window at the time of writing), shared by every device using the proxy. The
proxy keeps traffic well under it:

| From the browsers | Reaches `api.spicylyrics.org` |
|---|---|
| 4 devices starting the same song at once | **1** request (in-flight coalescing) |
| that song, ever again | **0** — served from the proxy's cache for 7 days |
| a song with no lyrics (`404`) | **1**, then **0** for an hour |
| anything, once the window is exhausted (`429 rate_limited`) | **0** until it resets — the proxy answers `429` itself, cache hits keep working |

The page adds its own layer on top: every sync it has loaded is kept in
`localStorage`, so a song you have already seen on a device never leaves it.

Check what is actually going out (the key is never shown):

```
GET http://<your-proxy>/__spicy/stats
{
  "keyConfigured": true,
  "keyKind": "secret",
  "rateLimit": { "limit": 60, "remaining": 57, "resetsInSeconds": 21, "coolingDownForSeconds": 0 },
  "upstreamBlocked": null,
  "stats": { "requests": 47, "cacheHits": 38, "coalesced": 3, "upstream": 6, ... }
}
```

`requests` is what the devices asked for; `upstream` is what was forwarded. The
gap is the point.

Logs are one JSON object per line on stdout (`docker compose logs -f`). Filter on
`evt`: `upstream` (a call that really left, with the remaining window), `cache`
(`hit` / `coalesced` / `miss` / `cooldown`), `rate_limited`, `upstream_failed`.
Set `LOG_LEVEL=debug` in `.env` to also see cache hits.

`npm test` inside `web/server/` runs offline tests for all of this, end to end
and across a restart.

### Credits for community syncs

When a sync comes from the community (`source: "spicy_lyrics"`), the API includes
`UploadAttribution` and asks clients to credit the uploader (and the maker, when
there is one). The page shows it under the lyrics — "Made by @…", linking to the
contributor's profile — alongside "Provided by: …" for every source.

### If the API blocks the proxy

`api.spicylyrics.org` sits behind Cloudflare. If its WAF refuses the proxy's
network path, the answer is an HTML page instead of JSON. The proxy detects that
on the content type, never caches it, answers `502` with
`X-Spicy-Upstream: blocked`, logs `evt="upstream_blocked"`, and the page says
"L'API Spicy Lyrics refuse les requêtes du proxy" instead of a generic failure.

`/__spicy/stats` → `upstreamBlocked` says which wall it was:

| `kind` | Page | What it means |
|---|---|---|
| `cloudflare-challenge` | "Just a moment…" | the machine's address is being challenged — typical of a datacenter/VPS IP; a server cannot solve it |
| `cloudflare-block` | "Sorry, you have been blocked" | a deny rule matches the address |

It also carries the page `title`, the `http` status and the `cfRay` id (quote
that one if you ask the Spicy Lyrics maintainers about it).

The key is not the problem in either case: a bad key gets a JSON `401`/`403`.
To confirm it is the address, run the same request from another machine — a
`200` there while the proxy gets HTML settles it:

```bash
curl -s -o /dev/null -w '%{http_code} %{content_type}\n' \
  -H "Authorization: Bearer $SPICY_API_KEY" \
  https://api.spicylyrics.org/v1/lyrics/4cOdK2wGLETKBW3PvgPWqT
```

The fix is to leave from somewhere else: `PROXY_URL` (below) routes the
proxy's outbound traffic through a SOCKS5/HTTP proxy on a different network
path — a home connection, for instance. Nothing else needs to change.

## Running the proxy (`web/server/`)

Two files: `proxy.mjs` is the logic (CORS, the API key, coalescing, the
rate-limit cooldown) and `server.mjs` is the HTTP server plus the disk behind
it — the lyric cache, memory in front of disk, so the 7-day cache survives a
restart. No dependencies at all: Node 20+ already provides `fetch` and
`Request`/`Response`.

### Docker Compose (recommended)

```bash
cd web/server
cp .env.example .env     # SPICY_API_KEY at minimum
docker compose up -d
docker compose logs -f   # one JSON line per event
```

The image is `node:22-alpine` plus three source files — nothing to install, so it
builds in seconds and idles around 60–80 MB. The compose service runs read-only
with all capabilities dropped, caps its own logs, and keeps the lyric cache in a
named volume so restarts and upgrades cost nothing upstream.

**No port is published on the host.** The proxy spends *your* API key's request
window, so it is not something to leave listening on a machine's interfaces. Instead the container joins the reverse proxy's own Docker network —
Nginx Proxy Manager's `npm_default` by default — and is reached there by
container name:

| Nginx Proxy Manager → Proxy Hosts → Add | |
|---|---|
| Domain Names | `lyrics.example.com` |
| Forward Hostname / IP | `spicy-lyrics-proxy` |
| Forward Port | `8787` (or your `PORT`) |
| SSL | request a certificate — the page needs HTTPS (see below) |

If your reverse proxy's network is named differently, set `PROXY_NETWORK` in
`.env`. Docker names it after the directory the reverse proxy's compose file
lives in (`npm/` → `npm_default`), so check with `docker network ls`. The network
must already exist — it belongs to the reverse proxy's stack, not to this one.

**Changing the port** (say 8787 already belongs to another container on that
network): put `PORT=8987` in `.env` and `docker compose up -d`. That is the whole
change — the server, the Docker healthcheck and compose's `expose` all read it —
then set the same number as NPM's Forward Port. Since nothing is published on the
host, the port can only clash with another container on the reverse proxy's
network, never with something on the machine itself.

Not running a reverse proxy in Docker? Uncomment the `ports:` block in
`compose.yaml` to publish it on `127.0.0.1` instead.

Updating: `git pull && docker compose up -d --build`.

### Without Docker

```bash
cd web/server
SPICY_API_KEY='sl_sk_…' node server.mjs      # listens on :8787
npm test                                      # offline end-to-end tests
```

`web/server/spicy-lyrics-proxy.service` is a hardened systemd unit for the same
thing; put `SPICY_API_KEY` in a `systemctl edit` drop-in rather than in the unit
itself.

### Configuration

All from the environment (and so from `.env` under compose): `SPICY_API_KEY`
(required), `PORT` (8787), `STATE_DIR` (`/state` in the container, `./.state`
otherwise), `LOG_LEVEL`, `LYRICS_CACHE_TTL` (604800 s), `LYRICS_MISS_CACHE_TTL`
(3600 s), and `API_ORIGIN` if you ever need to point it at a mirror.

### Sending the proxy's own traffic through another proxy

`PROXY_URL` routes everything this process sends to the lyrics API through a
SOCKS5 or HTTP CONNECT proxy:

```bash
PROXY_URL=socks5://127.0.0.1:1080 SPICY_API_KEY='sl_sk_…' node server.mjs
PROXY_URL=socks5://user:pass@127.0.0.1:1080 …     # with credentials
PROXY_URL=http://127.0.0.1:3128 …                 # an HTTP CONNECT proxy
PROXY_URL=127.0.0.1:1080 …                        # bare host:port means socks5
```

`socks5://` and `socks5h://` behave identically: the hostname is always resolved
*by the proxy*, never locally, which is the only sensible behaviour for a tunnel
meant to change your exit path. `ALL_PROXY` works too.

> `HTTPS_PROXY` / `HTTP_PROXY` are deliberately **not** picked up. They are
> commonly set on a machine for unrelated reasons, and inheriting them silently
> would reroute this process's traffic — API key included — somewhere you
> never chose. If that is what you want, say it: `PROXY_URL="$HTTPS_PROXY"`.

The startup log always states where outbound traffic goes, and a proxy that
cannot be reached fails the request rather than quietly falling back to a direct
connection.

### Reaching the tunnel from inside the container

`127.0.0.1` in `PROXY_URL` is the *container*, not your host — so a tunnel
running on the machine needs an address the container can actually route to.

**If the tunnel is itself a container**, this is easy and is the setup to prefer:
put it on the same network as the proxy and use its container name.

```bash
PROXY_URL=socks5://my-tunnel:1080
```

**If the tunnel runs on the host**, use the gateway address of *this container's*
network, and make sure the tunnel listens on it — one bound to `127.0.0.1` is
unreachable from every container, whatever address you point at it:

```bash
docker network inspect npm_default -f '{{range .IPAM.Config}}{{.Gateway}}{{end}}'
# -> 172.18.0.1
sudo ss -lntp | grep 1080     # must not be 127.0.0.1:1080 only
```

```bash
PROXY_URL=socks5://172.18.0.1:1080
```

With an SSH dynamic forward, that means giving `-D` an explicit bind address —
`ssh -D 1080` listens on `127.0.0.1` only:

```bash
ssh -D 172.18.0.1:1080 -N user@host      # not: ssh -D 1080
# if your client refuses the non-loopback bind: -o GatewayPorts=yes
```

Check it from inside the container before blaming the proxy — this separates
"cannot reach the tunnel" from "the tunnel refused the handshake":

```bash
docker exec spicy-lyrics-proxy node -e "const s=require('net').connect(1080,'172.18.0.1');s.setTimeout(3000,()=>{console.log('NOT reachable: timeout');process.exit(1)});s.on('connect',()=>{console.log('reachable');process.exit(0)});s.on('error',e=>{console.log('NOT reachable:',e.code);process.exit(1)})"
```

`reachable` → good. `timeout` → no route (wrong gateway, or the tunnel is
loopback-bound). `ECONNREFUSED` → the address is right but nothing is listening
on that port.

> **Two things to know before settling on the gateway address.** It is reachable
> by *every* container on that network, so the tunnel is shared with your whole
> reverse-proxy stack — not exposed outside the host, but not private either. And
> Docker assigns the subnet when it creates the network, so recreating it can
> move `172.18.0.1` and silently break `PROXY_URL`. Running the tunnel as a
> container on the network avoids both: a container name never changes.

> `extra_hosts: ["host.docker.internal:host-gateway"]` does **not** work here,
> though it is the advice you will find everywhere. It resolves to the *default*
> bridge's gateway (`172.17.0.1`), and a container attached to a user-defined
> network — which is exactly what joining the reverse proxy's network means —
> has no route to it. The symptom is `EHOSTUNREACH 172.17.0.1:<port>` in the
> logs.

No dependency was added for this: `web/server/outbound.mjs` implements the
SOCKS5 (RFC 1928/1929) and CONNECT handshakes and hands the resulting socket to
Node's own HTTP client, so only the two handshakes are hand-written — everything
above them, TLS included, is Node's.

Then set `VITE_LYRICS_API` to the host's URL and rebuild the page.

> **Serve it over HTTPS.** If the page is on HTTPS (GitHub Pages) and the proxy
> is on plain `http://`, the browser blocks the request as mixed content and
> nothing loads. The reverse proxy in front is what terminates TLS — in Nginx
> Proxy Manager, request a certificate on the proxy host above; with
> [Caddy](https://caddyserver.com/) instead, two lines do it:
>
> ```
> lyrics.example.com {
>     reverse_proxy spicy-lyrics-proxy:8787
> }
> ```
>
> The Screen Wake Lock also needs a secure context, so HTTPS is required for the
> iPad to stay awake.

## Background rhythm (beats without Spotify's audio analysis)

The animated background speeds up with the song's tempo and pulses on each
beat, from Spotify's `/v1/audio-analysis` in the extension. Spotify withdrew
that endpoint for apps registered after 2024-11-27 (403), so the web build
looks for the same data elsewhere (`web/src/rhythm/analysis.ts`), first answer
wins:

| Source | Gives | How it is reached |
|---|---|---|
| Spotify `/v1/audio-analysis` | everything | only if your app still has access; the first 403 turns it off |
| [AcousticBrainz](https://acousticbrainz.org) | per-beat timestamps and BPM → **beat pulse** | Spotify `/v1/tracks` → ISRC → MusicBrainz recordings → AcousticBrainz low-level |
| [ReccoBeats](https://reccobeats.com) | track tempo and loudness → the song's own pace, **no pulse** | by Spotify id |

AcousticBrainz is only trusted when the file it analysed has Spotify's length
to within 2 s: another edit or master would put every pulse off the beat.
Its dataset stopped growing in 2022, so recent releases fall through to
ReccoBeats. Both are free, keyless and CORS-enabled, so the page calls them
directly. Each track's result (a miss included, retried after a week) is kept
in `localStorage`, so a song costs its lookups once per device.

## How it works (architecture)

`vite.config.ts` reuses the engine from `../src` and redirects a small set of
Spicetify-coupled modules to shims in `web/src/shim/`:

| Original (`src/…`) | Shim | Why |
|---|---|---|
| `components/Global/SpotifyPlayer.ts` | `SpotifyPlayer.ts` | position clock + track state from the adapter |
| `components/Global/Platform.ts` | `Platform.ts` | Spotify access token for the engine |
| `components/Pages/PageView.ts` | `PageView.ts` | live `PageContainer` reference |
| `components/Utils/Fullscreen.ts` | `Fullscreen.ts` | native Fullscreen API |
| `components/Utils/CompactMode.ts` | `CompactMode.ts` | layout stub |
| `components/DynamicBG/dynamicBackground.ts` | `dynamicBackground.ts` | Kawarp cover warp (no GraphQL colors / artist header), rhythm from `web/src/rhythm/` |
| `utils/Lyrics/ProcessLyrics.ts` | `ProcessLyrics.ts` | drop on-device romanization CDN loads; use API transliterations |
| `utils/Lyrics/Applyer/Credits/ApplyIsByCommunity.tsx` | `ApplyIsByCommunity.ts` | community credit with plain links instead of Spicetify tooltips |

Everything else — the animator, the Applyer, the virtualizer, the scroll engine,
the CSS — is the **unmodified extension code**.
