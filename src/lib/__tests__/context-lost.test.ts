// @vitest-environment happy-dom
/**
 * A window whose extension was updated or reloaded (context-lost.ts): a
 * failed message or a press with the context gone shows a bar once, with
 * Reopen; a read that failed for another reason says why and offers
 * "Try again" in the card itself (code-links readFailure).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  document.body.replaceChildren();
  delete (globalThis as any).chrome;
  vi.resetModules();
});

describe('lost extension context', () => {
  it('a message failing with "Extension context invalidated" shows the bar once, with Reopen', async () => {
    (globalThis as any).chrome = { runtime: { id: 'x', sendMessage: vi.fn(async () => { throw new Error('Extension context invalidated.'); }) } };
    const messaging = await import('../messaging');
    const lost = await import('../context-lost');
    const reopen = vi.fn();
    lost.onContextLost(() => lost.showContextLostBar(document, { reopen }));
    await messaging.sendRequest({ type: 'GET_CONNECTION_STATE' } as never);
    await messaging.sendRequest({ type: 'GET_CONNECTION_STATE' } as never);
    const bars = document.querySelectorAll('#crev-context-lost');
    expect(bars).toHaveLength(1);
    expect(bars[0].textContent).toContain('Companion was updated. Reopen this window.');
    const button = [...bars[0].querySelectorAll('button')].find(b => b.textContent === 'Reopen')!;
    button.click();
    expect(reopen).toHaveBeenCalledOnce();
  });

  it('a press in the window with chrome.runtime.id gone shows the bar before the next action fails', async () => {
    (globalThis as any).chrome = { runtime: { id: 'x' } };
    const lost = await import('../context-lost');
    const seen = vi.fn();
    lost.watchExtensionContext();
    lost.onContextLost(seen);
    window.dispatchEvent(new Event('pointerdown'));
    expect(seen).not.toHaveBeenCalled();
    (globalThis as any).chrome.runtime.id = undefined;
    window.dispatchEvent(new Event('pointerdown'));
    expect(seen).toHaveBeenCalledOnce();
  });

  it('other failures do not claim an update; without a way to reopen the bar asks for a page reload; unsaved code can be copied', async () => {
    (globalThis as any).chrome = { runtime: { id: 'x' } };
    const lost = await import('../context-lost');
    lost.noteRuntimeFailure(new Error('Request timed out'));
    expect(lost.contextLost()).toBe(false);
    const bar = lost.showContextLostBar(document, { unsaved: () => 'a := 1' });
    expect(bar.textContent).toContain('Reload the page to continue.');
    expect([...bar.querySelectorAll('button')].map(b => b.textContent)).toEqual(['Copy unsaved code']);
  });

  it('a failed read in the card says why and offers Try again; after an update it says so instead', async () => {
    (globalThis as any).chrome = { runtime: { id: 'x' } };
    const { readFailure } = await import('../../editor-core/code-links');
    const retry = vi.fn();
    const note = readFailure('The code', 'Request timed out', retry);
    expect(note.textContent).toContain('The code could not be read: Request timed out.');
    const again = note.querySelector('button')!;
    expect(again.textContent).toBe('Try again');
    again.click();
    expect(retry).toHaveBeenCalledOnce();
    const gone = readFailure('The code', 'Extension context invalidated.', retry);
    expect(gone.textContent).toBe('Companion was updated. Reopen this window.');
    expect(gone.querySelector('button')).toBeNull();
  });
});
