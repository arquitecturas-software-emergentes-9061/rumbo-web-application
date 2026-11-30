import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject } from 'rxjs';
import { AUTH_PORT } from '../../../../iam/application/iam.ports';
import { NOTIFICATIONS_PORT } from '../../../application/communications.ports';
import { NotificationDelivery } from '../../../domain/model/notification-delivery.model';
import { Notification, NotificationPage, NotificationQuery } from '../../../domain/model/notification.model';
import { NotificationCenterComponent } from './notification-center.component';

const notification = (id: string, changes: Partial<Notification> = {}): Notification => ({
  id, type: 'MAP_PUBLISHED', channel: 'IN_APP', priority: 'NORMAL', siteId: 's1', title: 'Título ' + id,
  message: 'Mensaje ' + id, detail: null, read: false, readAt: null, createdAt: '2026-11-20T15:00:00Z', ...changes
});
const pageOf = (items: Notification[], changes: Partial<NotificationPage> = {}): NotificationPage => ({
  items, page: 0, size: 20, total: items.length, unread: items.filter(item => !item.read).length, ...changes
});
const failure = (status: number) => new HttpErrorResponse({ status });

describe('NotificationCenterComponent', () => {
  let harness: RouterTestingHarness;
  let element: HTMLElement;
  let lists: { query: NotificationQuery; reply: Subject<NotificationPage> }[];
  let marks: { id: string; reply: Subject<Notification> }[];
  let allMarks: Subject<number>[];
  let details: { id: string; reply: Subject<Notification> }[];
  let deliveries: { id: string; reply: Subject<NotificationDelivery> }[];

  beforeEach(() => {
    lists = [];
    details = [];
    deliveries = [];
    marks = [];
    allMarks = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'notifications', component: NotificationCenterComponent }]),
        { provide: AUTH_PORT, useValue: {} },
        { provide: NOTIFICATIONS_PORT, useValue: {
          list: (query: NotificationQuery) => { const reply = new Subject<NotificationPage>(); lists.push({ query, reply }); return reply; },
          get: (id: string) => { const reply = new Subject<Notification>(); details.push({ id, reply }); return reply; },
          delivery: (id: string) => { const reply = new Subject<NotificationDelivery>(); deliveries.push({ id, reply }); return reply; },
          markRead: (id: string) => { const reply = new Subject<Notification>(); marks.push({ id, reply }); return reply; },
          markAllRead: () => { const reply = new Subject<number>(); allMarks.push(reply); return reply; }
        } }
      ]
    });
  });

  const open = async (query = '') => {
    harness = await RouterTestingHarness.create('/notifications' + query);
    element = harness.routeNativeElement!;
    harness.detectChanges();
  };
  const settle = async () => { await harness.fixture.whenStable(); harness.detectChanges(); };
  const go = async (url: string) => { await TestBed.inject(Router).navigateByUrl(url); await settle(); };
  const answer = async (value: NotificationPage, index = lists.length - 1) => { lists[index].reply.next(value); await settle(); };
  const answerDetail = async (value: Notification, index = details.length - 1) => { details[index].reply.next(value); await settle(); };
  const button = (text: string) => Array.from(element.querySelectorAll('button')).find(item => item.textContent?.trim() === text);
  const link = (text: string) => Array.from(element.querySelectorAll('main a'))
    .find(item => item.textContent?.trim() === text) as HTMLAnchorElement | undefined;
  const detail = () => element.querySelector('.detail')!.textContent!;

  it('lists type, date, read state and priority of each notification', async () => {
    await open();
    expect(element.querySelector('[role="status"]')?.textContent).toContain('Cargando notificaciones…');
    await answer(pageOf([notification('a', { priority: 'HIGH', type: 'INCIDENT_REPORTED' }), notification('b', { read: true })]));
    const items = element.querySelectorAll('.item');
    expect(items.length).toBe(2);
    expect(items[0].textContent).toContain('Incidencia');
    expect(items[0].textContent).toContain('20/11/2026');
    expect(items[0].textContent).toContain('No leída');
    expect(items[0].textContent).toContain('Prioridad alta');
    expect(items[1].textContent).toContain('Leída');
    expect(items[1].textContent).not.toContain('Prioridad alta');
    expect(element.textContent).toContain('1 sin leer');
  });

  it.each([['', 'Aún no tienes notificaciones.'], ['?estado=no-leidas', 'No tienes notificaciones sin leer.']])(
    'explains the empty state of "%s"', async (query, text) => {
      await open(query);
      await answer(pageOf([]));
      expect(element.textContent).toContain(text);
    });

  it.each([[0, 'No hay conexión'], [403, 'no tiene permiso'], [500, 'No se pudieron cargar']])(
    'explains the error %s and retries', async (status, text) => {
      await open();
      lists[0].reply.error(failure(status));
      await settle();
      expect(element.querySelector('[role="alert"]')?.textContent).toContain(text);
      button('Reintentar')!.click();
      await answer(pageOf([notification('a')]));
      expect(element.querySelector('[role="alert"]')).toBeNull();
      expect(element.querySelectorAll('.item').length).toBe(1);
    });

  it('reads filter and page from the URL and paginates', async () => {
    await open('?estado=no-leidas&pagina=2');
    expect(lists[0].query).toEqual({ unreadOnly: true, page: 1 });
    await answer(pageOf([notification('a')], { page: 1, total: 41 }));
    expect(element.textContent).toContain('Página 2 de 3');
    expect(link('Anterior')?.getAttribute('href')).toBe('/notifications?estado=no-leidas');
    expect(link('Siguiente')?.getAttribute('href')).toBe('/notifications?estado=no-leidas&pagina=3');
    link('Todas')!.click();
    await settle();
    expect(lists[1].query).toEqual({ unreadOnly: false, page: 0 });
  });

  it('links to the administrative notices', async () => {
    await open();
    expect(link('Ver avisos administrativos')?.getAttribute('href')).toBe('/notifications/administrative');
  });

  it('goes back to the last page with data', async () => {
    await open('?estado=no-leidas&pagina=5');
    await answer(pageOf([], { page: 4, total: 21 }));
    expect(TestBed.inject(Router).url).toBe('/notifications?estado=no-leidas&pagina=2');
    expect(lists[1].query).toEqual({ unreadOnly: true, page: 1 });
  });

  it('ignores the late answer of a previous filter', async () => {
    await open();
    await go('/notifications?estado=no-leidas');
    await answer(pageOf([notification('new')]), 1);
    await answer(pageOf([notification('old')]), 0);
    expect(element.textContent).toContain('Título new');
    expect(element.textContent).not.toContain('Título old');
  });

  it('opens the detail from the list without reloading it', async () => {
    await open();
    await answer(pageOf([notification('a')]));
    element.querySelector<HTMLElement>('.item')!.click();
    await settle();
    expect(TestBed.inject(Router).url).toBe('/notifications?id=a');
    expect(detail()).toContain('Mensaje a');
    expect(lists.length).toBe(1);
  });

  it('shows the incident text without any link to a report page', async () => {
    await open('?id=a');
    await answerDetail(notification('a', { type: 'INCIDENT_REPORTED', message: 'Revísalo en Reportes de navegación.' }));
    expect(detail()).toContain('Reportes de navegación');
    expect(Array.from(element.querySelectorAll('.detail a')).map(item => item.textContent?.trim())).toEqual(['Cerrar detalle']);
  });

  it('opens a direct link even when the notification is not in the page', async () => {
    await open('?id=z');
    expect(details[0].id).toBe('z');
    await answerDetail(notification('z', { read: true, readAt: '2026-11-21T15:00:00Z' }));
    expect(detail()).toContain('Mensaje z');
    expect(detail()).toContain('Leída el 21/11/2026');
  });

  it.each([[404, 'no pertenece a tu cuenta'], [400, 'no pertenece a tu cuenta'], [0, 'No hay conexión'], [500, 'No se pudo cargar el detalle']])(
    'explains the detail error %s', async (status, text) => {
      await open('?id=z');
      details[0].reply.error(failure(status));
      await settle();
      expect(detail()).toContain(text);
    });

  it('ignores the late detail of a previous selection', async () => {
    await open('?id=a');
    await go('/notifications?id=b');
    await answerDetail(notification('b'), 1);
    await answerDetail(notification('a'), 0);
    expect(detail()).toContain('Mensaje b');
    expect(detail()).not.toContain('Mensaje a');
  });

  const read = (id: string) => notification(id, { read: true, readAt: '2026-11-21T15:00:00Z' });
  const press = async (text: string) => { button(text)!.click(); await settle(); };
  const openWithDetail = async () => {
    await open('?estado=no-leidas&id=a');
    await answer(pageOf([notification('a'), notification('b')], { unread: 5 }));
    await answerDetail(notification('a'));
  };

  it('does not mark as read by opening the detail', async () => {
    await openWithDetail();
    expect(marks.length).toBe(0);
    expect(button('Marcar como leída')).toBeTruthy();
  });

  it('marks one as read once, updates the counter and keeps filter and selection', async () => {
    await openWithDetail();
    const mark = button('Marcar como leída')!;
    mark.click();
    mark.click();
    expect(marks.map(item => item.id)).toEqual(['a']);
    await settle();
    expect(button('Marcar como leída')!.disabled).toBe(true);
    marks[0].reply.next(read('a'));
    await settle();
    expect(element.textContent).toContain('4 sin leer');
    expect(detail()).toContain('Leída el 21/11/2026');
    expect(button('Marcar como leída')).toBeUndefined();
    expect(lists[1].query).toEqual({ unreadOnly: true, page: 0 });
    await answer(pageOf([notification('b')], { unread: 4 }));
    expect(element.querySelectorAll('.item').length).toBe(1);
    expect(detail()).toContain('Mensaje a');
    expect(TestBed.inject(Router).url).toBe('/notifications?estado=no-leidas&id=a');
  });

  it('does not replace the open detail when marking finishes after changing the selection', async () => {
    await openWithDetail();
    await press('Marcar como leída');
    await go('/notifications?estado=no-leidas&id=b');
    marks[0].reply.next(read('a'));
    await settle();
    expect(detail()).toContain('Mensaje b');
    expect(detail()).toContain('No leída');
  });

  it('ignores a list requested before marking', async () => {
    await openWithDetail();
    await press('Marcar como leída');
    (harness.routeDebugElement!.componentInstance as NotificationCenterComponent).loadList();
    marks[0].reply.next(read('a'));
    await settle();
    await answer(pageOf([notification('a')], { unread: 5 }), 1);
    expect(element.textContent).toContain('4 sin leer');
  });

  it.each([[0, 'No hay conexión'], [500, 'No se pudo marcar como leída'], [404, 'ya no está disponible']])(
    'explains the error %s when marking and keeps it unread', async (status, text) => {
      await openWithDetail();
      await press('Marcar como leída');
      marks[0].reply.error(failure(status));
      await settle();
      expect(element.querySelector('[role="alert"]')?.textContent).toContain(text);
      expect(element.textContent).toContain('5 sin leer');
      expect(button('Marcar como leída')!.disabled).toBe(false);
    });

  it('asks for confirmation before marking the whole account', async () => {
    await openWithDetail();
    await press('Marcar todas como leídas');
    expect(allMarks.length).toBe(0);
    expect(element.querySelector('.confirm')?.textContent).toContain('(5 sin leer)');
    expect(element.querySelector('.confirm')?.textContent).toContain('otras páginas y filtros');
    await press('Cancelar');
    expect(element.querySelector('.confirm')).toBeNull();
    expect(allMarks.length).toBe(0);
  });

  it('marks all once and reports how many changed', async () => {
    await openWithDetail();
    await press('Marcar todas como leídas');
    const confirm = button('Confirmar')!;
    confirm.click();
    confirm.click();
    expect(allMarks.length).toBe(1);
    allMarks[0].next(5);
    await settle();
    expect(element.textContent).toContain('Se marcaron 5 notificaciones como leídas.');
    expect(element.querySelector('.confirm')).toBeNull();
    await answer(pageOf([]));
    await answerDetail(read('a'));
    expect(element.textContent).toContain('No tienes notificaciones sin leer.');
    expect(detail()).toContain('Leída el 21/11/2026');
    expect(button('Marcar todas como leídas')).toBeUndefined();
  });

  it('keeps the confirmation open when marking all fails', async () => {
    await openWithDetail();
    await press('Marcar todas como leídas');
    await press('Confirmar');
    allMarks[0].error(failure(500));
    await settle();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('No se pudieron marcar como leídas');
    expect(button('Confirmar')!.disabled).toBe(false);
  });

  it('refreshes keeping filter, page, selection and the visible content', async () => {
    const url = '/notifications?estado=no-leidas&pagina=2&id=a';
    await open('?estado=no-leidas&pagina=2&id=a');
    await answer(pageOf([notification('a')], { page: 1, total: 21 }));
    await answerDetail(notification('a'));
    await press('Actualizar');
    expect(lists[1].query).toEqual({ unreadOnly: true, page: 1 });
    expect(details[1].id).toBe('a');
    expect(element.querySelectorAll('.item').length).toBe(1);
    expect(detail()).toContain('Mensaje a');
    lists[1].reply.error(failure(0));
    await settle();
    expect(element.querySelectorAll('.item').length).toBe(1);
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('No hay conexión');
    expect(TestBed.inject(Router).url).toBe(url);
  });

  const deliveryOf = (changes: Partial<NotificationDelivery> = {}): NotificationDelivery => ({
    notificationId: 'a', channel: 'EMAIL', status: 'SENT', finalState: true, attempts: 1,
    lastAttemptAt: '2026-11-22T15:00:00Z', nextAttemptAt: null, ...changes
  });
  const deliveryText = () => element.querySelector('.delivery')?.textContent ?? '';
  const answerDelivery = async (value: NotificationDelivery, index = deliveries.length - 1) => {
    deliveries[index].reply.next(value);
    await settle();
  };
  const failDelivery = async (status: number) => {
    deliveries[deliveries.length - 1].reply.error(failure(status));
    await settle();
  };

  it.each<[Partial<NotificationDelivery>, string[], string[]]>([
    [{}, ['Enviada', 'Correo electrónico', '22/11/2026'], ['Intentos', 'Próximo intento', 'No habrá más']],
    [{ status: 'PENDING', finalState: false, attempts: 0, lastAttemptAt: null, nextAttemptAt: '2026-11-23T15:00:00Z' },
      ['Pendiente de envío', 'Próximo intento', '23/11/2026'], ['Intentos', 'Último intento']],
    [{ status: 'RETRY_PENDING', finalState: false, attempts: 2, nextAttemptAt: '2026-11-23T15:00:00Z' },
      ['Pendiente de reintento', 'Intentos2', '22/11/2026', '23/11/2026'], ['No habrá más']],
    [{ status: 'FAILED', attempts: 3 }, ['Fallida', 'Intentos3', '22/11/2026', 'No habrá más intentos.'], ['Próximo intento']],
    [{ status: 'OTHER', channel: 'SMS', finalState: false, lastAttemptAt: null },
      ['Estado no disponible', 'Otro canal'], ['Enviada', 'Fallida', 'Último intento', 'Próximo intento']]
  ])('shows the delivery %o', async (changes, present, absent) => {
    await openWithDetail();
    expect(deliveryText()).toContain('Cargando estado de entrega…');
    await answerDelivery(deliveryOf(changes));
    present.forEach(text => expect(deliveryText()).toContain(text));
    absent.forEach(text => expect(deliveryText()).not.toContain(text));
    expect(deliveryText()).not.toContain('Cargando');
  });

  it.each([[0, 'No hay conexión'], [403, 'no tiene permiso'], [404, 'no está disponible'], [400, 'no está disponible'],
    [500, 'No se pudo cargar el estado de entrega']])(
    'explains the delivery error %s, keeps the detail and retries only the delivery', async (status, text) => {
      await openWithDetail();
      await failDelivery(status);
      expect(deliveryText()).toContain(text);
      expect(detail()).toContain('Mensaje a');
      await press('Reintentar entrega');
      expect(deliveries.map(item => item.id)).toEqual(['a', 'a']);
      expect(details.length).toBe(1);
      await answerDelivery(deliveryOf());
      expect(element.querySelector('.delivery [role="alert"]')).toBeNull();
      expect(deliveryText()).toContain('Enviada');
    });

  it('never shows the delivery of another selection', async () => {
    await openWithDetail();
    await answerDelivery(deliveryOf({ status: 'FAILED' }));
    await go('/notifications?estado=no-leidas&id=b');
    expect(deliveryText()).not.toContain('Fallida');
    await go('/notifications?estado=no-leidas&id=a');
    await answerDelivery(deliveryOf({ status: 'FAILED' }), 1);
    expect(deliveryText()).not.toContain('Fallida');
    await answerDelivery(deliveryOf(), 2);
    expect(deliveryText()).toContain('Enviada');
  });

  it('drops the pending delivery when closing the detail', async () => {
    await openWithDetail();
    link('Cerrar detalle')!.click();
    await settle();
    await answerDelivery(deliveryOf());
    expect(element.querySelector('.delivery')).toBeNull();
    expect((harness.routeDebugElement!.componentInstance as NotificationCenterComponent).delivery()).toBeNull();
    expect(deliveries.length).toBe(1);
  });

  it('does not ask for any delivery without a selection', async () => {
    await open();
    await answer(pageOf([notification('a')]));
    expect(deliveries.length).toBe(0);
  });

  it('reloads the delivery when refreshing and keeps it visible meanwhile', async () => {
    await openWithDetail();
    await answerDelivery(deliveryOf({ status: 'RETRY_PENDING', finalState: false }));
    await press('Actualizar');
    expect(deliveries.length).toBe(2);
    expect(deliveryText()).toContain('Pendiente de reintento');
    await answerDelivery(deliveryOf());
    expect(deliveryText()).toContain('Enviada');
  });
});
