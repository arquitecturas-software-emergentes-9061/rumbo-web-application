import { Component, inject, input } from '@angular/core';
import { IncidentLayerState, MapLayer } from './incident-layer.state';

/** Elige qué muestra el mapa. */
@Component({
  selector: 'app-incident-layer-selector',
  template: `
    <div class="layers" role="group" aria-label="Capa del mapa">
      @for (item of layers; track item.id) {
        <button type="button" [attr.aria-pressed]="state.layer() === item.id" (click)="state.select(item.id)">{{ item.label }}</button>
      }
    </div>
  `,
  styles: `
    .layers { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
    button { min-height: 36px; padding: 6px 12px; font: inherit; font-size: .84rem; color: var(--ink); background: var(--panel); border: 1px solid var(--control-line); border-radius: var(--control-radius); cursor: pointer; }
    button[aria-pressed='true'] { color: var(--primary-hover); background: var(--primary-soft); font-weight: 600; }
  `
})
export class IncidentLayerSelectorComponent {
  readonly state = inject(IncidentLayerState);
  readonly layers: { id: MapLayer; label: string }[] = [
    { id: 'desvios', label: 'Desvíos' }, { id: 'zonas', label: 'Incidencias por zona' }, { id: 'posiciones', label: 'Incidencias por posición' }
  ];
}

/** Marcas de incidencias dentro del SVG del mapa. El tamaño crece con la cantidad y el número siempre se lee. */
@Component({
  selector: 'svg:g[app-incident-marks]',
  template: `
    @if (state.layer() === 'zonas') {
      @for (zone of state.zones().placed; track zone.nodeReference) {
        <svg:circle class="mark" [attr.cx]="zone.x" [attr.cy]="zone.y" [attr.r]="radius(zone.incidents)" [attr.stroke-width]="unit() * .4" />
        @if (state.highlighted() === zone.nodeReference) {
          <svg:circle class="focus" [attr.cx]="zone.x" [attr.cy]="zone.y" [attr.r]="radius(zone.incidents) + unit() * 1.6" [attr.stroke-width]="unit() * .6" />
        }
        <svg:text [attr.x]="zone.x" [attr.y]="zone.y + unit()" [attr.font-size]="unit() * 2.8" text-anchor="middle">{{ zone.incidents }}</svg:text>
      }
    } @else if (state.layer() === 'posiciones') {
      @for (spot of state.spots(); track $index) {
        <svg:circle class="mark" [attr.cx]="spot.x" [attr.cy]="spot.y" [attr.r]="radius(spot.incidents)" [attr.stroke-width]="unit() * .4" />
        <svg:text [attr.x]="spot.x" [attr.y]="spot.y + unit()" [attr.font-size]="unit() * 2.8" text-anchor="middle">{{ spot.incidents }}</svg:text>
      }
    }
  `,
  styles: `
    .mark { fill: #b4531a; stroke: #fff; }
    .focus { fill: none; stroke: var(--primary); }
    text { fill: #fff; font-weight: 600; }
  `
})
export class IncidentMarksComponent {
  readonly state = inject(IncidentLayerState);
  readonly unit = input.required<number>();

  radius(incidents: number): number { return this.unit() * Math.min(5, 2.4 + Math.sqrt(incidents) * .35); }
}

/** Lista de incidencias del piso, con lo que no se puede ubicar. */
@Component({
  selector: 'app-incident-list',
  template: `
    <aside class="card" aria-labelledby="incidents-title" [attr.aria-busy]="state.loading()">
      <h2 id="incidents-title">Incidencias reportadas</h2>
      @if (state.loading()) { <p role="status">Cargando incidencias…</p> }
      @if (state.error(); as text) {
        <p class="alert" role="alert">{{ text }}</p>
        <button type="button" (click)="state.load()">Reintentar incidencias</button>
      }
      @if (state.data(); as data) {
        @if (state.empty()) { <p role="status">No hay incidencias {{ state.layer() === 'zonas' ? 'en las zonas' : 'con posición' }} de este piso para el periodo elegido.</p> }
        @if (state.layer() === 'zonas') {
          <ul>
            @for (zone of state.zones().placed; track zone.nodeReference) {
              <li [class.active]="state.highlighted() === zone.nodeReference">
                <strong>{{ zone.label }}</strong>
                <p>{{ zone.incidents === 1 ? '1 incidencia' : zone.incidents + ' incidencias' }} · {{ zone.category }}</p>
                <button type="button" [attr.aria-pressed]="state.highlighted() === zone.nodeReference" (click)="state.toggle(zone.nodeReference)">Ver en el mapa</button>
              </li>
            }
          </ul>
        } @else if (state.spots().length) {
          <p>{{ state.spots().length === 1 ? '1 punto' : state.spots().length + ' puntos' }} con reportes. El número es la cantidad en cada uno.</p>
        }
        @if (state.layer() === 'zonas' && state.zones().unplaced > 0) {
          <p class="hint">{{ state.zones().unplaced }} de este piso no aparecen: su nodo ya no está en el mapa publicado.</p>
        }
        @if (data.incidentsWithoutLocation > 0) { <p class="hint">{{ data.incidentsWithoutLocation }} de la sede llegaron sin ubicación.</p> }
        @if (state.incomplete()) { <p class="hint">Hay más incidencias de las que se pueden mostrar. Acorta el periodo para verlas todas.</p> }
      }
    </aside>
  `,
  styles: `
    .card { display: grid; gap: 10px; padding: 16px; background: var(--panel); border: 1px solid var(--line); border-radius: var(--panel-radius); }
    h2 { margin: 0; font-size: 1.02rem; }
    p { margin: 4px 0; font-size: .86rem; }
    ul { display: grid; gap: 10px; margin: 0; padding: 0; list-style: none; }
    li { padding: 12px; border: 1px solid var(--line); border-radius: var(--control-radius); }
    li.active { border-color: var(--primary); background: var(--primary-soft); }
    button { min-height: 36px; padding: 6px 12px; font: inherit; font-size: .84rem; color: var(--ink); background: transparent; border: 1px solid var(--control-line); border-radius: var(--control-radius); cursor: pointer; }
    .hint { color: var(--muted); }
    .alert { padding: 10px 12px; color: var(--error); background: var(--error-bg); border-radius: var(--control-radius); }
  `
})
export class IncidentListComponent {
  readonly state = inject(IncidentLayerState);
}
