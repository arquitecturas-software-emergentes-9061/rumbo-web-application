import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { NotificationsService } from './notifications.service';

describe('Notifications HTTP contract', () => {
  let service: NotificationsService;
  let http: HttpTestingController;
  const base = environment.apiUrl + '/notifications';
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(NotificationsService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('lists a page in Spanish without sending any account or organization', () => {
    service.list({ unreadOnly: true, page: 2 }).subscribe();
    const call = http.expectOne(request => request.method === 'GET' && request.url === base);
    expect(call.request.params.keys().sort()).toEqual(['page', 'size', 'unread']);
    expect(call.request.params.get('unread')).toBe('true');
    expect(call.request.params.get('page')).toBe('2');
    expect(call.request.params.get('size')).toBe('20');
    expect(call.request.headers.get('Accept-Language')).toBe('es-PE');
    call.flush({ items: [], page: 2, size: 20, total: 0, unread: 0 });
  });

  it('narrows the list by type and size', () => {
    service.list({ unreadOnly: false, page: 0, size: 5, types: ['MAP_PUBLISHED'] }).subscribe();
    const call = http.expectOne(request => request.url === base);
    expect(call.request.params.keys().sort()).toEqual(['page', 'size', 'type', 'unread']);
    expect(call.request.params.get('type')).toBe('MAP_PUBLISHED');
    expect(call.request.params.get('size')).toBe('5');
    call.flush({ items: [], page: 0, size: 5, total: 0, unread: 0 });
  });

  it('asks for several types at once by repeating the type', () => {
    service.list({ unreadOnly: false, page: 0, types: ['BEACON_DEACTIVATED', 'SIGNAL_SURVEYS_INVALIDATED'] }).subscribe();
    const call = http.expectOne(request => request.url === base);
    expect(call.request.params.getAll('type')).toEqual(['BEACON_DEACTIVATED', 'SIGNAL_SURVEYS_INVALIDATED']);
    expect(call.request.urlWithParams).toContain('type=BEACON_DEACTIVATED&type=SIGNAL_SURVEYS_INVALIDATED');
    call.flush({ items: [], page: 0, size: 20, total: 0, unread: 0 });
  });

  it('sends no type when the list is empty', () => {
    service.list({ unreadOnly: false, page: 0, types: [] }).subscribe();
    const call = http.expectOne(request => request.url === base);
    expect(call.request.params.has('type')).toBe(false);
    call.flush({ items: [], page: 0, size: 20, total: 0, unread: 0 });
  });

  it('narrows the list by site and priority', () => {
    service.list({ unreadOnly: false, page: 0, siteId: 's1', priority: 'HIGH' }).subscribe();
    const call = http.expectOne(request => request.url === base);
    expect(call.request.params.keys().sort()).toEqual(['page', 'priority', 'siteId', 'size', 'unread']);
    expect(call.request.params.get('siteId')).toBe('s1');
    expect(call.request.params.get('priority')).toBe('HIGH');
    call.flush({ items: [], page: 0, size: 20, total: 0, unread: 0 });
  });

  it('lists the sites of the session without sending any account', () => {
    service.listSites().subscribe();
    const call = http.expectOne({ method: 'GET', url: environment.apiUrl + '/sites' });
    expect(call.request.params.keys()).toEqual([]);
    call.flush([]);
  });

  it('reads one notification escaping its id', () => {
    service.get('a/b').subscribe();
    const call = http.expectOne({ method: 'GET', url: base + '/a%2Fb' });
    expect(call.request.headers.get('Accept-Language')).toBe('es-PE');
    call.flush({});
  });

  it('reads the delivery status escaping the id and without sending any account', () => {
    service.delivery('a/b').subscribe();
    const call = http.expectOne({ method: 'GET', url: base + '/a%2Fb/delivery' });
    expect(call.request.params.keys()).toEqual([]);
    call.flush({});
  });

  it('marks one as read', () => {
    service.markRead('n1').subscribe();
    const call = http.expectOne({ method: 'POST', url: base + '/n1/read' });
    expect(call.request.headers.get('Accept-Language')).toBe('es-PE');
    call.flush({});
  });

  it('marks all as read and reports how many changed', () => {
    let updated = 0;
    service.markAllRead().subscribe(value => updated = value);
    http.expectOne({ method: 'POST', url: base + '/read-all' }).flush({ updated: 4 });
    expect(updated).toBe(4);
  });
});
