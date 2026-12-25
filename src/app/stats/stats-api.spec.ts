import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StatsApi } from './stats-api';

class FakeStream extends EventTarget {
  static all: FakeStream[] = [];
  open = true;
  constructor() {
    super();
    FakeStream.all.push(this);
  }
  close(): void {
    this.open = false;
  }
}
const streaming = () => FakeStream.all.filter((s) => s.open).length;
const pageshow = (persisted: boolean) => window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));

describe('StatsApi live updates', () => {
  beforeEach(() => {
    FakeStream.all = [];
    vi.stubGlobal('EventSource', FakeStream);
    TestBed.configureTestingModule({ providers: [StatsApi, provideHttpClient(), provideHttpClientTesting()] });
    TestBed.inject(StatsApi);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('lets go of the stream when the page is left, and takes it up again on the way back', () => {
    expect(streaming()).toBe(1);
    window.dispatchEvent(new Event('pagehide'));
    expect(streaming()).toBe(0);
    pageshow(true);
    expect(streaming()).toBe(1);
  });

  it('does not listen twice when a page is first shown', () => {
    pageshow(false);
    expect(FakeStream.all.length).toBe(1);
  });

  it('stops for good once the statistics are closed', () => {
    TestBed.resetTestingModule();
    pageshow(true);
    expect(streaming()).toBe(0);
  });
});
