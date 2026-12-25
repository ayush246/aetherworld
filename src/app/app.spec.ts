import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { App } from './app';
import { WorldStore } from './world/world-store';

describe('App', () => {
  const open = vi.fn(() => () => undefined);
  beforeEach(() => {
    open.mockClear();
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '', pathMatch: 'full', children: [] }, { path: 'stats', children: [] }])] });
    vi.spyOn(TestBed.inject(WorldStore), 'open').mockImplementation(open);
  });

  it('shows the title', async () => {
    const f = TestBed.createComponent(App);
    await f.whenStable();
    expect((f.nativeElement as HTMLElement).querySelector('h1')?.textContent).toContain('AETHERFALL');
  });

  it('keeps one world going behind the pages, and starts none for a page opened by itself', async () => {
    const harness = await RouterTestingHarness.create('/stats');
    const f = TestBed.createComponent(App);
    await f.whenStable();
    const world = () => (f.nativeElement as HTMLElement).querySelector('app-world');
    expect(world()).toBeNull();
    await harness.navigateByUrl('/');
    await f.whenStable();
    const first = world();
    expect(first).not.toBeNull();
    await harness.navigateByUrl('/stats');
    await f.whenStable();
    expect(world()).toBe(first);
    expect((first as HTMLElement).inert).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
  });
});
