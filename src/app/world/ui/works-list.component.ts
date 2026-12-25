import { afterNextRender, ChangeDetectionStrategy, Component, computed, effect, ElementRef, input, output, signal, viewChild, ViewEncapsulation } from '@angular/core';
import { PercentPipe } from '@angular/common';
import type { WorkEntry } from '../engine/society/works';
import { SymbolDirective } from './symbol.directive';

const REFRESH_MS = 2000;

/** Everything people have made, newest last in each realm. Exists only while open. Styled by world.component.scss. */
@Component({
  selector: 'app-works-list',
  imports: [PercentPipe, SymbolDirective],
  templateUrl: './works-list.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorksListComponent {
  /** Reads everything made so far. */
  readonly load = input.required<() => WorkEntry[]>();
  readonly visit = output<string>();
  readonly closed = output<void>();

  private readonly search = viewChild.required<ElementRef<HTMLInputElement>>('search');
  protected readonly works = signal<WorkEntry[]>([]);
  protected readonly query = signal('');
  /** What is being made right now comes first, then by realm. */
  protected readonly shown = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.works()
      .filter((w) => !q || [w.name, w.maker, w.what, w.realm].some((t) => t.toLowerCase().includes(q)))
      .sort((a, b) => Number(a.progress === null) - Number(b.progress === null) || a.realm.localeCompare(b.realm));
  });

  constructor() {
    effect((onCleanup) => {
      const load = this.load();
      this.works.set(load());
      const timer = setInterval(() => this.works.set(load()), REFRESH_MS);
      onCleanup(() => clearInterval(timer));
    });
    afterNextRender(() => this.search().nativeElement.focus());
  }
}
