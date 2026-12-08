// The music panel: what plays next, what played lately, the Liked Songs, and a
// search to play or queue something else — the reasons there were to leave
// for the Spotify app.
//
// With the search box empty it lists the queue and the library; typing replaces
// that with results. The queue is read-only because the Web API offers nothing
// else: it can neither reorder it nor jump to an entry.
import {
  getContextName,
  getLikedTracks,
  getQueue,
  getRecentlyPlayed,
  search,
  type SimpleContext,
  type SimpleTrack,
} from "./spotify/api.ts";
import { getSnapshot, onUpdate, play, playContext, queueTrack } from "./spotify/player.ts";
import { hasScope, login } from "./spotify/auth.ts";
import { panelClosed, panelOpened } from "./panels.ts";

const SEARCH_DELAY_MS = 300;
const LIBRARY_SCOPES = ["user-read-recently-played", "user-library-read"];

export interface MusicHandle {
  open: (opts?: { search?: boolean }) => void;
}

export function setupMusic(): MusicHandle {
  const overlay = document.createElement("div");
  overlay.className = "sl-settings-overlay sl-music";
  overlay.hidden = true;
  overlay.innerHTML = `
    <div class="sl-settings-card" role="dialog" aria-modal="true" aria-labelledby="sl-music-title">
      <div class="sl-panel-head">
        <h2 class="sl-settings-title" id="sl-music-title">Musique</h2>
        <a class="sl-settings-reset" target="_blank" rel="noopener">Ouvrir dans Spotify</a>
        <button class="sl-panel-x" type="button" aria-label="Fermer">✕</button>
      </div>
      <input class="sl-music-search" type="search" enterkeyhint="search" autocomplete="off"
        spellcheck="false" name="sl-music-search"
        placeholder="Titre, album, artiste, playlist…" aria-label="Rechercher">
      <div class="sl-music-label" aria-live="polite"></div>
      <div class="sl-music-list"></div>
    </div>`;
  document.body.appendChild(overlay);

  const input = overlay.querySelector<HTMLInputElement>(".sl-music-search")!;
  const label = overlay.querySelector<HTMLElement>(".sl-music-label")!;
  const list = overlay.querySelector<HTMLElement>(".sl-music-list")!;
  const spotifyLink = overlay.querySelector<HTMLAnchorElement>("a")!;

  const close = () => {
    if (overlay.hidden) return;
    overlay.hidden = true;
    panelClosed(overlay);
  };
  overlay.querySelector(".sl-panel-x")!.addEventListener("click", close);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });

  /** Cover, title and detail. Text goes in as text: it is Spotify's, not ours. */
  function describe(into: HTMLElement, thumb: string | null | undefined, title: string, detail: string): void {
    const cover = document.createElement("img");
    cover.className = "sl-music-cover";
    cover.alt = "";
    cover.loading = "lazy";
    cover.width = 44;
    cover.height = 44;
    if (thumb) cover.src = thumb;
    const text = document.createElement("span");
    text.className = "sl-music-text";
    const name = document.createElement("span");
    name.className = "sl-music-name";
    name.textContent = title;
    const sub = document.createElement("span");
    sub.className = "sl-music-artists";
    sub.textContent = detail;
    text.append(name, sub);
    into.append(cover, text);
  }

  const artistsOf = (t: SimpleTrack) => t.artists.map((a) => a.name).join(", ");

  const refused = () => {
    label.textContent = "Spotify n'a pas pris la commande. Vérifie qu'un appareil est ouvert (bouton Appareils).";
  };

  /** A track: tap plays it, + queues it. */
  function trackRow(track: SimpleTrack): HTMLElement {
    const row = document.createElement("div");
    row.className = "sl-music-row";
    const playButton = document.createElement("button");
    playButton.type = "button";
    playButton.className = "sl-music-play";
    playButton.setAttribute("aria-label", `Lire ${track.name}, ${artistsOf(track)}`);
    describe(playButton, track.thumb ?? track.cover, track.name, artistsOf(track));
    // Closed on success: the point of playing it is to read its lyrics.
    playButton.addEventListener("click", () => play(track.uri).then(close, refused));
    const add = document.createElement("button");
    add.type = "button";
    add.className = "sl-music-add";
    add.textContent = "+";
    add.title = "Ajouter à la file d'attente";
    add.setAttribute("aria-label", `Ajouter ${track.name} à la file d'attente`);
    add.addEventListener("click", () => {
      queueTrack(track.uri).then(() => {
        add.textContent = "✓";
        add.disabled = true;
        add.setAttribute("aria-label", `${track.name} ajouté à la file d'attente`);
      }, refused);
    });
    row.append(playButton, add);
    return row;
  }

  /** An album, playlist or artist: tap plays it from the start. */
  function contextRow(context: SimpleContext): HTMLElement {
    const row = document.createElement("div");
    row.className = "sl-music-row";
    const b = document.createElement("button");
    b.type = "button";
    b.className = "sl-music-play";
    b.setAttribute("aria-label", `Lire ${context.name}, ${context.detail}`);
    describe(b, context.thumb, context.name, context.detail);
    b.addEventListener("click", () => playContext(context.uri).then(close, refused));
    row.appendChild(b);
    return row;
  }

  /** The queue, read-only. */
  function queueRow(track: SimpleTrack): HTMLElement {
    const row = document.createElement("div");
    row.className = "sl-music-row sl-music-static";
    describe(row, track.thumb ?? track.cover, track.name, artistsOf(track));
    return row;
  }

  function heading(text: string): HTMLElement {
    const h = document.createElement("h3");
    h.className = "sl-music-heading";
    h.textContent = text;
    return h;
  }

  function note(text: string): HTMLElement {
    const p = document.createElement("p");
    p.className = "sl-music-empty";
    p.textContent = text;
    return p;
  }

  async function library(): Promise<HTMLElement[]> {
    const contextUri = getSnapshot().contextUri;
    const [queue, contextName] = await Promise.all([
      getQueue(),
      contextUri ? getContextName(contextUri).catch(() => null) : null,
    ]);
    const out: HTMLElement[] = [heading(contextName ? `À suivre · ${contextName}` : "À suivre")];
    out.push(...(queue.length ? queue.slice(0, 20).map(queueRow) : [note("La file d'attente est vide.")]));

    if (!LIBRARY_SCOPES.every(hasScope)) {
      // Sessions from before these permissions were asked for.
      const p = note("Tes titres récents et likés demandent de te reconnecter une fois. ");
      p.className = "sl-music-reauth";
      const b = document.createElement("button");
      b.type = "button";
      b.className = "sl-settings-reset";
      b.textContent = "Se reconnecter";
      b.addEventListener("click", () => void login());
      p.appendChild(b);
      out.push(p);
      return out;
    }
    const [recent, liked] = await Promise.all([
      getRecentlyPlayed().catch(() => []),
      getLikedTracks().catch(() => []),
    ]);
    if (recent.length) out.push(heading("Écoutés récemment"), ...recent.slice(0, 10).map(trackRow));
    if (liked.length) out.push(heading("Titres likés"), ...liked.map(trackRow));
    return out;
  }

  async function results(query: string): Promise<HTMLElement[]> {
    const r = await search(query);
    const out: HTMLElement[] = [];
    if (r.tracks.length) out.push(heading("Titres"), ...r.tracks.map(trackRow));
    if (r.artists.length) out.push(heading("Artistes"), ...r.artists.slice(0, 4).map(contextRow));
    if (r.albums.length) out.push(heading("Albums"), ...r.albums.slice(0, 6).map(contextRow));
    if (r.playlists.length) out.push(heading("Playlists"), ...r.playlists.slice(0, 6).map(contextRow));
    return out;
  }

  // Answers arrive out of order while typing; only the latest request counts.
  let request = 0;
  async function refresh(): Promise<void> {
    const mine = ++request;
    const query = input.value.trim();
    if (!list.childElementCount) label.textContent = "Chargement…";
    try {
      const rows = query ? await results(query) : await library();
      if (mine !== request) return;
      label.textContent = query && !rows.length ? "Aucun résultat." : "";
      list.replaceChildren(...rows);
    } catch {
      if (mine !== request) return;
      label.textContent = "Spotify est injoignable. Vérifie ta connexion, puis rouvre ce panneau.";
      list.replaceChildren();
    }
  }

  let typing: number | undefined;
  input.addEventListener("input", () => {
    window.clearTimeout(typing);
    typing = window.setTimeout(() => void refresh(), SEARCH_DELAY_MS);
  });

  // The queue moves on with the music.
  let shownFor: string | null = null;
  onUpdate((snap) => {
    const uri = snap.track?.uri ?? null;
    if (uri === shownFor) return;
    shownFor = uri;
    if (!overlay.hidden && !input.value.trim()) void refresh();
  });

  return {
    open(opts = {}) {
      const id = getSnapshot().track?.id;
      spotifyLink.href = id ? `https://open.spotify.com/track/${id}` : "https://open.spotify.com/";
      input.value = "";
      label.textContent = "";
      list.replaceChildren();
      overlay.hidden = false;
      void refresh();
      // panels.ts focuses the search where there's a keyboard; the / shortcut
      // asks for it anyway.
      panelOpened(overlay, close, { focus: input });
      if (opts.search) input.focus();
    },
  };
}
