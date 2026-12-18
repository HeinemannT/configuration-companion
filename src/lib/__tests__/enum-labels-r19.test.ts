import { describe, expect, it } from 'vitest';
import { enumLabel, schemaLabels, tidyConstant } from '../property-labels';
import type { TypePropertySchema } from '../property-schema';

describe('option labels of enum constants', () => {
  it('splits a constant written without separators into words, where it reads as known words', () => {
    expect(tidyConstant('OBJECTSESSION')).toBe('Object session');
    expect(tidyConstant('ADMINVISIBLEONLY')).toBe('Admin visible only');
    expect(tidyConstant('VISIBLEASPARENTONLY')).toBe('Visible as parent only');
    expect(tidyConstant('NOVISIBLE')).toBe('No visible');
    expect(tidyConstant('FIRSTSTATUS')).toBe('First status');
    // Whole words and unknown ones stay one word.
    expect(tidyConstant('MULTILINE')).toBe('Multiline');
    expect(tidyConstant('INSIDE')).toBe('Inside');
    expect(tidyConstant('BINOMIAL')).toBe('Binomial');
    expect(tidyConstant('SINGLE_LINE')).toBe('Single line');
    expect(tidyConstant('KPI_ACTION_PLAN')).toBe('Kpi action plan');
  });

  it('takes the server\'s label when the bundle names the enum otherwise (Steadfast DEV, BMP 5.6.20)', () => {
    const schema = {
      fields: [{ type: 'Persistence' }, { type: 'VisibilityEnum' }, { type: 'FrequencyDistributionType' }],
      enums: {
        Persistence: ['SESSION', 'OBJECT', 'OBJECTSESSION'],
        VisibilityEnum: ['VISIBLE', 'NOVISIBLE', 'ADMINVISIBLEONLY', 'VISIBLEASPARENTONLY'],
        FrequencyDistributionType: ['BINOMIAL', 'POISSON'],
      },
    } as unknown as Pick<TypePropertySchema, 'fields' | 'enums'>;
    const bundle = {
      'PersistStrategy.session': 'Session', 'PersistStrategy.object': 'Object', 'PersistStrategy.objectsession': 'Object session',
      'Person.object': 'Wrong', 'Visibillity.visible': 'Visible', 'Visibillity.novisible': 'Not visible',
      'Visibillity.adminVisibleOnly': 'Only visible for Admin', 'Visibillity.visibleAsParentOnly': 'Only visible when displayed as page',
      'FrequencyDistribution.binomial': 'Binomial', 'FrequencyDistribution.poisson': 'Poisson',
    };
    const labels = schemaLabels(schema, bundle);
    expect(enumLabel('Persistence', 'OBJECTSESSION', labels)).toBe('Object session');
    expect(enumLabel('Persistence', 'OBJECT', labels)).toBe('Object');
    expect(enumLabel('VisibilityEnum', 'NOVISIBLE', labels)).toBe('Not visible');
    expect(enumLabel('VisibilityEnum', 'ADMINVISIBLEONLY', labels)).toBe('Only visible for Admin');
    expect(enumLabel('FrequencyDistributionType', 'POISSON', labels)).toBe('Poisson');
  });

  it('does not borrow labels from a prefix that holds only one of the constants', () => {
    const schema = { fields: [{ type: 'Persistence' }], enums: { Persistence: ['SESSION', 'OBJECTSESSION'] } } as unknown as Pick<TypePropertySchema, 'fields' | 'enums'>;
    const labels = schemaLabels(schema, { 'Person.session': 'Wrong' });
    expect(enumLabel('Persistence', 'SESSION', labels)).toBe('Session');
    expect(enumLabel('Persistence', 'OBJECTSESSION', labels)).toBe('Object session');
  });
});
