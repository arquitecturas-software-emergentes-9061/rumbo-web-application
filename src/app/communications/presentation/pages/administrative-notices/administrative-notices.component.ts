import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { AdminShellComponent } from '../../../../shared/presentation/admin-shell/admin-shell.component';
import { NOTIFICATIONS_PORT } from '../../../application/communications.ports';
import {
  NOTICE_KINDS, NOTICE_PRIORITIES, NoticeKind, NoticePriority, NoticeSite, SUMMARY_SIZE, ownSiteId, parseKind, parsePriority, siteName
} from '../../../domain/model/administrative-notice.model';
import { NotificationPage, PAGE_SIZE, lastPage, parsePage } from '../../../domain/model/notification.model';

/** Lo que pide la URL. La sede solo se usa tras comprobar que es propia. */
interface Criteria { kind: NoticeKind | null; priority: NoticePriority | null; requestedSite: string | null; page: number }
interface SectionState { loading: boolean; error: string | null; page: NotificationPage | null }

const EMPTY: SectionState = { loading: false, error: null, page: null };

/** Avisos administrativos de la clínica (US-32). Los criterios viven en la URL. */
@Component({
  selector: 'app-administrative-notices',
  imports: [AdminShellComponent, DatePipe, RouterLink],
  templateUrl: './administrative-notices.component.html',
  styleUrl: './administrative-notices.component.css'
})
export class AdministrativeNoticesComponent implements OnInit {
  private readonly notifications = inject(NOTIFICATIONS_PORT);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  // Una consulta por sección: la anterior se cancela para que no pise a la más reciente.
  private readonly requests = new Map<string, Subscription>();
  private readonly states = signal<Record<string, SectionState>>({});

  readonly siteName = siteName;
  readonly kinds = NOTICE_KINDS;
  readonly priorities = NOTICE_PRIORITIES;
  readonly criteria = signal<Criteria>({ kind: null, priority: null, requestedSite: null, page: 0 });
  readonly sites = signal<NoticeSite[] | null>(null);
  readonly sitesError = signal(false);
  readonly siteId = computed(() => ownSiteId(this.criteria().requestedSite, this.sites()));
  /** Con una sede en la URL no se consulta nada hasta saber si es propia. */
  readonly waitingSites = computed(() =>
    this.criteria().requestedSite !== null && this.sites() === null && !this.sitesError());
  readonly unknownSite = computed(() =>
    this.criteria().requestedSite !== null && this.sites() !== null && this.siteId() === null);
  readonly filtered = computed(() => this.siteId() !== null || this.criteria().priority !== null);
  readonly hasCriteria = computed(() => {
    const { kind, priority, requestedSite } = this.criteria();
    return kind !== null || priority !== null || requestedSite !== null;
  });
  readonly sections = computed(() => {
    const { kind } = this.criteria();
    return (kind ? [kind] : NOTICE_KINDS).map(item => ({ kind: item, state: this.states()[item.slug] ?? EMPTY }));
  });
  readonly loading = computed(() => this.waitingSites() || this.sections().some(section => section.state.loading));

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => this.cancelAll());
    this.loadSites();
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      const kind = parseKind(params.get('tipo'));
      this.criteria.set({
        kind, priority: parsePriority(params.get('prioridad')), requestedSite: params.get('sede') || null,
        page: kind ? parsePage(params.get('pagina')) : 0
      });
      this.restart();
    });
  }

  loadSites(): void {
    this.sitesError.set(false);
    this.notifications.listSites().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: sites => { this.sites.set(sites); this.applySite(); },
      error: () => { this.sitesError.set(true); this.applySite(); }
    });
  }

  /** Cambia un filtro en la URL y vuelve a la primera página. */
  filter(name: 'tipo' | 'sede' | 'prioridad', value: string): void {
    void this.router.navigate([], {
      relativeTo: this.route, queryParams: { [name]: value || null, pagina: null }, queryParamsHandling: 'merge'
    });
  }

  /** Un aviso sin sede no puede filtrarse por una: se explica en lugar de parecer vacío. */
  excludedBySite(kind: NoticeKind): boolean { return this.siteId() !== null && !kind.hasSite; }

  load(kind: NoticeKind): void {
    if (this.excludedBySite(kind)) return;
    const criteria = this.criteria();
    const single = criteria.kind !== null;
    this.requests.get(kind.slug)?.unsubscribe();
    this.patch(kind, { loading: true, error: null });
    this.requests.set(kind.slug, this.notifications.list({
      unreadOnly: false, page: criteria.page, size: single ? PAGE_SIZE : SUMMARY_SIZE, types: kind.types,
      siteId: this.siteId() ?? undefined, priority: criteria.priority?.value
    }).subscribe({
      next: page => this.show(kind, page, single),
      error: (error: HttpErrorResponse) => this.patch(kind, { loading: false, error: this.message(error) })
    }));
  }

  /** Actualiza sin perder los criterios; lo visible se mantiene mientras responde. */
  refresh(): void {
    if (this.sitesError()) this.loadSites();
    this.sections().forEach(section => this.load(section.kind));
  }

  pageCount(page: NotificationPage): number { return lastPage(page.total, page.size) + 1; }

  /** Con criterios nuevos, nada de lo anterior puede quedar visible. */
  private restart(): void {
    this.cancelAll();
    this.states.set({});
    if (this.waitingSites()) return;
    this.sections().forEach(section => this.load(section.kind));
  }

  /** Sin una sede en la URL, las sedes no cambian la consulta. */
  private applySite(): void {
    if (this.criteria().requestedSite !== null) this.restart();
  }

  private cancelAll(): void {
    this.requests.forEach(request => request.unsubscribe());
    this.requests.clear();
  }

  private show(kind: NoticeKind, page: NotificationPage, single: boolean): void {
    const last = lastPage(page.total, page.size);
    if (single && page.page > last) {
      // La página quedó vacía: se retrocede a la última que tiene datos.
      void this.router.navigate([], {
        relativeTo: this.route, queryParams: { pagina: last > 0 ? last + 1 : null },
        queryParamsHandling: 'merge', replaceUrl: true
      });
      return;
    }
    this.patch(kind, { loading: false, page });
  }

  private patch(kind: NoticeKind, changes: Partial<SectionState>): void {
    this.states.update(states => ({ ...states, [kind.slug]: { ...(states[kind.slug] ?? EMPTY), ...changes } }));
  }

  private message(error: HttpErrorResponse): string {
    if (error.status === 0) return 'No hay conexión con la API. Intenta de nuevo.';
    if (error.status === 403) return 'Tu cuenta no tiene permiso para esta operación.';
    return 'No se pudieron cargar los avisos.';
  }
}
