import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject } from 'rxjs';
import { AUTH_PORT } from '../../../../iam/application/iam.ports';
import { ANALYTICS_PORT } from '../../../application/analytics.ports';
import { FeedbackSummary, NavigationSummary, NavigationTrend, SiteActivity, TrendPoint } from '../../../domain/model/navigation-dashboard.model';
import { NavigationDashboardComponent } from './navigation-dashboard.component';

type Name = 'overview' | 'summary' | 'trend' | 'feedback';
interface Call { name: Name; args: unknown[]; reply: Subject<unknown> }

const site = (id: string, name: string, changes: Partial<SiteActivity> = {}): SiteActivity => ({
  siteId: id, siteName: name, startedSessions: 0, finishedSessions: 0, completionRate: 0, incidents: 0, ratings: 0, averageScore: null, ...changes
});
const summary = (changes: Partial<NavigationSummary> = {}): NavigationSummary => ({
  hasData: true, startedSessions: 12, finishedSessions: 9, completionRate: .5, averageDurationSeconds: 125,
  averageDeviationsPerSession: 0, recalculationRate: 0, ...changes
});
const point = (changes: Partial<TrendPoint> = {}): TrendPoint => ({
  periodStart: '2026-12-01T05:00:00Z', startedSessions: 12, finishedSessions: 9, arrivedSessions: 6, deviations: 3, recalculations: 2,
  incidents: 4, ratings: 1, averageScore: 4, ...changes
});
const trend = (points = [point()], granularity: 'DAY' | 'WEEK' = 'DAY'): NavigationTrend => ({ granularity, zone: 'America/Lima', points });
const feedback = (changes: Partial<FeedbackSummary> = {}): FeedbackSummary => ({
  ratings: 2, averageScore: 4.25, incidents: 4, incidentsWithoutPosition: 1,
  incidentsByCategory: [{ category: 'BLOCKED_PATH', incidents: 3 }, { category: 'OTHER', incidents: 1 }], ...changes
});
const failure = (status: number, code = 'ERROR') => new HttpErrorResponse({ status, error: { code } });

describe('NavigationDashboardComponent', () => {
  let calls: Call[];
  let harness: RouterTestingHarness;
  let element: HTMLElement;
  const DATES = 'desde=2026-12-01&hasta=2026-12-07';
  const FROM = '2026-12-01T05:00:00.000Z', TO = '2026-12-08T05:00:00.000Z';

  beforeEach(() => {
    calls = [];
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-08T02:00:00Z') });
    const record = (name: Name) => (...args: unknown[]) => { const reply = new Subject<unknown>(); calls.push({ name, args, reply }); return reply; };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'analytics', component: NavigationDashboardComponent }, { path: '**', children: [] }]),
        { provide: AUTH_PORT, useValue: {} },
        { provide: ANALYTICS_PORT, useValue: {
          loadSitesOverview: record('overview'), loadSummary: record('summary'), loadTrends: record('trend'), loadFeedback: record('feedback')
        } }
      ]
    });
  });
  afterEach(() => vi.useRealTimers());

  const settle = async () => { await harness.fixture.whenStable(); harness.detectChanges(); };
  const of = (name: Name) => calls.filter(call => call.name === name);
  const last = (name: Name) => of(name).at(-1)!;
  const answer = async (name: Name, value: unknown, index = -1) => { of(name).at(index)!.reply.next(value); await settle(); };
  const fail = async (name: Name, status: number, code?: string) => { last(name).reply.error(failure(status, code)); await settle(); };
  const text = () => element.textContent ?? '';
  const tile = (name: string) => element.querySelector(`[data-tile="${name}"]`)?.textContent ?? '';
  const url = () => TestBed.inject(Router).url;
  const button = (label: string) => [...element.querySelectorAll('button')].find(item => item.textContent?.trim() === label)!;
  const press = async (label: string) => { button(label).click(); await settle(); };
  const go = async (path: string) => { await harness.navigateByUrl(path); await settle(); };
  const sites = [site('s1', 'Sede Central'), site('s2', 'Sede Norte')];
  const open = async (query = DATES) => {
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/analytics' + (query && '?' + query));
    element = harness.routeNativeElement!;
    await settle();
  };
  const openAll = async (query = DATES) => {
    await open(query);
    await answer('overview', sites);
    await answer('summary', summary());
    await answer('trend', trend());
    await answer('feedback', feedback());
  };
  const dates = async (from: string, to: string) => {
    const [first, second] = element.querySelectorAll<HTMLInputElement>('input[type="date"]');
    first.value = from;
    second.value = to;
    element.querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle();
  };

  describe('filters', () => {
    it('asks the last 30 days in Lima and the first site', async () => {
      await open('');
      expect(last('overview').args).toEqual(['2026-11-08T05:00:00.000Z', '2026-12-08T05:00:00.000Z']);
      await answer('overview', sites);
      expect(last('summary').args[0]).toBe('s1');
    });

    it('reads site and dates from the URL and sends the same period to every block', async () => {
      await open(DATES + '&sede=s2');
      await answer('overview', sites);
      expect(last('summary').args).toEqual(['s2', FROM, TO]);
      expect(last('feedback').args).toEqual(['s2', FROM, TO]);
      expect(last('trend').args).toEqual(['s2', FROM, TO, 'DAY']);
      expect(element.querySelector('select')!.value).toBe('s2');
    });

    it.each([['2026-09-01', '2026-12-01', 'DAY'], ['2026-08-31', '2026-12-01', 'WEEK']])(
      'asks the trend from %s to %s by %s', async (from, to, granularity) => {
        await open(`desde=${from}&hasta=${to}`);
        await answer('overview', sites);
        expect(last('trend').args[3]).toBe(granularity);
      });

    it('never asks for a site that is not own', async () => {
      await open(DATES + '&sede=ajena');
      await answer('overview', sites);
      expect(calls.some(call => call.args.includes('ajena'))).toBe(false);
      expect(last('summary').args[0]).toBe('s1');
      expect(text()).toContain('La sede indicada no está entre tus sedes. Se muestra Sede Central.');
    });

    it('applies new dates through the URL', async () => {
      await openAll();
      await dates('2026-12-02', '2026-12-03');
      expect(url()).toContain('desde=2026-12-02&hasta=2026-12-03');
      expect(last('overview').args).toEqual(['2026-12-02T05:00:00.000Z', '2026-12-04T05:00:00.000Z']);
    });

    it.each([['2026-12-03', '2026-12-02', 'posterior'], ['', '2026-12-02', 'Elige'], ['2025-01-01', '2026-12-02', '366']])(
      'rejects %s to %s without asking nor losing what is shown', async (from, to, message) => {
        await openAll();
        const count = calls.length;
        await dates(from, to);
        expect(element.querySelector('[role="alert"]')?.textContent).toContain(message);
        expect(calls).toHaveLength(count);
        expect(tile('started')).toContain('12');
        expect(element.querySelector<HTMLInputElement>('input[name="desde"]')!.value).toBe(from);
      });

    it.each(['desde=2026-02-31&hasta=2026-03-02', 'desde=x&hasta=y', 'desde=2026-12-05&hasta=2026-12-01'])(
      'asks nothing with an invalid URL: %s', async query => {
        await open(query);
        expect(calls).toHaveLength(0);
        expect(element.querySelector('[role="alert"]')).not.toBeNull();
        await dates('2026-12-01', '2026-12-07');
        expect(last('overview').args).toEqual([FROM, TO]);
        expect(element.querySelector('[role="alert"]')).toBeNull();
      });

    it('hides the previous data when the URL becomes invalid', async () => {
      await openAll();
      await go('/analytics?desde=2026-12-05&hasta=2026-12-01');
      expect(tile('started')).toBe('');
      expect(button('Actualizar').disabled).toBe(true);
    });

    it.each([[7, '2026-12-01'], [30, '2026-11-08'], [90, '2026-09-09']])('offers the last %s days', async (days, from) => {
      await openAll('desde=2026-01-01&hasta=2026-01-02');
      await press(`${days} días`);
      expect(url()).toContain(`desde=${from}&hasta=2026-12-07`);
      expect(button(`${days} días`).getAttribute('aria-pressed')).toBe('true');
    });

    it('changes the site keeping the dates and without asking the sites again', async () => {
      await openAll();
      const select = element.querySelector('select')!;
      select.value = 's2';
      select.dispatchEvent(new Event('change'));
      await settle();
      expect(url()).toContain(DATES);
      expect(of('overview')).toHaveLength(1);
      expect(last('summary').args[0]).toBe('s2');
      expect(tile('started')).toBe('');
    });

    it('asks again for everything when refreshing', async () => {
      await openAll();
      await press('Actualizar');
      await answer('overview', sites);
      for (const name of ['overview', 'summary', 'trend', 'feedback'] as const) expect(of(name)).toHaveLength(2);
    });

    it.each<[Name]>([['summary'], ['trend'], ['feedback']])('ignores the late %s of other filters', async name => {
      await open();
      await answer('overview', sites);
      const late = last(name).reply;
      await go(`/analytics?${DATES}&sede=s2`);
      late.next({ summary: summary({ startedSessions: 777 }), trend: trend([point({ deviations: 777 })]), feedback: feedback({ incidents: 777 }) }[name as 'summary']);
      await settle();
      expect(text()).not.toContain('777');
    });

    it('ignores the late sites of other dates', async () => {
      await open();
      const late = last('overview').reply;
      await go('/analytics?desde=2026-11-01&hasta=2026-11-02');
      late.next([site('viejo', 'Vieja')]);
      await settle();
      expect(text()).not.toContain('Vieja');
      expect(of('summary')).toHaveLength(0);
    });
  });

  describe('indicators', () => {
    it('shows them with their meaning', async () => {
      await openAll();
      expect(tile('started')).toMatch(/Sesiones iniciadas\s*12/);
      expect(tile('finished')).toMatch(/Sesiones finalizadas\s*9/);
      expect(tile('finished')).toContain('50 % de las iniciadas llegó al destino. Duración media: 2 min 5 s.');
      expect(tile('deviations')).toMatch(/Desvíos\s*3/);
      expect(tile('deviations')).toContain('Recálculos: 2');
      expect(tile('incidents')).toMatch(/Incidencias\s*4/);
      expect(tile('incidents')).toContain('1 sin posición');
      expect(tile('score')).toContain('4.3 de 5');
      expect(text()).toContain('Camino bloqueado');
    });

    it('does not claim zero deviations when the app sends none', async () => {
      await open();
      await answer('overview', sites);
      await answer('trend', trend([point({ deviations: 0, recalculations: 0 })]));
      expect(tile('deviations')).toContain('Sin registros');
      expect(tile('deviations')).toContain('La app aún no envía desvíos ni recálculos.');
      expect(tile('deviations')).not.toMatch(/\d/);
      expect(element.querySelectorAll('app-trend-chart')).toHaveLength(2);
    });

    it.each([[{ deviations: 1, recalculations: 0 }, /Desvíos\s*1/], [{ deviations: 0, recalculations: 1 }, /Desvíos\s*0/],
      [{ startedSessions: 0, deviations: 0, recalculations: 0 }, /Desvíos\s*0/]])(
      'shows the number otherwise: %o', async (changes, expected) => {
        await open();
        await answer('overview', sites);
        await answer('trend', trend([point(changes)]));
        expect(tile('deviations')).toMatch(expected);
        expect(tile('deviations')).not.toContain('Sin registros');
      });

    it('explains a period without trips and without ratings', async () => {
      await open();
      await answer('overview', sites);
      await answer('summary', summary({ hasData: false, startedSessions: 0, finishedSessions: 0 }));
      await answer('feedback', feedback({ ratings: 0, averageScore: null, incidents: 0, incidentsByCategory: [], incidentsWithoutPosition: 0 }));
      expect(text()).toContain('No hay recorridos en este periodo.');
      expect(tile('finished')).not.toContain('%');
      expect(tile('score')).toContain('Sin calificaciones');
      expect(text()).not.toContain('Incidencias por tipo');
    });

    it('links to the heatmap with the same site and dates', async () => {
      await openAll(DATES + '&sede=s2');
      const links = [...element.querySelectorAll<HTMLAnchorElement>('a[href^="/analytics/heatmap"]')].map(link => link.getAttribute('href'));
      expect(links).toContain('/analytics/heatmap?sede=s2&desde=2026-12-01&hasta=2026-12-07');
      expect(links).toContain('/analytics/heatmap?sede=s2&desde=2026-12-01&hasta=2026-12-07&capa=zonas');
    });

    it('compares the sites only when there are several', async () => {
      await open();
      await answer('overview', [site('s1', 'Central', { startedSessions: 4, completionRate: .25, averageScore: 3 }), site('s2', 'Norte')]);
      const rows = [...element.querySelectorAll('section table tbody tr')].map(row => [...row.children].map(cell => cell.textContent));
      expect(rows).toEqual([['Central', '4', '0', '25 %', '0', '3.0 de 5'], ['Norte', '0', '0', '—', '0', 'Sin calificaciones']]);
      await press('Actualizar');
      await answer('overview', [site('s1', 'Central')]);
      expect(text()).not.toContain('Comparación entre sedes');
    });
  });

  describe('trends', () => {
    it('draws sessions, deviations and incidents', async () => {
      await openAll();
      expect([...element.querySelectorAll('app-trend-chart h3')].map(title => title.textContent))
        .toEqual(['Sesiones', 'Desvíos y recálculos', 'Incidencias']);
      expect(text()).not.toContain('Cada punto es una semana');
    });

    it('explains the weeks', async () => {
      await open();
      await answer('overview', sites);
      await answer('trend', trend([point()], 'WEEK'));
      expect(text()).toContain('Cada punto es una semana que empieza el lunes');
    });

    it('says when there is nothing to draw', async () => {
      await open();
      await answer('overview', sites);
      await answer('trend', trend([point({ startedSessions: 0, finishedSessions: 0, deviations: 0, recalculations: 0, incidents: 0 })]));
      expect(text()).toContain('No hay actividad para dibujar tendencias');
      expect(element.querySelector('app-trend-chart')).toBeNull();
    });
  });

  describe('loading and failures', () => {
    it('announces each load', async () => {
      await open();
      expect(text()).toContain('Cargando tus sedes…');
      await answer('overview', sites);
      expect(text()).toContain('Cargando indicadores…');
      expect(text()).toContain('Cargando tendencias…');
      await answer('summary', summary());
      await answer('feedback', feedback());
      await answer('trend', trend());
      expect(text()).not.toContain('Cargando');
    });

    const messages: [number, string, string][] = [[0, '', 'No hay conexión'], [403, 'FORBIDDEN', 'no tiene permiso'],
      [400, 'INVALID_DATE_RANGE', 'no acepta ese periodo'], [503, 'METRICS_UNAVAILABLE', 'no están disponibles'], [500, '', 'No se pud']];
    const blocks: [Name, string][] = [['overview', 'Reintentar'], ['summary', 'Reintentar indicadores'],
      ['trend', 'Reintentar tendencias'], ['feedback', 'Reintentar incidencias']];

    it.each(blocks.flatMap(([name, retry]) => messages.map(([status, code, message]) => [name, status, code, message, retry] as const)))(
      'explains %s failing with %s %s and retries only it', async (name, status, code, message, retry) => {
        await open();
        if (name !== 'overview') await answer('overview', sites);
        const before = calls.length;
        await fail(name, status, code);
        expect(element.querySelector('[role="alert"]')?.textContent).toContain(message);
        await press(retry);
        expect(calls.slice(before).map(call => call.name)).toEqual([name]);
        expect(element.querySelector('[role="alert"]')).toBeNull();
      });

    it('keeps the other blocks when one fails', async () => {
      await open();
      await answer('overview', sites);
      await fail('summary', 500);
      await answer('trend', trend());
      await answer('feedback', feedback());
      expect(tile('started')).toBe('');
      expect(tile('deviations')).toMatch(/Desvíos\s*3/);
      expect(tile('incidents')).toMatch(/Incidencias\s*4/);
      expect(element.querySelectorAll('app-trend-chart')).toHaveLength(3);
    });

    it('guides an account without sites', async () => {
      await open();
      await answer('overview', []);
      expect(text()).toContain('Aún no tienes sedes');
      expect(calls).toHaveLength(1);
      expect(element.querySelector('select')!.disabled).toBe(true);
    });

    it('drops everything pending when leaving', async () => {
      await open();
      await answer('overview', sites);
      const pending = last('summary').reply;
      await harness.navigateByUrl('/otra');
      expect(pending.observed).toBe(false);
    });
  });
});
