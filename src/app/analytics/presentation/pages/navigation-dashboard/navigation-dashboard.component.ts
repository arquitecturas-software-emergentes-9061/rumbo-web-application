import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable, Subscription } from 'rxjs';
import { AdminShellComponent } from '../../../../shared/presentation/admin-shell/admin-shell.component';
import { ANALYTICS_PORT } from '../../../application/analytics.ports';
import {
  DashboardPeriod, FeedbackSummary, NavigationSummary, NavigationTrend, SiteActivity, categoryLabel, dashboardPeriod, duration,
  granularityFor, isDate, lacksDeviations, lastDays, percent, pointLabel, trendHasData, trendTotals
} from '../../../domain/model/navigation-dashboard.model';
import { analyticsError } from '../../analytics-error';
import { TrendChartComponent } from '../../components/trend-chart/trend-chart.component';

/** Una consulta del panel: carga, falla y se reintenta sin afectar a las demás. */
class Block<T> {
  readonly value = signal<T | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  private request?: Subscription;

  load(request: Observable<T>, fallback: string, done?: (value: T) => void): void {
    this.reset();
    this.loading.set(true);
    this.request = request.subscribe({
      next: value => { this.loading.set(false); this.value.set(value); done?.(value); },
      error: (error: HttpErrorResponse) => { this.loading.set(false); this.error.set(analyticsError(error, fallback)); }
    });
  }

  /** La respuesta pendiente de otros filtros nunca llega a mostrarse. */
  reset(): void {
    this.request?.unsubscribe();
    this.value.set(null);
    this.error.set(null);
    this.loading.set(false);
  }
}

const BLUE = '#096a99';
const ORANGE = '#b4531a';

/** Panel de navegación (US-25). Los filtros viven en la URL. */
@Component({
  selector: 'app-navigation-dashboard',
  imports: [AdminShellComponent, RouterLink, TrendChartComponent],
  templateUrl: './navigation-dashboard.component.html',
  styleUrl: './navigation-dashboard.component.css'
})
export class NavigationDashboardComponent implements OnInit {
  private readonly analytics = inject(ANALYTICS_PORT);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private overviewKey = '';
  private loadedKey = '';

  readonly presets = [7, 30, 90];
  readonly percent = percent;
  readonly duration = duration;
  readonly categoryLabel = categoryLabel;

  readonly fromDate = signal('');
  readonly toDate = signal('');
  readonly period = signal<DashboardPeriod | null>(null);
  readonly periodError = signal<string | null>(null);
  readonly requestedSite = signal<string | null>(null);

  readonly overview = new Block<SiteActivity[]>();
  readonly summary = new Block<NavigationSummary>();
  readonly trend = new Block<NavigationTrend>();
  readonly feedback = new Block<FeedbackSummary>();

  readonly sites = computed(() => this.overview.value() ?? []);
  /** Solo una sede propia llega a consultarse; cualquier otra de la URL se descarta. */
  readonly site = computed<SiteActivity | null>(() => this.sites().find(site => site.siteId === this.requestedSite()) ?? this.sites()[0] ?? null);
  readonly unknownSite = computed(() =>
    this.requestedSite() !== null && this.sites().length > 0 && this.site()?.siteId !== this.requestedSite());

  readonly totals = computed(() => { const trend = this.trend.value(); return trend && trendTotals(trend); });
  readonly noDeviations = computed(() => { const totals = this.totals(); return totals !== null && lacksDeviations(totals); });
  readonly weekly = computed(() => this.trend.value()?.granularity === 'WEEK');
  readonly charts = computed(() => {
    const trend = this.trend.value();
    if (!trend || !trendHasData(trend)) return null;
    const { points } = trend;
    return {
      labels: points.map(pointLabel),
      sessions: [
        { label: 'Iniciadas', color: BLUE, values: points.map(point => point.startedSessions) },
        { label: 'Finalizadas', color: ORANGE, values: points.map(point => point.finishedSessions) }
      ],
      deviations: [
        { label: 'Desvíos', color: BLUE, values: points.map(point => point.deviations) },
        { label: 'Recálculos', color: ORANGE, values: points.map(point => point.recalculations) }
      ],
      incidents: [{ label: 'Incidencias', color: BLUE, values: points.map(point => point.incidents) }]
    };
  });

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => [this.overview, this.summary, this.trend, this.feedback].forEach(block => block.reset()));
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      const recent = lastDays(30, Date.now());
      this.requestedSite.set(params.get('sede') || null);
      this.fromDate.set(params.get('desde') ?? recent.from);
      this.toDate.set(params.get('hasta') ?? recent.to);
      this.read();
    });
  }

  selectSite(id: string): void { this.go({ sede: id }); }

  usePreset(days: number): void {
    const { from, to } = lastDays(days, Date.now());
    this.go({ desde: from, hasta: to });
  }

  isPreset(days: number): boolean {
    const { from, to } = lastDays(days, Date.now());
    return this.fromDate() === from && this.toDate() === to;
  }

  /** Las fechas solo se aplican si son válidas; lo escrito se conserva para corregirlo. */
  apply(from: string, to: string): void {
    const period = dashboardPeriod(from, to);
    if ('error' in period) { this.periodError.set(period.error); return; }
    this.periodError.set(null);
    this.go({ desde: from, hasta: to });
  }

  refresh(): void {
    this.overviewKey = this.loadedKey = '';
    this.read();
  }

  loadOverview(): void { this.refresh(); }

  loadSummary(): void {
    const site = this.site(), period = this.period();
    if (site && period) this.summary.load(this.analytics.loadSummary(site.siteId, period.from, period.to), 'No se pudieron cargar los indicadores.');
  }

  loadTrend(): void {
    const site = this.site(), period = this.period();
    if (site && period) this.trend.load(
      this.analytics.loadTrends(site.siteId, period.from, period.to, granularityFor(period.days)), 'No se pudieron cargar las tendencias.');
  }

  loadFeedback(): void {
    const site = this.site(), period = this.period();
    if (site && period) this.feedback.load(
      this.analytics.loadFeedback(site.siteId, period.from, period.to), 'No se pudieron cargar las incidencias y calificaciones.');
  }

  score(value: number | null): string { return value === null ? 'Sin calificaciones' : `${value.toFixed(1)} de 5`; }

  private go(queryParams: Record<string, string>): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge' });
  }

  private read(): void {
    const from = this.fromDate(), to = this.toDate();
    const period = dashboardPeriod(from, to);
    if ('error' in period) {
      // Con una URL inválida no se consulta ni queda visible nada de otro periodo.
      this.periodError.set(period.error);
      this.period.set(null);
      this.fromDate.set(isDate(from) ? from : '');
      this.toDate.set(isDate(to) ? to : '');
      this.overviewKey = this.loadedKey = '';
      [this.overview, this.summary, this.trend, this.feedback].forEach(block => block.reset());
      return;
    }
    this.periodError.set(null);
    this.period.set(period);
    const key = `${period.from}/${period.to}`;
    if (key === this.overviewKey) { this.loadSite(); return; }
    this.overviewKey = key;
    this.loadedKey = '';
    [this.summary, this.trend, this.feedback].forEach(block => block.reset());
    this.overview.load(this.analytics.loadSitesOverview(period.from, period.to), 'No se pudieron cargar tus sedes.', () => this.loadSite());
  }

  private loadSite(): void {
    const site = this.site();
    const key = `${this.overviewKey}/${site?.siteId}`;
    if (!site || key === this.loadedKey) return;
    this.loadedKey = key;
    this.loadSummary();
    this.loadTrend();
    this.loadFeedback();
  }
}
