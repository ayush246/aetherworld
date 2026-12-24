import { Component } from '@angular/core';
import { WorldComponent } from './world/world.component';

@Component({
  imports: [WorldComponent],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {}
