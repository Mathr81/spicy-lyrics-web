// Apple Music's phone transport: scrubber, elapsed and remaining time, and the
// three buttons, under the lyrics. Part of the Apple Music view and only shown
// in its compact layout (styles.css). The layout and the glyphs are those of
// AMLL's player (packages/react-full, AGPL-3.0).
import { PageContainer } from "../shim/PageView.ts";
import { SpotifyPlayer, isPlaying } from "../shim/SpotifyPlayer.ts";
import { togglePlay, skipNext, skipPrev, seekTo } from "../spotify/player.ts";
import { fmt } from "../mediabox.ts";

const REWIND = `<svg viewBox="0 0 134 134" fill="currentColor" aria-hidden="true"><path d="M72 60.0717C68.062 62.3453 66.0931 63.4821 65.4323 64.9662C64.8559 66.2608 64.8559 67.7391 65.4323 69.0336C66.0931 70.5177 68.062 71.6545 72 73.9281L93 86.0525C96.938 88.326 98.9069 89.4628 100.523 89.293C101.932 89.1449 103.212 88.4057 104.045 87.2593C105 85.945 105 83.6714 105 79.1243V54.8755C105 50.3284 105 48.0548 104.045 46.7405C103.212 45.5941 101.932 44.8549 100.523 44.7068C98.9069 44.537 96.938 45.6738 93 47.9473L72 60.0717Z"/><path d="M32 60.0717C28.062 62.3453 26.0931 63.4821 25.4323 64.9662C24.8559 66.2608 24.8559 67.7391 25.4323 69.0336C26.0931 70.5177 28.062 71.6545 32 73.9281L53 86.0525C56.938 88.326 58.9069 89.4628 60.5226 89.293C61.9319 89.1449 63.2122 88.4057 64.0451 87.2593C65 85.945 65 83.6714 65 79.1243V54.8755C65 50.3284 65 48.0548 64.0451 46.7405C63.2122 45.5941 61.9319 44.8549 60.5226 44.7068C58.9069 44.537 56.938 45.6738 53 47.9473L32 60.0717Z"/></svg>`;
const FORWARD = `<svg viewBox="0 0 134 134" fill="currentColor" aria-hidden="true"><path d="M62 60.0717C65.938 62.3453 67.9069 63.4821 68.5677 64.9662C69.1441 66.2608 69.1441 67.7391 68.5677 69.0336C67.9069 70.5177 65.938 71.6545 62 73.9281L41 86.0525C37.062 88.326 35.0931 89.4628 33.4774 89.293C32.0681 89.1449 30.7878 88.4057 29.9549 87.2593C29 85.945 29 83.6714 29 79.1243V54.8755C29 50.3284 29 48.0548 29.9549 46.7405C30.7878 45.5941 32.0681 44.8549 33.4774 44.7068C35.0931 44.537 37.062 45.6738 41 47.9473L62 60.0717Z"/><path d="M102 60.0717C105.938 62.3453 107.907 63.4821 108.568 64.9662C109.144 66.2608 109.144 67.7391 108.568 69.0336C107.907 70.5177 105.938 71.6545 102 73.9281L81 86.0525C77.062 88.326 75.0931 89.4628 73.4774 89.293C72.0681 89.1449 70.7878 88.4057 69.9549 87.2593C69 85.945 69 83.6714 69 79.1243V54.8755C69 50.3284 69 48.0548 69.9549 46.7405C70.7878 45.5941 72.0681 44.8549 73.4774 44.7068C75.0931 44.537 77.062 45.6738 81 47.9473L102 60.0717Z"/></svg>`;
const PLAY = `<svg viewBox="0 0 38 38" fill="currentColor" aria-hidden="true"><path d="M5.80762 32.4896V5.4925C5.80762 4.305 6.12305 3.41438 6.75391 2.82063C7.38477 2.22688 8.13932 1.93 9.01758 1.93C9.78451 1.93 10.5391 2.14029 11.2812 2.56086L33.7324 15.6605C34.5859 16.1553 35.223 16.6562 35.6436 17.1634C36.0641 17.6582 36.2744 18.2705 36.2744 19.0003C36.2744 19.7054 36.0641 20.3177 35.6436 20.8372C35.223 21.3444 34.5859 21.8392 33.7324 22.3216L11.2812 35.4212C10.5391 35.8542 9.78451 36.0706 9.01758 36.0706C8.13932 36.0706 7.38477 35.7676 6.75391 35.1614C6.12305 34.5677 5.80762 33.6771 5.80762 32.4896Z"/></svg>`;
const PAUSE = `<svg viewBox="0 0 38 38" fill="currentColor" aria-hidden="true"><path d="M8.46953 37C7.37801 37 6.56603 36.7271 6.03359 36.1814C5.51445 35.6489 5.25488 34.8502 5.25488 33.7854V4.21464C5.25488 3.14975 5.52111 2.35108 6.05355 1.81864C6.59931 1.27288 7.40463 1 8.46953 1H13.3813C14.4329 1 15.2249 1.27288 15.7574 1.81864C16.3031 2.35108 16.576 3.14975 16.576 4.21464V33.7854C16.576 34.8502 16.3031 35.6489 15.7574 36.1814C15.2249 36.7271 14.4329 37 13.3813 37H8.46953ZM24.6426 37C23.5644 37 22.759 36.7271 22.2266 36.1814C21.6942 35.6489 21.4279 34.8502 21.4279 33.7854V4.21464C21.4279 3.14975 21.6942 2.35108 22.2266 1.81864C22.7724 1.27288 23.5777 1 24.6426 1H29.5544C30.6193 1 31.4179 1.27288 31.9504 1.81864C32.4828 2.35108 32.7491 3.14975 32.7491 4.21464V33.7854C32.7491 34.8502 32.4828 35.6489 31.9504 36.1814C31.4179 36.7271 30.6193 37 29.5544 37H24.6426Z"/></svg>`;

let bar: HTMLElement | null = null;

/** Add the transport to the page. Idempotent. */
export function mountAppleTransport(): void {
  const box = PageContainer?.querySelector<HTMLElement>(".ContentBox");
  if (bar || !box) return;

  bar = document.createElement("div");
  bar.className = "sl-apple-transport";
  bar.innerHTML = `
    <div class="sl-apple-scrub" role="slider" tabindex="0" aria-label="Position" aria-valuemin="0">
      <div class="sl-apple-track"><div class="sl-apple-fill"></div></div>
    </div>
    <div class="sl-apple-times"><span></span><span></span></div>
    <div class="sl-apple-buttons">
      <button type="button" aria-label="Précédent">${REWIND}</button>
      <button type="button" class="sl-apple-play" aria-label="Lecture"></button>
      <button type="button" aria-label="Suivant">${FORWARD}</button>
    </div>`;
  box.appendChild(bar);

  const scrub = bar.querySelector<HTMLElement>(".sl-apple-scrub")!;
  const fill = bar.querySelector<HTMLElement>(".sl-apple-fill")!;
  const [elapsed, remaining] = bar.querySelectorAll<HTMLElement>(".sl-apple-times span");
  const [prev, play, next] = bar.querySelectorAll<HTMLButtonElement>("button");

  prev.addEventListener("click", () => void skipPrev());
  play.addEventListener("click", () => void togglePlay());
  next.addEventListener("click", () => void skipNext());

  const show = (fraction: number) => {
    const duration = SpotifyPlayer.GetDuration();
    fill.style.transform = `scaleX(${fraction})`;
    elapsed.textContent = fmt(fraction * duration);
    remaining.textContent = `-${fmt((1 - fraction) * duration)}`;
  };

  // The whole row is the target, not the few pixels of the bar.
  let seeking = false;
  const at = (e: PointerEvent) => {
    const rect = scrub.getBoundingClientRect();
    return Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
  };
  const stop = () => {
    seeking = false;
    scrub.classList.remove("sl-seeking");
  };
  scrub.addEventListener("pointerdown", (e) => {
    seeking = true;
    scrub.classList.add("sl-seeking");
    scrub.setPointerCapture(e.pointerId);
    show(at(e));
  });
  scrub.addEventListener("pointermove", (e) => {
    if (seeking) show(at(e));
  });
  scrub.addEventListener("pointerup", (e) => {
    if (!seeking) return;
    stop();
    void seekTo(at(e) * SpotifyPlayer.GetDuration());
  });
  scrub.addEventListener("pointercancel", stop);
  scrub.addEventListener("keydown", (e) => {
    const duration = SpotifyPlayer.GetDuration();
    const pos = SpotifyPlayer.GetPosition();
    const to: Record<string, number> = {
      ArrowLeft: pos - 5000,
      ArrowRight: pos + 5000,
      PageDown: pos - 30_000,
      PageUp: pos + 30_000,
      Home: 0,
      End: duration - 1000,
    };
    if (!(e.key in to) || duration <= 0) return;
    e.preventDefault();
    void seekTo(Math.max(0, Math.min(duration, to[e.key])));
  });

  let wasPlaying: boolean | null = null;
  setInterval(() => {
    // Laid out only in the compact Apple Music layout; idle everywhere else.
    if (!bar?.offsetParent) return;
    const playing = isPlaying();
    if (playing !== wasPlaying) {
      wasPlaying = playing;
      play.innerHTML = playing ? PAUSE : PLAY;
      play.setAttribute("aria-label", playing ? "Pause" : "Lecture");
    }
    if (seeking) return;
    const duration = SpotifyPlayer.GetDuration();
    const position = SpotifyPlayer.GetPosition();
    show(duration > 0 ? Math.min(1, position / duration) : 0);
    scrub.setAttribute("aria-valuemax", String(Math.round(duration / 1000)));
    scrub.setAttribute("aria-valuenow", String(Math.round(position / 1000)));
    scrub.setAttribute("aria-valuetext", `${fmt(position)} sur ${fmt(duration)}`);
  }, 250);
}
