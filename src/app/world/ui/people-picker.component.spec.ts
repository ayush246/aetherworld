import { TestBed } from '@angular/core/testing';
import type { PersonEntry } from '../engine/ctx';
import { PeoplePickerComponent } from './people-picker.component';
import { ClockPipe, DurationPipe } from './time-pipes';

const person = (id: number, name: string, over: Partial<PersonEntry> = {}): PersonEntry => ({
  id,
  name,
  title: 'Elf · Builder',
  kind: 'citizen',
  realm: 'Verdant',
  realmId: 'verdant',
  activity: 'Resting',
  color: '#fff',
  alive: true,
  away: false,
  ...over,
});

describe('PeoplePickerComponent', () => {
  const people = [
    person(1, 'Ana'),
    person(2, 'Bo', { kind: 'wielder', realm: 'Forge' }),
    person(3, 'Cy', { alive: false }),
    person(4, 'Di', { away: true }),
  ];

  async function open() {
    const load = vi.fn(() => people);
    const fixture = TestBed.createComponent(PeoplePickerComponent);
    fixture.componentRef.setInput('load', load);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const names = () => [...el.querySelectorAll('.aw-pname b')].map((b) => b.textContent);
    return { fixture, el, names, load };
  }

  it('lists the living, wielders first and those out of sight last', async () => {
    const { names } = await open();
    expect(names()).toEqual(['Bo', 'Ana', 'Di']);
  });

  it('searches, and follows the first match on Enter', async () => {
    const { fixture, el, names } = await open();
    const followed: number[] = [];
    fixture.componentInstance.follow.subscribe((id) => followed.push(id));
    const input = el.querySelector('input')!;
    input.value = 'ana';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(names()).toEqual(['Ana']);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(followed).toEqual([1]);
  });

  it('filters by realm', async () => {
    const { fixture, names } = await open();
    fixture.componentRef.setInput('here', 'Forge');
    fixture.componentRef.setInput('filter', 'here');
    await fixture.whenStable();
    expect(names()).toEqual(['Bo']);
  });

  it('refreshes while open and stops once destroyed', async () => {
    vi.useFakeTimers();
    try {
      const load = vi.fn(() => people);
      const fixture = TestBed.createComponent(PeoplePickerComponent);
      fixture.componentRef.setInput('load', load);
      fixture.detectChanges();
      vi.advanceTimersByTime(4000);
      expect(load).toHaveBeenCalledTimes(3);
      fixture.destroy();
      vi.advanceTimersByTime(10000);
      expect(load).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('time pipes', () => {
  it('formats universe time', () => {
    const p = new ClockPipe();
    expect(p.transform(249)).toBe('04:09');
    expect(p.transform(7449)).toBe('2:04:09');
  });

  it('formats durations', () => {
    const p = new DurationPipe();
    expect([40, 300, 8040, 273600].map((s) => p.transform(s))).toEqual(['40s', '5m', '2h 14m', '3d 4h']);
  });
});
