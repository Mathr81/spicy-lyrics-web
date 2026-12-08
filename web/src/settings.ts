// The settings panel. The extension's own panel is Spicetify-only; this one
// offers what is meaningful in the browser build, wired to the same reused
// nanostores so they persist and drive the engine identically, plus the
// web-only ones (`web:` keys).
import type { WritableAtom } from "nanostores";
import {
  $animationFpsCap,
  $animationFpsCapEnabled,
  $lyricsSize,
  $minimalLyricsMode,
  $motionArtwork,
  $playbackOffset,
  $rendererVisualStyle,
  $romanizationDisplay,
  $showScrollToActive,
  $skipSpicyFont,
  $smoothScrolling,
  SETTINGS_KEY,
} from "@src/utils/stores.ts";
import { $nowBarSide } from "@src/utils/uiState.ts";
import { isWakeLockEnabled, setWakeLockEnabled, wakeLockSupported } from "./wakelock.ts";
import { $appleLyrics, $appleBackground, $translations } from "./lyrics/apply.ts";
import { $lineInteraction } from "./lineseek.ts";
import { $layout, setNowBarSide } from "./renderer.ts";
import { shell } from "./native.ts";
import { panelClosed, panelOpened } from "./panels.ts";
import { $nextUp } from "./nextup.ts";
import { $lockScreen, $autoFloat } from "./android.ts";
import { $offsetPerDevice } from "./sync.ts";
import { getProfile } from "./spotify/api.ts";
import { isLoggedIn, logout } from "./spotify/auth.ts";

declare const __BUILD__: string;

export interface SettingsCallbacks {
  getPage: () => HTMLElement | null;
  openSync: () => void;
  openShortcuts: () => void;
}

export interface SettingsHandle {
  open: () => void;
}

/**
 * The extension ships Smooth Scrolling off; here it is the whole point of a
 * lyrics screen on an iPad or a phone, and without it iOS jumps line to line.
 * Turn it on for anyone who has never chosen, leaving an explicit "off" alone.
 */
function defaultSmoothScrollingOn(): void {
  try {
    const blob = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}");
    if (blob && typeof blob === "object" && "smoothScrolling" in blob) return;
  } catch {
    // Unreadable blob: the store fell back to its defaults too.
  }
  $smoothScrolling.set(true);
}

/**
 * Simple and minimal lyrics modes used to be offered here and are not any more.
 * Someone who had turned one on would be stuck with it and no switch to undo
 * it, so both go back to off.
 */
function retireRemovedModes(): void {
  // Simple mode now migrates to the Bloom renderer, which this page doesn't lay out.
  if ($rendererVisualStyle.get() !== "spring") $rendererVisualStyle.set("spring");
  if ($minimalLyricsMode.get()) $minimalLyricsMode.set(false);
}

type Row = HTMLElement & { sync?: () => void };

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string) => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

function textBlock(label: string, desc?: string): HTMLElement {
  const text = el("span", "sl-settings-text");
  text.appendChild(el("span", "sl-settings-label", label));
  if (desc) text.appendChild(el("span", "sl-settings-desc", desc));
  return text;
}

let rowId = 0;

/** A switch: the whole row is one button (role=switch), so the label is its name. */
function toggleRow(label: string, desc: string, get: () => boolean, set: (v: boolean) => void): Row {
  const row: Row = el("button", "sl-settings-row sl-settings-toggle");
  (row as HTMLButtonElement).type = "button";
  row.setAttribute("role", "switch");
  const sw = el("span", "sl-settings-switch");
  sw.appendChild(el("span", "sl-settings-knob"));
  row.append(textBlock(label, desc), sw);
  row.sync = () => row.setAttribute("aria-checked", String(get()));
  row.sync();
  row.addEventListener("click", () => {
    set(!get());
    row.sync!();
  });
  return row;
}

const atomToggle = (label: string, desc: string, atom: WritableAtom<boolean>) =>
  toggleRow(label, desc, () => atom.get(), (v) => atom.set(v));

/** A few exclusive choices, as a segmented control. */
function choiceRow<T extends string>(
  label: string,
  options: [T, string][],
  get: () => T,
  set: (v: T) => void,
  desc?: string
): Row {
  const row: Row = el("div", "sl-settings-row sl-settings-stacked");
  const id = `sl-choice-${++rowId}`;
  const text = textBlock(label, desc);
  text.querySelector(".sl-settings-label")!.id = id;
  const group = el("div", "sl-segmented");
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-labelledby", id);
  const buttons = options.map(([value, name]) => {
    const b = el("button", "sl-segment", name);
    b.type = "button";
    b.setAttribute("role", "radio");
    b.addEventListener("click", () => {
      set(value);
      row.sync!();
    });
    group.appendChild(b);
    return [value, b] as const;
  });
  row.sync = () => {
    for (const [value, b] of buttons) {
      const on = get() === value;
      b.setAttribute("aria-checked", String(on));
      // One stop in the Tab order, on the current choice; arrows move it.
      b.tabIndex = on ? 0 : -1;
    }
  };
  row.sync();
  group.addEventListener("keydown", (e) => {
    const step =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? 1
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? -1
          : 0;
    if (!step) return;
    e.preventDefault();
    const i = buttons.findIndex(([value]) => value === get());
    const [value, b] = buttons[(i + step + buttons.length) % buttons.length];
    set(value);
    row.sync!();
    b.focus();
  });
  row.append(text, group);
  return row;
}

function sliderRow(
  label: string,
  atom: WritableAtom<number>,
  min: number,
  max: number,
  step: number,
  unit: string,
  fallback: number
): Row {
  const row: Row = el("div", "sl-settings-row sl-settings-stacked");
  const head = el("div", "sl-settings-slider-head");
  const name = el("label", "sl-settings-label", label);
  const value = el("span", "sl-settings-value");
  head.append(name, value);
  const input = el("input", "sl-settings-range");
  input.type = "range";
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.id = `sl-range-${++rowId}`;
  name.htmlFor = input.id;
  const reset = el("button", "sl-settings-reset", "Par défaut");
  reset.type = "button";
  reset.addEventListener("click", () => atom.set(fallback));
  atom.subscribe((v) => {
    value.textContent = `${v} ${unit}`;
    if (document.activeElement !== input) input.value = String(v);
    reset.disabled = v === fallback;
  });
  input.addEventListener("input", () => atom.set(Number(input.value)));
  const line = el("div", "sl-settings-slider-line");
  line.append(input, reset);
  row.append(head, line);
  return row;
}

function buttonRow(label: string, desc: string, action: string, run: () => void): Row {
  const row: Row = el("div", "sl-settings-row");
  const b = el("button", "sl-settings-reset", action);
  b.type = "button";
  b.addEventListener("click", run);
  row.append(textBlock(label, desc || undefined), b);
  return row;
}

export function setupSettings(cb: SettingsCallbacks): SettingsHandle {
  defaultSmoothScrollingOn();
  retireRemovedModes();

  // The Spicy Lyrics font is on unless explicitly skipped.
  $skipSpicyFont.subscribe((skip) => cb.getPage()?.classList.toggle("UseSpicyFont", !skip));
  $lineInteraction.subscribe((on) => cb.getPage()?.classList.toggle("sl-no-line-interaction", !on));

  let overlay: HTMLElement | null = null;
  let card: HTMLElement | null = null;
  const close = () => {
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    panelClosed(overlay);
  };

  // Rows whose state can change behind the panel's back (system permissions).
  const resync: (() => void)[] = [];
  document.addEventListener("visibilitychange", () => resync.forEach((sync) => sync()));

  function section(title: string, rows: (Row | null)[]): HTMLElement {
    const s = el("section", "sl-settings-section");
    s.appendChild(el("h3", "sl-settings-heading", title));
    for (const row of rows) {
      if (!row) continue;
      s.appendChild(row);
      if (row.sync) resync.push(row.sync);
    }
    return s;
  }

  function buildSyncRow(): Row {
    const row = buttonRow("Synchro des paroles", "", "Ajuster", () => {
      close();
      cb.openSync();
    });
    const desc = el("span", "sl-settings-desc");
    row.querySelector(".sl-settings-text")!.appendChild(desc);
    $playbackOffset.subscribe((v) => {
      desc.textContent =
        v === 0 ? "Aucun décalage." : `Décalage actuel : ${v > 0 ? "+" : "−"}${Math.abs(v)} ms.`;
    });
    return row;
  }

  function buildAccountRow(): Row {
    const row = buttonRow("Compte Spotify", "", "Se déconnecter", () => {
      logout(true);
      close();
    });
    const desc = el("span", "sl-settings-desc", "Connecté.");
    row.querySelector(".sl-settings-text")!.appendChild(desc);
    void getProfile()
      .then((p) => {
        if (p) desc.textContent = `Connecté : ${p.name}${p.premium ? " · Premium" : ""}`;
      })
      .catch(() => undefined);
    return row;
  }

  function build(): void {
    overlay = el("div", "sl-settings-overlay");
    card = el("div", "sl-settings-card");
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-labelledby", "sl-settings-title");
    const head = el("div", "sl-panel-head");
    const title = el("h2", "sl-settings-title", "Réglages");
    title.id = "sl-settings-title";
    const x = el("button", "sl-panel-x", "✕");
    x.type = "button";
    x.setAttribute("aria-label", "Fermer");
    x.addEventListener("click", close);
    head.append(title, x);
    card.appendChild(head);

    const appleBackgroundRow = atomToggle(
      "Fond Apple Music",
      "Son dégradé animé derrière les paroles. Sinon, le fond Spicy Lyrics.",
      $appleBackground
    );
    $appleLyrics.subscribe((on) => (appleBackgroundRow.hidden = !on));

    const fine = matchMedia("(pointer: fine)").matches;
    card.append(
      section("Affichage", [
        choiceRow(
          "Style des paroles",
          [
            ["spicy", "Spicy Lyrics"],
            ["apple", "Apple Music"],
          ],
          () => ($appleLyrics.get() ? "apple" : "spicy"),
          (v) => $appleLyrics.set(v === "apple")
        ),
        appleBackgroundRow,
        sliderRow("Taille des paroles", $lyricsSize, 60, 200, 5, "%", 100),
        choiceRow(
          "Disposition",
          [
            ["auto", "Auto"],
            ["compact", "Compacte"],
            ["wide", "Large"],
          ],
          () => $layout.get(),
          (v) => $layout.set(v),
          "Auto : compacte dans une fenêtre étroite."
        ),
        choiceRow(
          "Pochette",
          [
            ["left", "À gauche"],
            ["right", "À droite"],
          ],
          () => $nowBarSide.get(),
          (v) => setNowBarSide(v)
        ),
        atomToggle("Pochettes animées", "La vidéo des albums qui en ont une.", $motionArtwork),
        toggleRow(
          "Police Spicy Lyrics",
          "La police d'origine de l'extension.",
          () => !$skipSpicyFont.get(),
          (v) => $skipSpicyFont.set(!v)
        ),
      ]),
      section("Paroles", [
        choiceRow(
          "Romanisation",
          [
            ["underLine", "Sous la ligne"],
            ["replace", "À la place"],
          ],
          () => $romanizationDisplay.get(),
          (v) => $romanizationDisplay.set(v)
        ),
        atomToggle("Traductions", "Sous chaque ligne, quand elles existent.", $translations),
        atomToggle(
          "Lignes interactives",
          "Survoler une ligne la met en avant, la toucher y va.",
          $lineInteraction
        ),
        atomToggle("Défilement fluide", "Les paroles glissent d'une ligne à l'autre.", $smoothScrolling),
        atomToggle(
          "Bouton « ligne en cours »",
          "Après un défilement à la main, pour revenir à la ligne chantée.",
          $showScrollToActive
        ),
        atomToggle("Carte « À suivre »", "Le titre suivant, à la fin de chaque titre.", $nextUp),
      ]),
      section("Synchro", [
        buildSyncRow(),
        atomToggle(
          "Un réglage par appareil",
          "Chaque appareil garde son décalage : un casque Bluetooth retarde le son.",
          $offsetPerDevice
        ),
      ]),
      section("Appareil", [
        wakeLockSupported()
          ? toggleRow(
              "Garder l'écran allumé",
              "Pas de mise en veille pendant la lecture.",
              isWakeLockEnabled,
              setWakeLockEnabled
            )
          : null,
        choiceRow(
          "Images par seconde",
          [
            ["off", "Max"],
            ["60", "60"],
            ["30", "30"],
          ],
          () =>
            $animationFpsCapEnabled.get() ? ($animationFpsCap.get() <= 30 ? "30" : "60") : "off",
          (v) => {
            $animationFpsCapEnabled.set(v !== "off");
            if (v !== "off") $animationFpsCap.set(Number(v));
          },
          "Moins d'images, moins de batterie."
        ),
        shell?.linkGranted
          ? toggleRow(
              "Lien direct avec Spotify",
              "Synchro et boutons instantanés avec Spotify sur ce téléphone. Android l'appelle « accès aux notifications » ; l'app n'en lit aucune.",
              () => !!shell?.linkGranted?.(),
              () => shell?.requestLink?.()
            )
          : null,
        shell?.setLockScreen
          ? atomToggle(
              "Sur l'écran verrouillé",
              "Les paroles restent visibles pendant la lecture.",
              $lockScreen
            )
          : null,
        shell?.setAutoFloat
          ? atomToggle(
              "Fenêtre flottante",
              "En quittant l'app pendant la lecture, les paroles flottent au-dessus.",
              $autoFloat
            )
          : null,
      ]),
      section("Général", [
        isLoggedIn() ? buildAccountRow() : null,
        fine
          ? buttonRow("Raccourcis clavier", "Lecture, navigation, synchro…", "Voir", () => {
              close();
              cb.openShortcuts();
            })
          : null,
        buttonRow(
          "Recharger",
          `Version ${__BUILD__}${shell?.version ? ` · app ${shell.version()}` : ""}`,
          "Recharger",
          () => window.location.reload()
        ),
      ])
    );

    overlay.appendChild(card);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) close();
    });
    document.body.appendChild(overlay);
  }

  function open(): void {
    if (!overlay) build();
    resync.forEach((sync) => sync());
    overlay!.hidden = false;
    panelOpened(overlay!, close, { focus: card!.querySelector<HTMLElement>(".sl-panel-x") });
  }

  return { open };
}
