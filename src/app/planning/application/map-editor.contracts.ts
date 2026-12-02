import { EditorGraph, PlanBounds } from '../domain/model/map-graph.types';
import { ServerIssue } from '../domain/model/graph-validation';
import { GraphAlert } from '../domain/model/graph-validation';

export interface DraftSnapshot {
  siteId: string;
  mapId: string;
  modelVersionId: string;
  etag: string;
  plans: PlanBounds[];
  graph: EditorGraph;
}

export interface MapPublicationValidation {
  siteId: string; mapId: string; modelVersionId: string;
  editRevision: number; valid: boolean; issues: ServerIssue[];
}

export interface PublishedMapVersion {
  siteId: string;
  mapId: string;
  modelVersionId: string;
  status: 'PUBLISHED';
}

export type SaveFailureKind = 'stale' | 'not-draft' | 'invalid' | 'offline' | 'forbidden' | 'missing' | 'other';

export interface SaveFailure {
  kind: SaveFailureKind;
  message: string;
  issues: GraphAlert[];
}
