import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  { path: 'dashboard', loadComponent: () => import('./features/dashboard/dashboard').then((m) => m.Dashboard), title: 'KanakX' },
  { path: 'activity', loadComponent: () => import('./features/activity/activity').then((m) => m.Activity), title: 'Activity · KanakX' },
  { path: 'friends', loadComponent: () => import('./features/friends/friends').then((m) => m.Friends), title: 'Friends · KanakX' },
  { path: 'friends/:id', loadComponent: () => import('./features/friends/friend-detail').then((m) => m.FriendDetail), title: 'Friend · KanakX' },
  { path: 'budget', loadComponent: () => import('./features/budget/budget').then((m) => m.Budget), title: 'Budget · KanakX' },
  { path: 'categories', loadComponent: () => import('./features/categories/categories').then((m) => m.Categories), title: 'Categories · KanakX' },
  { path: 'settings', loadComponent: () => import('./features/settings/settings').then((m) => m.Settings), title: 'Settings · KanakX' },
  { path: '**', redirectTo: 'dashboard' },
];
