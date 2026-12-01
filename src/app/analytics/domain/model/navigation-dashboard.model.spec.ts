import { SiteModel } from './heatmap.model';
import {
  IncidentZones, NavigationTrend, TrendPoint, categoryLabel, cellSizeFor, dashboardPeriod, duration, floorHotspots, granularityFor,
  isDate, lacksDeviations, lastDays, limaDate, mayBeIncomplete, percent, placeZones, pointLabel, trendHasData, trendTotals
} from './navigation-dashboard.model';

const point = (changes: Partial<TrendPoint> = {}): TrendPoint => ({
  periodStart: '2026-12-01T05:00:00Z', startedSessions: 0, finishedSessions: 0, arrivedSessions: 0, deviations: 0,
  recalculations: 0, incidents: 0, ratings: 0, averageScore: null, ...changes
});
const trend = (...points: TrendPoint[]): NavigationTrend => ({ granularity: 'DAY', zone: 'America/Lima', points });
const model = (width = 100, height = 60): SiteModel => ({
  siteId: 's', plans: [{ floorId: 'f1', widthUnits: width, heightUnits: height }], floors: [],
  nodes: [{ id: 'n1', floorId: 'f1', x: 1, y: 2, type: 'ACCESS' }, { id: 'n2', floorId: 'f1', x: 3, y: 4, type: 'DESTINATION' }],
  destinations: [{ id: 'd', nodeId: 'n2', floorId: 'f1', name: 'Radiología' }], walls: [], doors: []
});
const zones = (changes: Partial<IncidentZones> = {}): IncidentZones =>
  ({ zones: [], cellSize: 2, hotspots: [], incidentsWithoutLocation: 0, ...changes });
const zone = (nodeReference: string, incidents: number, floorId = 'f1', topCategory: string | null = 'OTHER') =>
  ({ floorId, nodeReference, deviations: 0, recalculations: 0, incidents, topCategory });

describe('Dashboard period', () => {
  it('cuts the days at midnight in Lima', () => {
    expect(dashboardPeriod('2026-12-01', '2026-12-01')).toEqual(
      { from: '2026-12-01T05:00:00.000Z', to: '2026-12-02T05:00:00.000Z', days: 1 });
    expect(limaDate(Date.parse('2026-12-02T04:59:59Z'))).toBe('2026-12-01');
    expect(limaDate(Date.parse('2026-12-02T05:00:00Z'))).toBe('2026-12-02');
  });

  it('proposes today in Lima, also at night', () => {
    expect(lastDays(7, Date.parse('2026-12-02T01:00:00Z'))).toEqual({ from: '2026-11-25', to: '2026-12-01' });
  });

  it.each([['', '2026-12-01', 'Elige'], ['2026-12-01', '', 'Elige'], ['2026-12-02', '2026-12-01', 'posterior'],
    ['2026-02-31', '2026-03-01', 'válidas'], ['2026-13-01', '2026-12-01', 'válidas'], ['ayer', '2026-12-01', 'válidas'],
    ['2025-12-01', '2026-12-02', '366']])('rejects %s to %s', (from, to, text) => {
    expect(dashboardPeriod(from, to)).toEqual({ error: expect.stringContaining(text) });
  });

  it('accepts exactly 366 days', () => expect(dashboardPeriod('2025-12-01', '2026-12-01')).toMatchObject({ days: 366 }));

  it.each([[null, false], ['', false], ['2026-12-01', true], ['2026-02-29', false], ['2028-02-29', true], ['01/12/2026', false]])(
    'validates the date %s', (value, valid) => expect(isDate(value)).toBe(valid));

  it.each([[1, 'DAY'], [92, 'DAY'], [93, 'WEEK'], [366, 'WEEK']] as const)(
    'asks %s days by %s', (days, expected) => expect(granularityFor(days)).toBe(expected));

  it('labels a point with its day in Lima', () => {
    expect(pointLabel(point({ periodStart: '2026-12-01T05:00:00Z' }))).toBe('01/12');
    expect(pointLabel(point({ periodStart: '2026-12-01T04:00:00Z' }))).toBe('30/11');
  });
});

describe('Dashboard indicators', () => {
  it('adds up the points', () => {
    const data = trend(point({ startedSessions: 2, deviations: 1 }), point({ startedSessions: 3, recalculations: 4, incidents: 5 }));
    expect(trendTotals(data)).toEqual({ started: 5, deviations: 1, recalculations: 4, incidents: 5 });
  });

  it.each([[{ startedSessions: 3 }, true], [{}, false], [{ startedSessions: 3, deviations: 1 }, false],
    [{ startedSessions: 3, recalculations: 1 }, false], [{ incidents: 2 }, false]])(
    'knows when zero deviations cannot be trusted: %o', (changes, expected) =>
      expect(lacksDeviations(trendTotals(trend(point(changes))))).toBe(expected));

  it.each([[{}, false], [{ ratings: 1 }, false], [{ startedSessions: 1 }, true], [{ finishedSessions: 1 }, true], [{ incidents: 1 }, true],
    [{ deviations: 1 }, true], [{ recalculations: 1 }, true]])(
    'has something to draw: %o', (changes, expected) => expect(trendHasData(trend(point(changes)))).toBe(expected));

  it('formats rates, durations and categories', () => {
    expect([percent(0), percent(.666), percent(1)]).toEqual(['0 %', '67 %', '100 %']);
    expect([duration(0), duration(59.4), duration(59.6), duration(125)]).toEqual(['0 s', '59 s', '1 min 0 s', '2 min 5 s']);
    expect([categoryLabel('BLOCKED_PATH'), categoryLabel('NEW'), categoryLabel(null)])
      .toEqual(['Camino bloqueado', 'Otro problema', 'Sin categoría']);
  });
});

describe('Incidents on the plan', () => {
  it('places the zones of the floor, the worst first, and counts the ones it cannot place', () => {
    const data = zones({ zones: [zone('n1', 2, 'f1', 'BLOCKED_PATH'), zone('n2', 5), zone('gone', 3), zone('n1', 9, 'f2'), zone('n1', 0)] });
    expect(placeZones(data, model(), 'f1')).toEqual({
      placed: [{ nodeReference: 'n2', label: 'Radiología', category: 'Otro problema', x: 3, y: 4, incidents: 5 },
        { nodeReference: 'n1', label: 'Acceso N1', category: 'Camino bloqueado', x: 1, y: 2, incidents: 2 }],
      unplaced: 3
    });
  });

  it('keeps the positions of the floor', () => {
    const spot = { floorId: 'f1', x: 1, y: 1, incidents: 2 };
    expect(floorHotspots(zones({ hotspots: [spot, { ...spot, floorId: 'f2' }, { ...spot, incidents: 0 }] }), 'f1')).toEqual([spot]);
  });

  it.each([[100, 60, 2.5], [40, 800, 20], [9000, 10, 100], [0, 0, 2]])(
    'sizes the cells of a %s x %s plan', (width, height, size) => expect(cellSizeFor(model(width, height))).toBe(size));

  it('sizes the cells without plans', () => expect(cellSizeFor({ ...model(), plans: [] })).toBe(2));

  it('warns when the API may have cut the answer', () => {
    const spot = { floorId: 'f', x: 0, y: 0, incidents: 1 };
    expect(mayBeIncomplete(zones({ zones: Array(199).fill(zone('a', 1)), hotspots: Array(499).fill(spot) }))).toBe(false);
    expect(mayBeIncomplete(zones({ zones: Array(200).fill(zone('a', 1)) }))).toBe(true);
    expect(mayBeIncomplete(zones({ hotspots: Array(500).fill(spot) }))).toBe(true);
  });
});
