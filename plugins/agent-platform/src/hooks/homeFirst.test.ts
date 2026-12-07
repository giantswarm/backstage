import { homeFirst } from './homeFirst';

const FLEET = ['gazelle', 'garm', 'grizzly'];

describe('homeFirst', () => {
  it('asks the home alone until it has answered', () => {
    expect(homeFirst(FLEET, 'gazelle', false)).toEqual({
      homeSettled: false,
      queried: ['gazelle'],
    });
  });

  it('asks every installation once the home has answered', () => {
    expect(homeFirst(FLEET, 'gazelle', true)).toEqual({
      homeSettled: true,
      queried: FLEET,
    });
  });

  it('asks every installation from the start without a home', () => {
    expect(homeFirst(FLEET, undefined, false)).toEqual({
      homeSettled: true,
      queried: FLEET,
    });
  });

  it('asks every installation from the start when the scope leaves the home out', () => {
    expect(homeFirst(['garm', 'grizzly'], 'gazelle', false)).toEqual({
      homeSettled: true,
      queried: ['garm', 'grizzly'],
    });
  });

  it('returns the array it was given once the home has settled', () => {
    expect(homeFirst(FLEET, 'gazelle', true).queried).toBe(FLEET);
  });
});
