import express from 'express';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { universe } from '../testing/universe';
import { universeApi } from './api';

describe('universe API', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aetherfall-'));
  const file = join(dir, 'universe.json');
  const api = universeApi(file);
  const server = express().use('/api', api.router).listen(0);
  const post = (path: string, body: unknown) =>
    fetch(`http://localhost:${(server.address() as AddressInfo).port}/api${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const simTime = () => JSON.parse(readFileSync(file, 'utf8')).simTime;

  afterAll(async () => {
    api.close();
    await new Promise((done) => server.close(done));
    rmSync(dir, { recursive: true, force: true });
  });

  it('takes the last moments of a closed page, but only if they follow on from the newest save', async () => {
    expect((await post('/universe', universe({ simTime: 1000 }))).status).toBe(204);
    expect((await post('/universe?after=900', universe({ simTime: 5000 }))).status).toBe(200);
    expect((await post('/universe?after=1000', universe({ simTime: 990 }))).status).toBe(200);
    expect(simTime()).toBe(1000);
    expect((await post('/universe?after=1000', universe({ simTime: 1015 }))).status).toBe(204);
    expect(simTime()).toBe(1015);
    // Handed in twice, it changes nothing.
    expect((await post('/universe?after=1000', universe({ simTime: 1015 }))).status).toBe(200);
  });
});
