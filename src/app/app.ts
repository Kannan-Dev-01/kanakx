import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { TitleCasePipe } from '@angular/common';
import { StateService, ThemeChoice } from './core/data/state.service';
import { LayoutService } from './shared/ui';
import { IconSprite } from './shared/icons/icon-sprite';
import { SheetHost } from './shared/sheets/sheet-host';
import * as calc from './core/domain/calc';
import { BudgetScope } from './core/domain/models';
import { SheetService } from './shared/sheet.service';
import { NativeService } from './core/platform/native.service';

interface Page {
  id: string;
  label: string;
  short: string;
  icon: string;
}

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TitleCasePipe, IconSprite, SheetHost],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly state = inject(StateService);
  protected readonly layout = inject(LayoutService);
  private readonly router = inject(Router);
  private readonly sheet = inject(SheetService);
  private readonly native = inject(NativeService);

  protected readonly modes: BudgetScope[] = ['day', 'month', 'year'];

  protected readonly pages: Page[] = [
    { id: 'dashboard', label: 'Dashboard', short: 'Home', icon: 'home' },
    { id: 'activity', label: 'Activity', short: 'Activity', icon: 'list' },
    { id: 'friends', label: 'Friends', short: 'Friends', icon: 'users' },
    { id: 'budget', label: 'Budget', short: 'Budget', icon: 'wallet' },
    { id: 'categories', label: 'Categories', short: 'Categories', icon: 'tag' },
    { id: 'settings', label: 'Settings', short: 'Settings', icon: 'settings' },
  ];
  protected readonly tabPages = this.pages.slice(0, 4);

  protected readonly currentUrl = signal(this.router.url);

  protected readonly pageTitle = computed(() => {
    const url = this.currentUrl();
    const parts = url.split('?')[0].split('/').filter(Boolean);
    const id = parts[0] || 'dashboard';
    // a friend's own page is titled with their name
    if (id === 'friends' && parts[1]) return this.state.friend(parts[1]).name;
    if (id === 'dashboard') {
      const h = new Date().getHours();
      const greeting = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
      const name = this.state.state().settings.name;
      return name ? `${greeting}, ${name}` : greeting;
    }
    return this.pages.find((p) => p.id === id)?.label ?? 'KanakX';
  });

  protected readonly periodLabel = computed(() => {
    const r = this.state.range();
    return this.layout.isCompact ? r.short : r.label;
  });

  protected readonly isToday = computed(() => {
    const f = this.state.filter();
    const t = calc.today();
    if (f.mode === 'year') return f.date.slice(0, 4) === t.slice(0, 4);
    if (f.mode === 'month') return calc.monthKey(f.date) === calc.monthKey(t);
    return f.date === t;
  });

  /** Tracks the OS preference so 'system' stays reactive. */
  private readonly osPrefersLight = signal(window.matchMedia('(prefers-color-scheme: light)').matches);

  protected readonly isDark = computed(() => this.resolve(this.state.theme()) === 'dark');

  /** KanakX is dark-first: 'system' means dark unless the OS asks for light. */
  private resolve(t: ThemeChoice): 'light' | 'dark' {
    if (t !== 'system') return t;
    return this.osPrefersLight() ? 'light' : 'dark';
  }

  constructor() {
    void this.state.load().then(() => {
      this.applyTheme(this.state.theme());
      void this.native.init(() => this.isDark());
    });
    this.router.events.subscribe(() => this.currentUrl.set(this.router.url));
    window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', (e) => {
      this.osPrefersLight.set(e.matches);
      if (this.state.theme() === 'system') {
        this.applyTheme('system');
        void this.native.applyBars(this.isDark());
      }
    });
  }

  protected toggleTheme(): void {
    const next: ThemeChoice = this.isDark() ? 'light' : 'dark';
    this.state.theme.set(next);
    this.applyTheme(next);
    void this.native.applyBars(next === 'dark');
  }

  /** Always stamp a concrete theme so the CSS and the native bars agree. */
  private applyTheme(t: ThemeChoice): void {
    document.documentElement.setAttribute('data-theme', this.resolve(t));
  }

  protected add(): void {
    this.sheet.openAdd('expense');
  }

  protected more(): void {
    this.sheet.openMenu(this.pages.slice(4));
  }
}
