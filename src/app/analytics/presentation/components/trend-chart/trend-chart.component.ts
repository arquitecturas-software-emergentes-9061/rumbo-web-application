import { Component, computed, input, signal } from '@angular/core';

export interface TrendSeries { label: string; color: string; values: number[] }

const WIDTH = 640;
const HEIGHT = 232;
const PLOT = { left: 44, right: 96, top: 12, bottom: 40 };
const LABEL_GAP = 15;

/** Cota superior redonda para el eje, con divisiones enteras: no existen medias sesiones. */
export function axisTop(max: number): { top: number; step: number } {
  if (max <= 4) return { top: 4, step: 1 };
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map(factor => factor * power).find(value => value >= rough && Number.isInteger(value))!;
  return { top: step * Math.ceil(max / step), step };
}

/** Gráfico de una o dos series sobre un solo eje, con detalle por punto y tabla equivalente. */
@Component({
  selector: 'app-trend-chart',
  templateUrl: './trend-chart.component.html',
  styleUrl: './trend-chart.component.css'
})
export class TrendChartComponent {
  readonly title = input.required<string>();
  readonly description = input.required<string>();
  readonly labels = input.required<string[]>();
  readonly series = input.required<TrendSeries[]>();
  readonly kind = input<'line' | 'bar'>('line');

  readonly active = signal<number | null>(null);
  readonly viewBox = `0 0 ${WIDTH} ${HEIGHT}`;
  readonly plot = PLOT;
  /** Solo las líneas llevan su nombre a la derecha. */
  readonly edge = computed(() => WIDTH - (this.kind() === 'bar' ? 8 : PLOT.right));
  readonly bottom = HEIGHT - PLOT.bottom;

  private readonly axis = computed(() => axisTop(Math.max(0, ...this.series().flatMap(item => item.values))));
  readonly ticks = computed(() => {
    const { top, step } = this.axis();
    return Array.from({ length: Math.round(top / step) + 1 }, (_, index) => ({ value: index * step, y: this.y(index * step) }));
  });
  /** Como mucho seis fechas, para que no se monten. */
  readonly dates = computed(() => {
    const labels = this.labels();
    const every = Math.max(1, Math.ceil(labels.length / 6));
    return labels.map((label, index) => ({ label, x: this.x(index), index })).filter(item => item.index % every === 0);
  });
  readonly lines = computed(() => this.series().map(item => ({
    ...item,
    path: item.values.map((value, index) => `${index ? 'L' : 'M'}${this.x(index).toFixed(1)} ${this.y(value).toFixed(1)}`).join(''),
    points: item.values.map((value, index) => ({ x: this.x(index), y: this.y(value) }))
  })));
  /** Nombre de cada serie junto a su último punto, separados si coinciden. */
  readonly endLabels = computed(() => {
    const ends = this.lines().filter(line => line.points.length).map(line => ({ label: line.label, y: line.points[line.points.length - 1].y }));
    ends.sort((a, b) => a.y - b.y);
    for (let index = 1; index < ends.length; index++) ends[index].y = Math.max(ends[index].y, ends[index - 1].y + LABEL_GAP);
    const overflow = Math.max(0, (ends.at(-1)?.y ?? 0) - this.bottom);
    return ends.map(end => ({ ...end, y: end.y - overflow }));
  });
  readonly bars = computed(() => {
    const width = Math.min(24, Math.max(1, this.slot() - 2));
    return (this.series()[0]?.values ?? []).map((value, index) => {
      const x = this.x(index) - width / 2, y = this.y(value), height = this.bottom - y;
      const radius = Math.min(4, width / 2, height);
      return {
        index,
        path: height <= 0 ? '' : `M${x} ${this.bottom}V${y + radius}Q${x} ${y} ${x + radius} ${y}H${x + width - radius}Q${x + width} ${y} ${x + width} ${y + radius}V${this.bottom}Z`
      };
    });
  });
  readonly cursor = computed(() => {
    const index = this.active();
    return index === null || index >= this.labels().length ? null : { index, x: this.x(index), left: (this.x(index) / WIDTH) * 100 };
  });
  readonly detail = computed(() => {
    const cursor = this.cursor();
    return cursor && {
      label: this.labels()[cursor.index],
      rows: this.series().map(item => ({ label: item.label, color: item.color, value: item.values[cursor.index] }))
    };
  });
  readonly summary = computed(() => `${this.title()}: ${this.series()
    .map(item => `${item.label}, ${item.values.reduce((total, value) => total + value, 0)} en total`).join('; ')}.`);

  move(event: PointerEvent): void {
    const box = (event.currentTarget as Element).getBoundingClientRect();
    if (box.width > 0) this.activate(((event.clientX - box.left) / box.width * WIDTH - PLOT.left) / this.slot() - .5);
  }

  key(event: KeyboardEvent): void {
    const last = this.labels().length - 1;
    const current = this.active();
    const next: Record<string, number> = {
      ArrowRight: current === null ? 0 : current + 1, ArrowLeft: current === null ? last : current - 1, Home: 0, End: last
    };
    if (event.key === 'Escape') this.active.set(null);
    if (!(event.key in next)) return;
    event.preventDefault();
    this.activate(next[event.key]);
  }

  private activate(index: number): void {
    const last = this.labels().length - 1;
    this.active.set(last < 0 ? null : Math.min(last, Math.max(0, Math.round(index))));
  }

  private slot(): number { return (this.edge() - PLOT.left) / Math.max(1, this.labels().length); }
  private x(index: number): number { return PLOT.left + (index + .5) * this.slot(); }
  private y(value: number): number { return this.bottom - value / this.axis().top * (this.bottom - PLOT.top); }
}
