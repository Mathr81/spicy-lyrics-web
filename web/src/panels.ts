// The panels open over the page (settings, music, devices, sync, help…), newest
// last. Escape and Android's back button close the top one; a modal panel keeps
// keyboard focus inside itself and hands it back to where it came from.

interface Open {
  el: HTMLElement;
  close: () => void;
  modal: boolean;
  restore: HTMLElement | null;
}

const stack: Open[] = [];

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

const visible = (el: HTMLElement) => el.offsetParent !== null || el === document.activeElement;

/** Call when `el` is shown. `close` must hide it and call panelClosed. */
export function panelOpened(
  el: HTMLElement,
  close: () => void,
  opts: { modal?: boolean; focus?: HTMLElement | null } = {}
): void {
  panelClosed(el);
  stack.push({
    el,
    close,
    modal: opts.modal ?? true,
    restore: document.activeElement as HTMLElement | null,
  });
  // A field only takes the focus where there is a keyboard: on a phone it would
  // pop the on-screen one up for nothing.
  const fine = matchMedia("(pointer: fine)").matches;
  const target = opts.focus && fine ? opts.focus : el;
  if (!target.hasAttribute("tabindex") && target === el) el.tabIndex = -1;
  requestAnimationFrame(() => target.focus({ preventScroll: true }));
}

export function panelClosed(el: HTMLElement): void {
  const i = stack.findIndex((p) => p.el === el);
  if (i < 0) return;
  const [p] = stack.splice(i, 1);
  if (p.el.contains(document.activeElement)) p.restore?.focus?.({ preventScroll: true });
}

/** Close the newest panel. False when none is open. */
export function closeTopPanel(): boolean {
  const top = stack.at(-1);
  if (!top) return false;
  top.close();
  panelClosed(top.el);
  return true;
}

/** A panel that owns the keyboard is open (the sync bar doesn't). */
export function modalPanelOpen(): boolean {
  return stack.some((p) => p.modal);
}

document.addEventListener("keydown", (e) => {
  const top = stack.at(-1);
  if (!top) return;
  if (e.key === "Escape") {
    e.preventDefault();
    closeTopPanel();
    return;
  }
  if (e.key !== "Tab" || !top.modal) return;
  const items = [...top.el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement as HTMLElement | null;
  if (!top.el.contains(active)) {
    e.preventDefault();
    first.focus();
  } else if (e.shiftKey && active === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
});

// Android's back button (MainActivity): true when it closed something here.
(window as any).__spicyBack = () => closeTopPanel();
