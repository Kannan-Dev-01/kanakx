/**
 * Small shared pieces: the icon helpers and the responsive breakpoint
 * signal every screen uses to pick a layout.
 */
import { Injectable, signal } from '@angular/core';

export type LayoutClass = 'compact' | 'medium' | 'expanded';

@Injectable({ providedIn: 'root' })
export class LayoutService {
  /** < 600px phone · 600–900 small tablet · > 900 tablet/desktop */
  readonly layout = signal<LayoutClass>('compact');
  readonly width = signal<number>(0);

  constructor() {
    const update = () => {
      const w = window.innerWidth;
      this.width.set(w);
      this.layout.set(w < 600 ? 'compact' : w < 900 ? 'medium' : 'expanded');
    };
    update();
    window.addEventListener('resize', update, { passive: true });
    window.addEventListener('orientationchange', update);
  }

  get isCompact(): boolean {
    return this.layout() === 'compact';
  }
}

/** Marks an icon reference so the template can render the right element. */
export const isIllustrated = (icon: string): boolean => String(icon ?? '').startsWith('svg:');
export const illustratedId = (icon: string): string => String(icon ?? '').slice(4);

export const initials = (name: string): string =>
  (name ?? '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
