import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setWorkflowSwitchInputSchema, workflowSwitchesResponseSchema } from '@open-mercato/cezar-contract';
import { RunStore } from '../runs/store.ts';
import type { RunManager } from '../workflows/run.ts';
import { apiRequest } from './loopback-request.testkit.ts';
import { createApp } from './server.ts';

describe('the workflow switches API', () => {
  let repoRoot: string;
  let dataDir: string;
  let store: RunStore;

  beforeEach(() => {
    repoRoot = mkdtempSync(join(tmpdir(), 'cez-switches-api-'));
    dataDir = join(repoRoot, '.ai/cezar');
    mkdirSync(dataDir, { recursive: true });
    store = RunStore.open(dataDir);
  });
  afterEach(() => {
    store.flush();
    rmSync(repoRoot, { recursive: true, force: true });
  });

  const app = () => createApp({ repoRoot, store, manager: {} as RunManager, version: 'test' });
  const write = (file: string, value: unknown) =>
    writeFileSync(join(dataDir, file), typeof value === 'string' ? value : JSON.stringify(value));
  const read = async () => {
    const res = await apiRequest(app(), '/api/v1/workflow-switches');
    expect(res.status).toBe(200);
    return workflowSwitchesResponseSchema.strict().parse(await res.json());
  };
  const put = (key: string, body: unknown) =>
    apiRequest(app(), `/api/v1/workflow-switches/${encodeURIComponent(key)}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  it('has no switches without a file, and never makes one', async () => {
    expect(await read()).toEqual({ switches: [] });
    expect((await put('pause', { on: true })).status).toBe(404);
    expect(readdirSync(dataDir)).not.toContain('switches.json');
  });

  it('lists labelled switches in label order, then the rest under their keys', async () => {
    write('switches.json', { extra: true, codex: true, pause: false });
    write('switch-labels.json', [
      { key: 'pause', label: 'Pause', help: 'Hold every task', group: 'Flow', alert: true },
      { key: 'gone', label: 'Not in the file' },
      { key: 'codex', label: 'Codex' },
    ]);
    expect(await read()).toEqual({
      switches: [
        { key: 'pause', on: false, label: 'Pause', help: 'Hold every task', group: 'Flow', alert: true },
        { key: 'codex', on: true, label: 'Codex' },
        { key: 'extra', on: true, label: 'extra' },
      ],
    });
  });

  it('ignores a broken label file', async () => {
    write('switches.json', { pause: false });
    write('switch-labels.json', '{ nope');
    expect(await read()).toEqual({ switches: [{ key: 'pause', on: false, label: 'pause' }] });
  });

  it('flips one key and leaves the others and the folder alone', async () => {
    write('switches.json', { pause: false, codex: true });
    const res = await put('pause', setWorkflowSwitchInputSchema.parse({ on: true }));
    expect(res.status).toBe(200);
    expect(workflowSwitchesResponseSchema.parse(await res.json()).switches[0]).toMatchObject({ key: 'pause', on: true });
    expect(JSON.parse(readFileSync(join(dataDir, 'switches.json'), 'utf8'))).toEqual({ pause: true, codex: true });
    expect(readdirSync(dataDir).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('refuses an unknown key, an inherited name and a value that is not a boolean', async () => {
    write('switches.json', { pause: false });
    expect((await put('typo', { on: true })).status).toBe(404);
    expect((await put('constructor', { on: true })).status).toBe(404);
    expect((await put('pause', { on: 'yes' })).status).toBe(400);
    expect(JSON.parse(readFileSync(join(dataDir, 'switches.json'), 'utf8'))).toEqual({ pause: false });
  });

  it('reports a file it cannot use and does not overwrite it', async () => {
    for (const bad of ['{ "pause": tru', '{ "pause": "no" }', '[]']) {
      write('switches.json', bad);
      expect(await read()).toMatchObject({ switches: [], problem: expect.stringContaining('switches.json') });
      expect((await put('pause', { on: true })).status).toBe(409);
      expect(readFileSync(join(dataDir, 'switches.json'), 'utf8')).toBe(bad);
    }
  });
});
