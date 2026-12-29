/**
 * The mark tools (rispecs/wheel-marks.spec.md, #218). They go to a wheel
 * server's /api/marks. `fetch` is stubbed and MW_API_URL names no real host: on
 * this machine the shell's MW_API_URL is the live chronicle wheel, and a test
 * must never leave a mark there.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allTools } from '../src/all-tools';
import { markTools } from '../src/tools/marks';

const originalApiUrl = process.env.MW_API_URL;
const seen: Array<{ method: string; url: string; body?: any }> = [];
let failOn: string | null = null;

const call = (name: string, args: unknown): Promise<any> => markTools.find((t) => t.name === name)!.handler(args) as Promise<any>;

beforeEach(() => {
  seen.length = 0;
  failOn = null;
  process.env.MW_API_URL = 'http://wheel.test/';
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    seen.push({ method: init?.method ?? 'GET', url: String(input), ...(body ? { body } : {}) });
    if (body?.act && body.act === failOn) return new Response(JSON.stringify({ error: 'the disk is full' }), { status: 500 });
    if (body?.mark_id === 'mark:none') return new Response(JSON.stringify({ error: 'No mark mark:none on this wheel' }), { status: 404 });
    if (body) return new Response(JSON.stringify({ success: true, mark: { id: body.mark_id ?? 'mark:new', last: body.act } }), { status: 201 });
    return new Response(JSON.stringify({ marks: [], count: 0 }), { status: 200 });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  if (originalApiUrl === undefined) delete process.env.MW_API_URL;
  else process.env.MW_API_URL = originalApiUrl;
});

describe('the wheel mark tools (#218)', () => {
  it('are in the registry both transports serve', () => {
    for (const { name } of markTools) expect(allTools.filter((t) => t.name === name)).toHaveLength(1);
  });

  it('read what waits on an agent unless asked for more', async () => {
    await call('read_wheel_marks', {});
    await call('read_wheel_marks', { all: true });
    await call('read_wheel_marks', { status: 'resolved', element: 'being:a b' });
    await call('read_wheel_marks', { mark_id: 'mark:1' });
    expect(seen.map((s) => s.url.replace('http://wheel.test/api/marks?', ''))).toEqual(['waiting_on=agent', '', 'status=resolved&element=being%3Aa+b', 'id=mark%3A1']);
  });

  it('answer as an agent, and resolve in a second entry', async () => {
    const answer = await call('answer_wheel_mark', { mark_id: 'mark:1', text: 'Done', resolve: true, as: 'Mia', as_id: 'node:agent:mia' });
    expect(answer).toMatchObject({ status: 'resolved', mark: { last: 'resolve' } });
    expect(seen.map((s) => s.body.act)).toEqual(['reply', 'resolve']);
    expect(seen[0].body).toMatchObject({ mark_id: 'mark:1', text: 'Done', author: { id: 'node:agent:mia', name: 'Mia', role: 'agent' } });
  });

  it('say that the words are written when only the resolution failed', async () => {
    failOn = 'resolve';
    expect(await call('answer_wheel_mark', { mark_id: 'mark:1', text: 'Done', resolve: true, as: 'Mia' })).toMatchObject({
      status: 'answered', not_resolved: 'the disk is full',
    });
  });

  it('leave a mark at a place, and carry a refusal back', async () => {
    expect(await call('leave_wheel_mark', { text: 'Is this still true?', elements: ['being:a'], kind: 'question', as: 'Mia' })).toMatchObject({ status: 'left' });
    expect(seen[0].body).toMatchObject({ act: 'mark', kind: 'question', elements: ['being:a'], author: { id: 'agent', role: 'agent' } });
    expect(await call('answer_wheel_mark', { mark_id: 'mark:none', text: 'x', as: 'Mia' })).toMatchObject({ status: 'error', http_status: 404 });
  });

  it('refuse a malformed entry before reaching the wheel, and write nothing without one', async () => {
    expect((await call('answer_wheel_mark', { mark_id: 'mark:1', as: 'Mia' })).status).toBe('error');
    expect((await call('answer_wheel_mark', { mark_id: 'mark:1', text: 'x' })).status).toBe('error');
    expect((await call('leave_wheel_mark', { text: 'x', elements: [], as: 'Mia' })).status).toBe('error');
    expect((await call('leave_wheel_mark', { text: 'x', elements: ['a'], as: 'Mia' })).status).toBe('error');
    delete process.env.MW_API_URL;
    expect((await call('leave_wheel_mark', { text: 'x', elements: ['being:a'], as: 'Mia' })).message).toMatch(/MW_API_URL is not set/);
    expect((await call('read_wheel_marks', {})).status).toBe('error');
    expect(seen).toEqual([]);
  });
});
