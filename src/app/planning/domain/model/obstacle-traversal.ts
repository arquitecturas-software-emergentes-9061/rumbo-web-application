import { EditorGraph, GraphNode, MapObstacle } from './map-graph.types';
import { ModelProposal, PlanPolygon, Point } from './plan-interpretation';
import { PlanBounds } from './map-graph.types';

const EPS = 1e-6;
const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
function inRing(ring: Point[], p: Point): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if (Math.abs(cross(a, b, p)) <= EPS && p.x >= Math.min(a.x, b.x) - EPS
      && p.x <= Math.max(a.x, b.x) + EPS && p.y >= Math.min(a.y, b.y) - EPS
      && p.y <= Math.max(a.y, b.y) + EPS) return true;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Mirrors the backend's interval test, including concave polygons and open holes. */
export function crossesObstacle(a: Point, b: Point, polygon: PlanPolygon): boolean {
  const cuts = [0, 1], dx = b.x - a.x, dy = b.y - a.y;
  for (const ring of [polygon.outer, ...polygon.holes]) {
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = ring[(i + 1) % ring.length], wx = q.x - p.x, wy = q.y - p.y;
      const det = dx * wy - dy * wx;
      if (Math.abs(det) <= EPS) continue;
      const rx = p.x - a.x, ry = p.y - a.y;
      const t = (rx * wy - ry * wx) / det, u = (rx * dy - ry * dx) / det;
      if (t >= -EPS && t <= 1 + EPS && u >= -EPS && u <= 1 + EPS) cuts.push(Math.max(0, Math.min(1, t)));
    }
  }
  cuts.sort((x, y) => x - y);
  return cuts.some((to, i) => {
    if (!i || to - cuts[i - 1] <= EPS) return false;
    const t = (to + cuts[i - 1]) / 2, p = { x: a.x + dx * t, y: a.y + dy * t };
    return inRing(polygon.outer, p) && !polygon.holes.some(hole => inRing(hole, p));
  });
}

export function obstacleTraversalIssue(graph: EditorGraph, source: GraphNode, target: GraphNode): string | null {
  if (source.floorId !== target.floorId || source.planVersionId !== target.planVersionId) return null;
  return (graph.obstacles ?? []).some(obstacle => obstacle.floorId === source.floorId
    && obstacle.planVersionId === source.planVersionId && crossesObstacle(source, target, obstacle.polygon))
    ? 'CONNECTION_CROSSES_OBSTACLE' : null;
}

/** Walls keep their editable door openings; other solid polygons are preserved verbatim. */
export function proposalObstacles(proposal: ModelProposal, plan: PlanBounds, existing: MapObstacle[], newId: () => string): MapObstacle[] {
  const result = [...existing];
  for (const barrier of proposal.barriers ?? []) {
    if (barrier.kind === 'WALL') continue;
    if (result.some(item => item.planVersionId === plan.planVersionId && item.kind === barrier.kind
      && JSON.stringify(item.polygon) === JSON.stringify(barrier.polygon))) continue;
    result.push({ id: newId(), floorId: plan.floorId, planVersionId: plan.planVersionId,
      kind: barrier.kind, polygon: structuredClone(barrier.polygon) });
  }
  return result;
}
