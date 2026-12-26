import { LowerCasePipe, PercentPipe, TitleCasePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SymbolDirective } from '../ui/symbol.directive';
import { WorldStore } from '../world-store';

/** The person being followed. */
@Component({ selector: 'app-person-card', imports: [LowerCasePipe, PercentPipe, TitleCasePipe, RouterLink, SymbolDirective], templateUrl: './person-card.component.html' })
export class PersonCardComponent {
  protected readonly store = inject(WorldStore);
}
