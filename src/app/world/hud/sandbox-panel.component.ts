import { Component, inject, output } from '@angular/core';
import type { Tool } from '../engine/ctx';
import { KINDS, MATTER } from '../engine/things/matter';
import { SymbolDirective } from '../ui/symbol.directive';
import { WorldStore } from '../world-store';

/** Things to put into the world, and ways to meddle with those already there. */
@Component({
  selector: 'app-sandbox-panel',
  imports: [SymbolDirective],
  template: `
    <aside class="aw-panel aw-people" aria-label="Sandbox">
      <div class="aw-people-head">
        <h2>Sandbox</h2>
        <button type="button" class="aw-x" (click)="closed.emit()" aria-label="Close"><span class="material-symbols-outlined">close</span></button>
      </div>
      <div class="aw-powers-body">
        @for (g of groups; track g.title) {
          <h3>{{ g.title }}</h3>
          <div class="tools">
            @for (t of g.tools; track t.id) {
              <button type="button" [class.on]="store.tool() === t.id" [attr.aria-pressed]="store.tool() === t.id" (click)="store.setTool(store.tool() === t.id ? null : t.id)">
                <span class="material-symbols-outlined">{{ t.icon }}</span>{{ t.label }}
              </button>
            }
          </div>
        }
        <p aria-live="polite">{{ hint() }}</p>
      </div>
    </aside>
  `,
  styles: `
    h3 {
      margin: 0 0 6px;
      font: 500 12px 'Roboto', sans-serif;
      color: #bff3ff;
    }
    .tools {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      margin-bottom: 14px;
    }
    button:not(.aw-x) {
      display: flex;
      align-items: center;
      gap: 8px;
      height: 34px;
      padding: 0 10px;
      font: 500 12.5px 'Roboto', sans-serif;
      color: #fff;
      text-align: left;
      background: rgba(255, 255, 255, 0.07);
      border: 0;
      border-radius: 6px;
      cursor: pointer;
      &:hover {
        background: rgba(255, 255, 255, 0.14);
      }
      &.on {
        color: #06121c;
        background: #6fe2ff;
      }
      &:focus-visible {
        outline: 2px solid #6fe2ff;
        outline-offset: 2px;
      }
      span {
        font-size: 18px;
      }
    }
    p {
      min-height: 3.2em;
      margin: 0;
      font-size: 12px;
      line-height: 1.5;
      color: rgba(255, 255, 255, 0.72);
    }
  `,
})
export class SandboxPanelComponent {
  readonly closed = output<void>();
  protected readonly store = inject(WorldStore);
  protected readonly groups: { title: string; tools: { id: Tool; icon: string; label: string }[] }[] = [
    { title: 'Meddle', tools: [{ id: 'grab', icon: 'back_hand', label: 'Pick up, throw' }, { id: 'fire', icon: 'local_fire_department', label: 'Set alight' }, { id: 'water', icon: 'water_drop', label: 'Pour water' }] },
    { title: 'Put down', tools: KINDS.map((id) => ({ id, icon: MATTER[id].icon, label: MATTER[id].label })) },
  ];

  protected hint(): string {
    const t = this.store.tool();
    if (!t) return 'Choose something, then click on the ground. People will find a use for whatever you leave.';
    if (t === 'grab') return 'Click a thing to lift it, then click where to throw it.';
    if (t === 'fire') return 'Click anything that burns. Fire spreads, and people will come to put it out.';
    if (t === 'water') return 'Click to put out fires, or to make seeds and bushes grow faster.';
    const m = MATTER[t];
    const is = [m.burns && !m.hot && 'burns', m.hot && 'sets things alight', m.blast && 'explodes when lit', m.wet && 'puts out fires when thrown', m.food && 'can be eaten, better cooked', m.grows && 'grows into a berry bush', m.bears && 'bears food', m.floats && 'floats', m.value >= 1 && 'is worth stealing'].filter(Boolean);
    return `Click on the ground to put down ${m.what}.${is.length ? ` It ${new Intl.ListFormat('en-GB').format(is as string[])}.` : ' It can be stacked and thrown.'}`;
  }
}
