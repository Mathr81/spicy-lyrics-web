// The page's side of the Android app (android/…/MainActivity.java): its
// preferences, the commands it sends (floating-window buttons, shared links,
// launcher shortcuts) and the first-run offer of the direct link with Spotify.
// Nothing here runs in a browser.
import { persistAtom } from "@src/utils/stores.ts";
import { shell } from "./native.ts";
import { panelClosed, panelOpened } from "./panels.ts";

/** Settings → "Sur l'écran verrouillé". */
export const $lockScreen = persistAtom<boolean>("web:lockScreen", true);
/** Settings → "Fenêtre flottante". */
export const $autoFloat = persistAtom<boolean>("web:autoFloat", true);
const $linkOffered = persistAtom<boolean>("web:linkOffered", false);

export type Commands = Record<string, (arg?: string) => void>;

export function initAndroid(commands: Commands): void {
  if (!shell) return;
  $lockScreen.subscribe((on) => shell.setLockScreen?.(on));
  $autoFloat.subscribe((on) => shell.setAutoFloat?.(on));
  // From the app while the page runs: `__spicyCommand("next")`.
  (window as any).__spicyCommand = (name: string, arg?: string) => commands[name]?.(arg);
  // From the app at launch, before the page could listen: `?cmd=music`.
  const url = new URL(window.location.href);
  const cmd = url.searchParams.get("cmd");
  if (cmd) {
    const arg = url.searchParams.get("arg") ?? undefined;
    url.searchParams.delete("cmd");
    url.searchParams.delete("arg");
    window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
    commands[cmd]?.(arg);
  }
}

/**
 * Once, after login: the direct link is the app's best feature (instant sync and
 * buttons) and sits behind a system permission nobody would find on their own.
 */
export function offerLink(): void {
  if (!shell?.linkGranted || !shell.requestLink || shell.linkGranted() || $linkOffered.get()) return;
  $linkOffered.set(true);

  const overlay = document.createElement("div");
  overlay.className = "sl-settings-overlay";
  overlay.innerHTML = `
    <div class="sl-settings-card sl-offer" role="dialog" aria-modal="true" aria-labelledby="sl-offer-title">
      <h2 class="sl-settings-title" id="sl-offer-title">Synchro instantanée</h2>
      <p class="sl-offer-text">Avec le lien direct, l'app suit Spotify sur ce téléphone sans délai : les paroles collent au son et les boutons répondent tout de suite.</p>
      <p class="sl-offer-text sl-offer-small">Android l'appelle « accès aux notifications ». L'app n'en lit aucune : elle ne regarde que la lecture de Spotify.</p>
      <div class="sl-offer-actions">
        <button class="sl-settings-reset" type="button" data-later>Plus tard</button>
        <button class="sl-login-btn" type="button" data-grant>Activer</button>
      </div>
    </div>`;
  const close = () => {
    overlay.remove();
    panelClosed(overlay);
  };
  overlay.querySelector("[data-later]")!.addEventListener("click", close);
  overlay.querySelector("[data-grant]")!.addEventListener("click", () => {
    close();
    shell.requestLink?.();
  });
  document.body.appendChild(overlay);
  panelOpened(overlay, close);
}
