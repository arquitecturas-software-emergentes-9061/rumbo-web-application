import { NOTICE_KINDS, parseKind, siteName } from './administrative-notice.model';

describe('Administrative notice model', () => {
  it('covers subscription, maps and incidents but no personal account notice', () => {
    expect(NOTICE_KINDS.map(kind => kind.type)).toEqual(['SUBSCRIPTION_ACTIVATED', 'MAP_PUBLISHED', 'INCIDENT_REPORTED']);
  });

  it.each([['mapas', 'MAP_PUBLISHED'], ['MAP_PUBLISHED', undefined], ['', undefined], [null, undefined]])(
    'reads the URL type %s as %s', (value, type) => {
      expect(parseKind(value)?.type).toBe(type);
    });

  it('names only known sites', () => {
    const sites = [{ id: 's1', name: 'Sede Norte' }];
    expect(siteName('s1', sites)).toBe('Sede Norte');
    expect(siteName('s2', sites)).toBe('Sede no disponible');
    expect(siteName('s1', null)).toBeNull();
    expect(siteName(null, sites)).toBeNull();
  });
});
