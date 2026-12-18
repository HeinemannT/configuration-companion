import { afterEach, describe, expect, it } from 'vitest';
import { builtinReferenceSource, classifyBuiltin, UNSELECTABLE_REASON } from '../builtin-properties';
import { formatCalendarDate, formatSystemTime, setCalendarZone } from '../calendar-date';
import { allowedSourceOf, type FieldDescription } from '../property-schema';

const ref = (name: string, allowedTypes: string[], extra: Partial<FieldDescription> = {}): FieldDescription => ({
  name, id: name, businessId: name, displayName: name, category: 'General', sortIndex: 1, type: allowedTypes[0],
  editable: true, reference: true, methodVisibility: 'VISIBLE', locationsWhereVisible: ['CSPROP'],
  referenceConstraints: { allowedTypes, allowBlank: false, allowOnlyExactClass: false, advanced: false }, ...extra,
} as FieldDescription);

describe('allowed objects Extended Code can list (measured on Steadfast DEV)', () => {
  it('Period type: `SELECT PeriodStorage` fails ("Type PeriodStorage not found"); its classes are listed instead', () => {
    expect(builtinReferenceSource(ref('periodStorage', ['PeriodStorage']))).toEqual({ mode: 'by-type', types: ['SystemPeriod', 'CustomPeriod'], exactClass: false });
    const model = classifyBuiltin(ref('periodStorage', ['PeriodStorage']), { enums: {} });
    expect(model.editability.ok).toBe(true);
  });

  it('access lists: Principal is listed as users and groups (custom definitions too)', () => {
    expect(builtinReferenceSource(ref('readAccessors', ['Principal']))).toMatchObject({ types: ['User', 'Group'] });
    expect(allowedSourceOf(ref('x', ['Principal'], { customField: true }), { hasExpression: false, hasSelectionRoots: false, filtered: false } as never))
      .toEqual({ mode: 'by-type', types: ['User', 'Group'], exactClass: false });
  });

  it('a row allowing a type no class list stands for is read-only with a short reason', () => {
    for (const types of [['BusinessTreeObject', 'Category'], ['Input', 'Action', 'WebChild'], ['NotificationTransport', 'FlowProject']]) {
      expect(builtinReferenceSource(ref('x', types))).toBeUndefined();
      expect(classifyBuiltin(ref('x', types), { enums: {} }).editability).toEqual({ ok: false, reason: 'by-type', text: UNSELECTABLE_REASON });
    }
  });

  it('a plain type is listed as it is', () => {
    expect(builtinReferenceSource(ref('card', ['Card']))).toMatchObject({ types: ['Card'] });
  });
});

describe('dates in words', () => {
  afterEach(() => setCalendarZone(undefined));

  it('calendar dates: "1 Sep 2026", never "Sept"', () => {
    expect(formatCalendarDate('2026-09-01')).toBe('1 Sep 2026');
    expect(formatCalendarDate('2026-12-17')).toBe('17 Dec 2026');
  });

  it('times BMP sets: in the browser\'s zone, UTC for the hover', () => {
    setCalendarZone('Europe/Berlin');
    expect(formatSystemTime('2026-12-17 14:32:44 UTC')).toEqual({ text: '17 Dec 2026, 15:32', utc: '17 Dec 2026, 14:32:44 UTC' });
    expect(formatSystemTime('2026-06-30 23:05:00 UTC')).toEqual({ text: '1 Jul 2026, 01:05', utc: '30 Jun 2026, 23:05:00 UTC' });
    expect(formatSystemTime('Mar 1, 2026')).toBeNull();
  });
});
