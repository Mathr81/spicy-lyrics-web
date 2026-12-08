// Dispatch a lyrics payload to the *real* Applyer, which builds the exact DOM +
// timing metadata the animator consumes — or, when the Apple Music view is
// chosen in Settings, to that view instead (lyrics/apple.ts).
import { ApplySyllableLyrics } from "@src/utils/Lyrics/Applyer/Synced/Syllable.ts";
import { ApplyLineLyrics } from "@src/utils/Lyrics/Applyer/Synced/Line.ts";
import { ApplyStaticLyrics } from "@src/utils/Lyrics/Applyer/Static.ts";
import { EmitNotApplyed } from "@src/utils/Lyrics/Applyer/OnApply.ts";
import { DestroyAllLyricsContainers } from "@src/utils/Lyrics/Applyer/CreateLyricsContainer.ts";
import {
  ClearLyricsContentArrays,
  LyricsObject,
  setRomanizedStatus,
} from "@src/utils/Lyrics/lyrics.ts";
import {
  $currentLyricsType,
  $currentLyricsData,
  $romanizationDisplay,
  persistAtom,
} from "@src/utils/stores.ts";
import { $romanization } from "@src/utils/uiState.ts";
import { romanizedRowsToggled, triggerRemeasureLV } from "@src/utils/Lyrics/LyricsVirtualizer.ts";
import { PageContainer } from "../shim/PageView.ts";
import { SpotifyPlayer } from "../shim/SpotifyPlayer.ts";
import { KawarpMap } from "../shim/dynamicBackground.ts";
import { isFloating, onFloatingChange } from "../native.ts";
import type * as AppleView from "./apple.ts";

/** Settings → "Affichage Apple Music". Off = the Spicy Lyrics renderer. */
export const $appleLyrics = persistAtom<boolean>("web:appleLyrics", false);
/** Settings → "Fond Apple Music". Off = the Spicy background behind the Apple Music view. */
export const $appleBackground = persistAtom<boolean>("web:appleBackground", true);
/** Settings → "Traductions", and the cover's translation control. */
export const $translations = persistAtom<boolean>("web:translations", true);

/** The system's "reduce motion": the backgrounds hold still, as when floating. */
export const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
export const holdStill = () => isFloating() || reduceMotion.matches;

/** Whether these lyrics carry a translation for any line. */
export function hasTranslations(data: any): boolean {
  return (Array.isArray(data?.Content) ? data.Content : []).some((l: any) =>
    hasText(data.Type === "Syllable" ? l?.Lead?.TranslatedText : l?.TranslatedText)
  );
}

const hasText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
// Set once the Apple Music view's chunk has loaded; until then there is nothing
// of it on screen to hide.
let appleView: typeof AppleView | null = null;
const loadAppleView = () => import("./apple.ts").then((view) => (appleView = view));
let last: { data: any; romanize: boolean } | null = null;
// The Apple Music view holds the lyrics now (it can refuse some, see applyLyrics).
let appleShown = false;

function clearSpicy(): void {
  EmitNotApplyed();
  DestroyAllLyricsContainers();
  ClearLyricsContentArrays();
}

function applySpicy(data: any, romanize: boolean): void {
  appleShown = false;
  appleView?.hideAppleLyrics();
  if (data.Type === "Syllable") {
    ApplySyllableLyrics(data, romanize);
  } else if (data.Type === "Line") {
    ApplyLineLyrics(data, romanize);
  } else if (data.Type === "Static") {
    ApplyStaticLyrics(data, romanize);
  }
  appendTranslations(data);
}

/**
 * A row under each line with its translation, inside the line as the
 * romanization row is, so it fades with the line and is measured with it. The
 * page class `sl-translations` shows the rows (styles.css).
 */
function appendTranslations(data: any): void {
  if (data.Type !== "Syllable" && data.Type !== "Line") return;
  const lines: { HTMLElement: HTMLElement; StartTime: number }[] =
    data.Type === "Syllable" ? LyricsObject.Types.Syllable.Lines : LyricsObject.Types.Line.Lines;
  // A lead line is listed before the background vocals that start with it.
  const byStart = new Map<number, HTMLElement>();
  for (const line of lines) if (!byStart.has(line.StartTime)) byStart.set(line.StartTime, line.HTMLElement);
  let added = false;
  for (const l of Array.isArray(data.Content) ? data.Content : []) {
    const timed = data.Type === "Syllable" ? l?.Lead : l;
    if (!hasText(timed?.TranslatedText)) continue;
    const el = byStart.get(timed.StartTime * 1000);
    if (!el || el.querySelector(":scope > .sl-translation")) continue;
    const row = document.createElement("div");
    row.className = "sl-translation";
    row.textContent = timed.TranslatedText;
    el.appendChild(row);
    added = true;
  }
  if (added) triggerRemeasureLV();
}

export function applyLyrics(data: any, romanize: boolean): void {
  last = { data, romanize };
  $currentLyricsData.set(JSON.stringify(data));
  $currentLyricsType.set(data.Type);
  setRomanizedStatus(romanize);

  // Unsynced lyrics have no timings for the Apple Music view to animate; they
  // stay on the Spicy renderer in both modes.
  if (!$appleLyrics.get() || data.Type === "Static") {
    applySpicy(data, romanize);
    return;
  }

  clearSpicy();
  void loadAppleView()
    .then((view) => {
      // The track, the romanization or the setting may have changed meanwhile.
      if (last?.data !== data || last.romanize !== romanize || !$appleLyrics.get()) return;
      if (view.showAppleLyrics(data, romanize, $translations.get())) appleShown = true;
      else applySpicy(data, romanize);
    })
    .catch((err) => {
      console.error("[SpicyLyrics] Apple Music view failed to load", err);
      if (last?.data === data) applySpicy(data, romanize);
    });
}

/**
 * Turn romanization on or off. Rows under each line open in place; otherwise
 * (in place of the line, or the Apple Music view) the lyrics render again.
 */
export function setRomanization(on: boolean): void {
  if (last && !appleShown && $romanizationDisplay.get() === "underLine") {
    const current = last;
    // The flip is synchronous: renderer.ts toggles the page class on the store.
    romanizedRowsToggled(() => {
      $romanization.set(on);
      setRomanizedStatus(on);
      current.romanize = on;
    });
    return;
  }
  $romanization.set(on);
  if (last) applyLyrics(last.data, on);
}

export function clearLyrics(): void {
  last = null;
  appleShown = false;
  appleView?.hideAppleLyrics();
  clearSpicy();
  $currentLyricsType.set("None");
  $currentLyricsData.set("");
}

/**
 * The page-level half of the setting: the class the Apple Music styling keys on
 * and the background. Called whenever the setting or the cover changes.
 */
export function syncAppleChrome(): void {
  const on = $appleLyrics.get();
  const background = on && $appleBackground.get();
  PageContainer?.classList.toggle("sl-apple", on);
  PageContainer?.classList.toggle("sl-apple-bg", background);
  if (!background) {
    appleView?.setAppleBackground(null);
    settleSpicyBackground();
  }
  if (!on) return;
  void loadAppleView()
    .then((view) => {
      if (!$appleLyrics.get()) return;
      view.mountAppleTransport();
      if ($appleBackground.get()) view.setAppleBackground(SpotifyPlayer.GetCover("large") ?? null);
    })
    .catch((err) => console.error("[SpicyLyrics] Apple Music view failed to load", err));
}

// The animated background is most of what the page costs to render, and a
// phone has to draw it next to the app it floats over — the lyrics stuttered.
// So, floating (Android picture-in-picture), the background holds still: it runs
// just long enough to settle after whatever changed it (a new cover, the window
// being resized) and stops. apple.ts does the same for the Apple Music one.
const SETTLE_MS = 1500;
let settling: number | undefined;

function settleSpicyBackground(): void {
  window.clearTimeout(settling);
  KawarpMap.forEach((spicy) => spicy.start());
  if (!holdStill()) return;
  settling = window.setTimeout(() => KawarpMap.forEach((spicy) => spicy.stop()), SETTLE_MS);
}

window.addEventListener("resize", () => {
  if (holdStill() && !PageContainer?.classList.contains("sl-apple-bg")) settleSpicyBackground();
});
onFloatingChange(syncAppleChrome);
reduceMotion.addEventListener("change", syncAppleChrome);

$appleBackground.listen(syncAppleChrome);

// Switching views re-renders the lyrics already on screen.
$appleLyrics.listen(() => {
  syncAppleChrome();
  if (last) applyLyrics(last.data, last.romanize);
});

// Rows under each line are built either way, so changing where romanization
// goes renders the lyrics again.
$romanizationDisplay.listen(() => {
  if (last) applyLyrics(last.data, last.romanize);
});

$translations.listen((on) => {
  PageContainer?.classList.toggle("sl-translations", on);
  if (!last) return;
  if (appleShown) applyLyrics(last.data, last.romanize);
  else triggerRemeasureLV();
});
