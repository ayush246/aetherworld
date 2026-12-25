import { Component, output } from '@angular/core';
import { SymbolDirective } from '../ui/symbol.directive';
import { KEYS } from './keys';

@Component({
  selector: 'app-keys-panel',
  imports: [SymbolDirective],
  template: `
    <aside class="aw-panel aw-people" aria-label="Keys">
      <div class="aw-people-head">
        <h2>Keys</h2>
        <button type="button" class="aw-x" (click)="closed.emit()" aria-label="Close"><span class="material-symbols-outlined">close</span></button>
      </div>
      <ul class="aw-keys aw-powers-body" style="grid-template-columns: 1fr; margin: 0">
        @for (k of keys; track $index) {
          <li><kbd>{{ k[0] }}</kbd>{{ k[1] }}</li>
        }
      </ul>
    </aside>
  `,
})
export class KeysPanelComponent {
  readonly closed = output<void>();
  protected readonly keys = KEYS;
}
