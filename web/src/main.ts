/// <reference types="vite/client" />
// Install the window.Spicetify shim BEFORE any engine module is evaluated.
import "./shim/spicetify-global.ts";

// Engine + app styles.
import "@src/css/tokens.css";
import "@src/css/primitives.css";
import "@src/css/default.css";
import "@src/css/default.scss";
import "@src/css/Simplebar.css";
import "@src/css/ContentBox.css";
import "@src/css/DynamicBG/spicy-dynamic-bg.css";
import "@src/css/Lyrics/main.css";
import "@src/css/Lyrics/Mixed.css";
import "@src/css/Loaders/LoaderContainer.css";
import "@src/css/Loaders/DotLoader.css";
import "@src/css/Loaders/LyricsSkeleton.css";
import "@src/css/font-pack/font-pack.css";
// Loaded up front, not with the lazy Apple Music view, so a Picture-in-Picture
// window (which copies the stylesheets present when it opens) always has it.
import "@applemusic-like-lyrics/core/style.css";
import "./styles.css";

import { CLIENT_ID } from "./config.ts";
import { handleRedirectCallback, isLoggedIn, login, onLogout, returnToApp } from "./spotify/auth.ts";
import {
  initPlayer,
  onUpdate,
  getSnapshot,
  onPlaybackError,
  play,
  seekTo,
  skipNext,
  skipPrev,
  togglePlay,
  type AdapterSnapshot,
} from "./spotify/player.ts";
import { SpotifyPlayer } from "./shim/SpotifyPlayer.ts";
import { type SimpleTrack } from "./spotify/api.ts";
import { fetchLyrics } from "./lyrics/fetch.ts";
import {
  $translations,
  applyLyrics,
  clearLyrics,
  hasTranslations,
  setRomanization,
} from "./lyrics/apply.ts";
import { buildPage, updateNowBar, showLoader, showNotice, toggleCompactMode, setPaused } from "./renderer.ts";
import { setupMediaBoxControls, type MediaBoxHandle } from "./mediabox.ts";
import { togglePip, pipSupported } from "./pip.ts";
import { toggleVideoPip, setPipLyrics } from "./mobilepip.ts";
import { renderShell, type ShellHandle } from "./ui.ts";
import { initViewport } from "./viewport.ts";
import { initSystemBars } from "./systembars.ts";
import { initWakeLock, setPlaying as setWakeLockPlaying } from "./wakelock.ts";
import { setupSettings } from "./settings.ts";
import { setSyncDevice, setupSync } from "./sync.ts";
import { setupMusic, type MusicHandle } from "./music.ts";
import { setupDevices } from "./devices.ts";
import { setupNextUp } from "./nextup.ts";
import { setupShortcuts } from "./shortcuts.ts";
import { setupMotionArtwork } from "./artwork.ts";
import { initAndroid, offerLink } from "./android.ts";
import { initNative, setNativePlaying, shell as nativeShell } from "./native.ts";
import { $romanization } from "@src/utils/uiState.ts";
import { persistAtom } from "@src/utils/stores.ts";
import LoadFonts, { ApplyFontPixel } from "@src/components/Styling/Fonts.ts";
import Fullscreen from "./shim/Fullscreen.ts";

// What the reader is told. The technical reason goes to the console (and ?debug).
const NOTICES: Record<string, string> = {
  "not-found": "Pas de paroles pour ce titre.",
  busy: "Les paroles ne répondent pas pour l'instant.",
  "rate-limited": "Les paroles sont très demandées en ce moment.",
  error: "Les paroles n'ont pas pu être chargées.",
  "no-key": "Les paroles sont indisponibles pour le moment.",
  blocked: "Les paroles sont indisponibles pour le moment.",
};
// Worth trying again by themselves; the others need a person to fix them.
const RETRY_DELAYS_MS: Record<string, number[]> = {
  busy: [3000, 10_000, 30_000],
  "rate-limited": [30_000, 60_000],
  error: [3000, 10_000],
};

// The cover's controls hide until tapped; once they've been found, no more hint.
const $hintSeen = persistAtom<boolean>("web:hintSeen", false);

let currentTrackUri: string | null = null;
let lastLyricsData: any = null;
let hadTrack = true;
let retryTimer: number | undefined;
let shell: ShellHandle;
let media: MediaBoxHandle;
let music: MusicHandle;
let updateArtwork: (track: SimpleTrack | null) => void = () => undefined;
const lastLyricsInfo = { type: "—", source: "—", lines: 0, translit: false, error: "" };

async function main(): Promise<void> {
  // Correct the iOS/iPadOS standalone viewport before anything is laid out,
  // otherwise the first paint shows the black bar this fixes.
  initViewport();
  // Keep the iPad awake while lyrics are playing (Screen Wake Lock).
  initWakeLock();

  const root = document.getElementById("SpicyLyricsRoot") as HTMLElement;
  const page = buildPage(root);
  // Android paints its system bars in a colour taken from the page.
  initSystemBars();

  // Load the Spicy Lyrics webfont (same source as the extension).
  LoadFonts();
  ApplyFontPixel();

  shell = renderShell(root, { onLogin: () => void login() });

  // The browser half of a login started in the Android app: send the code back.
  const back = returnToApp();
  if (back) {
    shell.showReturnToApp(back);
    return;
  }

  initNative();
  const sync = setupSync(root);
  music = setupMusic();
  const devices = setupDevices((text, kind) => shell.setStatus(text, kind));
  const pip = () => {
    // Desktop Chromium → Document PiP (full page). Mobile → video PiP overlay.
    if (pipSupported()) void togglePip();
    else void toggleVideoPip();
  };
  const toggleRomanization = () => {
    const next = !$romanization.get();
    setRomanization(next);
    media.setRomanizationActive(next);
  };
  const toggleTranslation = () => $translations.set(!$translations.get());
  const shortcuts = setupShortcuts({
    togglePlay: () => void togglePlay(),
    seekBy: (ms) =>
      void seekTo(Math.max(0, Math.min(SpotifyPlayer.GetDuration(), SpotifyPlayer.GetPosition() + ms))),
    next: () => void skipNext(),
    prev: () => void skipPrev(),
    fullscreen: () => Fullscreen.Toggle(),
    compact: toggleCompactMode,
    romanization: () => {
      if (lastLyricsData?.HasTransliterations === true) toggleRomanization();
    },
    translation: toggleTranslation,
    search: () => music.open({ search: true }),
  });
  const settings = setupSettings({
    getPage: () => page,
    openSync: () => sync.open(),
    openShortcuts: () => shortcuts.openHelp(),
  });

  // All controls live on the cover, like the extension.
  media = setupMediaBoxControls(page, {
    onToggleFullscreen: () => Fullscreen.Toggle(),
    onToggleRomanization: toggleRomanization,
    onToggleTranslation: toggleTranslation,
    onTogglePip: pip,
    onOpenSettings: () => settings.open(),
    onOpenSync: () => sync.toggle(),
    onOpenMusic: () => music.open(),
    onOpenDevices: () => devices.open(),
    onRevealed: () => {
      $hintSeen.set(true);
      page.classList.remove("sl-hint");
    },
  });
  media.setRomanizationActive($romanization.get());
  $translations.subscribe((on) => media.setTranslationActive(on));
  if (!$hintSeen.get()) page.classList.add("sl-hint");

  setupNextUp(page);
  updateArtwork = setupMotionArtwork(page);

  const onFsChange = () => {
    const d = document as Document & { webkitFullscreenElement?: Element | null };
    media.setFullscreenActive(!!(d.fullscreenElement ?? d.webkitFullscreenElement));
  };
  document.addEventListener("fullscreenchange", onFsChange);
  document.addEventListener("webkitfullscreenchange", onFsChange);

  // Offline preview: ?demo drives the engine with a built-in sample.
  const params = new URLSearchParams(window.location.search);
  if (params.has("demo")) {
    const { startDemo } = await import("./demo.ts");
    startDemo();
    if (params.has("pippreview")) {
      const { startPipPreview } = await import("./mobilepip.ts");
      startPipPreview();
    }
    return;
  }

  try {
    await handleRedirectCallback();
  } catch (err) {
    console.error(err);
    shell.setStatus(String((err as Error).message ?? err), "error");
  }

  if (CLIENT_ID === "PUT_YOUR_SPOTIFY_CLIENT_ID_HERE") {
    shell.setStatus("⚠ Configure ton Client ID Spotify (config.ts).", "error");
  }

  onLogout((byUser) => {
    shell.setLoggedIn(false);
    if (!byUser) shell.setStatus("Spotify a mis fin à la session. Reconnecte-toi pour continuer.", "error");
  });

  if (!isLoggedIn()) {
    shell.setLoggedIn(false);
    return;
  }

  shell.setLoggedIn(true);

  // Mirror the active Spotify device by default. Playback in this tab (SDK) is
  // opt-in from the devices panel — never grabbed on load.
  await initPlayer(false);
  onUpdate(handleSnapshot);
  onPlaybackError((message) => shell.setStatus(message, "error"));

  window.addEventListener("offline", () =>
    shell.setStatus("Hors ligne. Les paroles déjà chargées restent là.", "error")
  );
  window.addEventListener("online", () => {
    shell.setStatus("De retour en ligne.");
    // A track whose lyrics failed while offline gets them now.
    const track = getSnapshot().track;
    if (track && !lastLyricsData) void loadLyrics(track);
  });

  initAndroid({
    toggle: () => void togglePlay(),
    next: () => void skipNext(),
    prev: () => void skipPrev(),
    music: () => music.open(),
    sync: () => sync.open(),
    play: (uri) => {
      if (!uri?.startsWith("spotify:")) return;
      play(uri).catch(() => shell.setStatus("Spotify n'a pas pu lancer ce titre.", "error"));
    },
  });
  offerLink();
}

function handleSnapshot(snap: AdapterSnapshot): void {
  updateNowBar(snap.track);
  updateArtwork(snap.track);
  setWakeLockPlaying(snap.isPlaying);
  setNativePlaying(snap.isPlaying);
  setPaused(!snap.isPlaying);
  setSyncDevice(snap.deviceName);

  const hasTrack = !!snap.track;
  if (hasTrack !== hadTrack) {
    hadTrack = hasTrack;
    if (!hasTrack) {
      currentTrackUri = null;
      window.clearTimeout(retryTimer);
      showNotice("Lance un morceau sur Spotify pour voir les paroles.", {
        label: "Choisir une musique",
        run: () => music.open(),
      });
    }
  }

  if (snap.track && snap.track.uri !== currentTrackUri) {
    currentTrackUri = snap.track.uri;
    void loadLyrics(snap.track);
  }
}

async function loadLyrics(track: SimpleTrack, attempt = 0): Promise<void> {
  window.clearTimeout(retryTimer);
  clearLyrics();
  showLoader(true);
  const res = await fetchLyrics(track.id);
  // The song changed while this one's lyrics were on their way.
  if (track.uri !== currentTrackUri) return;
  showLoader(false);

  // `=== false`: without strictNullChecks, `!res.ok` doesn't narrow the union.
  if (res.ok === false) {
    lastLyricsData = null;
    lastLyricsInfo.error = `${res.reason} (${res.status})`;
    console.warn(`[SpicyLyrics] lyrics for ${track.id}: ${res.reason} (HTTP ${res.status})`);
    setPipLyrics(null);
    media.setRomanizationAvailable(false);
    media.setTranslationAvailable(false);
    const delay = RETRY_DELAYS_MS[res.reason]?.[attempt];
    if (delay !== undefined && navigator.onLine) {
      retryTimer = window.setTimeout(() => {
        if (track.uri === currentTrackUri) void loadLyrics(track, attempt + 1);
      }, delay);
    }
    showNotice(
      NOTICES[res.reason] ?? NOTICES.error,
      res.reason === "not-found" ? undefined : { label: "Réessayer", run: () => void loadLyrics(track) }
    );
    return;
  }

  lastLyricsData = res.data;
  lastLyricsInfo.error = "";
  setPipLyrics(res.data);
  lastLyricsInfo.type = res.data.Type ?? "—";
  lastLyricsInfo.source = res.data.source ?? "—";
  lastLyricsInfo.lines = Array.isArray(res.data.Content)
    ? res.data.Content.length
    : Array.isArray(res.data.Lines)
      ? res.data.Lines.length
      : 0;
  lastLyricsInfo.translit = res.data.HasTransliterations === true;
  media.setRomanizationAvailable(res.data.HasTransliterations === true);
  media.setTranslationAvailable(hasTranslations(res.data));
  applyLyrics(res.data, $romanization.get());
}

// ?debug — a small live overlay to tell apart "API returned unsynced text"
// (Type=Static) from "synced lyrics but the playback clock isn't advancing".
function startDebug(): void {
  const box = document.createElement("div");
  box.style.cssText =
    "position:fixed;bottom:8px;left:8px;z-index:2000;font:12px/1.5 monospace;" +
    "background:rgba(0,0,0,.72);color:#0f0;padding:8px 10px;border-radius:8px;" +
    "pointer-events:none;white-space:pre;max-width:90vw";
  document.body.appendChild(box);
  setInterval(() => {
    const s = getSnapshot();
    const pos = SpotifyPlayer.GetPosition();
    const dur = SpotifyPlayer.GetDuration();
    box.textContent = [
      `mode:     ${s.mode}${s.deviceName ? " (" + s.deviceName + ")" : ""}`,
      `playing:  ${s.isPlaying}   pos: ${(pos / 1000).toFixed(1)}s / ${(dur / 1000).toFixed(1)}s`,
      `track:    ${s.track?.name ?? "—"}`,
      `lyrics:   type=${lastLyricsInfo.type}  source=${lastLyricsInfo.source}  lines=${lastLyricsInfo.lines}  translit=${lastLyricsInfo.translit}${lastLyricsInfo.error ? "  error=" + lastLyricsInfo.error : ""}`,
      `viewport: inner=${window.innerWidth}x${window.innerHeight}  screen=${window.screen.width}x${window.screen.height}  gap=${document.documentElement.style.getPropertyValue("--sl-viewport-gap") || "env"}`,
    ].join("\n");
  }, 300);
}

void main().then(() => {
  if (new URLSearchParams(window.location.search).has("debug")) startDebug();
});

// Offline start and faster loads; not in the Android app, which reloads from the network.
if (import.meta.env.PROD && "serviceWorker" in navigator && !nativeShell) {
  window.addEventListener("load", () => void navigator.serviceWorker.register("sw.js").catch(() => undefined));
}
