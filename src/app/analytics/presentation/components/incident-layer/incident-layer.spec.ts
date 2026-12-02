import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { AUTH_PORT } from '../../../../iam/application/iam.ports';
import { ANALYTICS_PORT } from '../../../application/analytics.ports';
import { SiteModel } from '../../../domain/model/heatmap.model';
import { IncidentZones } from '../../../domain/model/navigation-dashboard.model';
import { DisorientationHeatmapComponent } from '../../pages/disorientation-heatmap/disorientation-heatmap.component';

describe('Incident layer of the heatmap', () => {
  const model: SiteModel = {
    siteId: 's1', plans: ['f1', 'f2'].map(floorId => ({ floorId, widthUnits: 200, heightUnits: 100 })),
    floors: [{ id: 'f1', number: 1, name: 'Piso 1' }, { id: 'f2', number: 2, name: 'Piso 2' }],
    nodes: [{ id: 'n1', floorId: 'f1', x: 10, y: 20, type: 'ACCESS' }, { id: 'n2', floorId: 'f2', x: 50, y: 30, type: 'DESTINATION' }],
    destinations: [{ id: 'd', nodeId: 'n2', floorId: 'f2', name: 'Radiología' }], walls: [], doors: []
  };
  const incidents: IncidentZones = {
    zones: [
      { floorId: 'f1', nodeReference: 'n1', deviations: 0, recalculations: 0, incidents: 3, topCategory: 'BLOCKED_PATH' },
      { floorId: 'f1', nodeReference: 'gone', deviations: 0, recalculations: 0, incidents: 2, topCategory: 'OTHER' },
      { floorId: 'f2', nodeReference: 'n2', deviations: 0, recalculations: 0, incidents: 8, topCategory: 'SIGNAL_LOST' }
    ],
    cellSize: 5, hotspots: [{ floorId: 'f1', x: 12, y: 22, incidents: 3 }], incidentsWithoutLocation: 4
  };
  const port = { listSites: vi.fn(), loadModel: vi.fn(), loadHeatmap: vi.fn(), loadIncidentZones: vi.fn<() => Observable<IncidentZones>>() };
  let harness: RouterTestingHarness;
  let element: HTMLElement;

  beforeEach(() => {
    vi.resetAllMocks();
    port.listSites.mockReturnValue(of([{ id: 's1', name: 'Central' }, { id: 's2', name: 'Norte' }]));
    port.loadModel.mockReturnValue(of(model));
    port.loadHeatmap.mockReturnValue(of({ cells: [{ floorId: 'f1', nodeReference: 'n1', deviations: 7, recalculations: 1 }], discardedEvents: 2 }));
    port.loadIncidentZones.mockReturnValue(of(incidents));
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'analytics/heatmap', component: DisorientationHeatmapComponent }]),
        { provide: ANALYTICS_PORT, useValue: port }, { provide: AUTH_PORT, useValue: {} }]
    });
  });

  const open = async (query = '') => {
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/analytics/heatmap' + query);
    harness.detectChanges();
    element = harness.routeNativeElement!;
  };
  const press = (label: string) => {
    [...element.querySelectorAll('button')].find(item => item.textContent?.trim() === label)!.click();
    harness.detectChanges();
  };
  const marks = () => [...element.querySelectorAll('svg .mark')].map(mark => [Number(mark.getAttribute('cx')), Number(mark.getAttribute('cy'))]);
  const list = () => element.querySelector('app-incident-list')?.textContent ?? '';
  const heat = () => element.querySelectorAll('svg .heat').length;

  it('does not ask for incidents until they are chosen', async () => {
    await open();
    expect(port.loadIncidentZones).not.toHaveBeenCalled();
    expect(heat()).toBe(1);
    expect(marks()).toEqual([]);
    expect(element.textContent).toContain('Rutas problemáticas');
  });

  it('asks the same site and period as the map, with cells in proportion to the plan', async () => {
    await open();
    press('Incidencias por zona');
    const [site, from, to] = port.loadHeatmap.mock.calls[0];
    expect(port.loadIncidentZones.mock.calls).toEqual([[site, from, to, 5]]);
  });

  it('shows the zones instead of the deviations, never both', async () => {
    await open();
    press('Incidencias por zona');
    expect(marks()).toEqual([[10, 20]]);
    expect(heat()).toBe(0);
    expect(element.textContent).not.toContain('Rutas problemáticas');
    expect(list()).toMatch(/Acceso N1\s*3 incidencias · Camino bloqueado/);
    expect(list()).toContain('2 de este piso no aparecen: su nodo ya no está en el mapa publicado.');
    expect(list()).toContain('4 de la sede llegaron sin ubicación.');
  });

  it('shows the positions without adding the zones, and asks only once', async () => {
    await open();
    press('Incidencias por zona');
    press('Incidencias por posición');
    expect(marks()).toEqual([[12, 22]]);
    expect(port.loadIncidentZones).toHaveBeenCalledTimes(1);
    press('Desvíos');
    expect(marks()).toEqual([]);
    expect(heat()).toBe(1);
  });

  it('follows the floor', async () => {
    await open('?capa=zonas');
    press('Piso 2');
    expect(marks()).toEqual([[50, 30]]);
    expect(list()).toContain('8 incidencias · Ubicación perdida');
    press('Incidencias por posición');
    expect(list()).toContain('No hay incidencias con posición de este piso');
  });

  it('highlights a zone and forgets it when the layer changes', async () => {
    await open('?capa=zonas');
    press('Ver en el mapa');
    expect(element.querySelectorAll('svg .focus')).toHaveLength(1);
    press('Ver en el mapa');
    expect(element.querySelectorAll('svg .focus')).toHaveLength(0);
    press('Ver en el mapa');
    press('Incidencias por posición');
    press('Incidencias por zona');
    expect(element.querySelectorAll('svg .focus')).toHaveLength(0);
  });

  it.each([[0, 'No hay conexión'], [403, 'no tiene permiso'], [503, 'no están disponibles'], [500, 'No se pudieron cargar las incidencias']])(
    'explains the error %s, keeps the map and retries only the incidents', async (status, text) => {
      port.loadIncidentZones.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status })));
      await open();
      press('Incidencias por zona');
      expect(list()).toContain(text);
      expect(element.querySelector('.viewport svg')).not.toBeNull();
      press('Desvíos');
      expect(heat()).toBe(1);
      press('Incidencias por zona');
      expect(marks()).toEqual([[10, 20]]);
      expect(port.loadHeatmap).toHaveBeenCalledTimes(1);
    });

  it('retries from the list', async () => {
    port.loadIncidentZones.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500 })));
    await open('?capa=zonas');
    press('Reintentar incidencias');
    expect(marks()).toEqual([[10, 20]]);
  });

  it('asks again with a new period and ignores the late answer of the previous one', async () => {
    const late = new Subject<IncidentZones>();
    port.loadIncidentZones.mockReturnValueOnce(late);
    await open('?capa=zonas');
    expect(list()).toContain('Cargando incidencias…');
    element.querySelector('form')!.dispatchEvent(new Event('submit'));
    harness.detectChanges();
    expect(late.observed).toBe(false);
    expect(port.loadIncidentZones).toHaveBeenCalledTimes(2);
    expect(marks()).toEqual([[10, 20]]);
  });

  it.each(['zonas', 'posiciones'])('clears the incidents of the previous site by %s', async layer => {
    await open('?capa=' + layer);
    expect(marks()).toHaveLength(1);
    port.loadModel.mockReturnValue(new Subject());
    const select = element.querySelector('select')!;
    select.value = 's2';
    select.dispatchEvent(new Event('change'));
    harness.detectChanges();
    expect(marks()).toEqual([]);
    expect(list()).not.toContain('Camino bloqueado');
  });

  it('hides the incidents of the previous period while the new ones arrive', async () => {
    await open('?capa=zonas');
    port.loadIncidentZones.mockReturnValue(new Subject());
    element.querySelector('form')!.dispatchEvent(new Event('submit'));
    harness.detectChanges();
    expect(marks()).toEqual([]);
    expect(list()).toContain('Cargando incidencias…');
  });

  it('warns when the answer may be cut', async () => {
    port.loadIncidentZones.mockReturnValue(of({ ...incidents, hotspots: Array(500).fill(incidents.hotspots[0]) }));
    await open('?capa=zonas');
    expect(list()).toContain('Hay más incidencias de las que se pueden mostrar');
  });

  it('opens with the site, dates and layer of the dashboard', async () => {
    await open('?sede=s2&desde=2026-11-01&hasta=2026-11-03&capa=posiciones');
    expect(port.loadModel).toHaveBeenCalledWith('s2');
    expect([...element.querySelectorAll<HTMLInputElement>('input[type="date"]')].map(input => input.value)).toEqual(['2026-11-01', '2026-11-03']);
    expect(element.querySelector('[aria-pressed="true"]')?.textContent?.trim()).toBe('Incidencias por posición');
  });

  it.each(['?sede=ajena', '?desde=x&hasta=y', '?desde=2026-11-01', '?capa=otra'])('ignores what is not valid in %s', async query => {
    await open(query);
    expect(port.loadModel).toHaveBeenCalledWith('s1');
    expect(port.loadHeatmap).toHaveBeenCalledTimes(1);
    expect(element.querySelector('input')!.value).not.toBe('2026-11-01');
    expect(element.querySelector('[aria-pressed="true"]')?.textContent?.trim()).toBe('Desvíos');
  });
});
