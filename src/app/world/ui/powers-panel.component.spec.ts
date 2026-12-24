import { TestBed } from '@angular/core/testing';
import type { PowersView } from '../engine/ctx';
import { PowersPanelComponent } from './powers-panel.component';

const view = (over: Partial<PowersView> = {}): PowersView => ({
  factions: [{ id: 'iron', name: 'Iron Concord', css: '#fc5', motto: 'The wall remembers.', share: 0.4, realms: [{ id: 'forge', name: 'Iron Foundry', taken: false, unrest: 0 }, { id: 'ember', name: 'Ember Wastes', taken: true, unrest: 0.35 }], foes: [] }],
  wars: [], brewing: { a: 'Iron Concord', b: 'Cinder Pact', tension: 0.8 },
  hoard: 31, taken: 90, sunk: 1,
  pirates: [{ key: 'sea:0', name: 'Black Gull', under: 'Mad Oru', css: '#f85', activity: 'Lying in wait', hull: 0.5 }, { key: 'sea:1', name: 'Salt Devil', under: 'Old Bix', css: '#f85', activity: 'Lost with all hands', hull: 0 }],
  navy: [], sky: [],
  wild: [{ realm: 'Starweave Grove', realmId: 'arcane', color: '#7bf', counts: [{ id: 'deer', name: 'deer', n: 7 }, { id: 'wolf', name: 'wolves', n: 0 }] }],
  ...over,
});

describe('PowersPanelComponent', () => {
  async function open(v: PowersView) {
    const fixture = TestBed.createComponent(PowersPanelComponent);
    fixture.componentRef.setInput('load', () => v);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const button = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent!.includes(text))!;
    const show = async (tab: string) => {
      button(tab).click();
      await fixture.whenStable();
    };
    return { fixture, el, button, show };
  }

  it('shows who holds what, and the war or the lack of one', async () => {
    const { el, fixture, button } = await open(view());
    expect(el.textContent).toContain('No wars.');
    expect(el.textContent).toContain('35% unrest');
    const went = vi.fn();
    fixture.componentInstance.realm.subscribe(went);
    button('Ember Wastes').click();
    expect(went).toHaveBeenCalledWith('ember');
    const war = await open(view({ wars: [{ a: 'Iron Concord', b: 'Cinder Pact', aCss: '#fff', bCss: '#fff', weary: 0.2 }] }));
    expect(war.el.textContent).toContain('at war with');
    expect(war.el.textContent).not.toContain('No wars.');
  });

  it('flies to ships still afloat and to animals still living', async () => {
    const { fixture, button, show } = await open(view());
    const went = vi.fn();
    fixture.componentInstance.visit.subscribe(went);
    await show('Ships');
    button('Black Gull').click();
    expect(went).toHaveBeenLastCalledWith('sea:0');
    expect(button('Salt Devil').disabled).toBe(true);
    await show('Wildlife');
    button('deer').click();
    expect(went).toHaveBeenLastCalledWith('wild:arcane:deer');
    expect(button('wolves').disabled).toBe(true);
  });
});
