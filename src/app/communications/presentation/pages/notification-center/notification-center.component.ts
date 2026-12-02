import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable, Subject, catchError, map, of, switchMap } from 'rxjs';
import { AdminShellComponent } from '../../../../shared/presentation/admin-shell/admin-shell.component';
import { NOTIFICATIONS_PORT } from '../../../application/communications.ports';
import { NoticeViewPreference } from '../../../infrastructure/notice-view-preference';
import {
  NotificationDelivery, channelLabel, deliveryStatusLabel, showsAttempts
} from '../../../domain/model/notification-delivery.model';
import {
  Notification, NotificationPage, NotificationQuery, keepRead, lastPage, markInPage, parsePage, typeLabel
} from '../../../domain/model/notification.model';

type Result<T> = { value: T } | { error: HttpErrorResponse };

/** Centro de notificaciones (US-33). El filtro, la página y la selección viven en la URL. */
@Component({
  selector: 'app-notification-center',
  imports: [AdminShellComponent, DatePipe, RouterLink],
  templateUrl: './notification-center.component.html',
  styleUrl: './notification-center.component.css'
})
export class NotificationCenterComponent implements OnInit {
  private readonly notifications = inject(NOTIFICATIONS_PORT);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  // switchMap descarta la respuesta de una consulta anterior si llega tarde.
  private readonly listRequests = new Subject<NotificationQuery>();
  private readonly detailRequests = new Subject<string | null>();
  private readonly deliveryRequests = new Subject<string | null>();

  readonly noticePreferences = inject(NoticeViewPreference);
  readonly typeLabel = typeLabel;
  readonly channelLabel = channelLabel;
  readonly deliveryStatusLabel = deliveryStatusLabel;
  readonly showsAttempts = showsAttempts;
  readonly query = signal<NotificationQuery | null>(null);
  readonly selectedId = signal<string | null>(null);
  readonly page = signal<NotificationPage | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly detail = signal<Notification | null>(null);
  readonly detailLoading = signal(false);
  readonly detailError = signal<string | null>(null);
  readonly delivery = signal<NotificationDelivery | null>(null);
  readonly deliveryLoading = signal(false);
  readonly deliveryError = signal<string | null>(null);
  readonly busy = signal(false);
  readonly confirmingAll = signal(false);
  readonly notice = signal<string | null>(null);
  readonly actionError = signal<string | null>(null);
  readonly unreadOnly = computed(() => this.query()?.unreadOnly ?? false);
  readonly pageCount = computed(() => {
    const page = this.page();
    return page ? lastPage(page.total, page.size) + 1 : 1;
  });

  ngOnInit(): void {
    this.listRequests.pipe(
      switchMap(query => this.settle(this.notifications.list(query))),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(result => this.showList(result));

    this.detailRequests.pipe(
      switchMap(id => id === null ? of(null) : this.settle(this.notifications.get(id))),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(result => { if (result) this.showDetail(result); });

    this.deliveryRequests.pipe(
      switchMap(id => id === null ? of(null) : this.settle(this.notifications.delivery(id))),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(result => { if (result) this.showDelivery(result); });

    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      const next = { unreadOnly: params.get('estado') === 'no-leidas', page: parsePage(params.get('pagina')) };
      const current = this.query();
      this.select(params.get('id') || null);
      if (current?.unreadOnly !== next.unreadOnly || current.page !== next.page) {
        this.query.set(next);
        this.page.set(null);
        this.loadList();
      }
    });
  }

  loadList(): void {
    const query = this.query();
    if (!query) return;
    this.loading.set(true);
    this.error.set(null);
    this.listRequests.next(query);
  }

  loadDetail(): void {
    this.detailLoading.set(this.selectedId() !== null);
    this.detailError.set(null);
    this.detailRequests.next(this.selectedId());
  }

  /** El estado de entrega se consulta aparte: si falla, el detalle sigue visible. */
  loadDelivery(): void {
    this.deliveryLoading.set(this.selectedId() !== null);
    this.deliveryError.set(null);
    this.deliveryRequests.next(this.selectedId());
  }

  /** Actualiza el panel sin perder filtro, página ni selección; lo visible se mantiene mientras responde. */
  refresh(): void {
    this.loadList();
    this.loadDetail();
    this.loadDelivery();
  }

  markRead(id: string): void {
    if (!this.startAction()) return;
    this.settle(this.notifications.markRead(id)).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(result => {
      this.busy.set(false);
      if ('error' in result) {
        this.actionError.set(result.error.status === 404
          ? 'Esta notificación ya no está disponible.'
          : this.message(result.error, 'No se pudo marcar como leída. Intenta de nuevo.'));
        if (result.error.status === 404) this.refresh();
        return;
      }
      const { value } = result;
      if (this.detail()?.id === value.id) this.detail.set(value);
      this.page.update(page => page && markInPage(page, value));
      this.notice.set('Notificación marcada como leída.');
      this.loadList();
    });
  }

  markAllRead(): void {
    if (!this.startAction()) return;
    this.settle(this.notifications.markAllRead()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(result => {
      this.busy.set(false);
      if ('error' in result) {
        this.actionError.set(this.message(result.error, 'No se pudieron marcar como leídas. Intenta de nuevo.'));
        return;
      }
      this.confirmingAll.set(false);
      this.notice.set(result.value === 1
        ? 'Se marcó 1 notificación como leída.' : `Se marcaron ${result.value} notificaciones como leídas.`);
      this.refresh();
    });
  }

  /** Un solo envío a la vez. */
  private startAction(): boolean {
    if (this.busy()) return false;
    this.busy.set(true);
    this.notice.set(null);
    this.actionError.set(null);
    return true;
  }

  private select(id: string | null): void {
    if (id === this.selectedId()) return;
    this.selectedId.set(id);
    // Lo que ya está en la lista se muestra de inmediato mientras llega el detalle.
    this.detail.set(this.page()?.items.find(item => item.id === id) ?? null);
    this.delivery.set(null);
    this.loadDetail();
    this.loadDelivery();
  }

  private showList(result: Result<NotificationPage>): void {
    this.loading.set(false);
    if ('error' in result) {
      this.error.set(this.message(result.error, 'No se pudieron cargar las notificaciones.'));
      return;
    }
    const { value } = result;
    const last = lastPage(value.total, value.size);
    if (value.page > last) {
      // La página quedó vacía: se retrocede a la última que tiene datos.
      this.loading.set(true);
      void this.router.navigate([], {
        relativeTo: this.route, queryParams: { pagina: last > 0 ? last + 1 : null },
        queryParamsHandling: 'merge', replaceUrl: true
      });
      return;
    }
    this.page.set(value);
  }

  private showDetail(result: Result<Notification>): void {
    this.detailLoading.set(false);
    if ('value' in result) { this.detail.set(keepRead(this.detail(), result.value)); return; }
    const { status } = result.error;
    // Un id ajeno responde 404 y uno mal formado 400: en ambos casos no hay nada que mostrar.
    if (status === 404 || status === 400) {
      this.detail.set(null);
      this.detailError.set('Esta notificación no existe o no pertenece a tu cuenta.');
    } else {
      this.detailError.set(this.message(result.error, 'No se pudo cargar el detalle.'));
    }
  }

  private showDelivery(result: Result<NotificationDelivery>): void {
    this.deliveryLoading.set(false);
    if ('value' in result) { this.delivery.set(result.value); return; }
    const { status } = result.error;
    if (status === 404 || status === 400) {
      this.delivery.set(null);
      this.deliveryError.set('El estado de entrega no está disponible.');
    } else {
      this.deliveryError.set(this.message(result.error, 'No se pudo cargar el estado de entrega.'));
    }
  }

  private settle<T>(request: Observable<T>): Observable<Result<T>> {
    return request.pipe(
      map((value): Result<T> => ({ value })),
      catchError((error: HttpErrorResponse) => of<Result<T>>({ error }))
    );
  }

  private message(error: HttpErrorResponse, fallback: string): string {
    if (error.status === 0) return 'No hay conexión con la API. Intenta de nuevo.';
    if (error.status === 403) return 'Tu cuenta no tiene permiso para esta operación.';
    return fallback;
  }
}
