/**
 * Tracks the most recent pointer press so dialogs can scale out of the
 * control that opened them (the macOS-style "app opens from its icon" feel)
 * instead of always zooming from their center.
 */
const MAX_PRESS_AGE_MS = 700;

interface PressPoint {
  x: number;
  y: number;
  at: number;
}

let lastPress: PressPoint | null = null;

if (typeof window !== "undefined") {
  window.addEventListener(
    "pointerdown",
    (e) => {
      lastPress = { x: e.clientX, y: e.clientY, at: performance.now() };
    },
    true,
  );
}

/**
 * Returns the press point as a transform-origin offset inside a centered
 * dialog card, or null when the dialog was opened without a recent press
 * (keyboard, deep link, programmatic) so callers keep the center origin.
 */
export function centeredDialogOrigin(card: HTMLElement, overlay: HTMLElement): string | null {
  if (!lastPress || performance.now() - lastPress.at > MAX_PRESS_AGE_MS) return null;

  // The overlay is the fixed flex container, so its rect is in viewport
  // coordinates; reconstruct the card's resting top-left from the flex
  // centering rather than from the card's (currently transforming) rect.
  const o = overlay.getBoundingClientRect();
  const layoutLeft = o.left + (o.width - card.offsetWidth) / 2;
  const layoutTop = o.top + (o.height - card.offsetHeight) / 2;
  return `${lastPress.x - layoutLeft}px ${lastPress.y - layoutTop}px`;
}
