import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { Series } from '../../core/domain/calc';

/**
 * Column chart for the period series: daily bars in a month, income vs
 * spending by month in a year, or per-category for a single day.
 * One scale, hairline grid, the peak directly labelled.
 */
@Component({
  selector: 'kx-columns',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!maxValue()) {
      <div class="empty">
        <span class="big">📉</span>
        <b>Nothing to plot yet</b>
        <span>Transactions in this period show up here.</span>
      </div>
    } @else {
      @if (showIncome()) {
        <div class="legend">
          <span><i style="background: var(--c1)"></i>Spent</span>
          <span><i style="background: var(--c3)"></i>Income</span>
        </div>
      }
      <svg class="bars" [attr.viewBox]="'0 0 ' + W + ' ' + H" role="img" [attr.aria-label]="aria()">
        <line class="axis" [attr.x1]="padL" [attr.x2]="W - padR" [attr.y1]="baseY()" [attr.y2]="baseY()" />
        @for (t of ticks(); track t.v) {
          <line class="grid" [attr.x1]="padL" [attr.x2]="W - padR" [attr.y1]="t.y" [attr.y2]="t.y" />
          <text [attr.x]="padL - 8" [attr.y]="t.y + 4" text-anchor="end" class="num">{{ t.label }}</text>
        }
        @for (b of bars(); track b.key) {
          <g>
            @for (r of b.rects; track r.k) {
              <path [attr.d]="r.d" [attr.fill]="r.fill" />
            }
            @if (b.peak) {
              <text [attr.x]="b.cx" [attr.y]="b.peakY" text-anchor="middle" font-weight="700" fill="var(--ink-2)">{{ b.peakLabel }}</text>
            }
            @if (b.tick) {
              <text [attr.x]="b.cx" [attr.y]="H - 8" text-anchor="middle">{{ b.tick }}</text>
            }
          </g>
        }
      </svg>
    }
  `,
  styles: [`
    :host { display: block; }
    .legend { display: flex; gap: 16px; font-size: 12.5px; color: var(--ink-2); margin-bottom: 8px; }
    .legend span { display: inline-flex; align-items: center; gap: 6px; }
    .legend i { width: 10px; height: 10px; border-radius: 3px; display: inline-block; }
    svg.bars { width: 100%; height: auto; display: block; stroke: none; overflow: visible; }
    .bars text { font-family: var(--font); font-size: 11px; fill: var(--ink-3); }
    .bars .grid { stroke: var(--grid); stroke-width: 1; }
    .bars .axis { stroke: var(--axis); stroke-width: 1; }
  `],
})
export class Columns {
  readonly series = input.required<Series>();
  readonly showIncome = input<boolean>(false);
  readonly compact = input<boolean>(true);
  readonly formatShort = input.required<(n: number) => string>();

  protected readonly W = 380;
  protected readonly H = 210;
  protected readonly padL = 44;
  protected readonly padR = 8;
  protected readonly padT = 14;
  protected readonly padB = 28;

  protected readonly plotW = computed(() => this.W - this.padL - this.padR);
  protected readonly plotH = computed(() => this.H - this.padT - this.padB);
  protected readonly baseY = computed(() => this.padT + this.plotH());
  protected readonly keys = computed(() => (this.showIncome() ? (['expense', 'income'] as const) : (['expense'] as const)));

  protected readonly maxValue = computed(() => {
    const pts = this.series().points;
    return Math.max(0, ...pts.flatMap((p) => this.keys().map((k) => p[k] || 0)));
  });

  protected readonly yMax = computed(() => niceMax(this.maxValue() * 1.08));

  protected readonly ticks = computed(() =>
    [0, 0.25, 0.5, 0.75, 1].map((f) => {
      const v = f * this.yMax();
      return { v, y: this.y(v), label: this.formatShort()(v) };
    }),
  );

  protected readonly aria = computed(() =>
    this.series().kind === 'category' ? 'Spending by category' : 'Spending over the period',
  );

  private y(v: number): number {
    return this.padT + this.plotH() - (v / this.yMax()) * this.plotH();
  }

  protected readonly bars = computed(() => {
    const s = this.series();
    const pts = s.points;
    const band = this.plotW() / Math.max(1, pts.length);
    const nSer = this.keys().length;
    const bw = Math.max(3, Math.min(nSer > 1 ? 13 : 22, (band * 0.72) / nSer - (nSer > 1 ? 1 : 0)));
    const groupW = bw * nSer + (nSer - 1) * 2;
    const colors: Record<string, string> = { expense: 'var(--c1)', income: 'var(--c3)' };

    let peakIdx = 0;
    let peakVal = -1;
    pts.forEach((p, i) => {
      const v = Math.max(...this.keys().map((k) => p[k] || 0));
      if (v > peakVal) { peakVal = v; peakIdx = i; }
    });

    return pts.map((p, i) => {
      const x0 = this.padL + i * band + (band - groupW) / 2;
      const rects = this.keys().map((k, j) => {
        const v = p[k] || 0;
        const h = (v / this.yMax()) * this.plotH();
        const fill = s.kind === 'category' ? slotColor(p.color ?? 0) : colors[k];
        return { k, d: roundedTop(x0 + j * (bw + 2), this.y(v), bw, h, 4), fill };
      });
      const every = s.tickEvery || 1;
      const showTick = (i + 1) % every === 0 || i === 0 || s.kind !== 'daily';
      const label = s.kind === 'category' ? (p.label.length > 7 ? p.label.slice(0, 6) + '…' : p.label) : p.label;
      return {
        key: p.key,
        rects,
        cx: x0 + groupW / 2,
        peak: i === peakIdx && peakVal > 0,
        peakY: this.y(peakVal) - 5,
        peakLabel: this.formatShort()(peakVal),
        tick: showTick ? label : '',
      };
    });
  });
}

function slotColor(slot: number): string {
  return slot > 0 && slot <= 8 ? `var(--c${slot})` : 'var(--neutral-slice)';
}

function niceMax(v: number): number {
  if (v <= 0) return 100;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  const m = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return m * p;
}

function roundedTop(x: number, y: number, w: number, h: number, r: number): string {
  if (h <= 0.01) return '';
  const rr = Math.min(r, w / 2, h);
  const f = (n: number) => Number(n.toFixed(2));
  return `M${f(x)} ${f(y + h)} V${f(y + rr)} a${f(rr)} ${f(rr)} 0 0 1 ${f(rr)} -${f(rr)} h${f(w - 2 * rr)} a${f(rr)} ${f(rr)} 0 0 1 ${f(rr)} ${f(rr)} V${f(y + h)} Z`;
}
