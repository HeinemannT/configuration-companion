/**
 * Pure geometry for the in-page task frames.
 *
 * Every operation returns a rectangle that fits inside the current viewport.
 * Keeping this independent from DOM state prevents restore, drag, resize,
 * snap, and browser-resize handling from quietly developing different rules.
 */

export const FRAME_MARGIN = 16;
export const FRAME_MIN_WIDTH = 360;
/** Code Search: its query row (field, three toggles, Search) and the match
 *  lines stay readable down to this width. */
export const CODE_SEARCH_MIN_WIDTH = 480;
export const FRAME_MIN_HEIGHT = 240;
export const FRAME_SNAP_TRIGGER = 24;

export interface FrameBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface FrameViewport {
  width: number;
  height: number;
}

export type FrameResizeDirection = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
export type FrameSnapZone = null | 'left' | 'right' | 'top';

interface FrameLimits {
  insetX: number;
  insetY: number;
  availableWidth: number;
  availableHeight: number;
  minimumWidth: number;
  minimumHeight: number;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function limitsFor(viewport: FrameViewport, minWidth = FRAME_MIN_WIDTH): FrameLimits {
  const width = Math.max(1, finiteOr(viewport.width, 1));
  const height = Math.max(1, finiteOr(viewport.height, 1));
  // On an exceptionally small viewport, reduce the margin before reducing the
  // task surface. This keeps the full titlebar and close control reachable.
  const insetX = Math.min(FRAME_MARGIN, Math.max(0, Math.floor((width - 1) / 2)));
  const insetY = Math.min(FRAME_MARGIN, Math.max(0, Math.floor((height - 1) / 2)));
  const availableWidth = Math.max(1, width - insetX * 2);
  const availableHeight = Math.max(1, height - insetY * 2);
  return {
    insetX,
    insetY,
    availableWidth,
    availableHeight,
    minimumWidth: Math.min(minWidth, availableWidth),
    minimumHeight: Math.min(FRAME_MIN_HEIGHT, availableHeight),
  };
}

/** Repair arbitrary or persisted bounds for the current viewport. Size is
 * constrained first, then position, so the resulting right/bottom edges
 * cannot escape after a browser resize or zoom change. */
export function fitFrameBounds(bounds: FrameBounds, viewport: FrameViewport, minWidth?: number): FrameBounds {
  const limits = limitsFor(viewport, minWidth);
  const width = clamp(
    finiteOr(bounds.width, limits.minimumWidth),
    limits.minimumWidth,
    limits.availableWidth,
  );
  const height = clamp(
    finiteOr(bounds.height, limits.minimumHeight),
    limits.minimumHeight,
    limits.availableHeight,
  );
  return {
    left: clamp(
      finiteOr(bounds.left, limits.insetX),
      limits.insetX,
      limits.insetX + limits.availableWidth - width,
    ),
    top: clamp(
      finiteOr(bounds.top, limits.insetY),
      limits.insetY,
      limits.insetY + limits.availableHeight - height,
    ),
    width,
    height,
  };
}

export function centeredFrameBounds(
  desiredWidth: number,
  desiredHeight: number,
  viewport: FrameViewport,
  offset = 0,
): FrameBounds {
  const limits = limitsFor(viewport);
  const width = clamp(desiredWidth, limits.minimumWidth, limits.availableWidth);
  const height = clamp(desiredHeight, limits.minimumHeight, limits.availableHeight);
  return fitFrameBounds({
    left: limits.insetX + (limits.availableWidth - width) / 2 + offset,
    top: limits.insetY + (limits.availableHeight - height) / 2 + offset,
    width,
    height,
  }, viewport);
}

export function maximizedFrameBounds(viewport: FrameViewport): FrameBounds {
  const limits = limitsFor(viewport);
  return {
    left: limits.insetX,
    top: limits.insetY,
    width: limits.availableWidth,
    height: limits.availableHeight,
  };
}

export function moveFrameBounds(
  start: FrameBounds,
  deltaX: number,
  deltaY: number,
  viewport: FrameViewport,
): FrameBounds {
  const fitted = fitFrameBounds(start, viewport);
  return fitFrameBounds({
    ...fitted,
    left: fitted.left + deltaX,
    top: fitted.top + deltaY,
  }, viewport);
}

/** Resize while keeping the opposite edge anchored. This avoids the jump that
 * a generic post-resize clamp causes when an east/south edge reaches the
 * viewport boundary. */
export function resizeFrameBounds(
  start: FrameBounds,
  direction: FrameResizeDirection,
  deltaX: number,
  deltaY: number,
  viewport: FrameViewport,
  minWidth?: number,
): FrameBounds {
  const limits = limitsFor(viewport, minWidth);
  const fitted = fitFrameBounds(start, viewport, minWidth);
  const right = fitted.left + fitted.width;
  const bottom = fitted.top + fitted.height;
  let { left, top, width, height } = fitted;

  if (direction.includes('e')) {
    width = clamp(
      fitted.width + deltaX,
      limits.minimumWidth,
      limits.insetX + limits.availableWidth - fitted.left,
    );
  } else if (direction.includes('w')) {
    left = clamp(
      fitted.left + deltaX,
      limits.insetX,
      right - limits.minimumWidth,
    );
    width = right - left;
  }

  if (direction.includes('s')) {
    height = clamp(
      fitted.height + deltaY,
      limits.minimumHeight,
      limits.insetY + limits.availableHeight - fitted.top,
    );
  } else if (direction.includes('n')) {
    top = clamp(
      fitted.top + deltaY,
      limits.insetY,
      bottom - limits.minimumHeight,
    );
    height = bottom - top;
  }

  return fitFrameBounds({ left, top, width, height }, viewport, minWidth);
}

export function detectFrameSnapZone(
  clientX: number,
  clientY: number,
  viewportWidth: number,
): FrameSnapZone {
  if (clientY <= FRAME_SNAP_TRIGGER) return 'top';
  if (clientX <= FRAME_SNAP_TRIGGER) return 'left';
  if (clientX >= viewportWidth - FRAME_SNAP_TRIGGER) return 'right';
  return null;
}

export function snapFrameBounds(zone: FrameSnapZone, viewport: FrameViewport): FrameBounds | null {
  if (!zone) return null;
  const limits = limitsFor(viewport);
  if (zone === 'top') return maximizedFrameBounds(viewport);

  const width = clamp(
    Math.floor((limits.availableWidth - FRAME_MARGIN) / 2),
    limits.minimumWidth,
    limits.availableWidth,
  );
  const left = zone === 'left'
    ? limits.insetX
    : limits.insetX + limits.availableWidth - width;
  return {
    left,
    top: limits.insetY,
    width,
    height: limits.availableHeight,
  };
}

/** Narrowest window placed beside another (narrower: cascaded instead). */
export const FRAME_BESIDE_MIN_WIDTH = 480;
/** Gap between two windows side by side. */
export const FRAME_BESIDE_GAP = 8;

function overlapArea(a: FrameBounds, b: FrameBounds): number {
  const w = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
  const h = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Whether two windows share any area. */
export function framesOverlap(a: FrameBounds, b: FrameBounds): boolean {
  return overlapArea(a, b) > 0;
}

/** Where a window opened (or reused) from another goes, and where that
 *  other window goes when the page has to be split. */
export interface BesidePlacement {
  bounds: FrameBounds;
  /** The origin's new bounds; present only when the page was split into two
   *  columns and the origin had to give up width. */
  origin?: FrameBounds;
}

/** A window opened from the window at `origin` (a reference in an editor,
 *  a hit in Code Search). It never covers the origin:
 *  1. Its own last placement, set by the user dragging or resizing it
 *     (`stored`), is kept when it does not overlap the origin.
 *  2. Otherwise it goes beside the origin, on the side with more free room,
 *     at the origin's top and height: at `desired.width` when that fits;
 *     else filling the free side when that is at least half the page and at
 *     least FRAME_BESIDE_MIN_WIDTH.
 *  3. Else the page is split into two equal columns ((W − insets − gap) / 2
 *     each): the origin takes the column on its own side (it keeps its top
 *     and height), the new window the other. Neither covers the other, so the
 *     origin's marked line stays in view.
 *  Only a page narrower than two minimum windows lets them overlap. */
export function placeBeside(
  origin: FrameBounds,
  desired: { width: number; height: number },
  viewport: FrameViewport,
  stored?: FrameBounds | null,
): BesidePlacement {
  const limits = limitsFor(viewport);
  const at = fitFrameBounds(origin, viewport);
  if (stored) {
    const own = fitFrameBounds(stored, viewport);
    if (!framesOverlap(own, at)) return { bounds: own };
  }
  const right = limits.insetX + limits.availableWidth - (at.left + at.width) - FRAME_BESIDE_GAP;
  const left = at.left - limits.insetX - FRAME_BESIDE_GAP;
  const room = Math.max(right, left);
  const want = clamp(finiteOr(desired.width, at.width), limits.minimumWidth, limits.availableWidth);
  const enough = Math.max(Math.min(FRAME_BESIDE_MIN_WIDTH, limits.availableWidth), limits.availableWidth / 2);
  if (room >= want || room >= enough) {
    const width = room >= want ? want : room;
    return {
      bounds: fitFrameBounds({
        left: right >= left ? at.left + at.width + FRAME_BESIDE_GAP : at.left - FRAME_BESIDE_GAP - width,
        top: at.top,
        width,
        height: at.height,
      }, viewport),
    };
  }
  const column = Math.floor((limits.availableWidth - FRAME_BESIDE_GAP) / 2);
  const leftCol = limits.insetX;
  const rightCol = limits.insetX + limits.availableWidth - column;
  const originLeft = at.left + at.width / 2 <= limits.insetX + limits.availableWidth / 2;
  const originBounds = fitFrameBounds({ left: originLeft ? leftCol : rightCol, top: at.top, width: column, height: at.height }, viewport);
  return {
    origin: originBounds,
    bounds: fitFrameBounds({ left: originLeft ? rightCol : leftCol, top: at.top, width: column, height: at.height }, viewport),
  };
}

/** The new window's bounds only (see placeBeside); the origin is not moved. */
export function besideFrameBounds(
  origin: FrameBounds,
  desired: { width: number; height: number },
  viewport: FrameViewport,
  stored?: FrameBounds | null,
): FrameBounds {
  return placeBeside(origin, desired, viewport, stored).bounds;
}

export interface FrameSize { width: number; height: number }

/** The size a window opens at: its stored size, or the default when the
 *  stored one is under half the default both ways. Such a size was forced
 *  by a tiny page (the window was fitted to it, then moved and stored) and
 *  is no choice of the user's; the window grows back to the default. */
export function openFrameSize(stored: FrameSize | null | undefined, defaults: FrameSize): FrameSize {
  if (!stored || !(stored.width > 0) || !(stored.height > 0)) return { ...defaults };
  if (stored.width < defaults.width / 2 && stored.height < defaults.height / 2) return { ...defaults };
  return { width: stored.width, height: stored.height };
}
