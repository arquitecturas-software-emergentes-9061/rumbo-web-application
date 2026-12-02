import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TrendChartComponent, TrendSeries, axisTop } from './trend-chart.component';

describe('TrendChartComponent', () => {
  let fixture: ComponentFixture<TrendChartComponent>;
  let element: HTMLElement;
  const two: TrendSeries[] = [
    { label: 'Iniciadas', color: '#096a99', values: [1, 8, 3] }, { label: 'Finalizadas', color: '#b4531a', values: [1, 5, 3] }
  ];
  const create = (series = two, labels = ['01/12', '02/12', '03/12'], kind: 'line' | 'bar' = 'line') => {
    fixture = TestBed.createComponent(TrendChartComponent);
    Object.entries({ title: 'Sesiones', description: 'Por fecha.', labels, series, kind })
      .forEach(([name, value]) => fixture.componentRef.setInput(name, value));
    fixture.detectChanges();
    element = fixture.nativeElement;
  };
  const svg = () => element.querySelector('svg')!;
  const key = (name: string) => { svg().dispatchEvent(new KeyboardEvent('keydown', { key: name })); fixture.detectChanges(); };
  const tooltip = () => element.querySelector('.tooltip')?.textContent ?? null;

  it.each([[0, 4, 1], [3, 4, 1], [4, 4, 1], [5, 6, 2], [9, 10, 5], [10, 10, 5], [37, 40, 10], [99, 100, 25], [1001, 1500, 500]])(
    'gives %s an axis up to %s in whole steps of %s', (max, top, step) => expect(axisTop(max)).toEqual({ top, step }));

  it('always reaches the largest value with whole steps', () => {
    for (let max = 0; max <= 3000; max++) {
      const { top, step } = axisTop(max);
      expect(top).toBeGreaterThanOrEqual(max);
      expect(Number.isInteger(step) && top % step === 0).toBe(true);
    }
  });

  it('names every series in the legend, next to its line and in the table', () => {
    create();
    for (const selector of ['.legend li', '.end']) {
      expect([...element.querySelectorAll(selector)].map(item => item.textContent?.trim()).sort()).toEqual(['Finalizadas', 'Iniciadas']);
    }
    expect([...element.querySelectorAll('tbody tr')].map(row => [...row.children].map(cell => cell.textContent)))
      .toEqual([['01/12', '1', '1'], ['02/12', '8', '5'], ['03/12', '3', '3']]);
  });

  it('separates the names when both lines end together', () => {
    create();
    const [first, second] = [...element.querySelectorAll('.end')].map(item => Number(item.getAttribute('y')));
    expect(second - first).toBeGreaterThanOrEqual(15);
  });

  it('keeps the names inside the plot when both lines end at zero', () => {
    create(two.map(item => ({ ...item, values: [1, 0, 0] })));
    const last = Math.max(...[...element.querySelectorAll('.end')].map(item => Number(item.getAttribute('y'))));
    expect(last).toBeLessThanOrEqual(fixture.componentInstance.bottom + 4);
  });

  it('describes itself to screen readers', () => {
    create();
    expect(svg().getAttribute('role')).toBe('img');
    expect(svg().getAttribute('aria-label')).toContain('Sesiones: Iniciadas, 12 en total; Finalizadas, 9 en total.');
  });

  it('walks the dates with the keyboard without leaving the plot', () => {
    create();
    key('ArrowRight');
    expect(tooltip()).toContain('01/12');
    key('ArrowLeft');
    expect(tooltip()).toContain('01/12');
    key('End');
    key('ArrowRight');
    expect(tooltip()).toContain('03/12');
    key('Home');
    key('ArrowRight');
    expect(tooltip()).toMatch(/02\/12.*Iniciadas: 8.*Finalizadas: 5/s);
    key('a');
    expect(tooltip()).toContain('02/12');
    key('Escape');
    expect(tooltip()).toBeNull();
  });

  it('starts at the end when going back', () => { create(); key('ArrowLeft'); expect(tooltip()).toContain('03/12'); });

  it('shows the date under the pointer', () => {
    create();
    svg().getBoundingClientRect = () => ({ left: 0, width: 640 }) as DOMRect;
    const move = (x: number) => { svg().dispatchEvent(new MouseEvent('pointermove', { clientX: x })); fixture.detectChanges(); };
    for (const [x, date] of [[0, '01/12'], [130, '01/12'], [290, '02/12'], [460, '03/12'], [640, '03/12']] as const) {
      move(x);
      expect(tooltip()).toContain(date);
    }
    svg().dispatchEvent(new Event('pointerleave'));
    fixture.detectChanges();
    expect(tooltip()).toBeNull();
  });

  it('draws one bar per date, without legend, and none for zero', () => {
    create([{ label: 'Incidencias', color: '#096a99', values: [2, 0, 1] }], undefined, 'bar');
    expect([...element.querySelectorAll('.bar')].map(bar => Boolean(bar.getAttribute('d')))).toEqual([true, false, true]);
    expect(element.querySelector('.legend')).toBeNull();
    expect(element.querySelector('.line')).toBeNull();
  });

  it('marks a single date, which has no line', () => {
    create(two.map(item => ({ ...item, values: [2] })), ['01/12']);
    expect(element.querySelectorAll('.dot')).toHaveLength(2);
  });

  it('shows at most six dates on the axis', () => {
    const labels = Array.from({ length: 92 }, (_, index) => `d${index}`);
    create(two.map(item => ({ ...item, values: labels.map(() => 1) })), labels);
    expect(fixture.componentInstance.dates().length).toBeLessThanOrEqual(6);
  });

  it('forgets a date that no longer exists', () => {
    create();
    key('End');
    fixture.componentRef.setInput('labels', ['01/12']);
    fixture.componentRef.setInput('series', two.map(item => ({ ...item, values: [1] })));
    fixture.detectChanges();
    expect(tooltip()).toBeNull();
  });
});
