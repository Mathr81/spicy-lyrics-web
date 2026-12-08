// ---------------------------------------------------------------------------
// Standalone configuration.
//
// 1. Create a Spotify app at https://developer.spotify.com/dashboard
// 2. Put your app's Client ID below (or set VITE_SPOTIFY_CLIENT_ID at build time)
// 3. Add your hosting URL (exactly, no trailing slash) as a Redirect URI in the
//    Spotify app settings — e.g. https://you.github.io/spicy-lyrics/ or
//    http://127.0.0.1:5173 for local dev. It must match REDIRECT_URI below.
// ---------------------------------------------------------------------------

export const CLIENT_ID: string =
  (import.meta as any).env?.VITE_SPOTIFY_CLIENT_ID ?? "PUT_YOUR_SPOTIFY_CLIENT_ID_HERE";

// The page redirects back to itself after Spotify login.
export const REDIRECT_URI: string =
  (import.meta as any).env?.VITE_SPOTIFY_REDIRECT_URI ??
  `${window.location.origin}${window.location.pathname}`;

// Scopes:
// - streaming + user-read-email/private: required by the Web Playback SDK
// - user-read-playback-state / modify / currently-playing: read & control
//   playback (also powers the iPad "mirror another device" mode)
export const SCOPES: string[] = [
  "streaming",
  "user-read-email",
  "user-read-private",
  "user-read-playback-state",
  "user-modify-playback-state",
  "user-read-currently-playing",
  // The music panel's recent and liked tracks. Sessions from before these were
  // asked for lack them, and the panel offers to sign in again.
  "user-read-recently-played",
  "user-library-read",
];

// Lyrics API base: the bundled proxy (web/server/), which holds the Spicy Lyrics
// API key and adds CORS. Set VITE_LYRICS_API to its public URL. The page calls
// `GET {LYRICS_API}/v1/lyrics/{trackId}`.
export const LYRICS_API: string = (
  (import.meta as any).env?.VITE_LYRICS_API ?? "https://api.spicylyrics.org"
).replace(/\/$/, "");

// Only for calling the API directly, without the proxy: a *publishable* key
// (`sl_pk_…`, origin-allowlisted). Everything in this bundle is public, so the
// build refuses a secret key (`sl_sk_…`) here — see vite.config.ts; it belongs
// in the proxy's SPICY_API_KEY.
export const LYRICS_API_KEY: string = String(
  (import.meta as any).env?.VITE_SPICY_PUBLISHABLE_KEY ?? ""
).trim();

// The Web Playback SDK is unsupported in mobile browsers (iOS/iPadOS Safari,
// most mobile Chrome). We detect that to fall back to Spotify Connect mirror.
export const SDK_SUPPORTED: boolean = (() => {
  const ua = navigator.userAgent;
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && (navigator as any).maxTouchPoints > 1);
  const isAndroid = /Android/.test(ua);
  return !isIOS && !isAndroid;
})();
