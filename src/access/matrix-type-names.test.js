import { expect, it } from 'vitest';
import { typeNamesFromAtlas, loadMatrixTypeNames } from './matrix-type-names';

it('takes only the names BMP gave, in Atlas\'s form, and none without a stored model', async () => {
  const model = { types: {
    CeRiskAssessment: { cls: 'CeRiskAssessment', name: 'Enterprise risk assessment' },
    Organisation: { cls: 'Organisation', name: 'Enterprise unit' },
    Note: { cls: 'Note', name: '' },
    Scorecard: { cls: 'Scorecard', name: 'Scorecard' },
  } };
  expect(typeNamesFromAtlas(model)).toEqual({ CeRiskAssessment: 'CE Risk Assessment', Organisation: 'Enterprise unit' });
  expect(typeNamesFromAtlas(null)).toEqual({});
  expect(await loadMatrixTypeNames('')).toEqual({});
});
