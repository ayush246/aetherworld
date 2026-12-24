import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  input,
  model,
  output,
  signal,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import type { PersonEntry } from '../engine/ctx';
import { SymbolDirective } from './symbol.directive';

export type PeopleFilter = 'all' | 'here' | 'fighters' | 'citizens';

const REFRESH_MS = 2000;
const MAX_ROWS = 150;

/** The "choose who to follow" list. It exists only while open. Styled by world.component.scss. */
@Component({
  selector: 'app-people-picker',
  imports: [SymbolDirective],
  templateUrl: './people-picker.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PeoplePickerComponent {
  /** Reads everyone currently in the universe. */
  readonly load = input.required<() => PersonEntry[]>();
  /** Realm name of the person being followed, for the "This realm" filter. */
  readonly here = input<string | null>(null);
  readonly followedId = input<number | null>(null);
  /** Owned by the parent so they survive closing the list. */
  readonly query = model('');
  readonly filter = model<PeopleFilter>('all');

  readonly follow = output<number>();
  readonly closed = output<void>();

  private readonly search = viewChild.required<ElementRef<HTMLInputElement>>('search');
  private readonly people = signal<PersonEntry[]>([]);

  protected readonly filters: [PeopleFilter, string][] = [
    ['all', 'Everyone'],
    ['here', 'This realm'],
    ['fighters', 'Wielders'],
    ['citizens', 'Citizens'],
  ];
  private readonly alive = computed(() => this.people().filter((p) => p.alive));
  protected readonly total = computed(() => this.alive().length);
  /** The list as filtered and searched: people on screen first, then by realm and name. */
  protected readonly shown = computed(() => {
    const q = this.query().trim().toLowerCase();
    const f = this.filter();
    const here = this.here();
    return this.alive()
      .filter((p) => {
        if (f === 'fighters' && p.kind === 'citizen') return false;
        if (f === 'citizens' && p.kind !== 'citizen') return false;
        if (f === 'here' && here && p.realm !== here) return false;
        return !q || [p.name, p.title, p.realm, p.activity].some((t) => t.toLowerCase().includes(q));
      })
      .sort(
        (a, b) =>
          Number(a.away) - Number(b.away) ||
          Number(a.kind === 'citizen') - Number(b.kind === 'citizen') ||
          a.realm.localeCompare(b.realm) ||
          a.name.localeCompare(b.name),
      )
      .slice(0, MAX_ROWS);
  });

  constructor() {
    // Activities change as people go about their day; keep the list fresh while it is open.
    effect((onCleanup) => {
      const load = this.load();
      this.people.set(load());
      const timer = setInterval(() => this.people.set(load()), REFRESH_MS);
      onCleanup(() => clearInterval(timer));
    });
    afterNextRender(() => this.search().nativeElement.focus());
  }

  protected followFirst(): void {
    const first = this.shown()[0];
    if (first) this.follow.emit(first.id);
  }
}
