// @vitest-environment happy-dom
/**
 * A block comment over several lines is a comment on every line, in every
 * static rendering (lib/ec-format tokenizeEcLineState / ecCommentStarts,
 * used by code-view renderCode: the object window, the editor's previews and
 * hover card; Code Search's context lines; the EC book). The editor itself
 * (CodeMirror StreamLanguage) carries the same state.
 */
import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { ensureSyntaxTree } from '@codemirror/language';
import { ecCommentStarts, tokenizeEcLine, tokenizeEcLineState } from '../ec-format';
import { renderCode } from '../../editor-core/code-view';
import { extendedLanguage } from '../../editor-core/ec/language';

const kinds = (line: string, inComment = false) => tokenizeEcLine(line, inComment).map(t => [line.slice(t.start, t.end), t.kind]);

describe('block comments over lines', () => {
  it('a three-line comment: every line is comment, the code after it is not', () => {
    const lines = ['_a := 1 /* Assessment profile catalogue,', ' assessment_default_profile (same rules,', ' as before) */ _b := 2'];
    expect(ecCommentStarts(lines)).toEqual([false, true, true]);
    expect(kinds(lines[1], true)).toEqual([[lines[1], 'cmt']]);
    const last = tokenizeEcLine(lines[2], true);
    expect(lines[2].slice(last[0].start, last[0].end)).toBe(' as before) */');
    expect(last[0].kind).toBe('cmt');
    expect(last.some(t => t.kind !== 'cmt' && lines[2].slice(t.start, t.end) === '_b')).toBe(true);
  });

  it('a comment opened and closed on one line is followed by code, and the next line is code', () => {
    expect(tokenizeEcLineState('/* x */ _y := 1').inBlockComment).toBe(false);
    expect(ecCommentStarts(['/* x */ _y := 1', '_z := 2'])).toEqual([false, false]);
    expect(kinds('/**/')).toEqual([['/**/', 'cmt']]);
  });

  it('an unterminated comment runs to the end of the text', () => {
    expect(ecCommentStarts(['_a := 1 /* open', 'still', 'and still'])).toEqual([false, true, true]);
    expect(tokenizeEcLineState('/*/').inBlockComment).toBe(true);
  });

  it('/* and */ inside a string open and close nothing', () => {
    expect(tokenizeEcLineState('_s := "a /* b"').inBlockComment).toBe(false);
    expect(ecCommentStarts(['_s := "a /* b"', '_t := 1'])).toEqual([false, false]);
    // Inside a comment, quotes are comment text: "*/" ends the comment.
    expect(tokenizeEcLineState('say "*/" here', true).inBlockComment).toBe(false);
  });

  it('renderCode colours the later lines of a comment as comment (previews, hover card, object window)', () => {
    const v = renderCode('x := 1\n/* one\ntwo\nthree */\ny := 2', { label: 't' });
    const rows = [...v.el.querySelectorAll('.ow-ln .c')];
    expect(rows[2].querySelector('.s-cmt')?.textContent).toBe('two');
    expect(rows[3].querySelector('.s-cmt')?.textContent).toBe('three */');
    expect(rows[4].querySelector('.s-cmt')).toBeNull();
  });

  it('the editor (CodeMirror) carries the comment state across lines', () => {
    const doc = 'x := 1\n/* one\n"two /*"\nthree */\ny := "/*"\nz := 3';
    const state = EditorState.create({ doc, extensions: [extendedLanguage] });
    const tree = ensureSyntaxTree(state, doc.length, 5000)!;
    const at = (pos: number) => tree.resolveInner(pos, 1).type.name;
    expect(at(doc.indexOf('two'))).toMatch(/comment/i);
    expect(at(doc.indexOf('three'))).toMatch(/comment/i);
    expect(at(doc.indexOf('z :='))).not.toMatch(/comment/i);
  });
});
