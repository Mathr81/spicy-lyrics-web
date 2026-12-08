// Thin Spotify Web API client used for search, reading playback state (Connect
// mirror mode) and transferring/controlling playback.
import { getAccessToken } from "./auth.ts";

const BASE = "https://api.spotify.com/v1";

async function req(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await getAccessToken();
  if (!token) throw new Error("Not authenticated");
  return fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
}

export interface SimpleTrack {
  uri: string;
  id: string;
  name: string;
  artists: { name: string; uri: string; type: "artist" }[];
  cover: string | null;
  /** The smallest cover, for lists. Only on tracks read from the Web API. */
  thumb?: string | null;
  durationMs: number;
  /** The album's id, for its animated cover. Only on tracks read from the Web API. */
  albumId?: string | null;
}

function coverFrom(images: { url: string; width: number }[] | undefined): string | null {
  if (!images || images.length === 0) return null;
  // Largest first is Spotify's default order.
  return images[0].url;
}

function toSimpleTrack(item: any): SimpleTrack {
  return {
    uri: item.uri,
    id: item.id,
    name: item.name,
    artists: (item.artists ?? []).map((a: any) => ({
      name: a.name,
      uri: a.uri,
      type: "artist" as const,
    })),
    cover: coverFrom(item.album?.images),
    thumb: item.album?.images?.at(-1)?.url ?? null,
    durationMs: item.duration_ms ?? 0,
    albumId: item.album?.id ?? null,
  };
}

/** An album, playlist or artist: something to play as a whole. */
export interface SimpleContext {
  uri: string;
  name: string;
  /** Who made it, or what it is ("Artiste"). */
  detail: string;
  thumb: string | null;
}

export interface SearchResults {
  tracks: SimpleTrack[];
  albums: SimpleContext[];
  playlists: SimpleContext[];
  artists: SimpleContext[];
}

const thumbOf = (images: { url: string }[] | undefined) => images?.at(-1)?.url ?? null;

export async function search(query: string): Promise<SearchResults> {
  const empty = { tracks: [], albums: [], playlists: [], artists: [] };
  if (!query.trim()) return empty;
  const res = await req(
    `/search?type=track,album,playlist,artist&limit=10&q=${encodeURIComponent(query)}`
  );
  if (!res.ok) throw new Error(`Search failed: ${res.status}`);
  const json = await res.json();
  // Spotify leaves null holes in these lists (removed or hidden items).
  const items = (key: string) => (json[key]?.items ?? []).filter(Boolean);
  return {
    tracks: items("tracks").map(toSimpleTrack),
    albums: items("albums").map((a: any) => ({
      uri: a.uri,
      name: a.name,
      detail: (a.artists ?? []).map((x: any) => x.name).join(", "),
      thumb: thumbOf(a.images),
    })),
    playlists: items("playlists").map((p: any) => ({
      uri: p.uri,
      name: p.name,
      detail: p.owner?.display_name ?? "Playlist",
      thumb: thumbOf(p.images),
    })),
    artists: items("artists").map((a: any) => ({
      uri: a.uri,
      name: a.name,
      detail: "Artiste",
      thumb: thumbOf(a.images),
    })),
  };
}

/** GET /me/player/recently-played. Needs user-read-recently-played. */
export async function getRecentlyPlayed(): Promise<SimpleTrack[]> {
  const res = await req("/me/player/recently-played?limit=20");
  if (!res.ok) throw new Error(`Recently played failed: ${res.status}`);
  const json = await res.json();
  // The same track played twice in a row is one entry here.
  const seen = new Set<string>();
  return (json.items ?? [])
    .map((i: any) => i?.track)
    .filter((t: any) => t?.uri && !seen.has(t.uri) && seen.add(t.uri))
    .map(toSimpleTrack);
}

/** GET /me/tracks — the Liked Songs. Needs user-library-read. */
export async function getLikedTracks(): Promise<SimpleTrack[]> {
  const res = await req("/me/tracks?limit=30");
  if (!res.ok) throw new Error(`Liked tracks failed: ${res.status}`);
  const json = await res.json();
  return (json.items ?? []).map((i: any) => i?.track).filter(Boolean).map(toSimpleTrack);
}

/** The name of an album, playlist or artist, from its URI. Null when Spotify won't say. */
export async function getContextName(uri: string): Promise<string | null> {
  const [, type, id] = uri.split(":");
  const path =
    type === "playlist"
      ? `/playlists/${id}?fields=name`
      : type === "album" || type === "artist"
        ? `/${type}s/${id}`
        : null;
  if (!path) return null;
  const res = await req(path);
  if (!res.ok) return null;
  return (await res.json())?.name ?? null;
}

/** The album's UPC, which names its animated cover. */
export async function getAlbumUpc(albumId: string): Promise<string | null> {
  const res = await req(`/albums/${albumId}`);
  if (!res.ok) return null;
  return (await res.json())?.external_ids?.upc ?? null;
}

export interface Device {
  id: string;
  name: string;
  type: string;
  isActive: boolean;
  volume: number | null;
}

/** GET /me/player/devices — the Spotify Connect devices that can play. */
export async function getDevices(): Promise<Device[]> {
  const res = await req("/me/player/devices");
  if (!res.ok) throw new Error(`Devices failed: ${res.status}`);
  const json = await res.json();
  return (json.devices ?? [])
    .filter((d: any) => d?.id && !d.is_restricted)
    .map((d: any) => ({
      id: d.id,
      name: d.name,
      type: d.type,
      isActive: !!d.is_active,
      volume: d.supports_volume === false ? null : (d.volume_percent ?? null),
    }));
}

export async function setVolume(percent: number, deviceId?: string | null): Promise<void> {
  await command(
    `/me/player/volume?volume_percent=${Math.round(percent)}${onDevice(deviceId, "&")}`
  );
}

/** Play an album, playlist or artist from its start. */
export async function playContext(uri: string, deviceId?: string | null): Promise<void> {
  await command(`/me/player/play${onDevice(deviceId, "?")}`, {
    method: "PUT",
    body: JSON.stringify({ context_uri: uri }),
  });
}

/** GET /me — the account's display name, for Settings. */
export async function getProfile(): Promise<{ name: string; premium: boolean } | null> {
  const res = await req("/me");
  if (!res.ok) return null;
  const json = await res.json();
  return { name: json.display_name || json.id, premium: json.product === "premium" };
}

export type RepeatMode = "off" | "context" | "track";

export interface PlaybackSnapshot {
  isPlaying: boolean;
  progressMs: number;
  track: SimpleTrack | null;
  deviceName: string | null;
  deviceId: string | null;
  volume: number | null;
  shuffle: boolean;
  repeat: RepeatMode;
  /** What the queue plays from: an album, a playlist, an artist… */
  contextUri: string | null;
}

/** GET /me/player — the source of truth for Spotify Connect mirror mode. */
export async function getPlaybackState(): Promise<PlaybackSnapshot | null> {
  const res = await req("/me/player");
  if (res.status === 204) return null; // nothing playing
  if (!res.ok) throw new Error(`Playback state failed: ${res.status}`);
  const json = await res.json();
  if (!json || !json.item) return null;
  return {
    isPlaying: !!json.is_playing,
    progressMs: json.progress_ms ?? 0,
    track: toSimpleTrack(json.item),
    deviceName: json.device?.name ?? null,
    deviceId: json.device?.id ?? null,
    volume: json.device?.supports_volume === false ? null : (json.device?.volume_percent ?? null),
    shuffle: !!json.shuffle_state,
    repeat: (json.repeat_state ?? "off") as RepeatMode,
    contextUri: json.context?.uri ?? null,
  };
}

export async function transferPlayback(deviceId: string, play = true): Promise<void> {
  await req("/me/player", {
    method: "PUT",
    body: JSON.stringify({ device_ids: [deviceId], play }),
  });
}

/** These commands throw when Spotify refuses, with the HTTP code as `status`. */
async function command(path: string, init: RequestInit = { method: "PUT" }): Promise<void> {
  const res = await req(path, init);
  if (!res.ok) throw Object.assign(new Error(`Spotify ${res.status}`), { status: res.status });
}

// As for resume below, a command has to name the device once none is active.
const onDevice = (deviceId: string | null | undefined, sep: "?" | "&") =>
  deviceId ? `${sep}device_id=${deviceId}` : "";

/** Play this track now, in place of whatever was playing. */
export async function playTrack(uri: string, deviceId?: string | null): Promise<void> {
  await command(`/me/player/play${onDevice(deviceId, "?")}`, {
    method: "PUT",
    body: JSON.stringify({ uris: [uri] }),
  });
}

export async function addToQueue(uri: string, deviceId?: string | null): Promise<void> {
  await command(`/me/player/queue?uri=${encodeURIComponent(uri)}${onDevice(deviceId, "&")}`, {
    method: "POST",
  });
}

/**
 * GET /me/player/queue — what plays next. Read-only: the Web API can neither
 * reorder the queue nor jump to an entry.
 */
export async function getQueue(): Promise<SimpleTrack[]> {
  const res = await req("/me/player/queue");
  if (!res.ok) throw new Error(`Queue failed: ${res.status}`);
  const json = await res.json();
  return (json.queue ?? []).filter((item: any) => item?.type === "track").map(toSimpleTrack);
}

export async function pause(): Promise<void> {
  await command("/me/player/pause");
}

/**
 * Naming the device matters: a while after a pause Spotify no longer counts any
 * device as active, and a bare play is then answered 404 "no active device".
 */
export async function resume(deviceId?: string | null): Promise<void> {
  await command(`/me/player/play${onDevice(deviceId, "?")}`);
}

export async function seek(positionMs: number): Promise<void> {
  await req(`/me/player/seek?position_ms=${Math.round(positionMs)}`, { method: "PUT" });
}

export async function next(): Promise<void> {
  await req("/me/player/next", { method: "POST" });
}

export async function previous(): Promise<void> {
  await req("/me/player/previous", { method: "POST" });
}

export async function setShuffle(state: boolean): Promise<void> {
  await req(`/me/player/shuffle?state=${state}`, { method: "PUT" });
}

// state: "off" | "context" | "track"
export async function setRepeat(state: "off" | "context" | "track"): Promise<void> {
  await req(`/me/player/repeat?state=${state}`, { method: "PUT" });
}

/**
 * The three outcomes of asking for a track's audio analysis, kept apart because
 * they call for different responses: `missing` concerns one track, `unavailable`
 * means no track will ever work here.
 */
export type AudioAnalysisResult =
  | { status: "ok"; data: unknown }
  /** 403 — Spotify withdrew this endpoint for apps registered after 2024-11-27. */
  | { status: "unavailable" }
  /** 404, or a payload without the fields the animation controller reads. */
  | { status: "missing" };

/**
 * GET /v1/audio-analysis/{id} — beats, sections and loudness, which the engine's
 * BackgroundAnimationController turns into the dynamic background's speed.
 *
 * Throws on transient failures (network, 429, expired token) so the caller can
 * tell them apart from a definitive answer.
 */
export async function getAudioAnalysis(trackId: string): Promise<AudioAnalysisResult> {
  if (!trackId) return { status: "missing" };
  const res = await req(`/audio-analysis/${trackId}`);
  if (res.status === 403) return { status: "unavailable" };
  if (res.status === 404) return { status: "missing" };
  if (!res.ok) throw new Error(`Audio analysis failed: ${res.status}`);
  const json = await res.json();
  // The controller only reads these three; anything less is unusable.
  if (!json?.track || !Array.isArray(json.sections) || !Array.isArray(json.beats)) {
    return { status: "missing" };
  }
  return { status: "ok", data: json };
}

/**
 * GET /v1/tracks/{id} — the ISRC (the recording's industry-wide id) and the
 * exact duration, which is how the rhythm fallbacks find this recording in
 * MusicBrainz / AcousticBrainz. Still open to new apps, unlike audio-analysis.
 */
export async function getTrackIdentity(
  trackId: string
): Promise<{ isrc: string | null; durationMs: number } | null> {
  const res = await req(`/tracks/${trackId}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Track lookup failed: ${res.status}`);
  const json = await res.json();
  return { isrc: json?.external_ids?.isrc ?? null, durationMs: json?.duration_ms ?? 0 };
}
