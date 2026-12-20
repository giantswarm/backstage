import { conditionTone } from './fluxConditions';

describe('conditionTone', () => {
  it.each([
    ['Ready', 'True', 'success'],
    ['Ready', 'False', 'danger'],
    ['Ready', 'Unknown', 'info'],
    ['Released', 'False', 'danger'],
    ['TestSuccess', 'True', 'success'],
    ['Stalled', 'True', 'danger'],
    ['Stalled', 'False', 'success'],
    ['Reconciling', 'True', 'info'],
    ['Reconciling', 'False', 'success'],
    ['Drifted', 'True', 'warning'],
    ['Remediated', 'True', 'danger'],
    ['Remediated', 'False', 'danger'],
  ])('reads %s=%s as %s', (type, status, tone) => {
    expect(conditionTone(type, status)).toBe(tone);
  });
});
