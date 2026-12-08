// Animated album covers: the same signed videos the extension shows
// (src/components/DynamicBG/MotionArtworkSource.ts), over the NowBar cover.
// Album → UPC through the Web API here, since the web build has no spclient.
// Any failure leaves the still cover as it was.
import { $motionArtwork } from "@src/utils/stores.ts";
import { getAlbumUpc, type SimpleTrack } from "./spotify/api.ts";
import { isFloating, onFloatingChange } from "./native.ts";
import { reduceMotion } from "./lyrics/apply.ts";

const SIGN_URL = "https://artworkapi.spicylyrics.org/client/enqueueRequest?path=gtin14/";

type SignResponse = {
  aw?: { sig?: unknown; delivery?: unknown };
  cfg?: { base?: unknown; parcelValidation?: unknown };
};

async function signedUrl(upc: string): Promise<string | null> {
  try {
    const res = await fetch(SIGN_URL + upc, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const { aw, cfg } = (await res.json()) as SignResponse;
    const parts = [cfg?.base, aw?.delivery, cfg?.parcelValidation, aw?.sig];
    if (!parts.every((p) => typeof p === "string" && p.length > 0)) return null;
    // `sig` arrives percent-encoded already.
    return `https${cfg!.base}${aw!.delivery}?${cfg!.parcelValidation}=${aw!.sig}`;
  } catch {
    return null;
  }
}

// album id → its video URL, or null when it has none. Kept for the session.
const known = new Map<string, string | null>();

async function videoFor(albumId: string): Promise<string | null> {
  if (known.has(albumId)) return known.get(albumId)!;
  const raw = await getAlbumUpc(albumId).catch(() => null);
  const upc = raw && /^\d{8,14}$/.test(raw) ? raw.padStart(14, "0") : null;
  const url = upc ? await signedUrl(upc) : null;
  known.set(albumId, url);
  return url;
}

export function setupMotionArtwork(page: HTMLElement): (track: SimpleTrack | null) => void {
  const container = page.querySelector<HTMLElement>(".MediaImageContainer")!;
  let video: HTMLVideoElement | null = null;
  let albumId: string | null = null;

  const still = () => !$motionArtwork.get() || reduceMotion.matches;

  const remove = () => {
    video?.remove();
    video = null;
  };

  // Paused, not removed, while floating: the window is too small to see it.
  const pauseIfHidden = () => {
    if (!video) return;
    if (isFloating() || document.hidden) video.pause();
    else void video.play().catch(() => undefined);
  };
  onFloatingChange(pauseIfHidden);
  document.addEventListener("visibilitychange", pauseIfHidden);

  async function show(id: string): Promise<void> {
    const url = await videoFor(id);
    if (!url || id !== albumId || still()) return;
    const v = document.createElement("video");
    v.className = "sl-motion-art";
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.autoplay = true;
    v.setAttribute("aria-hidden", "true");
    v.addEventListener("playing", () => v.classList.add("visible"), { once: true });
    v.addEventListener("error", () => {
      // An expired signature or no file: back to the still cover, and ask again next time.
      known.delete(id);
      if (video === v) remove();
    });
    v.src = url;
    remove();
    video = v;
    container.appendChild(v);
    pauseIfHidden();
  }

  const update = (track: SimpleTrack | null) => {
    const id = track?.albumId ?? null;
    if (id === albumId) return;
    albumId = id;
    remove();
    if (id && !still()) void show(id);
  };

  const recheck = () => {
    const id = albumId;
    albumId = null;
    update(id ? ({ albumId: id } as SimpleTrack) : null);
  };
  $motionArtwork.listen(recheck);
  reduceMotion.addEventListener("change", recheck);

  return update;
}
