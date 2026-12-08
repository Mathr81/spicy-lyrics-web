// Builds the same `#SpicyLyricsPage` DOM the extension's PageView creates, wires
// it into the reused engine (PageContainer registration, scroll loop, the
// `lyrics:apply` scroll-init that PageView normally owns) and exposes helpers to
// update the NowBar metadata and show notices.
import { setPageContainer } from "./shim/PageView.ts";
import {
  $creditsFollowLastLine,
  $duetLinePadding,
  $lineHoverBackground,
  $lyricsContainerExists,
  $lyricsSize,
  persistAtom,
} from "@src/utils/stores.ts";
import { $nowBarSide, $romanization } from "@src/utils/uiState.ts";
import Global from "@src/components/Global/Global.ts";
import { ScrollingIntervalTime } from "@src/utils/Lyrics/lyrics.ts";
import { IntervalManager } from "@src/utils/IntervalManager.ts";
import {
  InitializeScrollEvents,
  CleanupScrollEvents,
  ScrollToActiveLine,
  QueueForceScroll,
  ResetLastLine,
} from "@src/utils/Scrolling/ScrollToActiveLine.ts";
import { ScrollSimplebar } from "@src/utils/Scrolling/Simplebar/ScrollSimplebar.ts";
import { lyricsSizeChanged, triggerRemeasureLV } from "@src/utils/Lyrics/LyricsVirtualizer.ts";
import ApplyDynamicBackground from "./shim/dynamicBackground.ts";
import { EnableCompactMode, DisableCompactMode } from "./shim/CompactMode.ts";
import {
  SkeletonMarkup,
  IsLyricsSkeletonEnabled,
  ShowLyricsSkeleton,
  HideLyricsSkeleton,
} from "@src/utils/Lyrics/LyricsSkeleton.ts";
import {
  ApplyExperimentClasses,
  onExperimentChange,
  onExperimentDefinitionChange,
} from "@src/utils/experiments.ts";
import type { SimpleTrack } from "./spotify/api.ts";
import { enableLineSeek } from "./lineseek.ts";
import { $translations, syncAppleChrome } from "./lyrics/apply.ts";

// iOS/iPadOS Safari throttles `scroll-behavior: smooth`, which makes the
// active-line auto-scroll crawl and the lyrics drift. Detect it so the CSS can
// switch that container to instant scrolling.
const IS_IOS =
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && (navigator as any).maxTouchPoints > 1);

const PAGE_HTML = `
  <div class="ContentBox">
    <div class="NowBar LeftSide Active">
      <div class="CenteredView">
        <div class="Header">
          <div class="MediaBox">
            <div class="MediaContent"></div>
            <div class="MediaImageContainer">
              <div class="fi_FromImage ib_ImageBox"></div>
              <div class="ti_ToImage ib_ImageBox"></div>
            </div>
          </div>
          <div class="Metadata">
            <div class="SongName"><span></span></div>
            <div class="Artists"><span></span></div>
          </div>
          <button class="sl-mini-play" type="button" aria-label="Lecture"></button>
          <button class="sl-more" type="button" aria-label="Commandes"><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></button>
        </div>
      </div>
    </div>
    <div class="LyricsContainer">
      <div class="loaderContainer">
        <div id="DotLoader"></div>
      </div>
      ${SkeletonMarkup}
      <div class="LyricsContent ScrollbarScrollable"></div>
    </div>
    <div class="ViewControls"></div>
  </div>
`;

let page: HTMLElement | null = null;

export type Layout = "auto" | "compact" | "wide";
/** Settings → "Disposition". Auto: compact in a narrow window (phone, Split View). */
export const $layout = persistAtom<Layout>("web:layout", "auto");

export function buildPage(root: HTMLElement): HTMLElement {
  const el = document.createElement("div");
  el.id = "SpicyLyricsPage";
  // The standalone page is the extension's fullscreen lyrics composition.
  el.classList.add("SpicyRenderer", "UseSpicyFont", "Fullscreen");
  // The NowBar starts on the left; the side-swap control flips this pair.
  el.classList.add($nowBarSide.get() === "right" ? "NowBarSide__Right" : "NowBarSide__Left");
  // The page-level mirror of the NowBar's `.Active`, which the engine CSS keys
  // the lyrics column's offset on. The NowBar is always open here.
  el.classList.add("NowBarStatus__Open");
  if (IS_IOS) el.classList.add("iOS");
  el.innerHTML = PAGE_HTML;
  if ($nowBarSide.get() === "right") {
    el.querySelector(".NowBar")!.classList.replace("LeftSide", "RightSide");
  }
  root.appendChild(el);
  // Experiments implemented as a page class (the loading skeleton, the glass
  // progress bar…) are kept in sync here, as the extension's PageView does.
  ApplyExperimentClasses(el);
  onExperimentChange(() => ApplyExperimentClasses(el));
  onExperimentDefinitionChange(() => ApplyExperimentClasses(el));
  // Settings the engine CSS reads as page classes, kept in sync as PageView does.
  $duetLinePadding.subscribe((v) => el.classList.toggle("DuetLinePadding", v));
  $creditsFollowLastLine.subscribe((v) => el.classList.toggle("CreditsFollowLastLine", v));
  $lineHoverBackground.subscribe((v) => el.classList.toggle("NoLineHoverBackground", !v));
  // Synchronous: the virtualizer watches the rows open inside this flip (apply.ts).
  $romanization.subscribe((v) => el.classList.toggle("RomanizedRowsShown", v));
  el.classList.toggle("sl-translations", $translations.get());
  // CSS sizes the text; the list's cached row heights and scroll position follow.
  el.style.setProperty("--SL-LyricsScale", String($lyricsSize.get() / 100));
  $lyricsSize.listen((v, previous) => {
    el.style.setProperty("--SL-LyricsScale", String(v / 100));
    lyricsSizeChanged(v / previous);
    ResetLastLine();
    QueueForceScroll();
  });

  page = el;
  setPageContainer(el);
  syncAppleChrome();
  enableLineSeek(el.querySelector<HTMLElement>(".LyricsContent")!);
  $lyricsContainerExists.set(true);

  // Phone / narrow panes (portrait phones, iPad Split View): use the extension's
  // real compact layout — small cover + metadata stacked above full-width lyrics,
  // controls preserved — instead of the wide side-by-side composition.
  const compactMq = window.matchMedia("(max-width: 680px)");
  const applyCompact = () => {
    const layout = $layout.get();
    const compact = layout === "auto" ? compactMq.matches : layout === "compact";
    el.classList.toggle("ForcedCompactMode", layout === "compact");
    if (compact === el.classList.contains("CompactMode")) return;
    if (compact) EnableCompactMode();
    else DisableCompactMode();
    ResetLastLine();
    QueueForceScroll();
  };
  applyCompact();
  compactMq.addEventListener("change", applyCompact);
  $layout.listen(applyCompact);

  // Continuous auto-scroll to the active line (app.tsx runs this globally).
  new IntervalManager(ScrollingIntervalTime, () => {
    if (ScrollSimplebar) ScrollToActiveLine(ScrollSimplebar);
  }).Start();

  // PageView normally (re)binds scroll events when lyrics apply. Replicate it.
  Global.Event.listen("lyrics:not-apply", () => {
    CleanupScrollEvents();
  });
  Global.Event.listen("lyrics:apply", ({ Type }: { Type: string }) => {
    CleanupScrollEvents();
    if (!Type || Type === "Static") return;
    if (ScrollSimplebar) InitializeScrollEvents(ScrollSimplebar);
    setTimeout(() => triggerRemeasureLV(), 1000);
    setTimeout(() => triggerRemeasureLV(), 1500);
  });

  return el;
}

export function getContentBox(): HTMLElement | null {
  return page?.querySelector<HTMLElement>(".ContentBox") ?? null;
}

// Put the cover on one side, mirroring the extension's NowBar side-swap. Toggles
// the same classes the engine CSS keys off, then re-centres the active line.
// Remembered (Settings → "Pochette").
export function setNowBarSide(side: "left" | "right"): void {
  const nowBar = page?.querySelector<HTMLElement>(".ContentBox .NowBar");
  $nowBarSide.set(side);
  if (!page || !nowBar) return;
  const toRight = side === "right";
  nowBar.classList.toggle("LeftSide", !toRight);
  nowBar.classList.toggle("RightSide", toRight);
  page.classList.toggle("NowBarSide__Left", !toRight);
  page.classList.toggle("NowBarSide__Right", toRight);
  ResetLastLine();
  QueueForceScroll();
}

/** The C shortcut: the other layout than the one showing, kept as a choice. */
export function toggleCompactMode(): void {
  $layout.set(page?.classList.contains("CompactMode") ? "wide" : "compact");
}

export function isCompactModeActive(): boolean {
  return !!page?.classList.contains("CompactMode");
}

/** Play state as a page class, for styling that follows it (the Apple Music cover). */
export function setPaused(paused: boolean): void {
  page?.classList.toggle("sl-paused", paused);
}

let lastCover: string | null = null;

export function updateNowBar(track: SimpleTrack | null): void {
  if (!page || !track) return;
  const songName = page.querySelector<HTMLElement>(".Metadata .SongName span");
  const artists = page.querySelector<HTMLElement>(".Metadata .Artists span");
  const from = page.querySelector<HTMLElement>(".MediaImageContainer .fi_FromImage");
  const to = page.querySelector<HTMLElement>(".MediaImageContainer .ti_ToImage");

  if (songName) songName.textContent = track.name ?? "";
  if (artists) artists.textContent = track.artists.map((a) => a.name).join(", ");

  if (track.cover && track.cover !== lastCover) {
    lastCover = track.cover;
    if (to) to.style.backgroundImage = `url("${track.cover}")`;
    if (from) from.style.backgroundImage = `url("${track.cover}")`;
    const contentBox = getContentBox();
    // The Apple Music background follows the cover too, and has to re-stop the
    // Spicy one, which this call restarts.
    if (contentBox) void ApplyDynamicBackground(contentBox, "lpagebg").finally(syncAppleChrome);
  }
}

export function showLoader(show: boolean): void {
  // The skeleton replaces the spinner when its experiment is on (the CSS hides
  // whichever one is not in use).
  if (IsLyricsSkeletonEnabled()) {
    if (show) ShowLyricsSkeleton();
    else HideLyricsSkeleton();
    return;
  }
  const loader = page?.querySelector<HTMLElement>(".LyricsContainer .loaderContainer");
  loader?.classList.toggle("active", show);
}

export function showNotice(text: string, action?: { label: string; run: () => void }): void {
  const container = page?.querySelector<HTMLElement>(".LyricsContainer .LyricsContent");
  if (!container) return;
  const notice = document.createElement("div");
  notice.className = "LyricsNotice";
  const p = document.createElement("p");
  p.className = "notice-descriptor";
  p.textContent = text;
  notice.appendChild(p);
  if (action) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "sl-notice-action";
    button.textContent = action.label;
    button.addEventListener("click", action.run);
    notice.appendChild(button);
  }
  container.replaceChildren(notice);
}
