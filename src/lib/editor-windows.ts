/**
 * Up to two Extended Code editor windows in one page: which window a launch
 * goes to. Pure; the page's frame overlay (content-frame-overlay.ts) keeps
 * the windows and acts on the choice.
 *
 * Rules:
 *  - a window that already shows the resource is brought forward (with the
 *    activation), wherever the launch came from;
 *  - a launch from an editor window (a reference in its code: `beside`)
 *    never replaces that window: it reuses the other editor window, through
 *    that window's unsaved-changes guard, or opens the second one;
 *  - any other launch (object window, side panel, Atlas, page badges) goes to
 *    the editor window used last, as with a single window; the second
 *    window is never opened for it.
 */

import type { EditorNavigationFrom } from './types';

/** Frame ids of the two editor windows. The first keeps the kind's own id,
 *  so the single-window bookkeeping (and its tests) still hold. */
export const EDITOR_FRAME_IDS = ['editor', 'editor-2'] as const;
export type EditorFrameId = typeof EDITOR_FRAME_IDS[number];
export const MAX_EDITOR_WINDOWS = EDITOR_FRAME_IDS.length;

export function isEditorFrameId(v: unknown): v is EditorFrameId {
  return typeof v === 'string' && (EDITOR_FRAME_IDS as readonly string[]).includes(v);
}

/** Placement slot of an editor window (1 or 2): the second keeps its own
 *  stored placement. */
export function editorSlot(id: string): number {
  return id === 'editor-2' ? 2 : 1;
}

/** An open editor window as the choice sees it. */
export interface EditorWindowInfo {
  id: string;
  resourceKey: string;
  /** Larger = used more recently. */
  lastUsed: number;
}

export interface EditorLaunch {
  resourceKey: string;
  /** A fresh document for the same resource (a code handoff): never just
   *  brought forward. */
  replaceExisting?: boolean;
  /** Frame id of the editor window the launch came from. */
  beside?: string;
}

export type EditorWindowChoice =
  | { action: 'activate'; id: string }
  | { action: 'replace'; id: string }
  | { action: 'mount'; id: string; beside?: string };

/** Where an editor launch goes (see the module comment). */
export function chooseEditorWindow(open: readonly EditorWindowInfo[], launch: EditorLaunch): EditorWindowChoice {
  const byRecent = [...open].sort((a, b) => b.lastUsed - a.lastUsed);
  const showing = byRecent.find(w => w.resourceKey === launch.resourceKey);
  if (showing) return { action: launch.replaceExisting ? 'replace' : 'activate', id: showing.id };
  const origin = launch.beside ? open.find(w => w.id === launch.beside) : undefined;
  if (origin) {
    const other = byRecent.find(w => w.id !== origin.id);
    if (other) return { action: 'replace', id: other.id };
    const free = EDITOR_FRAME_IDS.find(id => !open.some(w => w.id === id));
    if (free) return { action: 'mount', id: free, beside: origin.id };
    // Never reached with two ids; kept so a bad state cannot lose the launch.
    return { action: 'replace', id: origin.id };
  }
  const recent = byRecent[0];
  if (recent) return { action: 'replace', id: recent.id };
  return { action: 'mount', id: EDITOR_FRAME_IDS[0] };
}

/** A navigation origin from a message, checked field by field; undefined
 *  when it is not one. */
export function editorNavigationFrom(v: unknown): EditorNavigationFrom | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  if (!isEditorFrameId(o.frame) || typeof o.rid !== 'string' || !/^-?\d{1,20}$/.test(o.rid)) return undefined;
  const text = (x: unknown, max: number) => (typeof x === 'string' && x.length <= max ? x : undefined);
  const name = text(o.name, 300);
  const property = text(o.property, 100);
  const line = typeof o.line === 'number' && Number.isInteger(o.line) && o.line > 0 && o.line < 10_000_000 ? o.line : undefined;
  return {
    frame: o.frame, rid: o.rid,
    ...(name ? { name } : {}),
    ...(property ? { property } : {}),
    ...(line ? { line } : {}),
  };
}

/** The hover text of a window's title: what the name leaves out, the
 *  object's type, ID and RID ("Extended expression · board_report_page ·
 *  RID 1004421221200880970"). */
export function frameTitleHint(o: { type?: string; businessId?: string; rid?: string }): string {
  return [o.type ?? '', o.businessId ?? '', o.rid ? `RID ${o.rid}` : ''].filter(Boolean).join(' · ');
}

/** The back link of a window opened by navigation, in parts: "←", the
 *  object it goes back to, and the line ("← Board report, line 12"). The
 *  name part may be cut (an ellipsis) when the header is narrow; the arrow
 *  and the line never are, so the link never shrinks to nothing. */
export function fromLinkParts(from: EditorNavigationFrom): { name: string; line: string } {
  return { name: from.name || from.rid, line: from.line ? `, line ${from.line}` : '' };
}

/** The back link's text when it has room ("← Board report, line 12"). */
export function fromLinkText(from: EditorNavigationFrom): string {
  const p = fromLinkParts(from);
  return `← ${p.name}${p.line}`;
}

/** "Go back to Risk score, line 12": the back link's whole text (hover and
 *  screen readers). */
export function fromLinkTitle(from: EditorNavigationFrom): string {
  return `Go back to ${from.name || from.rid}${from.line ? `, line ${from.line}` : ''}`;
}

/** The prompt when an editor window with an unsaved change is reused for
 *  another script: it names the script whose change would be lost. */
export function replacePrompt(name: string): { title: string; body: string; confirmLabel: string } {
  return { title: `Replace “${name}”?`, body: 'Its change is not saved. Nothing has been written to BMP.', confirmLabel: 'Discard and open' };
}
