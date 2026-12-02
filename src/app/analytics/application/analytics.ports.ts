import { InjectionToken } from '@angular/core';
import { Observable } from 'rxjs';
import { NavigationHeatmap, PublishedSite, SiteModel } from '../domain/model/heatmap.model';
import {
  FeedbackSummary, Granularity, IncidentZones, NavigationSummary, NavigationTrend, SiteActivity
} from '../domain/model/navigation-dashboard.model';

export interface AnalyticsPort {
  /** Sites of the administrator that have an official map. */
  listSites(): Observable<PublishedSite[]>;
  /** Official model of a site; null when it has no published map. */
  loadModel(siteId: string): Observable<SiteModel | null>;
  loadHeatmap(siteId: string, from: string, to: string): Observable<NavigationHeatmap>;
  /** Actividad de todas las sedes de la cuenta, tengan o no un mapa publicado. */
  loadSitesOverview(from: string, to: string): Observable<SiteActivity[]>;
  loadSummary(siteId: string, from: string, to: string): Observable<NavigationSummary>;
  loadTrends(siteId: string, from: string, to: string, granularity: Granularity): Observable<NavigationTrend>;
  loadFeedback(siteId: string, from: string, to: string): Observable<FeedbackSummary>;
  loadIncidentZones(siteId: string, from: string, to: string, cellSize: number): Observable<IncidentZones>;
}
export const ANALYTICS_PORT = new InjectionToken<AnalyticsPort>('Analytics heatmap');
