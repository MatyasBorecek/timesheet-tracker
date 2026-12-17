import { inject } from '@angular/core';
import { Routes } from '@angular/router';
import { authGuard, guestGuard } from './core/auth/auth.guard';
import { NOW } from './core/time/now';
import { mondayOf, todayIso } from './shared/dates';

const today = (): string => todayIso(inject(NOW)());

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    title: 'Sign in · Stint',
    loadComponent: () => import('./features/auth/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'register',
    canActivate: [guestGuard],
    title: 'Create account · Stint',
    loadComponent: () => import('./features/auth/register.page').then((m) => m.RegisterPage),
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./features/shell/shell.component').then((m) => m.ShellComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: () => `/day/${today()}` },
      { path: 'day', pathMatch: 'full', redirectTo: () => `/day/${today()}` },
      {
        path: 'day/:date',
        title: 'Day · Stint',
        loadComponent: () => import('./features/day/day.page').then((m) => m.DayPage),
      },
      { path: 'week', pathMatch: 'full', redirectTo: () => `/week/${mondayOf(today())}` },
      {
        path: 'week/:weekStart',
        title: 'Week · Stint',
        loadComponent: () => import('./features/week/week.page').then((m) => m.WeekPage),
      },
      {
        path: 'projects',
        title: 'Projects · Stint',
        loadComponent: () =>
          import('./features/projects/projects.page').then((m) => m.ProjectsPage),
      },
      {
        path: 'export',
        title: 'Export · Stint',
        loadComponent: () => import('./features/export/export.page').then((m) => m.ExportPage),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
