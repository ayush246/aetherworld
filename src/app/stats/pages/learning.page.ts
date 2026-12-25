import { DecimalPipe, PercentPipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { LESSON_SPARS, type SchoolStat } from '../../../shared/stats';
import { RangePickerComponent } from '../range-picker.component';
import { StatsApi } from '../stats-api';
import { TimeChartComponent } from '../time-chart.component';

/** A lean this strong fills half the track. */
const FULL = 1.5;
const MOVES = ['Closing in', 'Circling', 'Backing off'];

@Component({
  imports: [DecimalPipe, PercentPipe, RangePickerComponent, TimeChartComponent],
  template: `
    <h1>Learning</h1>
    <p class="lead">
      Every wielder fights a little differently. After every {{ lessonSpars }} spars a discipline compares notes, and all its members lean toward whatever won more clearly.
    </p>
    <app-range-picker />
    <app-time-chart title="Lessons held" note="By all disciplines together, since the universe began" [times]="api.times()" [series]="lessons()" />
    <section class="table">
      <h2>Disciplines</h2>
      <table class="list">
        <thead>
          <tr>
            <th scope="col">Discipline</th>
            <th scope="col" class="n">Spars won</th>
            <th scope="col" class="n" title="Keeps the disciplines even: how hard they hit in spars, compared with their design">Handicap</th>
            <th scope="col" class="n">Lessons</th>
            <th scope="col">Next lesson</th>
          </tr>
        </thead>
        <tbody>
          @for (s of schools(); track s.id) {
            <tr>
              <td><i class="key" [style.--c]="s.color"></i>{{ s.name }}</td>
              <td class="n">
                @if (s.won + s.lost; as all) {
                  {{ s.won / all | percent }} <small>of {{ all | number }}</small>
                } @else {
                  <small>none yet</small>
                }
              </td>
              <td class="n">{{ s.edge > 1 ? '+' : '' }}{{ s.edge - 1 | percent: '1.1-1' }}</td>
              <td class="n">{{ s.lessons | number }}</td>
              <td><progress [value]="s.sinceLesson" [max]="lessonSpars" [attr.aria-label]="s.name + ': spars toward the next lesson'"></progress> <small>{{ s.sinceLesson }} of {{ lessonSpars }} spars</small></td>
            </tr>
          } @empty {
            <tr><td colspan="5">Nothing yet. Fighters start learning once the world has been running for a while.</td></tr>
          }
        </tbody>
      </table>
    </section>
    @if (schools().length) {
      <section>
        <h2>Habits</h2>
        <p class="lead">What each discipline has learned to do more (right) or less (left) than it was trained to. The great powers are not used in spars, so they are not shown.</p>
        <div class="habits">
          @for (s of schools(); track s.id) {
            <article>
              <h3><i class="key" [style.--c]="s.color"></i>{{ s.name }}</h3>
              <ul>
                @for (h of habits(s); track h.label) {
                  <li>
                    <span>{{ h.label }}</span>
                    <div class="track"><i [style.left.%]="h.left" [style.width.%]="h.width"></i></div>
                    <small>{{ h.words }}</small>
                  </li>
                }
              </ul>
            </article>
          }
        </div>
      </section>
    }
  `,
  styles: `
    progress {
      width: 90px;
      height: 6px;
      accent-color: #6fe2ff;
      margin-right: 8px;
      vertical-align: middle;
    }
    .habits {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr));
      gap: 22px 34px;
      margin-top: 18px;
    }
    .habits h3 {
      margin: 0 0 6px;
      font-size: 14px;
    }
    .habits ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .habits li {
      display: grid;
      grid-template-columns: 116px 1fr 84px;
      align-items: center;
      gap: 10px;
      min-height: 24px;
      font-size: 13px;
    }
    .habits small {
      opacity: 0.75;
    }
    .track {
      position: relative;
      height: 6px;
      border-radius: 3px;
      background: linear-gradient(rgba(255, 255, 255, 0.45), rgba(255, 255, 255, 0.45)) center / 1px 100% no-repeat, rgba(255, 255, 255, 0.07);
    }
    .track i {
      position: absolute;
      inset-block: 0;
      border-radius: 3px;
      background: #6fe2ff;
    }
  `,
})
export class LearningPage {
  protected readonly api = inject(StatsApi);
  protected readonly lessonSpars = LESSON_SPARS;
  protected readonly schools = computed(() => this.api.summary.value()?.schools ?? []);
  protected readonly lessons = computed(() => [{ key: 'lessons', label: 'Lessons', color: '#6fe2ff', values: this.api.samples().map((s) => s.lessons ?? 0) }]);

  protected habits(s: SchoolStat) {
    return [...s.powers.slice(0, 3), ...MOVES].map((label, i) => {
      const v = s.habits[i < 3 ? i : i + 1] ?? 0;
      const width = Math.min(1, Math.abs(v) / FULL) * 50;
      const size = Math.abs(v);
      return { label, width, left: v < 0 ? 50 - width : 50, words: size < 0.1 ? 'as trained' : `${size < 0.4 ? 'a little ' : size > 1 ? 'much ' : ''}${v > 0 ? 'more' : 'less'}` };
    });
  }
}
