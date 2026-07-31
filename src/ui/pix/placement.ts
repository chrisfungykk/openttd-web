/**
 * Window auto-placement + caption clamping (U1). Pure integer geometry — no
 * canvas, no DOM — so it is unit-testable directly.
 *
 * Ports ref/openttd window.cpp:
 *   IsGoodAutoPlace1     :1542-1564   (strict: fully on-screen, no overlap)
 *   IsGoodAutoPlace2     :1578-1606   (lenient: may hang off an edge)
 *   GetAutoPlacePosition :1617-1672   (4 passes, then a diagonal cascade)
 *   EnsureVisibleCaption :2062-2087   (keep the caption reachable)
 * Spec docs/spec/47-window-system.md §2, §3.1.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Screen {
  width: number;
  height: number;
  /** GetMainViewTop() — bottom of the main toolbar (window.cpp:2139). */
  toolbarY: number;
  /** GetMainViewBottom() — top of the status bar (window.cpp:2153). */
  statusY: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Half-open overlap test used by both IsGoodAutoPlace variants. */
function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x + a.w > b.x && b.x + b.w > a.x && a.y + a.h > b.y && b.y + b.h > a.y
  );
}

/**
 * Strict placement test (IsGoodAutoPlace1, window.cpp:1542-1564): the rect must
 * sit entirely below the toolbar and inside the screen, and overlap nothing.
 */
export function isGoodAutoPlace1(
  left: number,
  top: number,
  width: number,
  height: number,
  scr: Screen,
  existing: readonly Rect[],
): boolean {
  const right = left + width;
  const bottom = top + height;
  if (left < 0 || top < scr.toolbarY || right > scr.width || bottom > scr.height) {
    return false;
  }
  const r: Rect = { x: left, y: top, w: width, h: height };
  return !existing.some((e) => overlaps(r, e));
}

/**
 * Lenient placement test (IsGoodAutoPlace2, window.cpp:1578-1606): the left edge
 * may hang width/4 off-screen and the window may start at most width/2 short of
 * the right edge; the top must clear the toolbar and leave height/4 visible.
 * Overlap rejection is unchanged.
 */
export function isGoodAutoPlace2(
  left: number,
  top: number,
  width: number,
  height: number,
  scr: Screen,
  existing: readonly Rect[],
): boolean {
  if (left < -(width >> 2) || left > scr.width - (width >> 1)) return false;
  if (top < scr.toolbarY || top > scr.height - (height >> 2)) return false;
  const r: Rect = { x: left, y: top, w: width, h: height };
  return !existing.some((e) => overlaps(r, e));
}

/**
 * Step of the fallback diagonal cascade (window.cpp:1659-1661). Upstream steps
 * by the closebox sprite's dimensions; ours by the chrome box size and the
 * caption height, which are the same role at our fixed scale.
 */
export const CASCADE_STEP = { x: 11, y: 16 } as const;

/**
 * Find a spawn position for a new window of the given size
 * (GetAutoPlacePosition, window.cpp:1617-1672).
 *
 * Pass 1: the top-left corner. Pass 2: eight corners around every existing
 * window, strict. Pass 3: four corners around every existing window, lenient.
 * Pass 4: a diagonal cascade from the top-left, bumped until no existing window
 * shares the exact position (upstream's `goto restart`).
 */
export function autoPlace(
  width: number,
  height: number,
  scr: Screen,
  existing: readonly Rect[],
): Point {
  const ok1 = (l: number, t: number): boolean =>
    isGoodAutoPlace1(l, t, width, height, scr, existing);
  const ok2 = (l: number, t: number): boolean =>
    isGoodAutoPlace2(l, t, width, height, scr, existing);

  // 1 — top-left of the usable screen.
  if (ok1(0, scr.toolbarY)) return { x: 0, y: scr.toolbarY };

  // 2 — eight strict candidates per existing window, in upstream's order.
  for (const w of existing) {
    const cands: Array<[number, number]> = [
      [w.x + w.w, w.y],
      [w.x - width, w.y],
      [w.x, w.y + w.h],
      [w.x, w.y - height],
      [w.x + w.w, w.y + w.h - height],
      [w.x - width, w.y + w.h - height],
      [w.x + w.w - width, w.y + w.h],
      [w.x + w.w - width, w.y - height],
    ];
    for (const [l, t] of cands) if (ok1(l, t)) return { x: l, y: t };
  }

  // 3 — four lenient candidates per existing window.
  for (const w of existing) {
    const cands: Array<[number, number]> = [
      [w.x + w.w, w.y],
      [w.x - width, w.y],
      [w.x, w.y + w.h],
      [w.x, w.y - height],
    ];
    for (const [l, t] of cands) if (ok2(l, t)) return { x: l, y: t };
  }

  // 4 — diagonal cascade until the exact top-left is free.
  let left = 0;
  let top = scr.toolbarY;
  // Bounded by the number of windows: each bump clears at most one collision.
  for (let guard = 0; guard <= existing.length; guard++) {
    const hit = existing.some((w) => w.x === left && w.y === top);
    if (!hit) break;
    left += CASCADE_STEP.x;
    top += CASCADE_STEP.y;
  }
  return { x: left, y: top };
}

/**
 * Clamp a proposed window position so the caption stays reachable
 * (EnsureVisibleCaption, window.cpp:2062-2087). `captionH` is the caption
 * height, which upstream also uses as `min_visible`. Our caption spans the full
 * window width, so caption.left = 0 and caption.right = w.
 *
 * PreventHiding (window.cpp:2022-2053) then pushes the caption clear of the
 * toolbar (downward) and the status bar (upward); with our full-width bars that
 * reduces to keeping the caption band outside both.
 */
export function clampCaption(
  x: number,
  y: number,
  w: number,
  captionH: number,
  scr: Screen,
): Point {
  const minVisible = captionH;
  const nx = Math.min(Math.max(x, minVisible - w), scr.width - minVisible);
  let ny = Math.min(Math.max(y, 0), scr.height - minVisible);
  // Caption must not hide behind the top toolbar…
  if (ny < scr.toolbarY) ny = scr.toolbarY;
  // …nor behind the bottom status bar.
  if (ny > scr.statusY - minVisible) ny = Math.max(scr.toolbarY, scr.statusY - minVisible);
  return { x: nx, y: ny };
}
