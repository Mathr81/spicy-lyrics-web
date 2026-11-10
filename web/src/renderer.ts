// Builds the same `#SpicyLyricsPage` DOM the extension's PageView creates, wires
// it into the reused engine (PageContainer registration, scroll loop, the
// `lyrics:apply` scroll-init that PageView normally owns) and exposes helpers to
// update the NowBar metadata and show notices.
import { setPageContainer } from "./shim/PageView.ts";
import { $creditsFollowLastLine, $duetLinePadding, $lyricsContainerExists } from "@src/utils/stores.ts";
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
import { triggerRemeasureLV } from "@src/utils/Lyrics/LyricsVirtualizer.ts";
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
import { syncAppleChrome } from "./lyrics/apply.ts";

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
// null = follow the automatic narrow-viewport heuristic; true/false = the user
// forced compact mode on/off from the cover control.
let manualCompact: boolean | null = null;

export function buildPage(root: HTMLElement): HTMLElement {
  const el = document.createElement("div");
  el.id = "SpicyLyricsPage";
  // The standalone page is the extension's fullscreen lyrics composition.
  el.classList.add("SpicyRenderer", "UseSpicyFont", "Fullscreen");
  // The NowBar starts on the left; the side-swap control flips this pair.
  el.classList.add("NowBarSide__Left");
  // The page-level mirror of the NowBar's `.Active`, which the engine CSS keys
  // the lyrics column's offset on. The NowBar is always open here.
  el.classList.add("NowBarStatus__Open");
  if (IS_IOS) el.classList.add("iOS");
  el.innerHTML = PAGE_HTML;
  root.appendChild(el);
  // Experiments implemented as a page class (the loading skeleton, the glass
  // progress bar…) are kept in sync here, as the extension's PageView does.
  ApplyExperimentClasses(el);
  onExperimentChange(() => ApplyExperimentClasses(el));
  onExperimentDefinitionChange(() => ApplyExperimentClasses(el));
  // Settings the engine CSS reads as page classes, kept in sync as PageView does.
  $duetLinePadding.subscribe((v) => el.classList.toggle("DuetLinePadding", v));
  $creditsFollowLastLine.subscribe((v) => el.classList.toggle("CreditsFollowLastLine", v));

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
    // A manual toggle (the cover's compact-mode control) wins over the automatic
    // narrow-viewport heuristic until the user clears it.
    if (manualCompact !== null) return;
    if (compactMq.matches) EnableCompactMode();
    else DisableCompactMode();
  };
  applyCompact();
  compactMq.addEventListener("change", applyCompact);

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

// Flip the cover ↔ lyrics sides, mirroring the extension's NowBar side-swap
// (ViewControls → NowBarSideToggle). Toggles the same classes the engine CSS
// keys off, then re-centres the active line.
export function swapNowBarSide(): void {
  const nowBar = page?.querySelector<HTMLElement>(".ContentBox .NowBar");
  if (!page || !nowBar) return;
  const toRight = nowBar.classList.contains("LeftSide");
  nowBar.classList.toggle("LeftSide", !toRight);
  nowBar.classList.toggle("RightSide", toRight);
  page.classList.toggle("NowBarSide__Left", !toRight);
  page.classList.toggle("NowBarSide__Right", toRight);
  ResetLastLine();
  QueueForceScroll();
}

// Toggle the extension's compact layout (small cover + metadata stacked above
// full-width lyrics) from the cover control. Returns the new state.
export function toggleCompactMode(): boolean {
  if (!page) return false;
  const enabled = !page.classList.contains("CompactMode");
  manualCompact = enabled;
  if (enabled) {
    page.classList.add("ForcedCompactMode");
    EnableCompactMode();
  } else {
    page.classList.remove("ForcedCompactMode");
    DisableCompactMode();
  }
  ResetLastLine();
  QueueForceScroll();
  return enabled;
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

export function showNotice(text: string): void {
  const container = page?.querySelector<HTMLElement>(".LyricsContainer .LyricsContent");
  if (!container) return;
  container.innerHTML = `
    <div class="LyricsNotice">
      <p class="notice-descriptor">${text}</p>
    </div>`;
}
