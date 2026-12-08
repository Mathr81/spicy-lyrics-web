// Keyboard shortcuts, and the panel that lists them (? or Settings → Raccourcis).
// Letters are read from e.key, so they follow the layout printed on the keys
// (AZERTY or QWERTY alike).
import { modalPanelOpen, panelClosed, panelOpened } from "./panels.ts";

export type ShortcutActions = {
  togglePlay: () => void;
  seekBy: (ms: number) => void;
  next: () => void;
  prev: () => void;
  fullscreen: () => void;
  compact: () => void;
  romanization: () => void;
  translation: () => void;
  search: () => void;
};

const HELP: [string, string][] = [
  ["Espace", "Lecture / pause"],
  ["← →", "Reculer / avancer de 5 s"],
  ["Maj + ← →", "Titre précédent / suivant"],
  ["F", "Plein écran"],
  ["C", "Disposition compacte / large"],
  ["R", "Romanisation"],
  ["T", "Traductions"],
  ["/", "Rechercher une musique"],
  ["?", "Cette aide"],
  ["Échap", "Fermer le panneau ouvert"],
];

const typingIn = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");

export interface ShortcutsHandle {
  openHelp: () => void;
}

export function setupShortcuts(a: ShortcutActions): ShortcutsHandle {
  const overlay = document.createElement("div");
  overlay.className = "sl-settings-overlay sl-help";
  overlay.hidden = true;
  overlay.innerHTML = `
    <div class="sl-settings-card" role="dialog" aria-modal="true" aria-labelledby="sl-help-title">
      <div class="sl-panel-head">
        <h2 class="sl-settings-title" id="sl-help-title">Raccourcis clavier</h2>
        <button class="sl-panel-x" type="button" aria-label="Fermer">✕</button>
      </div>
      <dl class="sl-help-list"></dl>
    </div>`;
  const dl = overlay.querySelector("dl")!;
  for (const [keys, what] of HELP) {
    const dt = document.createElement("dt");
    for (const k of keys.split(" ")) {
      if (k === "+") dt.append(" + ");
      else dt.append(Object.assign(document.createElement("kbd"), { textContent: k }));
    }
    dl.append(dt, Object.assign(document.createElement("dd"), { textContent: what }));
  }
  document.body.appendChild(overlay);

  const close = () => {
    if (overlay.hidden) return;
    overlay.hidden = true;
    panelClosed(overlay);
  };
  overlay.querySelector(".sl-panel-x")!.addEventListener("click", close);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  const openHelp = () => {
    overlay.hidden = false;
    panelOpened(overlay, close, { focus: overlay.querySelector<HTMLElement>(".sl-panel-x") });
  };

  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typingIn(e.target)) return;
    // A modal panel owns the keyboard (panels.ts closes it on Escape); the sync
    // bar doesn't, it is used while listening.
    if (modalPanelOpen()) {
      if (!overlay.hidden && e.key === "?") close();
      return;
    }
    // Space and Enter on a focused button are that button's.
    const onControl = e.target instanceof HTMLElement && e.target.closest("button, [role=button], [role=slider], a");
    let run: (() => void) | null = null;
    switch (e.key) {
      case " ":
        if (!onControl) run = a.togglePlay;
        break;
      case "ArrowLeft":
        if (e.target instanceof HTMLElement && e.target.closest("[role=slider], [role=radiogroup]")) break;
        run = e.shiftKey ? a.prev : () => a.seekBy(-5000);
        break;
      case "ArrowRight":
        if (e.target instanceof HTMLElement && e.target.closest("[role=slider], [role=radiogroup]")) break;
        run = e.shiftKey ? a.next : () => a.seekBy(5000);
        break;
      case "/":
        run = a.search;
        break;
      case "?":
        run = openHelp;
        break;
      default:
        switch (e.key.toLowerCase()) {
          case "f":
            run = a.fullscreen;
            break;
          case "c":
            run = a.compact;
            break;
          case "r":
            run = a.romanization;
            break;
          case "t":
            run = a.translation;
            break;
        }
    }
    if (!run) return;
    e.preventDefault();
    run();
  });

  return { openHelp };
}
