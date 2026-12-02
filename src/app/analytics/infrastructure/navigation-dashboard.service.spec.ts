import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AnalyticsService } from './analytics.service';

describe('Navigation dashboard HTTP contract', () => {
  const from = '2026-12-01T05:00:00.000Z', to = '2026-12-02T05:00:00.000Z';

  it.each<[string, (service: AnalyticsService) => Observable<unknown>, Record<string, string>]>([
    ['sites-overview', service => service.loadSitesOverview(from, to), { from, to }],
    ['navigation-summary', service => service.loadSummary('s1', from, to), { siteId: 's1', from, to }],
    ['navigation-trends', service => service.loadTrends('s1', from, to, 'WEEK'), { siteId: 's1', from, to, granularity: 'WEEK', zone: 'America/Lima' }],
    ['feedback-summary', service => service.loadFeedback('s1', from, to), { siteId: 's1', from, to }],
    ['incident-zones', service => service.loadIncidentZones('s1', from, to, 2.5), { siteId: 's1', from, to, cellSize: '2.5' }]
  ])('reads %s with only its parameters', (resource, call, expected) => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    let answer: unknown;
    call(TestBed.inject(AnalyticsService)).subscribe(value => answer = value);
    const request = http.expectOne(item => item.method === 'GET' && item.url === `${environment.apiUrl}/analytics/${resource}`);
    expect(Object.fromEntries(request.request.params.keys().map(key => [key, request.request.params.get(key)]))).toEqual(expected);
    request.flush({ ok: true });
    expect(answer).toEqual({ ok: true });
    http.verify();
  });
});
