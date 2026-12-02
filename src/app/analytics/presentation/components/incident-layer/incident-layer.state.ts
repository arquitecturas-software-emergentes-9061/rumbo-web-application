import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { ANALYTICS_PORT } from '../../../application/analytics.ports';
import { SiteModel } from '../../../domain/model/heatmap.model';
import { IncidentZones, cellSizeFor, floorHotspots, mayBeIncomplete, placeZones } from '../../../domain/model/navigation-dashboard.model';
import { analyticsError } from '../../analytics-error';

export type MapLayer = 'desvios' | 'zonas' | 'posiciones';

export interface IncidentContext { siteId: string; from: string; to: string; model: SiteModel }

/**
 * Capa de incidencias del mapa de calor (PR-362). Se consulta solo al elegirla y aparte del mapa: si falla, los
 * desvíos siguen visibles. Zonas y posiciones no se muestran juntas porque pueden contar el mismo reporte.
 */
@Injectable()
export class IncidentLayerState implements OnDestroy {
  private readonly analytics = inject(ANALYTICS_PORT);
  private readonly context = signal<IncidentContext | null>(null);
  private request?: Subscription;

  readonly layer = signal<MapLayer>('desvios');
  readonly floorId = signal<string | null>(null);
  readonly data = signal<IncidentZones | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly highlighted = signal<string | null>(null);

  readonly zones = computed(() => {
    const data = this.data(), context = this.context(), floorId = this.floorId();
    return data && context && floorId ? placeZones(data, context.model, floorId) : { placed: [], unplaced: 0 };
  });
  readonly spots = computed(() => {
    const data = this.data(), floorId = this.floorId();
    return data && floorId ? floorHotspots(data, floorId) : [];
  });
  readonly incomplete = computed(() => { const data = this.data(); return data !== null && mayBeIncomplete(data); });
  readonly empty = computed(() => this.data() !== null
    && (this.layer() === 'zonas' ? this.zones().placed.length === 0 : this.spots().length === 0));

  /** El mapa cambió de sede o de periodo: lo anterior ya no vale. */
  use(context: IncidentContext | null): void {
    this.request?.unsubscribe();
    this.context.set(context);
    this.data.set(null);
    this.error.set(null);
    this.loading.set(false);
    this.highlighted.set(null);
    if (this.layer() !== 'desvios') this.load();
  }

  select(layer: MapLayer): void {
    this.layer.set(layer);
    this.highlighted.set(null);
    if (layer !== 'desvios' && this.data() === null && !this.loading()) this.load();
  }

  load(): void {
    const context = this.context();
    if (!context) return;
    this.request?.unsubscribe();
    this.error.set(null);
    this.loading.set(true);
    this.request = this.analytics.loadIncidentZones(context.siteId, context.from, context.to, cellSizeFor(context.model)).subscribe({
      next: data => { this.loading.set(false); this.data.set(data); },
      error: (error: HttpErrorResponse) => { this.loading.set(false); this.error.set(analyticsError(error, 'No se pudieron cargar las incidencias.')); }
    });
  }

  toggle(nodeReference: string): void { this.highlighted.update(current => current === nodeReference ? null : nodeReference); }

  ngOnDestroy(): void { this.request?.unsubscribe(); }
}
