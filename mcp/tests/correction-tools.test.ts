/**
 * The correction tools (rispecs/record-corrections.spec.md, #200). They go to a
 * wheel server's /api/corrections. `fetch` is stubbed and MW_API_URL names no
 * real host: on this machine the shell's MW_API_URL is the live chronicle
 * wheel, and a test must never correct a record there.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { correctionTools } from '../src/tools/corrections';

const originalApiUrl = process.env.MW_API_URL;
const seen: Array<{ method: string; url: string; body?: unknown }> = [];

const call = (name: string, args: unknown) => {
  const tool = correctionTools.find((t) => t.name === name);
  if (!tool) throw new Error(`tool ${name} is not registered`);
  return tool.handler(args);
};

beforeEach(() => {
  seen.length = 0;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    seen.push({ method: init?.method ?? 'GET', url, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body));
      if (body.by === 'node:human:nobody') return new Response(JSON.stringify({ error: 'by names no person on this wheel' }), { status: 403 });
      return new Response(JSON.stringify({ success: true, correction: { id: `${body.kind}:${body.target_id}/c1`, ...body }, current: { id: body.target_id }, retracted: body.action === 'retract' }), { status: 201 });
    }
    return new Response(JSON.stringify({ kind: 'participation', target_id: 'cer/p1', original: {}, current: {}, retracted: false, corrections: [] }), { status: 200 });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (originalApiUrl === undefined) delete process.env.MW_API_URL;
  else process.env.MW_API_URL = originalApiUrl;
});

const retract = { kind: 'participation', target_id: 'cer/p1', action: 'retract', by: 'node:human:admin', reason: 'Written by a test run' };

describe('correct_record and read_record_history (#200)', () => {
  it('write nothing without a wheel server, and say why', async () => {
    delete process.env.MW_API_URL;
    const answer = await call('correct_record', retract);
    expect(answer).toMatchObject({ status: 'error' });
    expect(answer.message).toMatch(/MW_API_URL is not set/);
    expect((await call('read_record_history', { kind: 'participation', target_id: 'cer/p1' })).status).toBe('error');
    expect(seen).toEqual([]);
  });

  it('refuse a malformed correction before reaching the wheel', async () => {
    process.env.MW_API_URL = 'http://wheel.test/';
    expect((await call('correct_record', { ...retract, reason: '' })).status).toBe('error');
    const identity = await call('correct_record', { ...retract, action: 'replace', replacement: { ceremony_id: 'other' } });
    expect(identity.issues.join(' ')).toMatch(/never replaced/);
    expect(seen).toEqual([]);
  });

  it('post the correction to /api/corrections and carry the wheel refusal back', async () => {
    process.env.MW_API_URL = 'http://wheel.test/';
    const answer = await call('correct_record', retract);
    expect(answer).toMatchObject({ status: 'retract', correction: { id: 'participation:cer/p1/c1' }, retracted: true });
    expect(seen[0]).toMatchObject({ method: 'POST', url: 'http://wheel.test/api/corrections', body: retract });

    const refused = await call('correct_record', { ...retract, by: 'node:human:nobody' });
    expect(refused).toMatchObject({ status: 'error', http_status: 403, message: 'by names no person on this wheel' });
  });

  it('read a history by kind and target id', async () => {
    process.env.MW_API_URL = 'http://wheel.test';
    const history = await call('read_record_history', { kind: 'participation', target_id: 'cer/p1' });
    expect(history).toMatchObject({ target_id: 'cer/p1', corrections: [] });
    expect(seen[0].url).toBe('http://wheel.test/api/corrections?kind=participation&target_id=cer%2Fp1');
    expect((await call('read_record_history', { target_id: 'cer/p1' })).status).toBe('error');
  });
});
