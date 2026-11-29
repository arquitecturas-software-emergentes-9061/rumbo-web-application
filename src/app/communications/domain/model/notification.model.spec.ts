import { lastPage, parsePage, typeLabel } from './notification.model';

describe('Notification model', () => {
  it('labels known types and falls back for unknown ones', () => {
    expect(typeLabel('SUBSCRIPTION_ACTIVATED')).toBe('Suscripción');
    expect(typeLabel('INCIDENT_REPORTED')).toBe('Incidencia');
    expect(typeLabel('SOMETHING_NEW')).toBe('Aviso');
  });

  it.each([[0, 0], [1, 0], [20, 0], [21, 1], [40, 1], [41, 2]])('places the last page of %s items at %s', (total, page) => {
    expect(lastPage(total, 20)).toBe(page);
  });

  it.each([[null, 0], ['1', 0], ['3', 2], ['0', 0], ['-2', 0], ['abc', 0], ['1.5', 0], ['99999999999', 0]])(
    'reads the URL page %s as index %s', (value, page) => {
      expect(parsePage(value)).toBe(page);
    });
});
