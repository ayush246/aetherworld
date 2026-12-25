import { TestBed } from '@angular/core/testing';
import type { WorkEntry } from '../engine/society/works';
import { catchUp, type UniverseSave } from '../engine/save';
import { WorksListComponent } from './works-list.component';

const work = (id: string, name: string, over: Partial<WorkEntry> = {}): WorkEntry => ({
  id, name, what: 'garden', maker: 'Ana Vale', realm: 'Verdant', color: '#fff', effect: 'Grows food', level: 1, progress: null, ...over,
});

describe('WorksListComponent', () => {
  async function open(list: WorkEntry[]) {
    const fixture = TestBed.createComponent(WorksListComponent);
    fixture.componentRef.setInput('load', () => list);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, names: () => [...el.querySelectorAll('b')].map((b) => b.textContent) };
  }

  it('lists what is being made first, searches, and asks to visit', async () => {
    const { fixture, el, names } = await open([work('a', "Ana's Garden"), work('b', 'The Quiet Star', { what: 'sculpture', maker: 'Bo', level: 0, progress: 0.4 })]);
    expect(names()).toEqual(['The Quiet Star', "Ana's Garden"]);
    expect(el.textContent).toContain('40%');
    const search = el.querySelector('input')!;
    search.value = 'garden';
    search.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(names()).toEqual(["Ana's Garden"]);
    const visited = vi.fn();
    fixture.componentInstance.visit.subscribe(visited);
    el.querySelector<HTMLButtonElement>('li button')!.click();
    expect(visited).toHaveBeenCalledWith('a');
  });

  it('says so when nothing has been made', async () => {
    const { el } = await open([]);
    expect(el.textContent).toContain('Nobody has made anything yet');
  });
});

describe('works while the universe is closed', () => {
  const save = (): UniverseSave => ({
    version: 1, savedAt: 0, simTime: 0, riftsOpened: 0, defeated: 0, events: [],
    realms: [{ id: 'nexus', name: 'Nexus', css: '#fff' }],
    people: ['A', 'B'].map((name) => ({ kind: 'wielder' as const, disc: 'arcane', discName: 'Arcane', css: '#fff', home: 'nexus', realm: 'nexus', name, bio: '', wins: 0, losses: 0, kills: 0, traveled: 0 })),
    society: { tribes: { nexus: { store: [1, 1, 1, 1], works: [{ name: 'Done', by: 'A', lv: 2, p: 0, open: false }, { name: 'Half', by: 'B', lv: 0, p: 0.5, open: true }] } } },
  });
  const works = (s: UniverseSave) => s.society!.tribes!['nexus'].works!;

  it('finishes what was under way and keeps the rest as it was', () => {
    const { save: s, away } = catchUp(save(), 600);
    expect(works(s)[0]).toEqual({ name: 'Done', by: 'A', lv: 2, p: 0, open: false });
    expect(works(s)[1]).toMatchObject({ lv: 1, p: 0, open: false });
    expect(away.highlights.some((e) => e.text.includes('B finished Half'))).toBe(true);
  });

  it('leaves it under way after a short absence', () => {
    expect(works(catchUp(save(), 70).save)[1]).toMatchObject({ lv: 0, open: true });
  });
});
