import { RenderMode, ServerRoute } from '@angular/ssr';

export const serverRoutes: ServerRoute[] = [
  // The title screen is the same for everyone: made once, at build time.
  { path: '', renderMode: RenderMode.Prerender },
  // Statistics change with every save, and are redrawn live in the browser anyway.
  { path: '**', renderMode: RenderMode.Client },
];
