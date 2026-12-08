// "À suivre": for the last stretch of a song, the next track in the queue sits
// at the bottom of the lyrics. Display only, like the queue it reads.
import { persistAtom } from "@src/utils/stores.ts";
import { SpotifyPlayer } from "./shim/SpotifyPlayer.ts";
import { getQueue, type SimpleTrack } from "./spotify/api.ts";

/** Settings → "Carte « À suivre »". */
export const $nextUp = persistAtom<boolean>("web:nextUp", true);

// Shown once this little of the song is left.
const SHOW_WITHIN_MS = 30_000;
const TICK_MS = 1000;

export function setupNextUp(page: HTMLElement): void {
  const card = document.createElement("div");
  card.className = "sl-nextup";
  card.setAttribute("aria-hidden", "true");
  card.innerHTML = `
    <img class="sl-nextup-cover" alt="" width="40" height="40">
    <span class="sl-nextup-text">
      <span class="sl-nextup-label">À suivre</span>
      <span class="sl-nextup-name"></span>
    </span>`;
  page.querySelector(".ContentBox")!.appendChild(card);
  const cover = card.querySelector("img")!;
  const name = card.querySelector<HTMLElement>(".sl-nextup-name")!;

  // One queue read per track, the first time the end comes near.
  let askedFor: string | null = null;
  let next: SimpleTrack | null = null;

  const show = (on: boolean) => card.classList.toggle("visible", on);

  setInterval(() => {
    const uri = SpotifyPlayer.GetUri();
    const left = SpotifyPlayer.GetDuration() - SpotifyPlayer.GetPosition();
    const due = $nextUp.get() && !!uri && left > 0 && left < SHOW_WITHIN_MS;
    if (!due) {
      show(false);
      return;
    }
    if (askedFor !== uri) {
      askedFor = uri;
      next = null;
      void getQueue()
        .then((queue) => {
          if (askedFor !== uri) return;
          next = queue[0] ?? null;
          if (!next) return;
          name.textContent = `${next.name} · ${next.artists.map((a) => a.name).join(", ")}`;
          if (next.thumb ?? next.cover) cover.src = (next.thumb ?? next.cover)!;
        })
        .catch(() => undefined);
    }
    show(!!next);
  }, TICK_MS);
}
