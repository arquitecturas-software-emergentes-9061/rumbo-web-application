import { Notification, keepRead, lastPage, markInPage, parsePage, typeLabel } from './notification.model';

describe('Notification model', () => {
  const unread: Notification = {
    id: 'a', type: 'WELCOME', channel: 'IN_APP', priority: 'NORMAL', siteId: null, title: 'T', message: 'M',
    detail: null, read: false, readAt: null, createdAt: '2026-11-20T15:00:00Z'
  };
  const read = { ...unread, read: true, readAt: '2026-11-21T15:00:00Z' };

  it('never turns a read notification back to unread', () => {
    expect(keepRead(read, unread)).toEqual(read);
    expect(keepRead(unread, read)).toEqual(read);
    expect(keepRead({ ...read, id: 'b' }, unread)).toEqual(unread);
    expect(keepRead(null, unread)).toEqual(unread);
  });

  it('discounts a read notification only once from the counter', () => {
    const page = { items: [unread], page: 0, size: 20, total: 1, unread: 3 };
    const marked = markInPage(page, read);
    expect(marked).toEqual({ ...page, items: [read], unread: 2 });
    expect(markInPage(marked, read).unread).toBe(2);
  });

  it('labels known types and falls back for unknown ones', () => {
    expect(typeLabel('SUBSCRIPTION_ACTIVATED')).toBe('Suscripción');
    expect(typeLabel('INCIDENT_REPORTED')).toBe('Incidencia');
    expect(typeLabel('BEACON_DEACTIVATED')).toBe('Balizas');
    expect(typeLabel('SIGNAL_SURVEYS_INVALIDATED')).toBe('Balizas');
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
