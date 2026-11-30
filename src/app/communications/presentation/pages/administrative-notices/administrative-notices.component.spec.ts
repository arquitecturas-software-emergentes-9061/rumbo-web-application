import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject } from 'rxjs';
import { AUTH_PORT } from '../../../../iam/application/iam.ports';
import { NOTIFICATIONS_PORT } from '../../../application/communications.ports';
import { NoticeSite } from '../../../domain/model/administrative-notice.model';
import { Notification, NotificationPage, NotificationQuery } from '../../../domain/model/notification.model';
import { AdministrativeNoticesComponent } from './administrative-notices.component';

const notice = (id: string, changes: Partial<Notification> = {}): Notification => ({
  id, type: 'MAP_PUBLISHED', channel: 'IN_APP', priority: 'NORMAL', siteId: 's1', title: 'Título ' + id,
  message: 'Mensaje ' + id, detail: null, read: false, readAt: null, createdAt: '2026-11-20T15:00:00Z', ...changes
});
const pageOf = (items: Notification[], changes: Partial<NotificationPage> = {}): NotificationPage => ({
  items, page: 0, size: 20, total: items.length, unread: 9, ...changes
});
const failure = (status: number) => new HttpErrorResponse({ status });
const BASE = '/notifications/administrative';

describe('AdministrativeNoticesComponent', () => {
  let harness: RouterTestingHarness;
  let element: HTMLElement;
  let lists: { query: NotificationQuery; reply: Subject<NotificationPage> }[];
  let siteReplies: Subject<NoticeSite[]>[];

  beforeEach(() => {
    lists = [];
    siteReplies = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'notifications/administrative', component: AdministrativeNoticesComponent }]),
        { provide: AUTH_PORT, useValue: {} },
        { provide: NOTIFICATIONS_PORT, useValue: {
          list: (query: NotificationQuery) => { const reply = new Subject<NotificationPage>(); lists.push({ query, reply }); return reply; },
          listSites: () => { const reply = new Subject<NoticeSite[]>(); siteReplies.push(reply); return reply; }
        } }
      ]
    });
  });

  const settle = async () => { await harness.fixture.whenStable(); harness.detectChanges(); };
  const open = async (query = '') => {
    harness = await RouterTestingHarness.create(BASE + query);
    element = harness.routeNativeElement!;
    harness.detectChanges();
  };
  const go = async (query: string) => { await TestBed.inject(Router).navigateByUrl(BASE + query); await settle(); };
  const answer = async (index: number, value: NotificationPage) => { lists[index].reply.next(value); await settle(); };
  const fail = async (index: number, status: number) => { lists[index].reply.error(failure(status)); await settle(); };
  const answerSites = async () => {
    siteReplies[siteReplies.length - 1].next([{ id: 's1', name: 'Sede Norte' }, { id: 's2', name: 'Sede Sur' }]);
    await settle();
  };
  const failSites = async () => { siteReplies[siteReplies.length - 1].error(failure(500)); await settle(); };
  const section = (slug: string) => element.querySelector('#' + slug) as HTMLElement;
  const click = async (text: string, root: HTMLElement = element) => {
    (Array.from(root.querySelectorAll('button, a')).find(item => item.textContent?.trim() === text) as HTMLElement).click();
    await settle();
  };

  it('asks for the latest notices of the three administrative types only', async () => {
    await open();
    expect(lists.map(item => item.query)).toEqual(['SUBSCRIPTION_ACTIVATED', 'MAP_PUBLISHED', 'INCIDENT_REPORTED']
      .map(type => expect.objectContaining({ type, unreadOnly: false, page: 0, size: 5 })));
    expect(section('mapas').textContent).toContain('Cargando avisos…');
  });

  it('shows date, priority, site, read state and total and opens the detail in the center', async () => {
    await open();
    await answerSites();
    await answer(2, pageOf([notice('a', { priority: 'HIGH' })], { total: 8, size: 5 }));
    const text = section('incidencias').textContent!;
    for (const part of ['Título a', 'Mensaje a', '20/11/2026', 'Prioridad alta', 'Sede Norte', 'No leída', '8 avisos'])
      expect(text).toContain(part);
    expect(section('incidencias').querySelector('.item')?.getAttribute('href')).toBe('/notifications?id=a');
    expect(element.textContent).not.toContain('9 sin leer');
  });

  it('keeps each section independent when one fails and retries only that one', async () => {
    await open();
    await answer(0, pageOf([]));
    await answer(1, pageOf([notice('map')]));
    await fail(2, 500);
    expect(section('suscripcion').textContent).toContain('Aún no hay avisos de suscripción.');
    expect(section('mapas').textContent).toContain('Título map');
    expect(section('incidencias').textContent).toContain('No se pudieron cargar los avisos.');
    await click('Reintentar', section('incidencias'));
    expect(lists.length).toBe(4);
    expect(lists[3].query.type).toBe('INCIDENT_REPORTED');
    await answer(3, pageOf([notice('late')]));
    expect(section('incidencias').querySelector('[role="alert"]')).toBeNull();
    expect(section('incidencias').textContent).toContain('Título late');
  });

  it.each([[0, 'No hay conexión'], [403, 'no tiene permiso']])('explains the error %s', async (status, text) => {
    await open();
    await fail(1, status);
    expect(section('mapas').textContent).toContain(text);
  });

  it('opens the full list of a section and paginates it', async () => {
    await open();
    await answer(1, pageOf([notice('a')], { total: 41, size: 5 }));
    await click('Ver todos', section('mapas'));
    expect(TestBed.inject(Router).url).toBe(BASE + '?tipo=mapas');
    expect(lists[3].query).toEqual(expect.objectContaining({ type: 'MAP_PUBLISHED', page: 0, size: 20 }));
    await answer(3, pageOf([notice('a')], { total: 41 }));
    expect(element.textContent).toContain('Página 1 de 3');
    await click('Siguiente');
    expect(lists[4].query.page).toBe(1);
    expect(section('suscripcion')).toBeNull();
  });

  it('hides "Ver todos" when everything is already visible', async () => {
    await open();
    await answer(1, pageOf([notice('a')], { size: 5 }));
    expect(section('mapas').textContent).not.toContain('Ver todos');
  });

  it('goes back to the last page with data', async () => {
    await open('?tipo=mapas&pagina=5');
    await answer(0, pageOf([], { page: 4, total: 21 }));
    expect(TestBed.inject(Router).url).toBe(BASE + '?tipo=mapas&pagina=2');
    expect(lists[1].query.page).toBe(1);
  });

  it('discards an invalid type from the URL', async () => {
    await open('?tipo=WELCOME&pagina=3');
    expect(lists.length).toBe(3);
    expect(lists.every(item => item.query.page === 0)).toBe(true);
  });

  it('ignores the late answer of previous criteria', async () => {
    await open('?tipo=mapas');
    await go('?tipo=mapas&pagina=2');
    await answer(1, pageOf([notice('new')], { page: 1, total: 21 }));
    await answer(0, pageOf([notice('old')]));
    expect(element.textContent).toContain('Título new');
    expect(element.textContent).not.toContain('Título old');
  });

  it('keeps the visible notices while refreshing', async () => {
    await open('?tipo=mapas');
    await answer(0, pageOf([notice('a')]));
    await click('Actualizar');
    expect(lists[1].query).toEqual(lists[0].query);
    expect(element.textContent).toContain('Título a');
  });

  it('keeps the notices visible when the sites fail and retries them', async () => {
    await open();
    await failSites();
    await answer(1, pageOf([notice('a')]));
    expect(section('mapas').textContent).toContain('Título a');
    await click('Reintentar sedes');
    await answerSites();
    expect(section('mapas').textContent).toContain('Sede Norte');
    expect(element.textContent).not.toContain('No se pudieron cargar tus sedes');
  });
});
