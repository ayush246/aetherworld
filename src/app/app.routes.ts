import { Routes } from '@angular/router';

export const routes: Routes = [
  // The world itself is always there (see App); this is the address with nothing over it.
  { path: '', pathMatch: 'full', title: 'Aetherfall', children: [] },
  { path: 'stats', loadChildren: () => import('./stats/stats.routes') },
  { path: '**', redirectTo: '' },
];
