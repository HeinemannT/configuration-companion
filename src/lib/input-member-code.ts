/**
 * What a member of an input set holds in code, for the page's member badges,
 * the input view's card and the side panel's Browse rows.
 *
 * Code comes ONLY from the object read (`readFullObjects`, the binary
 * IntegrationGetObjectCommand), which returns the stored text of each code
 * property. It is never read through Extended Code: `_o.expression` RUNS the
 * script (even in a preview), and a button's script changes data.
 *
 * Pure: no chrome.*, no I/O; the handler (handlers/input-members.ts) does the
 * read.
 */

import type { FullObject } from './object-read';

/** Lines of the main expression sent along (the card and the peek show
 *  fewer). */
export const MEMBER_CODE_HEAD_LINES = 8;
const HEAD_CHARS = 900;

/** Which code property is a member's main one, by type, in order of
 *  preference: the first that holds code is shown. A button's script, a
 *  label's or input's value. */
export const MAIN_CODE_PROPS: Readonly<Record<string, readonly string[]>> = {
  ButtonInput: ['expression', 'destinationExpression', 'afterExpression', 'initExpression', 'defaultExpression', 'showExpression', 'enableExpression', 'refreshExpression'],
  Label: ['defaultExpression', 'expression', 'showExpression', 'refreshExpression'],
  TextInput: ['defaultExpression', 'showExpression', 'enableExpression', 'refreshExpression'],
  NumberInput: ['defaultExpression', 'showExpression', 'enableExpression', 'refreshExpression'],
  DateInput: ['defaultExpression', 'showExpression', 'enableExpression', 'refreshExpression'],
  BooleanInput: ['defaultExpression', 'showExpression', 'enableExpression', 'refreshExpression'],
  ListInput: ['defaultExpression', 'showExpression', 'enableExpression', 'refreshExpression'],
  ChoiceInput: ['defaultExpression', 'showExpression', 'enableExpression', 'refreshExpression'],
  ReferenceInput: ['expression', 'filterExpression', 'defaultExpression', 'showExpression', 'enableExpression', 'refreshExpression'],
  ButtonGroup: ['showExpression', 'enableExpression'],
  InputSet: ['showExpression', 'enableExpression', 'afterExpression'],
};

/** A member's main code property: the first of its type's preferred ones
 *  (MAIN_CODE_PROPS) that holds code, else the first of `others` that does.
 *  The one rule for every member list (Browse, hover cards, the object window). */
export function pickMainCodeProp(type: string, others: readonly string[], filled: (prop: string) => boolean): string | undefined {
  return (MAIN_CODE_PROPS[type] ?? []).find(filled) ?? others.find(filled);
}

export interface MemberCodeHead {
  /** The property (as OPEN_EDITOR takes it). */
  prop: string;
  /** Its first lines (at most MEMBER_CODE_HEAD_LINES). */
  head: string;
  /** Lines in the whole text. */
  lines: number;
}

export interface InputMemberCode {
  rid: string;
  type: string;
  name: string;
  businessId: string;
  /** The member it hangs under (input set, button group), when listed. */
  parent?: string;
  /** The main code property that holds code, if any. */
  main?: MemberCodeHead;
  /** Every code property that holds code (main first). */
  codeProps: string[];
}

function codeText(o: FullObject, prop: string): string {
  const v = o.props[prop];
  if (!v || (v.kind !== 'code' && v.kind !== 'text')) return '';
  return v.text.trim() ? v.text : '';
}

/** Code properties of a full object that hold text: every `code` value,
 *  and the type's known code properties when the read typed them as text. */
function filledCodeProps(o: FullObject): string[] {
  const preferred = MAIN_CODE_PROPS[o.type] ?? [];
  const fromKind = Object.entries(o.props).filter(([, v]) => v.kind === 'code' && v.text.trim()).map(([k]) => k);
  const fromList = preferred.filter(p => codeText(o, p) && /Expression$|^expression$/.test(p));
  return [...new Set([...fromList, ...fromKind])];
}

export function headOf(text: string, maxLines = MEMBER_CODE_HEAD_LINES): MemberCodeHead['head'] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  return lines.slice(0, maxLines).join('\n').slice(0, HEAD_CHARS);
}

/** The code summary of one member from its full object read. */
export function summarizeMemberCode(o: FullObject, parent?: string): InputMemberCode {
  const props = filledCodeProps(o);
  const mainProp = pickMainCodeProp(o.type, props, p => props.includes(p));
  const text = mainProp ? codeText(o, mainProp) : '';
  const codeProps = mainProp ? [mainProp, ...props.filter(p => p !== mainProp)] : props;
  return {
    rid: o.rid,
    type: o.type,
    name: o.name,
    businessId: o.businessId,
    ...(parent ? { parent } : {}),
    ...(mainProp && text ? { main: { prop: mainProp, head: headOf(text), lines: text.replace(/\r\n?/g, '\n').split('\n').length } } : {}),
    codeProps,
  };
}

/** One line of the main expression for a peek: its first line that is not
 *  blank or a comment. */
export function peekLine(code: InputMemberCode | undefined): string {
  const head = code?.main?.head ?? '';
  const line = head.split('\n').map(l => l.trim()).find(l => l && !l.startsWith('//') && !l.startsWith('/*') && !l.startsWith('*'));
  return line ?? head.split('\n')[0]?.trim() ?? '';
}

/** "2 more code properties", or '' when there are none. */
export function moreCodeText(code: InputMemberCode | undefined): string {
  const n = Math.max(0, (code?.codeProps.length ?? 0) - (code?.main ? 1 : 0));
  return n ? `${n} more code ${n === 1 ? 'property' : 'properties'}` : '';
}
