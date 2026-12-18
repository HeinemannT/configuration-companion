// @vitest-environment happy-dom
/**
 * The editor header's property switcher (second audit, item 1): it names the
 * open code property, lists the type's code properties with the ones holding
 * code marked, and opens the chosen one.
 */
import { describe, expect, it, vi } from 'vitest';
import { buildPropSwitch, propChoices, propSwitchTitle } from '../prop-switch';

describe('property switcher', () => {
  const code = { expression: '_x := 1', showExpression: '', afterExpression: 'true' };

  it('lists every code property of a button, the ones with code marked, and unsaved changes', () => {
    const choices = propChoices('ButtonInput', code, { unsaved: p => p === 'afterExpression', overrides: { expression: true } });
    expect(choices.map(c => c.prop)).toEqual(['showExpression', 'enableExpression', 'expression', 'initExpression', 'afterExpression', 'refreshExpression']);
    expect(choices.filter(c => c.hasCode).map(c => c.prop)).toEqual(['expression', 'afterExpression']);
    expect(choices.find(c => c.prop === 'afterExpression')!.unsaved).toBe(true);
    expect(choices.find(c => c.prop === 'expression')!.overridden).toBe(true);
    // Read and empty, versus not read yet: never "No code" for a property that was not read.
    expect(choices.find(c => c.prop === 'showExpression')!.read).toBe(true);
    expect(choices.find(c => c.prop === 'initExpression')!.read).toBe(false);
  });

  it('names the open property and opens the chosen one', () => {
    const choose = vi.fn();
    const el = buildPropSwitch('expression', propChoices('ButtonInput', code), choose);
    document.body.append(el);
    const btn = el.querySelector<HTMLButtonElement>('.editor-prop-btn')!;
    expect(btn.textContent).toBe('Expression▾');
    expect(btn.title).toBe(propSwitchTitle('expression', 6));
    btn.click();
    const items = [...el.querySelectorAll<HTMLButtonElement>('.editor-prop-item')];
    expect(items).toHaveLength(6);
    expect(items.filter(i => i.querySelector('.editor-prop-mark.on')).map(i => i.dataset.prop)).toEqual(['expression', 'afterExpression']);
    items.find(i => i.dataset.prop === 'showExpression')!.click();
    expect(choose).toHaveBeenCalledWith('showExpression');
    expect(el.querySelector('.editor-prop-menu')).toBeNull();
  });

  it('closes on a press outside and on Escape, choosing nothing', () => {
    const choose = vi.fn();
    const el = buildPropSwitch('expression', propChoices('ButtonInput', code), choose);
    document.body.append(el);
    const btn = el.querySelector<HTMLButtonElement>('.editor-prop-btn')!;
    btn.click();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(el.querySelector('.editor-prop-menu')).toBeNull();
    btn.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(el.querySelector('.editor-prop-menu')).toBeNull();
    expect(choose).not.toHaveBeenCalled();
  });
});
