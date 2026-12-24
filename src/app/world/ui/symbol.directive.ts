import { Directive } from '@angular/core';

/**
 * Icons are font ligatures, so their text is a name like "chevron_left". This keeps screen
 * readers from reading that name out and browser translation from changing it.
 */
@Directive({
  selector: '.material-symbols-outlined',
  host: { 'aria-hidden': 'true', translate: 'no' },
})
export class SymbolDirective {}
