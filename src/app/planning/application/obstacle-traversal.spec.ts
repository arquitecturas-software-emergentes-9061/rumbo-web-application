import { crossesObstacle, obstacleTraversalIssue, proposalObstacles } from '../domain/model/obstacle-traversal';
import { EditorGraph, MapObstacle, PlanBounds } from '../domain/model/map-graph.types';
import { GraphEditorState } from './graph-editor-state';
import { validateGraph } from '../domain/model/graph-validation';
import { ModelProposal, PlanPolygon } from '../domain/model/plan-interpretation';
import { proposalGraphResult } from './proposal-graph';

const box = (from: number, to: number): PlanPolygon => ({ outer: [
  { x: from, y: from }, { x: to, y: from }, { x: to, y: to }, { x: from, y: to }
], holes: [] });
const plan: PlanBounds = { floorId: 'f', planVersionId: 'p', widthUnits: 100, heightUnits: 100, metersPerUnit: 1 };
const barrier: MapObstacle = { id: 'obstacle', floorId: 'f', planVersionId: 'p', kind: 'OBSTACLE', polygon: box(40, 60) };
const graph = (ay = 50, by = 50): EditorGraph => ({
  nodes: [{ id: 'a', floorId: 'f', planVersionId: 'p', x: 10, y: ay, type: 'ACCESS' },
    { id: 'b', floorId: 'f', planVersionId: 'p', x: 90, y: by, type: 'DESTINATION' }],
  connections: [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b', type: 'CORRIDOR', distanceMeters: 80,
    weight: 80, verticalPenalty: 0, accessibility: 'UNKNOWN', bidirectional: true }],
  destinations: [{ id: 'd', nodeId: 'b', type: 'SERVICE', name: 'Recepción', specialty: null }], obstacles: [barrier]
});

describe('persisted obstacle traversal', () => {
  it('rejects crossing in either direction, contained segments and solid boundary overlap', () => {
    for (const [a, b] of [[{ x: 10, y: 50 }, { x: 90, y: 50 }],
      [{ x: 90, y: 50 }, { x: 10, y: 50 }], [{ x: 45, y: 45 }, { x: 55, y: 55 }],
      [{ x: 40, y: 40 }, { x: 60, y: 40 }]]) expect(crossesObstacle(a, b, barrier.polygon)).toBe(true);
  });

  it('allows routes outside the polygon and wholly inside its hole', () => {
    expect(crossesObstacle({ x: 10, y: 10 }, { x: 90, y: 10 }, barrier.polygon)).toBe(false);
    const polygon = { ...box(20, 80), holes: [box(40, 60).outer] };
    expect(crossesObstacle({ x: 45, y: 45 }, { x: 55, y: 55 }, polygon)).toBe(false);
    expect(crossesObstacle({ x: 10, y: 50 }, { x: 90, y: 50 }, polygon)).toBe(true);
  });

  it('does not compare coordinates of other floors or plan versions', () => {
    const current = graph(), [a, b] = current.nodes;
    expect(obstacleTraversalIssue(current, a, { ...b, floorId: 'other' })).toBeNull();
    expect(obstacleTraversalIssue(current, a, { ...b, planVersionId: 'other' })).toBeNull();
    expect(validateGraph(current, [plan])).toContainEqual(expect.objectContaining({ code: 'CONNECTION_CROSSES_OBSTACLE', elementId: 'ab' }));
  });

  it('keeps obstacles through edit, undo, redo and reload, and detects new crossings', () => {
    const state = new GraphEditorState(); state.load(graph(10, 10), [plan]);
    expect(state.geometryError()).toBeNull();
    state.moveTo('b', 90, 90);
    expect(state.geometryError()).toContain('obstáculo');
    state.undo(); expect(state.graph().obstacles).toEqual([barrier]); expect(state.geometryError()).toBeNull();
    state.redo(); expect(state.graph().obstacles).toEqual([barrier]); expect(state.geometryError()).toContain('obstáculo');
    state.load(state.graph(), [plan]); expect(state.geometryError()).toContain('obstáculo');
  });

  it('adopts recognized non-wall polygons without duplicating existing obstacles or losing other floors', () => {
    const proposal: ModelProposal = { zones: [], nodes: [], connections: [], wallCandidates: [], warnings: [],
      barriers: [{ kind: 'OBSTACLE', polygon: barrier.polygon }, { kind: 'WALL', polygon: box(10, 20) }] };
    const remote = { ...barrier, id: 'remote', floorId: 'remote', planVersionId: 'remote' };
    expect(proposalObstacles(proposal, plan, [barrier, remote], () => 'new')).toEqual([barrier, remote]);
    expect(proposalGraphResult(proposal, plan, { nodes: [], connections: [], destinations: [], obstacles: [remote] })
      .graph.obstacles).toEqual([remote, expect.objectContaining({ polygon: barrier.polygon })]);
  });
});
