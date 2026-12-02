import { HttpErrorResponse } from '@angular/common/http';
import { renderPdfPreview } from '../floor-plan-calibration/plan-preview';
import { Component, DestroyRef, HostListener, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { MapPublicationPanelComponent } from '../../components/map-publication-panel/map-publication-panel.component';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subject, catchError, finalize, of, switchMap } from 'rxjs';
import { Floor, Site } from '../../../domain/model/site-floor.model';
import { SITES_PORT } from '../../../application/planning.ports';
import { AdminShellComponent } from '../../../../shared/presentation/admin-shell/admin-shell.component';
import { PlanVersion } from '../../../application/floor-plan.contracts';
import { FLOOR_PLANS_PORT } from '../../../application/planning.ports';
import { GraphCanvasComponent } from './graph-canvas.component';
import { MapSectionNavigationComponent } from '../../components/map-section-navigation/map-section-navigation.component';
import { destinationReachability, repairOrigin } from '../../../domain/model/graph-reachability';
import { GraphEditorState, Tool } from '../../../application/graph-editor-state';
import { proposalWithGraph, unresolvedProposalConnections,
  unadoptedProposalGeometry } from '../../../application/proposal-graph';
import { GenerateModelUseCase } from '../../../application/generate-model.use-case';
import { PlanReconciliationReview } from '../../../application/reconcile-plan-proposal';
import {
  CONNECTION_TYPES, ConnectionAccessibility, ConnectionType, DESTINATION_TYPES, DestinationType, NODE_TYPES, NodeType, nodeTypeFor,
  ProposalAssignments, reconcileDestinations
} from '../../../domain/model/graph-model';
import { GraphAlert, countErrors, validateFloorProposal, fromServerIssues } from '../../../domain/model/graph-validation';
import { crossingConflictDetails, crossingConflicts, doorSegment, proposalGeometry } from '../../../domain/model/map-geometry';
import { DraftSnapshot, SaveFailure } from '../../../application/map-editor.contracts';
import { classifySaveError } from './save-error';
import { MAP_EDITOR_PORT } from '../../../application/planning.ports';
import { correctZone, isEmptyProposal, isUnlabeled, isolatedZones, summarize, unlabeledZones } from '../../../application/proposal-review';
import {
  ModelProposal, ZONE_CATEGORIES, categoryLabel, describeCreateDraftError, describeDraftLoadError, describeGenerationError,
  nodeLabel, polygonPath, viewBoxFor, zoneFill, zonePath
} from './model-preview';

type PanelTab = 'properties' | 'reconciliation' | 'alerts';
type ReconciliationDecision = { action: 'APPROVED' | 'REASSIGNED' | 'DISCARDED'; targetZoneId?: string };
type AlertTarget = { kind: 'zone' | 'node' | 'connection' | 'wall' | 'door'; id: string; point?: { x: number; y: number } }
  | { kind: 'wallCandidate' | 'doorCandidate'; index: number }
  | { kind: 'point'; x: number; y: number } | { kind: 'plan' };
interface ProposalAlert { message: string; target: AlertTarget }

const EMPTY_PROPOSAL: ModelProposal = { zones: [], nodes: [], connections: [], wallCandidates: [], warnings: [] };

@Component({
  selector: 'app-map-editor',
  imports: [AdminShellComponent, MapSectionNavigationComponent, MapPublicationPanelComponent, ReactiveFormsModule, RouterLink, GraphCanvasComponent],
  templateUrl: './map-editor.component.html',
  styleUrl: './map-editor.component.css',
  host: { class: 'map-editor-page' }
})
export class MapEditorComponent implements OnInit {
  readonly polygonPath = polygonPath;
  readonly zonePath = zonePath;
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly sitesApi = inject(SITES_PORT);
  private readonly plansApi = inject(FLOOR_PLANS_PORT);
  private readonly route = inject(ActivatedRoute);
  private initialFloorId = this.route.snapshot.queryParamMap.get('floorId');
  private readonly generateModel = inject(GenerateModelUseCase);
  private readonly draftApi = inject(MAP_EDITOR_PORT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly floorSelection = new Subject<{ siteId: string; floorId: string } | null>();
  private readonly backdropCache = new Map<string, ModelProposal>();
  private backdropRequest = 0;

  readonly editor = new GraphEditorState();
  readonly previewEditor = new GraphEditorState();
  readonly activeEditor = computed(() => this.proposal() ? this.previewEditor : this.editor);
  private readonly graphCanvas = viewChild(GraphCanvasComponent);
  readonly nodeTypes = NODE_TYPES;
  readonly connectionTypes = CONNECTION_TYPES;
  readonly destinationTypes = DESTINATION_TYPES;
  readonly zoneCategories = ZONE_CATEGORIES;
  readonly tools: { id: Tool; label: string; hint: string; disabled?: boolean }[] = [
    { id: 'select', label: 'Seleccionar', hint: 'Selecciona o arrastra nodos, muros y puertas' },
    { id: 'node', label: 'Nodo', hint: 'Haz clic en el plano para agregar un nodo' },
    { id: 'edge', label: 'Arista', hint: 'Elige dos nodos para conectarlos' },
    { id: 'wall', label: 'Muro', hint: 'Marca dos extremos para crear un muro; selecciona uno para editarlo' },
    { id: 'door', label: 'Puerta', hint: 'Haz clic sobre un muro para abrir una puerta' },
    { id: 'destination', label: 'Destino', hint: 'Elige un nodo para marcarlo como destino' }
  ];

  readonly sites = signal<Site[]>([]);
  readonly floors = signal<Floor[]>([]);
  readonly versions = signal<PlanVersion[]>([]);
  readonly siteId = signal<string | null>(null);
  readonly floorId = signal<string | null>(null);
  readonly versionId = signal<string | null>(null);
  readonly loading = signal(true);
  readonly loadFailed = signal(false);
  readonly generating = signal(false);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly success = signal<string | null>(null);
  readonly proposal = signal<ModelProposal | null>(null);
  readonly reconciliationReview = signal<PlanReconciliationReview[]>([]);
  readonly reconciliationDecisions = signal<Record<number, ReconciliationDecision>>({});
  readonly unadoptedGeometry = signal<Pick<ModelProposal, 'wallCandidates' | 'doors'>>({ wallCandidates: [], doors: [] });
  readonly scaleProvisional = signal(true);
  readonly tab = signal<PanelTab>('properties');
  readonly selectedZoneId = signal<string | null>(null);
  readonly selectedLinkId = signal<string | null>(null);
  readonly highlightedPoint = signal<{ x: number; y: number } | null>(null);
  readonly highlightedPlan = signal(false);
  readonly highlightedWallCandidate = signal<number | null>(null);
  readonly highlightedDoorCandidate = signal<number | null>(null);
  /** The proposal exactly as the API returned it, so manual corrections can be reverted. */
  private readonly generated = signal<ModelProposal | null>(null);

  readonly draft = signal<DraftSnapshot | null>(null);
  readonly draftLoading = signal(false);
  readonly creatingDraft = signal(false);
  readonly saving = signal(false);
  readonly publishing = signal(false);
  readonly validating = signal(false);
  readonly validatedRevision = signal<string | null>(null);
  readonly validationNotice = signal<string | null>(null);
  readonly publicationReview = signal(false);
  readonly publicationFailure = signal<string | null>(null);
  readonly publishedVersion = signal<string | null>(null);
  readonly publicationNeedsReload = signal(false);
  readonly saveFailure = signal<SaveFailure | null>(null);
  readonly serverAlerts = signal<GraphAlert[]>([]);
  /** Rooms and walls of the last model applied to the draft, kept as read-only context. */
  readonly backdrop = signal<ModelProposal | null>(null);
  /** Uploaded plan shown under the graph, so it can be traced by hand even when no model could be generated. */
  readonly planImage = signal<string | null>(null);
  private planImageKey: string | null = null;
  readonly backdropLoading = signal(false);
  readonly backdropUnavailable = signal(false);

  readonly zoneForm = this.fb.group({
    name: ['', [Validators.maxLength(150), (control: AbstractControl) => String(control.value).trim() ? null : { required: true }]],
    category: ['ROOM']
  });
  readonly nodeForm = this.fb.group({
    type: this.fb.control<NodeType>('INTERSECTION'),
    x: this.fb.control<number | null>(0, [Validators.required, Validators.min(0)]),
    y: this.fb.control<number | null>(0, [Validators.required, Validators.min(0)])
  });
  readonly destinationForm = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(150), (control: AbstractControl) => String(control.value).trim() ? null : { required: true }]],
    type: this.fb.control<DestinationType>('SERVICE'),
    specialty: ['', Validators.maxLength(150)]
  });
  readonly connectionForm = this.fb.group({
    type: this.fb.control<ConnectionType>('CORRIDOR'),
    distanceMeters: this.fb.control<number | null>(1, [Validators.required, Validators.min(0.01)]),
    weight: this.fb.control<number | null>(1, [Validators.required, Validators.min(0.01)]),
    accessibility: this.fb.control<ConnectionAccessibility>('UNKNOWN'),
    bidirectional: [true]
  });
  readonly wallForm = this.fb.group({
    x1: this.fb.control<number | null>(0, Validators.required), y1: this.fb.control<number | null>(0, Validators.required),
    x2: this.fb.control<number | null>(0, Validators.required), y2: this.fb.control<number | null>(0, Validators.required)
  });
  readonly doorForm = this.fb.group({
    from: this.fb.control<number | null>(0, [Validators.required, Validators.min(0), Validators.max(1)]),
    to: this.fb.control<number | null>(0, [Validators.required, Validators.min(0), Validators.max(1)])
  });

  readonly site = computed(() => this.sites().find(item => item.id === this.siteId()) ?? null);
  readonly version = computed(() => this.versions().find(item => item.id === this.versionId()) ?? null);
  readonly canGenerate = computed(() => this.version() !== null && !this.generating());
  readonly blockedReason = computed(() => {
    if (!this.floorId()) return 'Selecciona un piso.';
    if (this.versions().length === 0) return 'Este piso aún no tiene un plano. Cárgalo en Mapas.';
    return null;
  });
  readonly summary = computed(() => (this.proposal() ? summarize(this.proposal() as ModelProposal) : null));
  readonly pendingReconciliation = computed(() => this.reconciliationReview()
    .map((item, index) => ({ item, index })).filter(({ index }) => !this.reconciliationDecisions()[index]));
  readonly mandatoryPendingReconciliation = computed(() => this.pendingReconciliation()
    .filter(({ item }) => item.destinationIds.length > 0 || item.verticalConnectionIds.length > 0));
  readonly invalidReassignments = computed(() => {
    const current = this.proposal();
    const decisions = this.reconciliationDecisions();
    const reassignments = this.reconciliationReview().map((item, index) => ({ item, index, decision: decisions[index] }))
      .filter(({ decision }) => decision?.action === 'REASSIGNED')
      .map(review => ({ ...review, target: review.decision?.targetZoneId, sources: this.affectedSourceNodeIds(review.item) }));
    return reassignments.filter(({ item, target, sources }) => {
      if (!target || !current?.zones.some(zone => zone.id === target)
          || reassignments.filter(review => review.target === target).length > 1) return true;
      if (!item.destinationIds.length && !item.verticalConnectionIds.length) return false;
      return sources.length !== 1 || !current.nodes.some(node => node.id === target)
        || reassignments.filter(review => review.sources.includes(sources[0])).length > 1
        || this.editor.floorNodes().some(node => node.id === target && node.id !== sources[0]);
    });
  });
  readonly automaticReconciliation = computed(() => {
    const pendingIds = new Set(this.reconciliationReview().flatMap(item => item.proposedZoneIds));
    return (this.proposal()?.zones ?? []).filter(zone => !pendingIds.has(zone.id));
  });
  readonly unresolvedConnections = computed(() => this.proposal() ? unresolvedProposalConnections(this.proposal() as ModelProposal) : []);
  readonly isolated = computed(() => (this.proposal() ? isolatedZones(this.proposal() as ModelProposal) : []));
  readonly unlabeled = computed(() => (this.proposal() ? unlabeledZones(this.proposal() as ModelProposal) : []));
  private readonly box = computed(() => viewBoxFor(this.proposal() ?? EMPTY_PROPOSAL));
  readonly viewBox = computed(() => `${this.box().x} ${this.box().y} ${this.box().width} ${this.box().height}`);
  readonly strokeUnit = computed(() => Math.max(this.box().width, this.box().height) / 400);
  readonly proposalAlerts = computed<ProposalAlert[]>(() => {
    const current = this.proposal();
    if (!current) return [];
    const list: ProposalAlert[] = current.warnings.map(message => ({
      message: this.readableWarning(current, message), target: this.warningTarget(current, message)
    }));
    const disconnected = this.previewValidationErrors().filter(issue => issue.code === 'DISCONNECTED_NODE');
    if (disconnected.length) {
      const local = new Set(this.previewEditor.floorNodes().map(node => node.id));
      const firstLocal = disconnected.find(issue => issue.elementId && local.has(issue.elementId));
      list.push({
        message: disconnected.length === 1
          ? 'Hay un nodo sin ruta a un acceso. Revisa el enlace con la red principal.'
          : `Hay ${disconnected.length} nodos sin ruta a un acceso. Revisa dónde se interrumpe la red principal.`,
        target: firstLocal?.elementId ? { kind: 'node', id: firstLocal.elementId } : { kind: 'plan' }
      });
    }
    for (const issue of this.previewValidationErrors().filter(item => item.code !== 'DISCONNECTED_NODE')) {
      list.push({ message: issue.message,
        target: issue.elementType === 'NODE' && issue.elementId ? { kind: 'node', id: issue.elementId } : { kind: 'plan' } });
    }
    if ((current.doors?.length ?? 0) === 0 && current.wallCandidates.length > 0
        && !current.warnings.some(message => /No se detectaron puertas|No hay puertas anotadas/.test(message))) {
      list.push({ message: 'No se reconocieron puertas en este plano. Revisa los muros y agrega las aberturas manualmente antes de crear rutas por ellas.',
        target: { kind: 'plan' } });
    }
    for (const id of this.unresolvedConnections()) {
      const number = current.connections.findIndex(connection => connection.id === id) + 1;
      const connection = current.connections.find(item => item.id === id);
      const endpoint = connection && current.nodes.find(node => node.id === connection.fromNodeId || node.id === connection.toNodeId);
      list.push({ message: `Conexión candidata ${number}: falta un nodo de origen o destino. Corrige el plano y vuelve a generar el modelo antes de aplicar.`,
        target: endpoint ? { kind: 'node', id: endpoint.id } : { kind: 'plan' } });
    }
    const expected = Math.max(current.zones.length - 1, 0);
    if (current.connections.length < expected) {
      list.push({ message: `Se detectaron pocas conexiones (${current.connections.length}) para ${current.zones.length} ambientes. Revisa los recorridos antes de guardar el borrador.`,
        target: { kind: 'plan' } });
    }
    for (const zone of this.isolated()) {
      list.push({ message: `El ambiente «${zone.name}» queda fuera de la red de recorridos. Ningún paciente podría llegar a él.`,
        target: { kind: 'zone', id: zone.id } });
    }
    for (const issue of this.previewGeometry()?.issues ?? []) list.push({ message: issue.message,
      target: issue.candidateKind === 'wall' ? { kind: 'wallCandidate', index: issue.candidateIndex }
        : { kind: 'doorCandidate', index: issue.candidateIndex } });
    for (const conflict of this.previewGeometry()?.conflicts ?? []) list.push({ message: conflict.message,
      target: { kind: 'connection', id: conflict.connectionId, point: conflict.point } });
    return list;
  });
  readonly alerts = computed(() => this.proposalAlerts().map(alert => alert.message));
  private readableWarning(proposal: ModelProposal, warning: string): string {
    const edge = /^Conexión candidata ([^\s–]+)–([^\s:]+):/.exec(warning);
    if (edge) {
      const source = proposal.nodes.findIndex(node => node.id === edge[1]);
      const target = proposal.nodes.findIndex(node => node.id === edge[2]);
      if (source >= 0 && target >= 0) warning = warning.replace(edge[0],
        `Conexión candidata entre nodo ${source + 1} y nodo ${target + 1}:`);
    }
    for (const [index, door] of (proposal.doors ?? []).entries())
      warning = warning.replaceAll(`Puerta ${door.id}`, `Puerta ${index + 1}`);
    for (const zone of proposal.zones)
      warning = warning.replaceAll(`Zona ${zone.id}`, `Ambiente «${zone.name}»`);
    return warning;
  }
  private warningTarget(proposal: ModelProposal, warning: string): AlertTarget {
    const edge = /^Conexión candidata ([^\s–]+)–([^\s:]+):/.exec(warning);
    if (edge) {
      const from = proposal.nodes.find(node => node.id === edge[1]);
      const to = proposal.nodes.find(node => node.id === edge[2]);
      if (from && to) return { kind: 'point', x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    }
    const zone = proposal.zones.find(item => warning.includes(item.id) || warning.includes(item.name));
    if (zone) return { kind: 'zone', id: zone.id };
    const doorIndex = proposal.doors?.findIndex(item => warning.includes(item.id)) ?? -1;
    if (doorIndex >= 0) return { kind: 'doorCandidate', index: doorIndex };
    return { kind: 'plan' };
  }
  readonly selectedZone = computed(() => this.proposal()?.zones.find(zone => zone.id === this.selectedZoneId()) ?? null);
  readonly selectedDoorCandidate = computed(() => {
    const index = this.highlightedDoorCandidate();
    return index === null ? null : this.previewBackdrop()?.doors?.[index] ?? null;
  });
  readonly previewBackdrop = computed(() => {
    const current = this.proposal();
    return current ? { ...current, ...this.unadoptedGeometry() } : null;
  });
  private readonly previewGeometry = computed(() => {
    const proposal = this.previewBackdrop(), plan = this.previewEditor.plan();
    if (!proposal || !plan) return null;
    let sequence = 0;
    const geometry = proposalGeometry(proposal, plan, this.previewEditor.graph(), () => `preview-geometry-${++sequence}`);
    const unresolved = unadoptedProposalGeometry(proposal, this.previewEditor.graph());
    const unresolvedDoorIds = new Set(unresolved.doors.map(door => door.id));
    const issues = geometry.issues.filter(issue => issue.candidateKind === 'wall'
      || unresolvedDoorIds.has(proposal.doors?.[issue.candidateIndex]?.id ?? ''));
    for (const [index, door] of (proposal.doors ?? []).entries()) {
      if (unresolvedDoorIds.has(door.id) && !issues.some(issue => issue.candidateKind === 'door' && issue.candidateIndex === index)) {
        issues.push({ code: 'UNMATCHED_DOOR', candidateKind: 'door', candidateIndex: index,
          message: `Puerta candidata ${index + 1}: todavía no forma parte del modelo editable. Coloca una abertura sobre el muro para incorporarla.` });
      }
    }
    return { issues, conflicts: crossingConflictDetails(this.previewEditor.graph()) };
  });
  readonly draftGeometryIssues = computed(() => {
    const proposal = this.backdrop(), plan = this.editor.plan();
    if (!proposal || !plan) return [];
    let sequence = 0;
    return proposalGeometry(proposal, plan, this.editor.graph(), () => `review-geometry-${++sequence}`).issues;
  });

  readonly graphAlerts = computed<GraphAlert[]>(() => {
    const local = this.editor.alerts();
    const seen = new Set(local.map(alert => `${alert.code}|${alert.elementId}`));
    const geometry: GraphAlert[] = crossingConflictDetails(this.editor.graph()).map(conflict => ({
      code: 'CONNECTION_CROSSES_WALL', severity: 'error', elementType: 'CONNECTION',
      elementId: conflict.connectionId, message: conflict.message, point: conflict.point
    }));
    const review: GraphAlert[] = this.draftGeometryIssues().map(issue => ({
      code: issue.code, severity: 'warning', elementType: issue.candidateKind === 'wall' ? 'WALL' : 'DOOR',
      elementId: null, candidateIndex: issue.candidateIndex, message: issue.message
    }));
    return [...local, ...geometry, ...review,
      ...this.serverAlerts().filter(alert => !seen.has(`${alert.code}|${alert.elementId}`))];
  });
  readonly graphErrorCount = computed(() => countErrors(this.graphAlerts()));
  readonly unconfirmedScale = computed(() => this.editor.plans().some(plan => plan.metersPerUnit === null || plan.metersPerUnit <= 0));
  readonly reachability = computed(() => destinationReachability(this.editor.graph()));
  readonly canSave = computed(() => !!this.draft() && !this.proposal() && this.editor.dirty()
    && !this.editor.geometryError() && !this.saving() && !this.validating() && !this.publishing() && !this.publishedVersion());
  readonly canValidate = computed(() => !!this.draft() && !this.proposal() && !this.editor.dirty()
    && !this.saving() && !this.publishing() && !this.validating() && !this.draftLoading()
    && !this.publishedVersion() && !this.publicationNeedsReload());
  readonly canPublish = computed(() => !!this.draft() && !this.proposal() && !this.editor.dirty()
    && !this.saving() && !this.publishing() && !this.draftLoading() && !this.publishedVersion()
    && !this.publicationNeedsReload() && !this.validating() && this.validatedRevision() === this.draft()?.etag
    && this.graphErrorCount() === 0 && this.editor.plans().length > 0
    && this.editor.plans().every(plan => plan.metersPerUnit !== null && plan.metersPerUnit > 0));
  /** A site without any map can start its first draft from the plan selected for the current floor. */
  readonly canCreateDraft = computed(() => !this.draft() && !this.draftLoading() && !this.creatingDraft()
    && !!this.siteId() && !!this.floorId() && !!this.versionId());
  readonly previewValidationErrors = computed(() => {
    const plan = this.previewEditor.plan();
    return plan ? validateFloorProposal(this.previewEditor.graph(), plan).filter(issue => issue.severity === 'error') : [];
  });
  readonly proposalDraftPlanMissing = computed(() => !!this.proposal() && !!this.draft() && !this.editor.plan());
  readonly canApply = computed(() => !!this.proposal() && this.unresolvedConnections().length === 0
    && this.mandatoryPendingReconciliation().length === 0 && this.invalidReassignments().length === 0
    && this.previewValidationErrors().length === 0 && !this.previewEditor.geometryError()
    && (this.draft() ? !!this.editor.plan() : this.canCreateDraft()));
  readonly proposalScaleBlocks = computed(() => this.editor.plan() !== null && this.editor.plan()?.metersPerUnit === null);
  readonly toolHint = computed(() => this.tools.find(item => item.id === this.activeEditor().tool())?.hint ?? '');
  readonly selectedKindLabel = computed(() => this.editor.selectedNode() ? 'nodo' : this.editor.selectedConnection() ? 'arista' : null);
  readonly selectedVerticalConnections = computed(() => {
    const node = this.activeEditor().selectedNode();
    return node ? this.activeEditor().floorVerticalConnections().filter(item => item.local.id === node.id) : [];
  });

  floorName(id: string): string {
    return this.floors().find(floor => floor.id === id)?.name ?? 'Otro piso';
  }

  constructor() {
    effect(() => this.loadPlanImage(this.siteId(), this.floorId(), this.versionId()));
    this.destroyRef.onDestroy(() => this.replacePlanImage(null, null));
    effect(() => {
      const editing = this.activeEditor();
      const node = editing.selectedNode();
      const entry = editing.selectedDestination();
      const link = editing.selectedConnection();
      const wall = editing.selectedWall();
      const door = editing.selectedDoor();
      const zone = this.selectedZone();
      if (zone) this.zoneForm.reset({ name: zone.name, category: zone.category.toUpperCase() });
      if (node) {
        this.nodeForm.reset({ type: node.type as NodeType, x: node.x, y: node.y });
        this.destinationForm.reset({
          name: entry?.name ?? '', type: (entry?.type as DestinationType) ?? 'SERVICE', specialty: entry?.specialty ?? ''
        });
      }
      if (link) {
        this.connectionForm.reset({
          type: link.type as ConnectionType, distanceMeters: link.distanceMeters, weight: link.weight,
          accessibility: link.accessibility as ConnectionAccessibility, bidirectional: link.bidirectional
        });
      }
      if (wall) this.wallForm.reset({ x1: wall.x1, y1: wall.y1, x2: wall.x2, y2: wall.y2 });
      if (door) this.doorForm.reset({ from: door.from, to: door.to });
    });
  }

  @HostListener('window:beforeunload', ['$event'])
  protected warnBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.editor.dirty() || (this.proposal() && this.previewEditor.dirty())) event.preventDefault();
  }

  private loadPlanImage(siteId: string | null, floorId: string | null, versionId: string | null): void {
    const key = siteId && floorId && versionId ? `${siteId}|${floorId}|${versionId}` : null;
    if (key === this.planImageKey) return;
    this.replacePlanImage(key, null);
    if (!key) return;
    this.plansApi.original(siteId!, floorId!, versionId!).subscribe({
      next: async response => {
        const body = response.body;
        if (!body || this.planImageKey !== key) return;
        try {
          const image = body.type === 'application/pdf' || response.headers.get('Content-Type')?.startsWith('application/pdf')
            ? await renderPdfPreview(body) : body;
          if (this.planImageKey === key) this.replacePlanImage(key, URL.createObjectURL(image));
        } catch {
          // The editor still works without the picture of the plan.
        }
      },
      error: () => undefined
    });
  }

  private replacePlanImage(key: string | null, url: string | null): void {
    const previous = this.planImage();
    if (previous) URL.revokeObjectURL(previous);
    this.planImageKey = key;
    this.planImage.set(url);
  }

  ngOnInit(): void {
    this.floorSelection.pipe(
      switchMap(selection => {
        this.versions.set([]);
        this.versionId.set(null);
        this.resetPreview();
        if (!selection) return of([] as PlanVersion[]);
        this.loading.set(true);
        return this.plansApi.list(selection.siteId, selection.floorId).pipe(
          catchError((error: HttpErrorResponse) => {
            this.error.set(describeGenerationError(error));
            return of([] as PlanVersion[]);
          }),
          finalize(() => this.loading.set(false))
        );
      }),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(versions => {
      this.versions.set(versions);
      // The API lists the current original first.
      this.versionId.set(versions[0]?.id ?? null);
    });
    this.reload();
  }

  reload(): void {
    this.loading.set(true);
    this.loadFailed.set(false);
    this.error.set(null);
    this.sitesApi.loadSites().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: sites => {
        this.sites.set(sites);
        const requestedSite = this.route.snapshot.queryParamMap.get('siteId');
        this.selectSite(sites.find(item => item.id === this.siteId())?.id
          ?? sites.find(item => item.id === requestedSite)?.id ?? sites[0]?.id ?? null, true);
      },
      error: (error: HttpErrorResponse) => {
        this.loading.set(false);
        this.loadFailed.set(true);
        this.error.set(describeGenerationError(error));
      }
    });
  }

  selectSite(id: string | null, force = false): void {
    if (this.publishing() || this.validating()) return;
    if (!force && id !== this.siteId() && !this.confirmDiscard()) return;
    const preferredFloorId = this.floorId() ?? this.initialFloorId;
    this.initialFloorId = null;
    this.clearAlertHighlight();
    this.siteId.set(id);
    this.publicationReview.set(false);
    this.validatedRevision.set(null);
    this.validationNotice.set(null);
    this.publicationFailure.set(null);
    this.publishedVersion.set(null);
    this.publicationNeedsReload.set(false);
    this.floors.set([]);
    this.floorId.set(null);
    this.floorSelection.next(null);
    this.error.set(null);
    this.draft.set(null);
    this.backdropRequest++;
    this.backdrop.set(null);
    this.backdropLoading.set(false);
    this.backdropUnavailable.set(false);
    this.editor.load({ nodes: [], connections: [], destinations: [] }, []);
    if (!id) { this.loading.set(false); return; }
    this.loading.set(true);
    this.loadDraft(id);
    this.sitesApi.loadFloors(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: floors => {
        const sorted = [...floors].sort((a, b) => a.number - b.number);
        this.floors.set(sorted);
        this.selectFloor(sorted.find(floor => floor.id === preferredFloorId)?.id ?? sorted[0]?.id ?? null);
      },
      error: (error: HttpErrorResponse) => {
        this.loading.set(false);
        this.error.set(describeGenerationError(error));
      }
    });
  }

  selectFloor(id: string | null): void {
    if (this.publishing() || this.validating()) return;
    this.clearAlertHighlight();
    this.floorId.set(id);
    this.editor.floorId.set(id);
    this.editor.select(null);
    const siteId = this.siteId();
    if (!id || !siteId) { this.loading.set(false); this.floorSelection.next(null); this.restoreBackdrop(); return; }
    this.floorSelection.next({ siteId, floorId: id });
    this.restoreBackdrop();
  }

  selectVersion(id: string): void {
    if (this.publishing() || this.validating()) return;
    this.versionId.set(id);
    this.resetPreview();
  }

  loadDraft(siteId: string): void {
    this.draftLoading.set(true);
    this.saveFailure.set(null);
    this.serverAlerts.set([]);
    this.draftApi.load(siteId).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.draftLoading.set(false))).subscribe({
      next: snapshot => {
        this.draft.set(snapshot);
        this.publicationNeedsReload.set(false);
        this.publicationReview.set(false);
        this.validatedRevision.set(null);
        this.validationNotice.set(null);
        this.publicationFailure.set(null);
        this.editor.load(snapshot?.graph ?? { nodes: [], connections: [], destinations: [] }, snapshot?.plans ?? []);
        if (this.floorId()) this.editor.floorId.set(this.floorId());
        this.restoreBackdrop();
      },
      error: (error: HttpErrorResponse) => this.error.set(describeDraftLoadError(error))
    });
  }

  createDraft(afterCreated?: () => void): void {
    const siteId = this.siteId(), floorId = this.floorId(), versionId = this.versionId();
    if (!siteId || !floorId || !versionId || !this.canCreateDraft()) return;
    this.creatingDraft.set(true);
    this.error.set(null);
    this.notice.set(null);
    this.success.set(null);
    this.draftApi.createFirstDraft(siteId, [{ floorId, planVersionId: versionId }]).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.creatingDraft.set(false))
    ).subscribe({
      next: snapshot => {
        this.draft.set(snapshot);
        this.editor.load(snapshot.graph, snapshot.plans);
        this.editor.floorId.set(floorId);
        this.success.set('Borrador creado a partir del plano seleccionado. Ya puedes editar el mapa y guardarlo.');
        afterCreated?.();
        if (!afterCreated) this.restoreBackdrop();
      },
      error: (error: HttpErrorResponse) => {
        if (error.error?.code === 'DRAFT_ALREADY_EXISTS') {
          this.notice.set('La sede ya tenía un borrador: se cargó el existente.');
          this.loadDraft(siteId);
          return;
        }
        if (error.error?.code === 'SITE_MAP_ALREADY_EXISTS') {
          this.createFromPublished(siteId, floorId, afterCreated);
          return;
        }
        this.error.set(describeCreateDraftError(error));
      }
    });
  }

  /** The site already has a published map: edit a new version that starts as a copy of it. */
  private createFromPublished(siteId: string, floorId: string, afterCreated?: () => void): void {
    this.creatingDraft.set(true);
    this.draftApi.createFromPublished(siteId).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.creatingDraft.set(false))
    ).subscribe({
      next: snapshot => {
        this.draft.set(snapshot);
        this.editor.load(snapshot.graph, snapshot.plans);
        this.editor.floorId.set(floorId);
        this.success.set('Nueva versión creada a partir del mapa publicado. Los visitantes siguen viendo la versión publicada hasta que publiques esta.');
        afterCreated?.();
        if (!afterCreated) this.restoreBackdrop();
      },
      error: (error: HttpErrorResponse) => {
        if (error.error?.code === 'DRAFT_ALREADY_EXISTS') {
          this.notice.set('La sede ya tenía un borrador: se cargó el existente.');
          this.loadDraft(siteId);
          return;
        }
        this.error.set(describeCreateDraftError(error));
      }
    });
  }

  reloadDraft(): void {
    const siteId = this.siteId();
    if (!siteId) return;
    if (this.editor.dirty() && !window.confirm('Se descartarán los cambios sin guardar. ¿Recargar el borrador?')) return;
    this.success.set(null);
    this.loadDraft(siteId);
  }

  generate(): void {
    const siteId = this.siteId(), floorId = this.floorId(), versionId = this.versionId();
    if (!siteId || !floorId || !versionId || !this.canGenerate()) return;
    this.generating.set(true);
    this.error.set(null);
    this.notice.set(null);
    this.success.set(null);
    this.generateModel.execute(siteId, floorId, versionId, this.editor.plan(), this.editor.graph(), this.backdrop()).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.generating.set(false))
    ).subscribe({
      next: generated => {
        if (generated.kind === 'preview-only') {
          this.resetPreview();
          this.notice.set('Este plano solo permite vista previa: no se pudo reconocer su geometría. Usa un SVG anotado o un PDF o imagen nítidos, y comprueba que el servicio de reconocimiento esté activo.');
          return;
        }
        if (generated.kind === 'empty') {
          this.resetPreview();
          this.notice.set('No se reconoció ningún ambiente ni muro. Revisa que el SVG tenga las anotaciones de ambientes y puertas.');
          return;
        }
        this.clearAlertHighlight();
        this.unadoptedGeometry.set(generated.unresolvedGeometry);
        this.previewEditor.load(generated.graph, [generated.plan]);
        this.previewEditor.floorId.set(floorId);
        this.proposal.set(generated.proposal);
        this.reconciliationReview.set(generated.reconciliationReview);
        this.reconciliationDecisions.set({});
        this.generated.set(generated.proposal);
        this.selectedLinkId.set(null);
        this.scaleProvisional.set(generated.interpretation.scaleStatus !== 'CONFIRMED');
        this.selectedZoneId.set(null);
        this.tab.set(generated.reconciliationReview.some(item => item.destinationIds.length > 0 || item.verticalConnectionIds.length > 0)
          ? 'reconciliation'
          : this.proposalAlerts().length > 0 ? 'alerts' : 'properties');
      },
      error: (error: HttpErrorResponse) => {
        this.resetPreview();
        this.error.set(describeGenerationError(error));
      }
    });
  }

  applyProposal(): void {
    const current = this.proposal();
    if (!current) return;
    if (this.proposalDraftPlanMissing()) {
      this.notice.set('Este piso todavía no está registrado en el borrador de la sede.');
      return;
    }
    if (this.mandatoryPendingReconciliation().length || this.invalidReassignments().length) {
      this.notice.set('Resuelve todos los cambios obligatorios del plano antes de aplicar la propuesta al borrador.');
      this.tab.set('reconciliation');
      return;
    }
    const currentPlan = this.editor.plan(), proposedPlan = this.previewEditor.plan();
    const graph = this.editor.graph();
    const localIds = new Set(graph.nodes.filter(node => node.floorId === currentPlan?.floorId).map(node => node.id));
    const hasSavedDestinations = graph.destinations.some(entry => localIds.has(entry.nodeId));
    if (hasSavedDestinations && currentPlan && proposedPlan && currentPlan.planVersionId !== proposedPlan.planVersionId) {
      this.notice.set('El borrador corresponde a otra versión del plano. Revisa la versión asociada antes de regenerar para conservar los destinos.');
      return;
    }
    const resolved = this.proposalWithReconciliationDecisions(current);
    const reconciliation = currentPlan
      ? reconcileDestinations(graph, resolved.proposal, currentPlan, resolved.assignments)
      : null;
    if (reconciliation?.ambiguous.length) {
      this.notice.set('Hay ambientes o destinos con nombres repetidos. Corrige sus nombres en la propuesta antes de aplicarla para evitar asignaciones ambiguas.');
      this.tab.set('alerts');
      return;
    }
    if (this.previewValidationErrors().length || this.previewEditor.geometryError()) {
      this.notice.set('La propuesta aún tiene errores de integridad. Revisa las alertas antes de aplicarla al borrador.');
      this.tab.set('alerts');
      return;
    }
    if (this.unresolvedConnections().length) {
      this.notice.set('La propuesta contiene conexiones sin nodos. Corrige el plano y vuelve a generar el modelo.');
      this.tab.set('alerts');
      return;
    }
    if (!this.draft()) { this.createDraft(() => this.applyProposal()); return; }
    const unresolved = reconciliation?.unresolved ?? [];
    if (!this.editor.applyGenerated(resolved.proposal, this.previewEditor.graph(), resolved.assignments)) {
      this.notice.set('Calibra la escala del plano en Mapas antes de aplicar la propuesta al borrador: las distancias se miden en metros.');
      return;
    }
    this.backdrop.set(resolved.proposal);
    const siteId = this.siteId(), floorId = this.floorId(), planVersionId = this.editor.plan()?.planVersionId;
    if (siteId && floorId && planVersionId) this.backdropCache.set(`${siteId}|${floorId}|${planVersionId}`, resolved.proposal);
    this.backdropRequest++;
    this.backdropLoading.set(false);
    this.backdropUnavailable.set(false);
    this.resetPreview();
    this.tab.set('properties');
    this.success.set('Propuesta aplicada al borrador. Revísala y guarda los cambios.');
    if (unresolved.length) this.notice.set(`${unresolved.length} destino(s) existente(s) no coincidieron de forma única con los ambientes nuevos. Conservan su nombre y referencia; revisa sus conexiones antes de guardar.`);
  }

  discardProposal(): void { this.resetPreview(); this.tab.set('properties'); }

  approveReconciliation(index: number): void {
    this.setReconciliationDecision(index, { action: 'APPROVED' });
  }

  reassignReconciliation(index: number, targetZoneId: string): void {
    if (!targetZoneId || !this.proposal()?.zones.some(zone => zone.id === targetZoneId)) return;
    this.setReconciliationDecision(index, { action: 'REASSIGNED', targetZoneId });
  }

  discardReconciliation(index: number): void {
    const item = this.reconciliationReview()[index], current = this.proposal();
    if (!item || !current) return;
    const removed = new Set(item.proposedZoneIds);
    for (const nodeId of removed) {
      if (!this.previewEditor.graph().nodes.some(node => node.id === nodeId)) continue;
      this.previewEditor.select({ kind: 'node', id: nodeId });
      this.previewEditor.deleteSelection();
    }
    this.proposal.set({ ...current,
      zones: current.zones.filter(zone => !removed.has(zone.id)),
      nodes: current.nodes.filter(node => !removed.has(node.id)),
      connections: current.connections.filter(connection => !removed.has(connection.fromNodeId)
        && !removed.has(connection.toNodeId)) });
    this.setReconciliationDecision(index, { action: 'DISCARDED' });
  }

  undoReconciliation(index: number): void {
    this.reconciliationDecisions.update(current => {
      const next = { ...current };
      delete next[index];
      return next;
    });
  }

  focusReconciliation(item: PlanReconciliationReview): void {
    const proposedId = item.proposedZoneIds.find(id => this.proposal()?.zones.some(zone => zone.id === id));
    if (proposedId) { this.selectZone(proposedId); this.tab.set('reconciliation'); return; }
    const destination = item.destinationIds.map(id => this.previewEditor.graph().destinations.find(entry => entry.id === id))
      .find(Boolean);
    const node = destination && this.previewEditor.graph().nodes.find(candidate => candidate.id === destination.nodeId);
    if (node) {
      this.previewEditor.select({ kind: 'node', id: node.id });
      this.highlightPoint(node.x, node.y);
    }
    this.tab.set('reconciliation');
  }

  reconciliationChangeLabel(item: PlanReconciliationReview): string {
    return ({ MOVED: 'Ambiente movido', SPLIT: 'Ambiente dividido', MERGED: 'Ambientes fusionados',
      AMBIGUOUS: 'Correspondencia ambigua', UNMATCHED: 'Sin correspondencia', MATCHED: 'Correspondencia automática' })[item.change];
  }

  reconciliationDecisionLabel(decision: ReconciliationDecision): string {
    return decision.action === 'APPROVED' ? 'Aprobado' : decision.action === 'DISCARDED' ? 'Descartado' : 'Reasignado';
  }

  affectedDestinationNames(item: PlanReconciliationReview): string[] {
    return item.destinationIds.map(id => this.editor.graph().destinations.find(destination => destination.id === id)?.name)
      .filter((name): name is string => !!name);
  }

  affectedVerticalConnections(item: PlanReconciliationReview): string[] {
    return item.verticalConnectionIds.flatMap(id => {
      const connection = this.editor.graph().connections.find(candidate => candidate.id === id);
      if (!connection) return [];
      const source = this.editor.graph().nodes.find(node => node.id === connection.sourceNodeId);
      const target = this.editor.graph().nodes.find(node => node.id === connection.targetNodeId);
      const remote = source?.floorId === this.floorId() ? target : source;
      return [`${this.verticalTypeLabel(connection.type)} · ${remote ? this.floorName(remote.floorId) : 'otro piso'}`];
    });
  }

  private setReconciliationDecision(index: number, decision: ReconciliationDecision): void {
    if (!this.reconciliationReview()[index]) return;
    this.reconciliationDecisions.update(current => ({ ...current, [index]: decision }));
  }

  private verticalTypeLabel(type: string): string {
    return type === 'ELEVATOR' ? 'Ascensor' : type === 'STAIRS' ? 'Escalera' : type === 'RAMP' ? 'Rampa' : 'Conexión vertical';
  }

  private affectedSourceNodeIds(item: PlanReconciliationReview): string[] {
    const graph = this.editor.graph(), ids = new Set<string>();
    for (const destinationId of item.destinationIds) {
      const destination = graph.destinations.find(candidate => candidate.id === destinationId);
      if (destination) ids.add(destination.nodeId);
    }
    for (const connectionId of item.verticalConnectionIds) {
      const connection = graph.connections.find(candidate => candidate.id === connectionId);
      if (!connection) continue;
      const source = graph.nodes.find(node => node.id === connection.sourceNodeId);
      const target = graph.nodes.find(node => node.id === connection.targetNodeId);
      if (source?.floorId === this.floorId()) ids.add(source.id);
      if (target?.floorId === this.floorId()) ids.add(target.id);
    }
    return [...ids];
  }

  private proposalWithReconciliationDecisions(current: ModelProposal): {
    proposal: ModelProposal; assignments: ProposalAssignments
  } {
    let proposal = current;
    const reviewedNodes = new Set(this.reconciliationReview().flatMap(item => this.affectedSourceNodeIds(item)));
    const saved = this.editor.floorNodes();
    const matches = new Map<string, string>();
    for (const zone of current.zones) {
      if (current.nodes.some(node => node.id === zone.id)
          && saved.some(node => node.id === zone.id && !reviewedNodes.has(node.id))) matches.set(zone.id, zone.id);
    }
    for (const [rawIndex, decision] of Object.entries(this.reconciliationDecisions())) {
      if (decision.action !== 'REASSIGNED' || !decision.targetZoneId) continue;
      const item = this.reconciliationReview()[Number(rawIndex)];
      const sourceId = item && this.affectedSourceNodeIds(item)[0];
      if (sourceId && current.nodes.some(node => node.id === decision.targetZoneId)) {
        matches.set(decision.targetZoneId, sourceId);
      }
      const previous = item?.previousZoneIds.map(id => this.backdrop()?.zones.find(zone => zone.id === id)).find(Boolean);
      if (!previous) continue;
      proposal = { ...proposal,
        zones: proposal.zones.map(zone => zone.id === decision.targetZoneId
          ? { ...zone, name: previous.name, category: previous.category } : zone),
        nodes: proposal.nodes.map(node => node.id === decision.targetZoneId ? { ...node, label: previous.name } : node) };
    }
    return { proposal, assignments: { matches, reviewedNodes } };
  }

  reloadBackdrop(): void { this.restoreBackdrop(true); }

  private restoreBackdrop(force = false): void {
    const request = ++this.backdropRequest;
    const siteId = this.siteId(), floorId = this.floorId();
    const planVersionId = this.draft()?.plans.find(plan => plan.floorId === floorId)?.planVersionId;
    this.backdrop.set(null);
    this.backdropLoading.set(false);
    this.backdropUnavailable.set(false);
    if (!siteId || !floorId || !planVersionId) return;

    const key = `${siteId}|${floorId}|${planVersionId}`;
    const cached = !force && this.backdropCache.get(key);
    if (cached) { this.backdrop.set(cached); return; }

    this.backdropLoading.set(true);
    this.plansApi.interpret(siteId, floorId, planVersionId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: result => {
        if (request !== this.backdropRequest) return;
        this.backdropLoading.set(false);
        if (result.processing === 'SVG_CANDIDATES' && result.proposal && !isEmptyProposal(result.proposal)) {
          this.backdropCache.set(key, result.proposal);
          this.backdrop.set(result.proposal);
        } else {
          this.backdropUnavailable.set(true);
        }
      },
      error: () => {
        if (request !== this.backdropRequest) return;
        this.backdropLoading.set(false);
        this.backdropUnavailable.set(true);
      }
    });
  }

  applyZoneCorrection(): void {
    const id = this.selectedZoneId(), current = this.proposal();
    if (!id || !current || this.zoneForm.invalid) return this.zoneForm.markAllAsTouched();
    const { name, category } = this.zoneForm.getRawValue();
    const corrected = correctZone(current, id, { name, category });
    this.syncZoneNode(corrected, id);
    this.proposal.set(proposalWithGraph(corrected, this.previewEditor.graph(), this.previewEditor.floorId()));
    this.success.set('Ambiente corregido. La corrección se usará al aplicar la propuesta al borrador.');
  }

  resetZone(): void {
    const id = this.selectedZoneId(), original = this.generated()?.zones.find(zone => zone.id === id), current = this.proposal();
    if (!id || !original || !current) return;
    const restored = correctZone(current, id, { name: original.name, category: original.category });
    this.syncZoneNode(restored, id);
    this.proposal.set(proposalWithGraph(restored, this.previewEditor.graph(), this.previewEditor.floorId()));
    this.zoneForm.reset({ name: original.name, category: original.category.toUpperCase() });
  }

  selectLink(id: string): void { this.selectedLinkId.set(id === this.selectedLinkId() ? null : id); }
  categoryName(category: string): string { return categoryLabel(category); }
  isIsolated(zoneId: string): boolean { return this.isolated().some(zone => zone.id === zoneId); }

  selectZone(id: string): void {
    this.clearAlertHighlight();
    this.selectedZoneId.set(id === this.selectedZoneId() ? null : id);
    this.previewEditor.select(null);
    this.tab.set('properties');
  }

  setTab(tab: PanelTab): void { this.tab.set(tab); }
  fill(category: string): string { return zoneFill(category); }
  unlabeledZone(zone: ModelProposal['zones'][number]): boolean { return isUnlabeled(zone); }
  labelOf(nodeId: string): string { return nodeLabel(this.proposal() as ModelProposal, nodeId); }

  connectionLine(connection: { fromNodeId: string; toNodeId: string }) {
    const nodes = this.proposal()?.nodes ?? [];
    const from = nodes.find(node => node.id === connection.fromNodeId);
    const to = nodes.find(node => node.id === connection.toNodeId);
    return from && to ? { x1: from.x, y1: from.y, x2: to.x, y2: to.y } : null;
  }

  chooseTool(tool: Tool): void {
    this.clearAlertHighlight();
    this.activeEditor().setTool(tool);
  }

  canvasPoint(x: number, y: number): void { this.clearAlertHighlight(); this.activeEditor().canvasClick(x, y); this.syncPreviewGraph(); }
  nodePicked(id: string): void {
    this.clearAlertHighlight();
    this.selectedZoneId.set(null);
    this.activeEditor().nodeClick(id);
    this.syncPreviewGraph();
    if (this.activeEditor().selection()) this.tab.set('properties');
  }
  connectionPicked(id: string): void {
    this.clearAlertHighlight();
    this.selectedZoneId.set(null);
    this.activeEditor().connectionClick(id);
    if (this.activeEditor().selection()) this.tab.set('properties');
  }
  nodeMoved(id: string, x: number, y: number): void { this.activeEditor().moveTo(id, x, y); this.syncPreviewGraph(); }
  wallPicked(event: { id: string; fraction: number }): void {
    this.clearAlertHighlight();
    this.selectedZoneId.set(null); this.activeEditor().wallClick(event.id, event.fraction); this.tab.set('properties');
  }
  doorPicked(id: string): void {
    this.clearAlertHighlight();
    this.selectedZoneId.set(null); this.activeEditor().doorClick(id); this.tab.set('properties');
  }
  doorCandidatePicked(index: number): void {
    this.clearAlertHighlight();
    this.previewEditor.select(null);
    this.selectedZoneId.set(null);
    this.highlightedDoorCandidate.set(index);
    this.tab.set('properties');
  }
  wallMoved(event: { id: string; x1: number; y1: number; x2: number; y2: number }): void {
    this.activeEditor().updateWall(event.id, event);
  }
  doorMoved(event: { id: string; from: number; to: number }): void {
    this.activeEditor().updateDoor(event.id, event.from, event.to);
  }
  applyWall(): void {
    const wall = this.activeEditor().selectedWall();
    if (!wall || this.wallForm.invalid) return this.wallForm.markAllAsTouched();
    this.activeEditor().updateWall(wall.id, this.wallForm.getRawValue() as { x1: number; y1: number; x2: number; y2: number });
  }
  applyDoor(): void {
    const door = this.activeEditor().selectedDoor();
    if (!door || this.doorForm.invalid) return this.doorForm.markAllAsTouched();
    const { from, to } = this.doorForm.getRawValue();
    this.activeEditor().updateDoor(door.id, from as number, to as number);
  }
  deleteSelected(): void {
    const editing = this.activeEditor();
    const node = editing.selectedNode();
    const impact = editing.selectedNodeRemovalImpact();
    if (node && impact && (impact.destinations.length || impact.connections.length)) {
      const graph = editing.graph();
      const nodeNumber = graph.nodes.findIndex(item => item.id === node.id) + 1;
      const relatedNodeName = (id: string) => {
        const destination = graph.destinations.find(entry => entry.nodeId === id);
        return destination ? `«${destination.name}»` : `nodo ${graph.nodes.findIndex(item => item.id === id) + 1}`;
      };
      const dependencies = [
        ...impact.destinations.map(destination => `• Destino «${destination.name}»`),
        ...impact.connections.map(connection => `• Conexión con ${relatedNodeName(
          connection.sourceNodeId === node.id ? connection.targetNodeId : connection.sourceNodeId)}`)
      ];
      if (!window.confirm(`Se eliminará el nodo ${nodeNumber} y también:\n${dependencies.join('\n')}\n¿Continuar?`)) return;
    }
    editing.deleteSelection();
    this.syncPreviewGraph();
  }
  undo(): void { this.activeEditor().undo(); this.syncPreviewGraph(); }
  redo(): void { this.activeEditor().redo(); this.syncPreviewGraph(); }

  private syncPreviewGraph(): void {
    const current = this.proposal();
    if (current) this.proposal.set(proposalWithGraph(current, this.previewEditor.graph(), this.previewEditor.floorId()));
  }

  private syncZoneNode(proposal: ModelProposal, zoneId: string): void {
    const zone = proposal.zones.find(item => item.id === zoneId);
    const node = this.previewEditor.graph().nodes.find(item => item.id === zoneId);
    if (!zone || !node || node.type === 'ACCESS') return;
    const type = nodeTypeFor(zone);
    if (node.type !== type) this.previewEditor.setNodeType(node.id, type);
    if (type === 'DESTINATION') this.previewEditor.saveDestination(node.id, {
      type: 'SERVICE', name: zone.name, specialty: null
    });
  }

  alertHeading(alert: GraphAlert): string {
    const headings: Record<string, string> = {
      DISCONNECTED_NODE: 'Nodo aislado', UNREACHABLE_DESTINATION: 'Destino sin acceso',
      DUPLICATE_CONNECTION: 'Arista duplicada', INVALID_CONNECTION_DATA: 'Datos de arista inválidos',
      MISSING_ACCESS: 'Falta un acceso', MISSING_DESTINATION: 'Falta un destino',
      INVALID_BEACON_PLACEMENT: 'Baliza fuera del mapa'
    };
    return headings[alert.code] ?? (alert.severity === 'error' ? 'Error del modelo' : 'Advertencia del modelo');
  }

  elementNumber(elements: { id: string }[], id: string): number {
    return elements.findIndex(element => element.id === id) + 1;
  }

  alertLocation(alert: GraphAlert): string | null {
    if (alert.elementType === 'BEACON') return alert.elementId ? `Baliza: ${alert.elementId}` : null;
    if (alert.candidateIndex !== undefined && (alert.elementType === 'WALL' || alert.elementType === 'DOOR'))
      return `${alert.elementType === 'WALL' ? 'Muro' : 'Puerta'} candidata ${alert.candidateIndex + 1}`;
    if (!alert.elementId) return null;
    const graph = this.editor.graph();
    if (alert.elementType === 'DESTINATION') {
      const destination = graph.destinations.find(item => item.id === alert.elementId);
      return destination ? `Destino: ${destination.name}` : null;
    }
    const entries = alert.elementType === 'NODE' ? graph.nodes
      : alert.elementType === 'CONNECTION' ? graph.connections
      : alert.elementType === 'WALL' ? graph.walls ?? []
      : alert.elementType === 'DOOR' ? graph.doors ?? [] : [];
    const number = this.elementNumber(entries, alert.elementId);
    if (!number) return null;
    const label = alert.elementType === 'CONNECTION' ? 'Conexión'
      : alert.elementType === 'WALL' ? 'Muro'
      : alert.elementType === 'DOOR' ? 'Puerta' : 'Nodo';
    return `${label} ${number}`;
  }

  beginReconnect(end: 'source' | 'target'): void { this.activeEditor().beginReconnect(end); }
  canExtendTo(alert: GraphAlert): boolean {
    return !!alert.elementId && (alert.code === 'DISCONNECTED_NODE' || alert.code === 'UNREACHABLE_DESTINATION') &&
      repairOrigin(this.editor.graph(), alert.elementId) !== null;
  }
  extendTo(alert: GraphAlert): void {
    const targetId = alert.elementId;
    if (!targetId) return;
    const origin = repairOrigin(this.editor.graph(), targetId);
    if (!origin) return;
    this.focusAlert(alert);
    this.editor.startConnectionFrom(origin);
    this.tab.set('alerts');
  }

  applyNode(): void {
    const editing = this.activeEditor();
    const node = editing.selectedNode();
    const plan = editing.plan();
    if (!node || !plan || this.nodeForm.invalid) return this.nodeForm.markAllAsTouched();
    const { type, x, y } = this.nodeForm.getRawValue();
    if (type !== node.type) editing.setNodeType(node.id, type);
    if (x !== node.x || y !== node.y) editing.moveTo(node.id, x as number, y as number);
    if (type === 'DESTINATION') {
      if (this.destinationForm.invalid) return this.destinationForm.markAllAsTouched();
      const entry = this.destinationForm.getRawValue();
      editing.saveDestination(node.id, { name: entry.name, type: entry.type, specialty: entry.specialty || null });
    }
    this.syncPreviewGraph();
  }

  applyConnection(): void {
    const link = this.activeEditor().selectedConnection();
    if (!link || this.connectionForm.invalid) return this.connectionForm.markAllAsTouched();
    const { type, distanceMeters, weight, accessibility, bidirectional } = this.connectionForm.getRawValue();
    this.activeEditor().patchConnection(link.id, {
      type, accessibility, bidirectional, distanceMeters: distanceMeters as number, weight: weight as number
    });
    this.syncPreviewGraph();
  }

  private clearAlertHighlight(): void {
    this.highlightedPoint.set(null);
    this.highlightedPlan.set(false);
    this.highlightedWallCandidate.set(null);
    this.highlightedDoorCandidate.set(null);
  }

  private highlightPoint(x: number, y: number): void {
    this.highlightedPoint.set({ x, y });
    this.graphCanvas()?.focusPoint(x, y);
  }

  focusProposalAlert(alert: ProposalAlert): void {
    this.clearAlertHighlight();
    this.previewEditor.select(null);
    this.selectedZoneId.set(null);
    const graph = this.previewEditor.graph(), context = this.previewBackdrop();
    const target = alert.target;
    if (target.kind === 'zone') {
      const zone = context?.zones.find(item => item.id === target.id);
      if (zone) {
        this.previewEditor.select(null);
        this.selectedZoneId.set(zone.id);
        this.highlightPoint(zone.x + zone.width / 2, zone.y + zone.height / 2);
        return;
      }
    } else if (target.kind === 'node') {
      const node = graph.nodes.find(item => item.id === target.id);
      if (node) {
        this.selectedZoneId.set(null);
        this.previewEditor.select({ kind: 'node', id: node.id });
        this.highlightPoint(node.x, node.y);
        return;
      }
    } else if (target.kind === 'connection') {
      const link = graph.connections.find(item => item.id === target.id);
      const from = link && graph.nodes.find(node => node.id === link.sourceNodeId);
      const to = link && graph.nodes.find(node => node.id === link.targetNodeId);
      if (link && from && to) {
        this.selectedZoneId.set(null);
        this.previewEditor.select({ kind: 'connection', id: link.id });
        this.highlightPoint(target.point?.x ?? (from.x + to.x) / 2, target.point?.y ?? (from.y + to.y) / 2);
        return;
      }
    } else if (target.kind === 'wallCandidate' || target.kind === 'doorCandidate') {
      const line = target.kind === 'wallCandidate' ? context?.wallCandidates[target.index] : context?.doors?.[target.index];
      if (line) {
        this.selectedZoneId.set(null);
        this.previewEditor.select(null);
        if (target.kind === 'wallCandidate') this.highlightedWallCandidate.set(target.index);
        else this.highlightedDoorCandidate.set(target.index);
        this.highlightPoint((line.x1 + line.x2) / 2, (line.y1 + line.y2) / 2);
        return;
      }
    } else if (target.kind === 'point') {
      this.highlightPoint(target.x, target.y);
      return;
    }
    this.highlightedPlan.set(true);
    this.graphCanvas()?.fit();
  }

  focusAlert(alert: GraphAlert, openProperties = true): void {
    this.clearAlertHighlight();
    this.editor.select(null);
    if (alert.elementType === 'DESTINATION' && alert.elementId) {
      const destination = this.editor.graph().destinations.find(item => item.id === alert.elementId);
      const node = destination && this.editor.graph().nodes.find(item => item.id === destination.nodeId);
      if (node) {
        this.editor.select({ kind: 'node', id: node.id });
        this.highlightPoint(node.x, node.y);
        if (openProperties) this.tab.set('properties');
        return;
      }
    }
    if (alert.elementType === 'NODE' && alert.elementId) {
      const node = this.editor.graph().nodes.find(item => item.id === alert.elementId);
      if (node) {
        if (this.floorId() !== node.floorId) this.selectFloor(node.floorId);
        this.editor.select({ kind: 'node', id: node.id });
        this.highlightPoint(node.x, node.y);
        if (openProperties) this.tab.set('properties');
        return;
      }
    }
    if (alert.elementType === 'CONNECTION' && alert.elementId) {
      const link = this.editor.graph().connections.find(item => item.id === alert.elementId);
      const source = link && this.editor.graph().nodes.find(item => item.id === link.sourceNodeId);
      if (source && this.floorId() !== source.floorId) this.selectFloor(source.floorId);
      this.editor.select({ kind: 'connection', id: alert.elementId });
      const target = link && this.editor.graph().nodes.find(item => item.id === link.targetNodeId);
      if (source && target) this.highlightPoint(alert.point?.x ?? (source.x + target.x) / 2,
        alert.point?.y ?? (source.y + target.y) / 2);
      if (openProperties) this.tab.set('properties');
      return;
    }
    if (alert.elementType === 'WALL' && alert.elementId) {
      const wall = this.editor.graph().walls?.find(item => item.id === alert.elementId);
      if (wall) {
        if (this.floorId() !== wall.floorId) this.selectFloor(wall.floorId);
        this.editor.select({ kind: 'wall', id: wall.id });
        this.highlightPoint((wall.x1 + wall.x2) / 2, (wall.y1 + wall.y2) / 2);
        if (openProperties) this.tab.set('properties');
        return;
      }
    }
    if (alert.elementType === 'DOOR' && alert.elementId) {
      const door = this.editor.graph().doors?.find(item => item.id === alert.elementId);
      const wall = door && this.editor.graph().walls?.find(item => item.id === door.wallId);
      if (door && wall) {
        if (this.floorId() !== wall.floorId) this.selectFloor(wall.floorId);
        const line = doorSegment(door, wall);
        this.editor.select({ kind: 'door', id: door.id });
        this.highlightPoint((line.x1 + line.x2) / 2, (line.y1 + line.y2) / 2);
        if (openProperties) this.tab.set('properties');
        return;
      }
    }
    if (alert.candidateIndex !== undefined && this.backdrop()) {
      const line = alert.elementType === 'WALL' ? this.backdrop()?.wallCandidates[alert.candidateIndex]
        : this.backdrop()?.doors?.[alert.candidateIndex];
      if (line) {
        if (alert.elementType === 'WALL') this.highlightedWallCandidate.set(alert.candidateIndex);
        else this.highlightedDoorCandidate.set(alert.candidateIndex);
        this.highlightPoint((line.x1 + line.x2) / 2, (line.y1 + line.y2) / 2);
        return;
      }
    }
    this.highlightedPlan.set(true);
    this.graphCanvas()?.fit();
  }

  save(): void {
    const snapshot = this.draft();
    if (!snapshot || !this.canSave()) return;
    this.publicationReview.set(false);
    this.validatedRevision.set(null);
    this.validationNotice.set(null);
    this.saving.set(true);
    this.saveFailure.set(null);
    this.success.set(null);
    this.draftApi.save(snapshot, this.editor.graph()).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.saving.set(false))
    ).subscribe({
      next: next => {
        this.draft.set(next);
        this.serverAlerts.set([]);
        const floor = this.editor.floorId();
        this.editor.load(next.graph, next.plans);
        this.editor.floorId.set(floor);
        this.success.set('Borrador guardado.');
      },
      error: (error: HttpErrorResponse) => {
        const failure = classifySaveError(error);
        this.saveFailure.set(failure);
        this.serverAlerts.set(failure.issues);
        if (failure.kind === 'invalid') this.tab.set('alerts');
      }
    });
  }

  reviewPublication(): void {
    const snapshot = this.draft();
    if (!snapshot || !this.canValidate()) return;
    this.publicationFailure.set(null);
    this.validationNotice.set(null);
    this.validatedRevision.set(null);
    this.publicationReview.set(false);
    this.serverAlerts.set([]);
    this.validating.set(true);
    this.draftApi.validate(snapshot).pipe(takeUntilDestroyed(this.destroyRef),
      finalize(() => this.validating.set(false))).subscribe({
      next: result => {
        if (this.draft() !== snapshot || this.editor.dirty()) return;
        this.serverAlerts.set(fromServerIssues(result.issues));
        if (result.valid) {
          this.validatedRevision.set(snapshot.etag);
          this.publicationReview.set(true);
          this.validationNotice.set('Validación integral completada. El mapa sigue siendo un borrador; confirma para publicarlo.');
        } else {
          this.validationNotice.set(`La validación encontró ${result.issues.length} observación(es). Corrige los elementos indicados en Alertas y vuelve a validar.`);
          this.tab.set('alerts');
        }
      },
      error: (error: HttpErrorResponse) => {
        const failure = classifySaveError(error);
        this.serverAlerts.set(failure.issues);
        this.publicationFailure.set(error.status === 412
          ? 'El borrador cambió. Recarga la versión actual antes de volver a validarlo.'
          : error.status === 0 ? 'No se pudo conectar con la API. El mapa sigue como borrador; vuelve a validar cuando tengas conexión.'
          : error.status === 403 ? 'Tu cuenta no tiene permiso para validar este mapa.'
          : error.status === 422 ? failure.message : 'No se pudo validar el mapa. Recarga el borrador y vuelve a intentarlo.');
        if (failure.kind === 'invalid') this.tab.set('alerts');
        if ([409, 412, 404].includes(error.status)) this.publicationNeedsReload.set(true);
      }
    });
  }

  publish(): void {
    const snapshot = this.draft();
    if (!snapshot || !this.publicationReview() || !this.canPublish()) return;
    this.publishing.set(true);
    this.publicationFailure.set(null);
    this.draftApi.publish(snapshot).pipe(takeUntilDestroyed(this.destroyRef),
      finalize(() => this.publishing.set(false))).subscribe({
      next: version => {
        this.publishedVersion.set(version.modelVersionId);
        this.publicationReview.set(false);
        this.serverAlerts.set([]);
        this.success.set('Mapa publicado. Esta versión es la oficial de la sede.');
      },
      error: (error: HttpErrorResponse) => {
        const failure = classifySaveError(error);
        this.publicationFailure.set(error.status === 412
          ? 'El borrador cambió desde que lo revisaste. Recarga y revisa la versión nueva antes de publicar.'
          : error.status === 0 ? 'No se pudo confirmar la publicación. Recarga el borrador para comprobar su estado antes de reintentar.'
          : failure.kind === 'forbidden' ? 'Tu cuenta no tiene permiso para publicar este mapa.'
          : failure.kind === 'other' ? 'No se pudo publicar el mapa. Recarga el borrador antes de volver a intentarlo.'
          : failure.message);
        this.serverAlerts.set(failure.issues);
        this.validatedRevision.set(null);
        this.publicationReview.set(false);
        this.validationNotice.set(null);
        if (failure.kind === 'invalid') this.tab.set('alerts');
        if ([0, 409, 412, 404].includes(error.status)) {
          this.publicationReview.set(false);
          this.publicationNeedsReload.set(true);
        }
      }
    });
  }

  private confirmDiscard(): boolean {
    return !this.editor.dirty() || window.confirm('Hay cambios sin guardar en el borrador. ¿Descartarlos?');
  }

  private resetPreview(): void {
    this.clearAlertHighlight();
    this.proposal.set(null);
    this.reconciliationReview.set([]);
    this.reconciliationDecisions.set({});
    this.unadoptedGeometry.set({ wallCandidates: [], doors: [] });
    this.previewEditor.load({ nodes: [], connections: [], destinations: [] }, []);
    this.generated.set(null);
    this.selectedLinkId.set(null);
    this.selectedZoneId.set(null);
    this.notice.set(null);
  }
}
