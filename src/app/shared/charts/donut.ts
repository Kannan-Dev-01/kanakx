import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { CatIcon } from '../components/cat-icon';

export interface DonutItem {
  key: string;
  name: string;
  icon: string;
  value: number;
  color: string;
  folded?: string[];
}

/**
 * Category donut. Folds everything past the 6th slice into "Other",
 * keeps a 2px surface gap between slices, and always ships a legend —
 * identity is never colour-alone.
 */
@Component({
  selector: 'kx-donut',
  imports: [CatIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!total() || !items().length) {
      <div class="empty">
        <span class="big">📊</span>
        <b>No spending in this period</b>
        <span>Add an expense and the breakdown appears here.</span>
      </div>
    } @else {
      <div class="wrap">
        <div class="donut" [class.dim]="hot() !== null">
          <svg viewBox="0 0 200 200" role="img" aria-label="Spending by category">
            @for (s of slices(); track s.key) {
              <path [attr.d]="s.d" [attr.fill]="s.color" [class.hot]="hot() === s.key"
                    (pointerenter)="hot.set(s.key)" (pointerleave)="hot.set(null)">
                <title>{{ s.name }} {{ s.pct }}</title>
              </path>
            }
            <text x="100" y="94" text-anchor="middle" font-size="11" font-weight="700" fill="var(--ink-3)">
              {{ centreLabel() }}
            </text>
            <text x="100" y="115" text-anchor="middle" font-size="18" font-weight="800" fill="var(--ink)">
              {{ centreValue() }}
            </text>
          </svg>
        </div>
        <div class="legend">
          @for (s of slices(); track s.key) {
            <div class="row" [class.hot]="hot() === s.key"
                 (pointerenter)="hot.set(s.key)" (pointerleave)="hot.set(null)">
              <span class="sw" [style.background]="s.color"></span>
              <kx-cat-icon [icon]="s.icon" />
              <span class="nm">{{ s.name }}</span>
              <span class="pc num">{{ s.pct }}</span>
              <span class="val num">{{ s.label }}</span>
            </div>
          }
        </div>
      </div>
    }
  `,
  styles: [`
    .wrap { display: grid; gap: 16px; }
    @media (min-width: 560px) { .wrap { grid-template-columns: 190px 1fr; align-items: center; } }
    .donut { width: 190px; max-width: 100%; margin: 0 auto; }
    .donut svg { width: 100%; height: auto; stroke: none; overflow: visible; }
    .donut path { transition: opacity .2s var(--ease), transform .2s var(--ease); transform-origin: 100px 100px; cursor: pointer; }
    .donut.dim path:not(.hot) { opacity: .34; }
    .donut path.hot { transform: scale(1.04); }
    .legend { display: flex; flex-direction: column; gap: 4px; }
    .row { display: grid; grid-template-columns: 12px 26px 1fr auto auto; gap: 10px; align-items: center;
           padding: 7px 8px; border-radius: 11px; cursor: default; }
    .row.hot { background: var(--surface-2); }
    .sw { width: 12px; height: 12px; border-radius: 4px; }
    .nm { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .pc { color: var(--ink-3); font-size: 12.5px; min-width: 40px; text-align: right; }
    .val { font-weight: 700; font-size: 13.5px; }
  `],
})
export class Donut {
  readonly items = input.required<DonutItem[]>();
  readonly total = input.required<number>();
  readonly format = input.required<(n: number) => string>();
  readonly centreLabel = input<string>('Total spent');

  protected readonly hot = signal<string | null>(null);

  protected readonly centreValue = computed(() => {
    const key = this.hot();
    const s = key ? this.slices().find((x) => x.key === key) : null;
    return s ? s.label : this.format()(this.total());
  });

  protected readonly slices = computed(() => {
    const MAX = 6;
    const list = [...this.items()];
    let shown = list.slice(0, MAX);
    if (list.length > MAX) {
      const rest = list.slice(MAX);
      shown = [
        ...shown,
        {
          key: '__other',
          name: 'Other',
          icon: '⋯',
          value: rest.reduce((a, r) => a + r.value, 0),
          color: 'var(--neutral-slice)',
          folded: rest.map((r) => r.name),
        },
      ];
    }
    const total = this.total();
    const cx = 100, cy = 100, ro = 90, ri = 62;
    const gap = shown.length > 1 ? 2.2 / ro : 0;
    let a = -Math.PI / 2;
    return shown.map((it) => {
      const frac = total ? it.value / total : 0;
      const span = frac * Math.PI * 2;
      const d =
        shown.length === 1
          ? arc(cx, cy, ro, ri, a, a + Math.PI - 0.0001) + arc(cx, cy, ro, ri, a + Math.PI, a + 2 * Math.PI - 0.0001)
          : arc(cx, cy, ro, ri, a + gap / 2, Math.max(a + gap / 2 + 0.002, a + span - gap / 2));
      a += span;
      const pctNum = frac * 100;
      return {
        key: it.key,
        name: it.name,
        icon: it.icon,
        color: it.color,
        d,
        pct: pctNum.toFixed(pctNum < 10 ? 1 : 0) + '%',
        label: this.format()(it.value),
      };
    });
  });
}

function polar(cx: number, cy: number, r: number, a: number): [number, number] {
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

function arc(cx: number, cy: number, ro: number, ri: number, a0: number, a1: number): string {
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = polar(cx, cy, ro, a0);
  const [x1, y1] = polar(cx, cy, ro, a1);
  const [x2, y2] = polar(cx, cy, ri, a1);
  const [x3, y3] = polar(cx, cy, ri, a0);
  const f = (n: number) => n.toFixed(2);
  return `M${f(x0)} ${f(y0)} A${ro} ${ro} 0 ${large} 1 ${f(x1)} ${f(y1)} L${f(x2)} ${f(y2)} A${ri} ${ri} 0 ${large} 0 ${f(x3)} ${f(y3)} Z`;
}
