// Spotify OAuth 2.0 Authorization Code flow with PKCE (no client secret, safe
// for a static site). The resulting access token is used both for the lyrics
// API (Bearer) and for playback control.
import { CLIENT_ID, REDIRECT_URI, SCOPES } from "../config.ts";
import { shell } from "../native.ts";

const TOKEN_KEY = "SL:web:spotifyToken";
const VERIFIER_KEY = "SL:web:pkceVerifier";

interface StoredToken {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number; // epoch ms
  /** What the user granted, space-separated. Missing on tokens stored before it was kept. */
  scope?: string;
}

// The login runs in the browser for the Android app (see login): this `state`
// tells the page that lands there to send the code back to the app.
const APP_STATE = "app";
const ANDROID_PACKAGE = "io.github.mathr81.spicylyrics";

const AUTH_ENDPOINT = "https://accounts.spotify.com/authorize";
const TOKEN_ENDPOINT = "https://accounts.spotify.com/api/token";

function randomString(length: number): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

function base64url(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function sha256(input: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
}

function readStored(): StoredToken | null {
  try {
    const raw = localStorage.getItem(TOKEN_KEY);
    return raw ? (JSON.parse(raw) as StoredToken) : null;
  } catch {
    return null;
  }
}

function writeStored(token: StoredToken): void {
  localStorage.setItem(TOKEN_KEY, JSON.stringify(token));
}

export function isLoggedIn(): boolean {
  return readStored() !== null;
}

const logoutListeners = new Set<(byUser: boolean) => void>();

/** Called whenever the session ends, asked for or not (a revoked refresh token). */
/** `byUser`: from Settings, rather than a session Spotify ended. */
export function onLogout(cb: (byUser: boolean) => void): void {
  logoutListeners.add(cb);
}

export function logout(byUser = false): void {
  if (!readStored()) return;
  localStorage.removeItem(TOKEN_KEY);
  logoutListeners.forEach((cb) => cb(byUser));
}

/** Whether the session was granted `scope`. Unknown (an older token) counts as no. */
export function hasScope(scope: string): boolean {
  return readStored()?.scope?.split(" ").includes(scope) ?? false;
}

/** Kick off the login redirect. */
export async function login(): Promise<void> {
  const verifier = randomString(96);
  localStorage.setItem(VERIFIER_KEY, verifier);
  const challenge = base64url(await sha256(verifier));

  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: "code",
    redirect_uri: REDIRECT_URI,
    scope: SCOPES.join(" "),
    code_challenge_method: "S256",
    code_challenge: challenge,
  });
  // In the Android app the login opens in the browser: Google and Apple refuse
  // to sign in inside an app's WebView, and the browser may already know the
  // user. The code comes back to the app through returnToApp below.
  if (shell?.openAuth) {
    params.set("state", APP_STATE);
    shell.openAuth(`${AUTH_ENDPOINT}?${params.toString()}`);
    return;
  }
  window.location.href = `${AUTH_ENDPOINT}?${params.toString()}`;
}

/**
 * In the browser, after a login the Android app started: hand the code to the
 * app, which holds the PKCE verifier. Returns the link that does it (the page
 * shows it as a button, a browser may refuse to follow it unprompted), or null
 * when this page load is not that.
 */
export function returnToApp(): string | null {
  const url = new URL(window.location.href);
  if (shell || url.searchParams.get("state") !== APP_STATE) return null;
  if (!url.searchParams.has("code") && !url.searchParams.has("error")) return null;
  return `intent://auth${url.search}#Intent;scheme=spicylyrics;package=${ANDROID_PACKAGE};end`;
}

/**
 * If the page loaded on the OAuth redirect (has ?code=...), exchange it for a
 * token and clean the URL. Returns true if a login was completed.
 */
export async function handleRedirectCallback(): Promise<boolean> {
  const url = new URL(window.location.href);
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");
  if (error) {
    cleanUrl(url);
    throw new Error(
      error === "access_denied"
        ? "Connexion annulée."
        : `Spotify a refusé la connexion (${error}). Réessaie.`
    );
  }
  if (!code) return false;

  const verifier = localStorage.getItem(VERIFIER_KEY);
  if (!verifier) {
    cleanUrl(url);
    throw new Error("La connexion a été interrompue. Réessaie depuis le bouton de connexion.");
  }

  const body = new URLSearchParams({
    client_id: CLIENT_ID,
    grant_type: "authorization_code",
    code,
    redirect_uri: REDIRECT_URI,
    code_verifier: verifier,
  });

  const res = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    cleanUrl(url);
    console.error("[SpicyLyrics] token exchange failed", res.status, await res.text());
    throw new Error("Spotify n'a pas validé la connexion. Réessaie.");
  }
  const json = await res.json();
  storeTokenResponse(json);
  localStorage.removeItem(VERIFIER_KEY);
  cleanUrl(url);
  return true;
}

function cleanUrl(url: URL): void {
  url.searchParams.delete("code");
  url.searchParams.delete("error");
  url.searchParams.delete("state");
  window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
}

function storeTokenResponse(json: any): void {
  const prev = readStored();
  writeStored({
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? prev?.refreshToken ?? null,
    expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000,
    scope: json.scope ?? prev?.scope,
  });
}

async function refresh(refreshToken: string): Promise<StoredToken | null> {
  const body = new URLSearchParams({
    client_id: CLIENT_ID,
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
  const res = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    // Only a refused refresh token ends the session: a 5xx or a rate limit from
    // Spotify is passing, and the next request tries again.
    const json = await res.json().catch(() => null);
    if (json?.error === "invalid_grant" || json?.error === "invalid_client") logout();
    return null;
  }
  storeTokenResponse(await res.json());
  return readStored();
}

/**
 * Report that the API refused the current access token with a 401.
 *
 * Mirrors `Platform.InvalidateSpotifyAccessToken` in the extension. There the
 * platform keeps handing the same string back until it rotates, so the token has
 * to be remembered as rejected; here the only source is our own stored token, so
 * "reject it" is simply "treat it as expired" — the next `getAccessToken()` then
 * takes the refresh path instead of returning the string the API just refused.
 *
 * Passing the token that failed makes this a no-op if a refresh already replaced
 * it, so a late 401 from an in-flight request can't discard a newer token.
 */
export function invalidateAccessToken(token?: string): void {
  const stored = readStored();
  if (!stored) return;
  if (token && stored.accessToken !== token) return;
  if (!stored.refreshToken) {
    // Nothing to refresh with: the only honest state is logged out.
    logout();
    return;
  }
  writeStored({ ...stored, expiresAt: 0 });
}

let inflightRefresh: Promise<string | null> | null = null;

/** Return a valid access token, refreshing if it's within 60s of expiry. */
export async function getAccessToken(): Promise<string | null> {
  const stored = readStored();
  if (!stored) return null;
  if (Date.now() < stored.expiresAt - 60_000) return stored.accessToken;
  if (!stored.refreshToken) {
    logout();
    return null;
  }
  if (!inflightRefresh) {
    inflightRefresh = refresh(stored.refreshToken)
      .then((t) => t?.accessToken ?? null)
      .finally(() => {
        inflightRefresh = null;
      });
  }
  return inflightRefresh;
}
