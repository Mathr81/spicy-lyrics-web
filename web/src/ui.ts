// Minimal chrome: a centered login card when logged out, and an unobtrusive
// status line. Playback, view and panel controls live on the cover (mediabox.ts).
import { SDK_SUPPORTED } from "./config.ts";
import { shell } from "./native.ts";

export interface ShellCallbacks {
  onLogin: () => void;
}

export type StatusKind = "info" | "error";

export interface ShellHandle {
  setLoggedIn: (v: boolean) => void;
  /** Info fades after a while; an error stays until tapped or replaced. */
  setStatus: (text: string, kind?: StatusKind) => void;
  /** The browser half of a login the Android app started (auth.ts returnToApp). */
  showReturnToApp: (link: string) => void;
}

const INFO_MS = 6000;

export function renderShell(root: HTMLElement, cb: ShellCallbacks): ShellHandle {
  const login = document.createElement("div");
  login.className = "sl-login-overlay";
  // Premium is only needed to listen in this tab; the Android app and phones
  // always follow another device.
  const premiumNote = SDK_SUPPORTED
    ? "Écouter dans ce navigateur demande Spotify Premium. Sans Premium, les paroles suivent ce qui joue sur ton téléphone ou ton ordinateur."
    : "Les paroles suivent ce qui joue sur Spotify, sur cet appareil ou un autre.";
  login.innerHTML = `
    <div class="sl-login-card">
      <div class="sl-login-title" translate="no">Spicy Lyrics</div>
      <p class="sl-login-lead">Les paroles de Spotify, synchronisées mot par mot.</p>
      <button class="sl-login-btn" type="button">Se connecter à Spotify</button>
      <p class="sl-login-note"></p>
      ${shell ? "" : `<a class="sl-login-demo" href="?demo">Voir une démo sans compte</a>`}
    </div>
  `;
  login.querySelector<HTMLElement>(".sl-login-note")!.textContent = premiumNote;
  login.hidden = true; // shown only when we know the user is logged out
  root.appendChild(login);
  const loginButton = login.querySelector<HTMLButtonElement>(".sl-login-btn")!;
  loginButton.addEventListener("click", () => {
    loginButton.disabled = true;
    loginButton.textContent = "Connexion…";
    cb.onLogin();
    // In the Android app the login opens in the browser and this page stays:
    // give the button back for when the user returns without finishing.
    window.setTimeout(() => {
      loginButton.disabled = false;
      loginButton.textContent = "Se connecter à Spotify";
    }, 4000);
  });

  const status = document.createElement("div");
  status.className = "sl-status";
  status.setAttribute("role", "status");
  root.appendChild(status);
  status.addEventListener("click", () => status.classList.remove("visible"));

  let statusTimer: number | undefined;

  return {
    setLoggedIn(v) {
      login.hidden = v;
    },
    setStatus(text, kind = "info") {
      status.textContent = text;
      status.classList.toggle("visible", !!text);
      status.classList.toggle("error", kind === "error");
      window.clearTimeout(statusTimer);
      if (text && kind === "info") {
        statusTimer = window.setTimeout(() => status.classList.remove("visible"), INFO_MS);
      }
    },
    showReturnToApp(link) {
      login.hidden = false;
      const card = login.querySelector<HTMLElement>(".sl-login-card")!;
      card.innerHTML = `
        <div class="sl-login-title" translate="no">Spicy Lyrics</div>
        <p class="sl-login-lead">Connexion presque terminée.</p>
        <a class="sl-login-btn" href="">Revenir à l'app</a>`;
      card.querySelector<HTMLAnchorElement>("a")!.href = link;
      // A browser may follow this without a tap; the button is for one that won't.
      window.location.href = link;
    },
  };
}
