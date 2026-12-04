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

  it('asks for the latest notices of the four administrative kinds only', async () => {
    await open();
    expect(lists.map(item => item.query)).toEqual([['SUBSCRIPTION_ACTIVATED'], ['MAP_PUBLISHED'], ['INCIDENT_REPORTED'], ['BEACON_DEACTIVATED', 'SIGNAL_SURVEYS_INVALIDATED']]
      .map(types => expect.objectContaining({ types, unreadOnly: false, page: 0, size: 5 })));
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
    expect(lists.length).toBe(5);
    expect(lists[4].query.types).toEqual(['INCIDENT_REPORTED']);
    await answer(4, pageOf([notice('late')]));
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
    expect(lists[4].query).toEqual(expect.objectContaining({ types: ['MAP_PUBLISHED'], page: 0, size: 20 }));
    await answer(4, pageOf([notice('a')], { total: 41 }));
    expect(element.textContent).toContain('Página 1 de 3');
    await click('Siguiente');
    expect(lists[5].query.page).toBe(1);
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
    expect(lists.length).toBe(4);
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

  const select = (name: string) => element.querySelector('select[name="' + name + '"]') as HTMLSelectElement;
  const choose = async (name: string, value: string) => {
    select(name).value = value;
    select(name).dispatchEvent(new Event('change'));
    await settle();
  };

  it('filters by site, type and priority in the API and keeps them in the URL', async () => {
    await open('?tipo=mapas&pagina=2');
    await answerSites();
    await choose('sede', 's2');
    await choose('prioridad', 'alta');
    await choose('tipo', 'incidencias');
    expect(TestBed.inject(Router).url).toBe(BASE + '?tipo=incidencias&sede=s2&prioridad=alta');
    expect(lists[lists.length - 1].query)
      .toEqual({ unreadOnly: false, page: 0, size: 20, types: ['INCIDENT_REPORTED'], siteId: 's2', priority: 'HIGH' });
    await answer(lists.length - 1, pageOf([]));
    expect(element.textContent).toContain('Ningún aviso coincide con los filtros.');
  });

  it('offers only own sites and restores the filters of the URL', async () => {
    await open('?tipo=mapas&sede=s2&prioridad=normal');
    await answerSites();
    expect(Array.from(select('sede').options).map(option => option.value)).toEqual(['', 's1', 's2']);
    expect([select('sede').value, select('tipo').value, select('prioridad').value]).toEqual(['s2', 'mapas', 'normal']);
  });

  it('waits for the sites before filtering by the site of the URL', async () => {
    await open('?tipo=mapas&sede=s1');
    expect(lists.length).toBe(0);
    expect(element.textContent).toContain('Comprobando la sede…');
    await answerSites();
    expect(lists.map(item => item.query.siteId)).toEqual(['s1']);
    expect(element.textContent).not.toContain('Comprobando la sede…');
  });

  it('never sends a site that is not own', async () => {
    await open('?sede=foreign');
    await answerSites();
    expect(lists.length).toBe(4);
    expect(lists.every(item => item.query.siteId === undefined)).toBe(true);
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('no está entre tus sedes');
    expect(select('sede').value).toBe('');
  });

  it('never sends an unverified site when the sites fail and applies it after the retry', async () => {
    await open('?tipo=mapas&sede=s1');
    await failSites();
    expect(lists.map(item => item.query.siteId)).toEqual([undefined]);
    await answer(0, pageOf([notice('a')]));
    expect(element.textContent).toContain('Título a');
    expect(element.textContent).toContain('sin filtrar por ella');
    await click('Reintentar sedes');
    await answerSites();
    expect(lists[1].query.siteId).toBe('s1');
    expect(element.textContent).not.toContain('Título a');
  });

  it('explains that subscription notices have no site instead of looking empty', async () => {
    await open('?sede=s1');
    await answerSites();
    expect(lists.map(item => item.query.types)).toEqual([['MAP_PUBLISHED'], ['INCIDENT_REPORTED'], ['BEACON_DEACTIVATED', 'SIGNAL_SURVEYS_INVALIDATED']]);
    expect(section('suscripcion').textContent).toContain('no pertenecen a una sede');
    await click('Actualizar');
    expect(lists.some(item => item.query.types?.includes('SUBSCRIPTION_ACTIVATED'))).toBe(false);
  });

  it('discards an invalid priority', async () => {
    await open('?prioridad=URGENT');
    expect(lists.every(item => item.query.priority === undefined)).toBe(true);
    expect(element.textContent).not.toContain('Limpiar filtros');
  });

  it('clears every filter', async () => {
    await open('?tipo=mapas&sede=s1&prioridad=alta&pagina=2');
    await answerSites();
    await click('Limpiar filtros');
    expect(TestBed.inject(Router).url).toBe(BASE);
    expect(lists.slice(-4).every(item => !item.query.siteId && !item.query.priority && item.query.size === 5)).toBe(true);
    expect([select('sede').value, select('tipo').value, select('prioridad').value]).toEqual(['', '', '']);
  });

  it('ignores the late answer of a previous site', async () => {
    await open('?tipo=mapas&sede=s1');
    await answerSites();
    await choose('sede', 's2');
    await answer(1, pageOf([notice('new')]));
    await answer(0, pageOf([notice('old')]));
    expect(element.textContent).toContain('Título new');
    expect(element.textContent).not.toContain('Título old');
  });

  it('shows the beacon notices of the site in their own section', async () => {
    await open();
    await answerSites();
    await answer(3, pageOf([notice('b', { type: 'SIGNAL_SURVEYS_INVALIDATED', priority: 'HIGH', siteId: 's2' })]));
    const text = section('balizas').textContent!;
    for (const part of ['Balizas', 'Título b', 'Prioridad alta', 'Sede Sur', '1 aviso']) expect(text).toContain(part);
  });

  it('explains an empty beacon section', async () => {
    await open();
    await answer(3, pageOf([]));
    expect(section('balizas').textContent).toContain('Aún no hay avisos de balizas.');
  });

  it('opens every beacon notice with both types in one paginated query', async () => {
    await open('?tipo=balizas&sede=s1&prioridad=alta');
    await answerSites();
    expect(lists.map(item => item.query))
      .toEqual([{ unreadOnly: false, page: 0, size: 20, types: ['BEACON_DEACTIVATED', 'SIGNAL_SURVEYS_INVALIDATED'], siteId: 's1', priority: 'HIGH' }]);
    expect(select('tipo').value).toBe('balizas');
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
