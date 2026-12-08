// Fullscreen cover controls — faithful to the extension: hovering the artwork
// fades in the playback controls + a seekable timeline, dimming the cover. Uses
// the extension's exact DOM classes, real Icons and real Spring so it looks and
// feels identical, wired to the standalone Spotify adapter.
import { Icons } from "@src/components/Styling/Icons.ts";
import { Spring } from "@src/modules/Spring.ts";
import { pipSupported } from "./pip.ts";
import { videoPipSupported } from "./mobilepip.ts";
import { SpotifyPlayer } from "./shim/SpotifyPlayer.ts";
import {
  togglePlay,
  skipNext,
  skipPrev,
  seekTo,
  toggleShuffle,
  cycleRepeat,
  onUpdate,
  getSnapshot,
} from "./spotify/player.ts";

export function fmt(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

// A speaker: the Spotify Connect devices (devices.ts).
const DEVICE_ICON = `<svg class="NoFill" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2"/><circle cx="12" cy="14" r="4"/><path d="M12 6h.01"/></svg>`;

// Two scripts side by side: the translation under each line.
const TRANSLATE_ICON = `<svg class="NoFill" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/></svg>`;

// A list with a note: the queue and the search (music.ts).
const MUSIC_ICON = `<svg class="NoFill" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h12"/><path d="M3 12h8"/><path d="M3 18h6"/><path d="M17 18V8l4-1"/><circle cx="15" cy="18" r="2"/></svg>`;

// A stopwatch: the lyric sync offset.
const SYNC_ICON = `<svg class="NoFill" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="14" r="8"/><path d="M12 10v4l2.5 2.5"/><path d="M10 2h4"/><path d="M12 2v4"/></svg>`;

export interface MediaBoxCallbacks {
  onToggleFullscreen: () => void;
  onToggleRomanization: () => void;
  onToggleTranslation: () => void;
  onTogglePip: () => void;
  onOpenSettings: () => void;
  onOpenSync: () => void;
  onOpenMusic: () => void;
  onOpenDevices: () => void;
  /** The controls were shown by hand once (first-run hint, main.ts). */
  onRevealed: () => void;
}

export interface MediaBoxHandle {
  setRomanizationAvailable: (v: boolean) => void;
  setRomanizationActive: (v: boolean) => void;
  setTranslationAvailable: (v: boolean) => void;
  setTranslationActive: (v: boolean) => void;
  setFullscreenActive: (v: boolean) => void;
}

/** A div or an engine SVG made to act as a button: focusable, named, Enter/Space. */
function asButton(el: Element, label: string): void {
  el.setAttribute("role", "button");
  el.setAttribute("tabindex", "0");
  el.setAttribute("aria-label", label);
  el.addEventListener("keydown", (e) => {
    const key = (e as KeyboardEvent).key;
    if (key !== "Enter" && key !== " ") return;
    e.preventDefault();
    e.stopPropagation();
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

export function setupMediaBoxControls(
  page: HTMLElement,
  cb: MediaBoxCallbacks
): MediaBoxHandle {
  const mediaBox = page.querySelector<HTMLElement>(".NowBar .Header .MediaBox")!;
  const mediaContent = page.querySelector<HTMLElement>(
    ".NowBar .Header .MediaBox .MediaContent"
  )!;

  // Include the webkit-prefixed API so the control shows on iPad Safari (which
  // only implements fullscreen under that prefix). In "Add to Home Screen"
  // standalone mode iOS exposes no fullscreen API, so the button correctly stays
  // hidden there.
  const de = document as Document & { webkitFullscreenEnabled?: boolean };
  const el = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: unknown;
  };
  const fullscreenSupported = !!(
    de.fullscreenEnabled ||
    de.webkitFullscreenEnabled ||
    "requestFullscreen" in el ||
    "webkitRequestFullscreen" in el
  );
  // The layout choices (compact, cover side) live in Settings; the cover keeps
  // what is reached for while listening.
  const control = (cls: string, label: string, icon: string, hidden = false) =>
    `<button class="ViewControl ${cls}" type="button" title="${label}" aria-label="${label}"${hidden ? " hidden" : ""}>${icon}</button>`;
  mediaContent.innerHTML = `
    <div class="ViewControls">
      ${control("RomanizationToggle", "Romanisation (R)", Icons.EnableRomanization, true)}
      ${control("TranslationToggle", "Traduction (T)", TRANSLATE_ICON, true)}
      ${control("DevicesToggle", "Appareils et volume", DEVICE_ICON)}
      ${pipSupported() || videoPipSupported() ? control("PipToggle", "Fenêtre flottante", Icons.PiPMode) : ""}
      ${fullscreenSupported ? control("FullscreenToggle", "Plein écran (F)", Icons.Fullscreen) : ""}
      ${control("MusicToggle", "File d'attente et recherche (/)", MUSIC_ICON)}
      ${control("SyncToggle", "Synchro des paroles", SYNC_ICON)}
      ${control("SettingsToggle", "Réglages", Icons.Settings)}
    </div>
    <div class="PlaybackControls">
      <div class="PlaybackControl ShuffleToggle">${Icons.Shuffle}</div>
      ${Icons.PrevTrack}
      <div class="PlaybackControl PlayStateToggle Paused">${Icons.Play}</div>
      ${Icons.NextTrack}
      <div class="PlaybackControl LoopToggle">${Icons.Loop}</div>
    </div>
    <div class="Timeline">
      <span class="Time Position">0:00</span>
      <div class="SliderBar" style="--SliderProgress: 0" role="slider" tabindex="0" aria-label="Position dans le titre" aria-valuemin="0"><div class="Handle"></div></div>
      <span class="Time Duration">0:00</span>
    </div>
    <button class="sl-device-chip" type="button" hidden></button>
  `;

  const fullBtn = mediaContent.querySelector<HTMLElement>(".FullscreenToggle");
  const romBtn = mediaContent.querySelector<HTMLElement>(".RomanizationToggle");
  const transBtn = mediaContent.querySelector<HTMLElement>(".TranslationToggle");
  const pipBtn = mediaContent.querySelector<HTMLElement>(".PipToggle");
  const deviceChip = mediaContent.querySelector<HTMLButtonElement>(".sl-device-chip")!;
  fullBtn?.addEventListener("click", cb.onToggleFullscreen);
  romBtn?.addEventListener("click", cb.onToggleRomanization);
  transBtn?.addEventListener("click", cb.onToggleTranslation);
  pipBtn?.addEventListener("click", cb.onTogglePip);
  mediaContent.querySelector(".SettingsToggle")?.addEventListener("click", cb.onOpenSettings);
  mediaContent.querySelector(".SyncToggle")?.addEventListener("click", cb.onOpenSync);
  mediaContent.querySelector(".MusicToggle")?.addEventListener("click", cb.onOpenMusic);
  mediaContent.querySelector(".DevicesToggle")?.addEventListener("click", cb.onOpenDevices);
  deviceChip.addEventListener("click", cb.onOpenDevices);

  const playToggle = mediaContent.querySelector<HTMLElement>(".PlayStateToggle")!;
  const prev = mediaContent.querySelector<HTMLElement>(".PrevTrack")!;
  const next = mediaContent.querySelector<HTMLElement>(".NextTrack")!;
  const shuffle = mediaContent.querySelector<HTMLElement>(".ShuffleToggle")!;
  const loop = mediaContent.querySelector<HTMLElement>(".LoopToggle")!;
  const slider = mediaContent.querySelector<HTMLElement>(".SliderBar")!;
  const posEl = mediaContent.querySelector<HTMLElement>(".Time.Position")!;
  const durEl = mediaContent.querySelector<HTMLElement>(".Time.Duration")!;
  asButton(shuffle, "Lecture aléatoire");
  asButton(prev, "Titre précédent");
  asButton(playToggle, "Lecture");
  asButton(next, "Titre suivant");
  asButton(loop, "Répéter");

  // Press feedback (matches the extension's .Pressed class).
  for (const ctrl of mediaContent.querySelectorAll<HTMLElement>(".PlaybackControl")) {
    const press = () => ctrl.classList.add("Pressed");
    const release = () => ctrl.classList.remove("Pressed");
    ctrl.addEventListener("pointerdown", press);
    ctrl.addEventListener("pointerup", release);
    ctrl.addEventListener("pointerleave", release);
  }

  playToggle.addEventListener("click", () => void togglePlay());
  prev.addEventListener("click", () => void skipPrev());
  next.addEventListener("click", () => void skipNext());
  shuffle.addEventListener("click", () => void toggleShuffle());
  loop.addEventListener("click", () => void cycleRepeat());

  // --- Seek ---
  // A finger gets the whole timeline row, time labels included: the bar itself is
  // a few pixels tall, which is fine for a cursor and a miss for a thumb. A mouse
  // keeps to the bar, so clicking a time label does not jump to either end.
  const timeline = mediaContent.querySelector<HTMLElement>(".Timeline")!;
  let seeking = false;
  const fractionFromEvent = (e: PointerEvent): number => {
    const rect = slider.getBoundingClientRect();
    return Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
  };
  const previewSeek = (f: number) => {
    slider.style.setProperty("--SliderProgress", `${f}`);
    posEl.textContent = fmt(f * SpotifyPlayer.GetDuration());
  };
  timeline.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && !slider.contains(e.target as Node)) return;
    seeking = true;
    slider.classList.add("Dragging");
    timeline.setPointerCapture(e.pointerId);
    previewSeek(fractionFromEvent(e));
  });
  timeline.addEventListener("pointermove", (e) => {
    if (seeking) previewSeek(fractionFromEvent(e));
  });
  const stopSeeking = () => {
    seeking = false;
    slider.classList.remove("Dragging");
  };
  timeline.addEventListener("pointerup", (e) => {
    if (!seeking) return;
    stopSeeking();
    void seekTo(fractionFromEvent(e) * SpotifyPlayer.GetDuration());
  });
  timeline.addEventListener("pointercancel", stopSeeking);
  // Keyboard: arrows by 5 s, Page keys by 30 s, Home and End.
  slider.addEventListener("keydown", (e) => {
    const dur = SpotifyPlayer.GetDuration();
    const pos = SpotifyPlayer.GetPosition();
    const by: Record<string, number> = {
      ArrowLeft: -5000,
      ArrowDown: -5000,
      ArrowRight: 5000,
      ArrowUp: 5000,
      PageDown: -30000,
      PageUp: 30000,
      Home: -Infinity,
      End: Infinity,
    };
    if (!(e.key in by) || dur <= 0) return;
    e.preventDefault();
    e.stopPropagation();
    void seekTo(Math.min(dur - 1000, Math.max(0, pos + by[e.key])));
  });

  // --- Timeline tick ---
  setInterval(() => {
    if (seeking) return;
    const dur = SpotifyPlayer.GetDuration();
    const pos = SpotifyPlayer.GetPosition();
    posEl.textContent = fmt(pos);
    durEl.textContent = fmt(dur);
    slider.style.setProperty("--SliderProgress", `${dur > 0 ? pos / dur : 0}`);
    slider.setAttribute("aria-valuemax", String(Math.round(dur / 1000)));
    slider.setAttribute("aria-valuenow", String(Math.round(pos / 1000)));
    slider.setAttribute("aria-valuetext", `${fmt(pos)} sur ${fmt(dur)}`);
  }, 250);

  // Phone layout only (CSS shows it there): play/pause without opening the cover.
  const miniPlay = page.querySelector<HTMLButtonElement>(".NowBar .Header .sl-mini-play");
  miniPlay?.addEventListener("click", () => void togglePlay());

  // --- Playback state → icons ---
  const applyState = () => {
    const s = getSnapshot();
    if (miniPlay) {
      miniPlay.innerHTML = s.isPlaying ? Icons.Pause : Icons.Play;
      miniPlay.setAttribute("aria-label", s.isPlaying ? "Pause" : "Lecture");
    }
    playToggle.classList.toggle("Playing", s.isPlaying);
    playToggle.classList.toggle("Paused", !s.isPlaying);
    playToggle.innerHTML = s.isPlaying ? Icons.Pause : Icons.Play;
    playToggle.setAttribute("aria-label", s.isPlaying ? "Pause" : "Lecture");
    shuffle.classList.toggle("Enabled", s.shuffle);
    shuffle.setAttribute("aria-pressed", String(s.shuffle));
    loop.classList.toggle("Enabled", s.repeat !== "off");
    loop.innerHTML = s.repeat === "track" ? Icons.LoopTrack : Icons.Loop;
    loop.setAttribute(
      "aria-label",
      s.repeat === "track" ? "Répéter : ce titre" : s.repeat === "context" ? "Répéter : tout" : "Répéter : non"
    );
    // Where the lyrics come from, when it is not obvious: another device.
    const elsewhere = s.deviceName && s.mode === "connect" ? s.deviceName : null;
    deviceChip.hidden = !elsewhere;
    deviceChip.textContent = elsewhere ? `Sur ${elsewhere}` : "";
  };
  onUpdate(applyState);
  applyState();

  // --- Hover reveal (springs, like Fullscreen.ts) ---
  const opacity = new Spring(0, 2, 2, 0);
  const brightness = new Spring(1, 2, 2, 1);
  let mediaHover = false;
  let lastMove = 0;
  let raf = 0;
  let lastTs = performance.now();

  const goals = () => {
    const recentlyMoved = performance.now() - lastMove < 900;
    if (mediaHover) return { o: 0.985, b: 0.55 };
    if (recentlyMoved) return { o: 0.65, b: 0.78 };
    return { o: 0, b: 1 };
  };

  const animate = () => {
    const now = performance.now();
    const dt = (now - lastTs) / 1000;
    lastTs = now;
    const g = goals();
    opacity.SetGoal(g.o);
    brightness.SetGoal(g.b);
    const o = opacity.Step(dt);
    const b = brightness.Step(dt);
    mediaBox.style.setProperty("--ControlsOpacity", `${o}`);
    mediaBox.style.setProperty("--ArtworkBrightness", `${b}`);
    if (opacity.CanSleep() && brightness.CanSleep() && goals().o === 0) {
      raf = 0;
      return;
    }
    raf = requestAnimationFrame(animate);
  };
  const kick = () => {
    if (!raf) {
      lastTs = performance.now();
      raf = requestAnimationFrame(animate);
    }
  };

  // Mouse only: a tap also fires compatibility mouse events, and on a touch screen
  // a synthesized mouseenter never gets its mouseleave, which left the controls
  // stuck on after the first tap.
  mediaBox.addEventListener("pointerenter", (e) => {
    if (e.pointerType !== "mouse") return;
    mediaHover = true;
    kick();
  });
  mediaBox.addEventListener("pointerleave", (e) => {
    if (e.pointerType !== "mouse") return;
    mediaHover = false;
    kick();
  });
  page.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    lastMove = performance.now();
    kick();
  });
  // The keyboard reaches the controls too: they show while one has the focus.
  mediaBox.addEventListener("focusin", () => {
    mediaHover = true;
    kick();
  });
  mediaBox.addEventListener("focusout", (e) => {
    if (mediaBox.contains(e.relatedTarget as Node | null)) return;
    mediaHover = false;
    kick();
  });

  // --- Touch: tap to reveal ---
  // Touch screens have no hover, so a tap on the cover (or, on a phone, on the
  // title beside it) reveals the controls for a few seconds. `sl-controls-live`
  // on the page mirrors that state: the phone layout keys its expanded card
  // off it.
  //
  // The controls are invisible but still laid out while hidden, so the tap that
  // reveals them must not also press whichever one is under the finger: that
  // tap is swallowed, pointerdown (the seek bar) and click (everything else)
  // alike. Once revealed, taps go through and push the auto-hide back.
  const header = page.querySelector<HTMLElement>(".NowBar .Header")!;
  const REVEAL_MS = 5000;
  let revealed = false;
  let hideTimer: number | undefined;
  let swallowClick = false;

  const setRevealed = (v: boolean) => {
    if (v) cb.onRevealed();
    revealed = v;
    mediaHover = v;
    page.classList.toggle("sl-controls-live", v);
    window.clearTimeout(hideTimer);
    if (v) hideTimer = window.setTimeout(() => setRevealed(false), REVEAL_MS);
    kick();
  };
  const holdOpen = () => {
    if (!revealed) return;
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => setRevealed(false), REVEAL_MS);
  };

  header.addEventListener(
    "pointerdown",
    (e) => {
      swallowClick = false;
      if (e.pointerType === "mouse") return;
      const target = e.target as Element;
      if (target.closest(".sl-mini-play, .sl-more")) return;
      if (!revealed && (mediaBox.contains(target) || target.closest(".Metadata"))) {
        e.stopPropagation();
        swallowClick = true;
        setRevealed(true);
        return;
      }
      holdOpen();
    },
    true
  );
  // A seek drag can outlast the timer; count its release as activity too.
  header.addEventListener("pointerup", holdOpen, true);
  header.addEventListener(
    "click",
    (e) => {
      if (!swallowClick) return;
      swallowClick = false;
      e.stopPropagation();
      e.preventDefault();
    },
    true
  );

  // A tap anywhere else puts the controls away. In the phone layout the open
  // card covers the lyrics, so that tap is only a dismissal and goes no further.
  let swallowPageClick = false;
  page.addEventListener(
    "pointerdown",
    (e) => {
      swallowPageClick = false;
      if (!revealed || e.pointerType === "mouse") return;
      if (header.contains(e.target as Node)) return;
      setRevealed(false);
      if (page.classList.contains("CompactMode")) {
        e.stopPropagation();
        swallowPageClick = true;
      }
    },
    true
  );
  page.addEventListener(
    "click",
    (e) => {
      if (!swallowPageClick) return;
      swallowPageClick = false;
      e.stopPropagation();
      e.preventDefault();
    },
    true
  );

  // Phone layouts: a button that always shows, for whoever doesn't think of
  // tapping the cover.
  page.querySelector(".NowBar .Header .sl-more")?.addEventListener("click", () => {
    setRevealed(!revealed);
  });
  // Mouse users get the controls on hover; mark that as found too.
  mediaBox.addEventListener("pointerenter", (e) => {
    if (e.pointerType === "mouse") cb.onRevealed();
  });

  const setPressed = (btn: HTMLElement | null, on: boolean) => btn?.setAttribute("aria-pressed", String(on));
  return {
    setRomanizationAvailable(v) {
      if (romBtn) romBtn.hidden = !v;
    },
    setRomanizationActive(v) {
      if (romBtn) romBtn.innerHTML = v ? Icons.DisableRomanization : Icons.EnableRomanization;
      setPressed(romBtn, v);
    },
    setTranslationAvailable(v) {
      if (transBtn) transBtn.hidden = !v;
    },
    setTranslationActive(v) {
      transBtn?.classList.toggle("sl-on", v);
      setPressed(transBtn, v);
    },
    setFullscreenActive(v) {
      if (fullBtn) fullBtn.innerHTML = v ? Icons.CloseFullscreen : Icons.Fullscreen;
      fullBtn?.setAttribute("aria-label", v ? "Quitter le plein écran (F)" : "Plein écran (F)");
    },
  };
}
