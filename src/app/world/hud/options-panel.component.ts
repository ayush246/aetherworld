import { Component, inject, output } from '@angular/core';
import { form, FormField, max, min } from '@angular/forms/signals';
import type { EventKind } from '../engine/ctx';
import { HudOptionsStore } from '../hud-options';
import { SymbolDirective } from '../ui/symbol.directive';
import { EVENT_KINDS, WorldStore } from '../world-store';

/** What the HUD shows. Every change takes effect, and is kept, at once. */
@Component({
  selector: 'app-options-panel',
  imports: [FormField, SymbolDirective],
  template: `
    <aside class="aw-panel aw-people" aria-label="HUD options">
      <div class="aw-people-head">
        <h2>HUD options</h2>
        <button type="button" class="aw-x" (click)="closed.emit()" aria-label="Close"><span class="material-symbols-outlined">close</span></button>
      </div>
      <form class="aw-powers-body" (submit)="$event.preventDefault()">
        <fieldset>
          <legend>Show</legend>
          @for (p of parts; track p.key) {
            <label><input type="checkbox" [formField]="f[p.key]" />{{ p.label }}</label>
          }
        </fieldset>
        <fieldset>
          <legend>Look</legend>
          <label class="row">Size <input type="range" step="5" [formField]="f.size" /><output>{{ f.size().value() }}%</output></label>
          <label class="row">Panel darkness <input type="range" step="5" [formField]="f.glass" /><output>{{ f.glass().value() }}%</output></label>
          <label class="row">Readout
            <select [formField]="f.readout">
              <option value="off">Off</option>
              <option value="simple">Time and frame rate</option>
              <option value="full">Full performance</option>
            </select>
          </label>
        </fieldset>
        <fieldset>
          <legend>Chronicle</legend>
          <label class="row">Lines <input type="range" step="1" [formField]="f.lines" /><output>{{ f.lines().value() }}</output></label>
          @for (k of kinds; track k.id) {
            <label><input type="checkbox" [formField]="f.kinds[k.id]" /><span class="material-symbols-outlined">{{ k.icon }}</span>{{ k.label }}</label>
          }
        </fieldset>
        <fieldset>
          <legend>Minds</legend>
          <label class="row"><input type="checkbox" class="tick" [formField]="f.thinking" />Give people thoughts of their own</label>
          <p class="row note">{{ f.thinking().value() ? world.thinking() : 'Off: people follow their own plans' }}</p>
        </fieldset>
        <button type="button" class="reset" (click)="store.reset()">Put everything back</button>
        <p>Press <kbd>H</kbd> to hide the whole HUD, and again to bring it back.</p>
      </form>
    </aside>
  `,
  styles: `
    fieldset {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px 12px;
      margin: 0 0 14px;
      padding: 0;
      border: 0;
    }
    legend {
      margin-bottom: 6px;
      font-size: 12px;
      font-weight: 500;
      color: #bff3ff;
    }
    label {
      display: flex;
      align-items: center;
      gap: 7px;
      min-height: 22px;
      font-size: 12.5px;
      cursor: pointer;
    }
    .row {
      grid-column: 1 / -1;
      input,
      select {
        flex: 1;
        margin-left: auto;
        max-width: 190px;
      }
      output {
        width: 40px;
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
    }
    input {
      accent-color: #6fe2ff;
      margin: 0;
    }
    input:focus-visible,
    select:focus-visible,
    button:focus-visible {
      outline: 2px solid #6fe2ff;
      outline-offset: 1px;
    }
    select {
      height: 28px;
      color: #fff;
      background: #0d1424;
      border: 1px solid rgba(140, 180, 255, 0.25);
      border-radius: 6px;
    }
    .row .tick {
      flex: 0 0 auto;
      margin-left: 0;
    }
    .note {
      margin: 0;
    }
    .material-symbols-outlined {
      font-size: 15px;
      opacity: 0.75;
    }
    .reset {
      height: 30px;
      padding: 0 12px;
      font: 500 12px 'Roboto', sans-serif;
      color: #fff;
      background: rgba(255, 255, 255, 0.08);
      border: 0;
      border-radius: 6px;
      cursor: pointer;
      &:hover {
        background: rgba(255, 255, 255, 0.15);
      }
    }
    p {
      font-size: 11.5px;
      color: rgba(255, 255, 255, 0.6);
    }
  `,
})
export class OptionsPanelComponent {
  readonly closed = output<void>();
  protected readonly store = inject(HudOptionsStore);
  protected readonly world = inject(WorldStore);
  protected readonly f = form(this.store.options, (o) => {
    min(o.size, 80);
    max(o.size, 140);
    min(o.glass, 0);
    max(o.glass, 130);
    min(o.lines, 3);
    max(o.lines, 20);
  });
  protected readonly parts = [
    { key: 'stats', label: 'Headline numbers' },
    { key: 'power', label: 'Balance of power' },
    { key: 'realms', label: 'Realms' },
    { key: 'chronicle', label: 'Chronicle' },
    { key: 'map', label: 'Map' },
    { key: 'card', label: 'Person card' },
    { key: 'caption', label: 'Caption' },
  ] as const;
  protected readonly kinds = (Object.keys(EVENT_KINDS) as EventKind[]).map((id) => ({ id, ...EVENT_KINDS[id] }));
}
