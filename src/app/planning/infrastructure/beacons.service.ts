import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Beacon, FloorPlanBounds, SaveBeaconRequest } from '../domain/model/beacon.model';
import { BeaconsPort } from '../application/planning.ports';

@Injectable({ providedIn: 'root' })
export class BeaconsService implements BeaconsPort {
  private readonly http = inject(HttpClient);

  load(siteId: string) {
    return this.http.get<Beacon[]>(this.beaconsUrl(siteId));
  }

  register(siteId: string, request: SaveBeaconRequest) {
    return this.http.post<Beacon>(this.beaconsUrl(siteId), request);
  }

  update(siteId: string, beaconId: string, request: SaveBeaconRequest) {
    return this.http.put<Beacon>(this.beaconsUrl(siteId) + '/' + encodeURIComponent(beaconId), request);
  }

  setActive(siteId: string, beaconId: string, active: boolean) {
    return this.http.patch<Beacon>(this.beaconsUrl(siteId) + '/' + encodeURIComponent(beaconId) + '/status', { active });
  }

  /**
   * Plan bounds per floor come from the current draft. A site whose map is already published and has no draft
   * uses the published plans, which the API also accepts for beacon positions.
   */
  loadPlanBounds(siteId: string): Observable<FloorPlanBounds[]> {
    const site = `${environment.apiUrl}/sites/${encodeURIComponent(siteId)}`;
    return this.planBounds(site + '/maps/draft/graph').pipe(
      catchError(error => error.status === 404 ? this.planBounds(site + '/published-map').pipe(
        catchError(published => published.status === 404 ? of([] as FloorPlanBounds[]) : throwError(() => published))
      ) : throwError(() => error))
    );
  }

  private planBounds(url: string): Observable<FloorPlanBounds[]> {
    return this.http.get<{ plans?: FloorPlanBounds[] }>(url).pipe(
      map(graph => (graph?.plans ?? []).map(({ floorId, planVersionId, widthUnits, heightUnits }) =>
        ({ floorId, ...(planVersionId ? { planVersionId } : {}), widthUnits, heightUnits })))
    );
  }

  private beaconsUrl(siteId: string): string {
    return environment.apiUrl + '/sites/' + encodeURIComponent(siteId) + '/beacons';
  }
}
