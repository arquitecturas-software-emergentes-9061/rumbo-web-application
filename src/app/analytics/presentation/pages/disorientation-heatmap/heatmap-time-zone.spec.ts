import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { EMPTY } from 'rxjs';
import { AUTH_PORT } from '../../../../iam/application/iam.ports';
import { ANALYTICS_PORT } from '../../../application/analytics.ports';
import { toPeriod } from '../../../domain/model/heatmap.model';
import { dashboardPeriod } from '../../../domain/model/navigation-dashboard.model';
import { DisorientationHeatmapComponent } from './disorientation-heatmap.component';

/** Part of the time zone fix: the heatmap and the dashboard have to ask for the same instants. */
describe('Time zone of the heatmap', () => {
  afterEach(() => vi.useRealTimers());

  it.each([['2026-12-01', '2026-12-01'], ['2026-11-08', '2026-12-07'], ['2025-12-01', '2026-12-01']])(
    'asks the same as the dashboard from %s to %s', (from, to) =>
      expect(dashboardPeriod(from, to)).toMatchObject(toPeriod(from, to)));

  it('proposes today in Lima, also at night', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-02T01:00:00Z') });
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AUTH_PORT, useValue: {} }, { provide: ANALYTICS_PORT, useValue: { listSites: () => EMPTY } }]
    });
    const component = TestBed.createComponent(DisorientationHeatmapComponent).componentInstance;
    expect([component.fromDate(), component.toDate()]).toEqual(['2026-11-02', '2026-12-01']);
  });
});
