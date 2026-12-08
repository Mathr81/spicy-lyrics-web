// The devices panel: where Spotify plays (Spotify Connect), moving it, and the
// volume. "Ce navigateur" is the Web Playback SDK, offered where it works.
import { SDK_SUPPORTED } from "./config.ts";
import { getDevices, type Device } from "./spotify/api.ts";
import {
  THIS_BROWSER,
  enableSdkPlayback,
  getMode,
  getSnapshot,
  moveTo,
  onUpdate,
  setVolume,
} from "./spotify/player.ts";
import { panelClosed, panelOpened } from "./panels.ts";

export interface DevicesHandle {
  open: () => void;
}

const TYPE_LABEL: Record<string, string> = {
  Computer: "Ordinateur",
  Smartphone: "Téléphone",
  Tablet: "Tablette",
  Speaker: "Enceinte",
  TV: "Télévision",
  CastVideo: "Chromecast",
  CastAudio: "Chromecast",
  Automobile: "Voiture",
  GameConsole: "Console",
};

export function setupDevices(onStatus: (text: string, kind?: "info" | "error") => void): DevicesHandle {
  const overlay = document.createElement("div");
  overlay.className = "sl-settings-overlay sl-devices";
  overlay.hidden = true;
  overlay.innerHTML = `
    <div class="sl-settings-card" role="dialog" aria-modal="true" aria-labelledby="sl-devices-title">
      <div class="sl-panel-head">
        <h2 class="sl-settings-title" id="sl-devices-title">Appareils</h2>
        <button class="sl-panel-x" type="button" aria-label="Fermer">✕</button>
      </div>
      <div class="sl-volume" hidden>
        <label class="sl-settings-label" for="sl-volume-range">Volume</label>
        <input class="sl-settings-range" id="sl-volume-range" type="range" min="0" max="100" step="1">
        <span class="sl-settings-value"></span>
      </div>
      <div class="sl-music-label" aria-live="polite"></div>
      <div class="sl-music-list" role="list"></div>
    </div>`;
  document.body.appendChild(overlay);

  const card = overlay.querySelector<HTMLElement>(".sl-settings-card")!;
  const list = overlay.querySelector<HTMLElement>(".sl-music-list")!;
  const label = overlay.querySelector<HTMLElement>(".sl-music-label")!;
  const volumeRow = overlay.querySelector<HTMLElement>(".sl-volume")!;
  const volume = overlay.querySelector<HTMLInputElement>("#sl-volume-range")!;
  const volumeValue = volumeRow.querySelector<HTMLElement>(".sl-settings-value")!;

  const close = () => {
    if (overlay.hidden) return;
    overlay.hidden = true;
    panelClosed(overlay);
  };
  overlay.querySelector(".sl-panel-x")!.addEventListener("click", close);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });

  // Sent once the slider rests, not on every step: each is a Web API call.
  let volumeTimer: number | undefined;
  volume.addEventListener("input", () => {
    volumeValue.textContent = `${volume.value} %`;
    window.clearTimeout(volumeTimer);
    volumeTimer = window.setTimeout(() => {
      setVolume(Number(volume.value)).catch(() =>
        onStatus("Cet appareil n'accepte pas le réglage du volume.", "error")
      );
    }, 200);
  });

  const syncVolume = () => {
    const v = getSnapshot().volume;
    volumeRow.hidden = v === null;
    if (v === null || document.activeElement === volume) return;
    volume.value = String(v);
    volumeValue.textContent = `${v} %`;
  };
  onUpdate(syncVolume);

  function row(name: string, detail: string, active: boolean, choose: () => Promise<void>): HTMLElement {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "sl-device-row";
    b.setAttribute("role", "listitem");
    if (active) b.setAttribute("aria-current", "true");
    const text = document.createElement("span");
    text.className = "sl-music-text";
    const n = document.createElement("span");
    n.className = "sl-music-name";
    n.textContent = name;
    const d = document.createElement("span");
    d.className = "sl-music-artists";
    d.textContent = active ? `${detail} · en lecture` : detail;
    text.append(n, d);
    b.appendChild(text);
    b.addEventListener("click", () => {
      if (active) return;
      b.disabled = true;
      label.textContent = `Passage sur ${name}…`;
      choose().then(
        () => {
          label.textContent = "";
          close();
        },
        () => {
          b.disabled = false;
          label.textContent = `${name} n'a pas répondu. Ouvre Spotify dessus, puis réessaie.`;
        }
      );
    });
    return b;
  }

  async function refresh(): Promise<void> {
    label.textContent = "Recherche des appareils…";
    let devices: Device[] = [];
    try {
      devices = await getDevices();
    } catch {
      label.textContent = "Spotify est injoignable. Vérifie ta connexion.";
      list.replaceChildren();
      return;
    }
    const inTab = getMode() === "sdk";
    const rows = devices
      .filter((d) => d.name !== "Spicy Lyrics (Web)")
      .map((d) =>
        row(d.name, TYPE_LABEL[d.type] ?? d.type, d.isActive && !inTab, () => moveTo(d.id))
      );
    if (SDK_SUPPORTED) {
      rows.unshift(
        row(THIS_BROWSER, "Écouter ici (Premium)", inTab, async () => {
          if (!(await enableSdkPlayback())) throw new Error("sdk");
        })
      );
    }
    label.textContent = rows.length
      ? ""
      : "Aucun appareil. Ouvre Spotify sur ton téléphone ou ton ordinateur.";
    list.replaceChildren(...rows);
  }

  return {
    open() {
      overlay.hidden = false;
      syncVolume();
      void refresh();
      panelOpened(overlay, close, { focus: card.querySelector<HTMLElement>(".sl-panel-x") });
    },
  };
}
