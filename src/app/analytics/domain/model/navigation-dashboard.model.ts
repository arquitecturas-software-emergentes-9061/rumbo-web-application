import { SiteModel, nodeLabel } from './heatmap.model';

/** Indicadores de una sede en un periodo, tal como los entrega la API. */
export interface NavigationSummary {
  hasData: boolean;
  startedSessions: number;
  finishedSessions: number;
  /** Sesiones que llegaron al destino entre las iniciadas, de 0 a 1. */
  completionRate: number;
  averageDurationSeconds: number;
  averageDeviationsPerSession: number;
  recalculationRate: number;
}

export type Granularity = 'DAY' | 'WEEK';

export interface TrendPoint {
  periodStart: string;
  startedSessions: number;
  finishedSessions: number;
  arrivedSessions: number;
  deviations: number;
  recalculations: number;
  incidents: number;
  ratings: number;
  averageScore: number | null;
}

export interface NavigationTrend { granularity: Granularity; zone: string; points: TrendPoint[] }

export interface FeedbackSummary {
  ratings: number;
  averageScore: number | null;
  incidents: number;
  incidentsWithoutPosition: number;
  incidentsByCategory: { category: string; incidents: number }[];
}

export interface SiteActivity {
  siteId: string;
  siteName: string;
  startedSessions: number;
  finishedSessions: number;
  completionRate: number;
  incidents: number;
  ratings: number;
  averageScore: number | null;
}

export interface IncidentZone {
  floorId: string;
  nodeReference: string;
  deviations: number;
  recalculations: number;
  incidents: number;
  topCategory: string | null;
}

/** Reportes con posición, agrupados en celdas del plano. */
export interface IncidentHotspot { floorId: string; x: number; y: number; incidents: number }

/** Un reporte con nodo y posición está en `zones` y también en `hotspots`: nunca se suman. */
export interface IncidentZones {
  zones: IncidentZone[];
  cellSize: number;
  hotspots: IncidentHotspot[];
  incidentsWithoutLocation: number;
}

/** Máximos que devuelve la API; al alcanzarlos la respuesta puede estar incompleta. */
export const MAX_ZONES = 200;
export const MAX_HOTSPOTS = 500;

const CATEGORIES = new Map([
  ['BLOCKED_PATH', 'Camino bloqueado'],
  ['WRONG_DIRECTIONS', 'Indicaciones equivocadas'],
  ['MAP_MISMATCH', 'El mapa no coincide'],
  ['SIGNAL_LOST', 'Ubicación perdida'],
  ['ACCESSIBILITY_BARRIER', 'Barrera de accesibilidad'],
  ['OTHER', 'Otro problema']
]);

export const categoryLabel = (category: string | null): string =>
  category === null ? 'Sin categoría' : CATEGORIES.get(category) ?? 'Otro problema';

// --- Periodo, siempre en la hora de la clínica (Perú no cambia de hora) ---

const DAY = 24 * 60 * 60 * 1000;
const LIMA_OFFSET = 5 * 60 * 60 * 1000;
export const LONGEST_PERIOD_DAYS = 366;
/** La API admite tendencias por día hasta 92 días. */
export const LONGEST_DAILY_TREND = 92;

/** Día del calendario en Lima de un instante. */
export const limaDate = (time: number): string => new Date(time - LIMA_OFFSET).toISOString().slice(0, 10);

/** Los últimos `days` días, hoy incluido. */
export const lastDays = (days: number, now: number): { from: string; to: string } =>
  ({ from: limaDate(now - (days - 1) * DAY), to: limaDate(now) });

const midnight = (date: string): number => Date.parse(`${date}T00:00:00-05:00`);

/** Una fecha como 2026-02-31 se rechaza en lugar de pasar a marzo. */
export const isDate = (value: string | null): value is string =>
  value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(midnight(value)) && limaDate(midnight(value)) === value;

export interface DashboardPeriod { from: string; to: string; days: number }

/** Convierte fechas, ambas incluidas, en el intervalo semiabierto que espera la API. */
export function dashboardPeriod(from: string, to: string): DashboardPeriod | { error: string } {
  if (!from || !to) return { error: 'Elige la fecha de inicio y la de fin.' };
  if (!isDate(from) || !isDate(to)) return { error: 'Las fechas no son válidas.' };
  if (from > to) return { error: 'La fecha de inicio no puede ser posterior a la de fin.' };
  const days = Math.round((midnight(to) - midnight(from)) / DAY) + 1;
  if (days > LONGEST_PERIOD_DAYS) return { error: `El periodo no puede superar ${LONGEST_PERIOD_DAYS} días.` };
  return { from: new Date(midnight(from)).toISOString(), to: new Date(midnight(to) + DAY).toISOString(), days };
}

export const granularityFor = (days: number): Granularity => days <= LONGEST_DAILY_TREND ? 'DAY' : 'WEEK';

/** Fecha corta de un punto, en la hora de la clínica. */
export function pointLabel(point: TrendPoint): string {
  const [, month, day] = limaDate(Date.parse(point.periodStart)).split('-');
  return `${day}/${month}`;
}

// --- Indicadores ---

const sum = (trend: NavigationTrend, read: (point: TrendPoint) => number): number =>
  trend.points.reduce((total, point) => total + read(point), 0);

export interface TrendTotals { started: number; deviations: number; recalculations: number; incidents: number }

export const trendTotals = (trend: NavigationTrend): TrendTotals => ({
  started: sum(trend, point => point.startedSessions),
  deviations: sum(trend, point => point.deviations),
  recalculations: sum(trend, point => point.recalculations),
  incidents: sum(trend, point => point.incidents)
});

/** Con recorridos y ningún desvío ni recálculo no se sabe si no hubo o si la app no los envía: no se afirma un cero. */
export const lacksDeviations = (totals: TrendTotals): boolean =>
  totals.started > 0 && totals.deviations === 0 && totals.recalculations === 0;

export const trendHasData = (trend: NavigationTrend): boolean => trend.points.some(point =>
  point.startedSessions + point.finishedSessions + point.deviations + point.recalculations + point.incidents > 0);

export const percent = (rate: number): string => `${Math.round(rate * 100)} %`;

export function duration(seconds: number): string {
  const total = Math.round(seconds);
  return total < 60 ? `${total} s` : `${Math.floor(total / 60)} min ${total % 60} s`;
}

// --- Incidencias sobre el plano ---

/** Lado de las celdas: la 40.ª parte del plano mayor, dentro de lo que admite la API. */
export function cellSizeFor(model: SiteModel): number {
  const side = Math.max(0, ...model.plans.flatMap(plan => [plan.widthUnits, plan.heightUnits]));
  return side > 0 ? Math.min(100, side / 40) : 2;
}

export interface PlacedZone { nodeReference: string; label: string; category: string; x: number; y: number; incidents: number }

/** Zonas de un piso con incidencias. Las de nodos que ya no están en el mapa se cuentan aparte. */
export function placeZones(data: IncidentZones, model: SiteModel, floorId: string): { placed: PlacedZone[]; unplaced: number } {
  const nodes = new Map(model.nodes.filter(node => node.floorId === floorId).map(node => [node.id, node]));
  const placed: PlacedZone[] = [];
  let unplaced = 0;
  for (const zone of data.zones.filter(item => item.floorId === floorId && item.incidents > 0)) {
    const node = nodes.get(zone.nodeReference);
    if (!node) { unplaced += zone.incidents; continue; }
    placed.push({
      nodeReference: node.id, label: nodeLabel(model, node.id), category: categoryLabel(zone.topCategory),
      x: node.x, y: node.y, incidents: zone.incidents
    });
  }
  placed.sort((a, b) => b.incidents - a.incidents || a.label.localeCompare(b.label));
  return { placed, unplaced };
}

export const floorHotspots = (data: IncidentZones, floorId: string): IncidentHotspot[] =>
  data.hotspots.filter(spot => spot.floorId === floorId && spot.incidents > 0);

export const mayBeIncomplete = (data: IncidentZones): boolean =>
  data.zones.length >= MAX_ZONES || data.hotspots.length >= MAX_HOTSPOTS;
