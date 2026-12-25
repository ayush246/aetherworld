import type { Routes } from '@angular/router';

/** The statistics pages. Each is its own small download, fetched when idle. */
export default [
  {
    path: '',
    loadComponent: () => import('./stats-shell.component').then((m) => m.StatsShellComponent),
    children: [
      { path: '', title: 'Overview · Aetherfall', loadComponent: () => import('./pages/overview.page').then((m) => m.OverviewPage) },
      { path: 'people', title: 'People · Aetherfall', loadComponent: () => import('./pages/people.page').then((m) => m.PeoplePage) },
      { path: 'people/:name', title: (r) => `${r.params['name']} · Aetherfall`, loadComponent: () => import('./pages/person.page').then((m) => m.PersonPage) },
      { path: 'factions', title: 'Factions · Aetherfall', loadComponent: () => import('./pages/factions.page').then((m) => m.FactionsPage) },
      { path: 'realms', title: 'Realms · Aetherfall', loadComponent: () => import('./pages/realms.page').then((m) => m.RealmsPage) },
      { path: 'realms/:id', title: 'Realm · Aetherfall', loadComponent: () => import('./pages/realm.page').then((m) => m.RealmPage) },
      { path: 'wildlife', title: 'Wildlife · Aetherfall', loadComponent: () => import('./pages/wildlife.page').then((m) => m.WildlifePage) },
      { path: 'learning', title: 'Learning · Aetherfall', loadComponent: () => import('./pages/learning.page').then((m) => m.LearningPage) },
      { path: 'chronicle', title: 'Chronicle · Aetherfall', loadComponent: () => import('./pages/chronicle.page').then((m) => m.ChroniclePage) },
    ],
  },
] satisfies Routes;
