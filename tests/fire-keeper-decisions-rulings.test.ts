/**
 * jgwill/medicine-wheel#207: the keeper asks only the person an act belongs to,
 * and keeps each answer as a ruling beside the decision it judged
 * (Jev study S5, miadi-chronicle://564).
 */

import { describe, expect, it } from 'vitest';
import {
  permissionEscalation,
  RulingsStore,
  createRuling,
  rulingToLine,
  parseRulings,
  RULINGS_TO_CALIBRATE,
} from '@medicine-wheel/fire-keeper';

describe('permissionEscalation without act facts (0.32.0 behaviour)', () => {
  it('still requires a person for the act tier', () => {
    const r = permissionEscalation('propose', 'act');
    expect(r.allowed).toBe(false);
    expect(r.humanRequired).toBe(true);
    expect(r.whoseAct).toBeUndefined();
    expect(r.askOf).toBeUndefined();
  });

  it('still allows a request within the current tier', () => {
    expect(permissionEscalation('analyze', 'observe').allowed).toBe(true);
  });
});

describe('permissionEscalation knows whose act it is (#207)', () => {
  it('lets the owner\'s own act go, with a notice', () => {
    const r = permissionEscalation('propose', 'act', { owner: 'Jerry', actingFor: 'jerry' });
    expect(r.whoseAct).toBe('own');
    expect(r.allowed).toBe(true);
    expect(r.humanRequired).toBe(false);
    expect(r.askOf).toBeNull();
    expect(r.notify).toBe(true);
    expect(r.decisionId).toMatch(/^fk-/);
  });

  it('lets another person\'s work that is already out go, with a notice', () => {
    const r = permissionEscalation('propose', 'act', { owner: 'Jerry', actingFor: 'Mia', alreadyOut: true });
    expect(r.whoseAct).toBe('another');
    expect(r.allowed).toBe(true);
    expect(r.notify).toBe(true);
    expect(r.askOf).toBeNull();
  });

  it('asks the owner, and only the owner, when the act is theirs and not yet out', () => {
    const r = permissionEscalation('act', 'act', { owner: 'Sugi', actingFor: 'Mia', decisionId: 'd-1' });
    expect(r.allowed).toBe(false);
    expect(r.humanRequired).toBe(true);
    expect(r.askOf).toBe('Sugi');
    expect(r.notify).toBe(false);
    expect(r.decisionId).toBe('d-1');
  });

  it('leaves tiers below act as they were', () => {
    const r = permissionEscalation('observe', 'propose', { owner: 'Sugi', actingFor: 'Mia' });
    expect(r.allowed).toBe(true);
    expect(r.whoseAct).toBeUndefined();
  });
});

describe('rulings are kept beside the decision they judged (Jev study S5)', () => {
  it('refuses a ruling with no person or no words', () => {
    const base = { decisionId: 'd-1', class: 'permission-escalation', verdict: 'act' as const, source: 'spoken' as const };
    expect(() => createRuling({ ...base, by: '', words: 'go' })).toThrow(/person/);
    expect(() => createRuling({ ...base, by: 'Jerry', words: '' })).toThrow(/verbatim/);
    expect(createRuling({ ...base, source: 'thumb', by: 'Jerry', words: '' }).words).toBe('');
  });

  it('finds the standing ruling on a decision', () => {
    const store = new RulingsStore();
    store.record({ decisionId: 'd-1', class: 'permission-escalation', verdict: 'hold', words: 'wait', source: 'spoken', by: 'Jerry' });
    store.record({ decisionId: 'd-1', class: 'permission-escalation', verdict: 'act', words: 'push it and tell me', source: 'question-box', by: 'Jerry', judged: 'briefs/4' });
    expect(store.forDecision('d-1')).toHaveLength(2);
    expect(store.standing('d-1')?.verdict).toBe('act');
    expect(store.standing('d-1')?.judged).toBe('briefs/4');
    expect(store.standing('missing')).toBeNull();
  });

  it('round-trips through a ledger that also holds decision lines', () => {
    const ruling = createRuling({ decisionId: 'd-2', class: 'permission-escalation', verdict: 'no', words: 'not yet', source: 'circle-turn', by: 'Sugi', decided: 'ask', at: '2026-12-17T00:00:00.000Z' });
    const ledger = `{"kind":"decision","id":"d-2"}\nnot json\n${rulingToLine(ruling)}`;
    expect(parseRulings(ledger)).toEqual([ruling]);
  });

  it('reports agreement once a class holds twenty counted rulings', () => {
    const store = new RulingsStore();
    for (let i = 0; i < RULINGS_TO_CALIBRATE; i++) {
      store.record({
        decisionId: `d-${i}`, class: 'permission-escalation', verdict: i < 18 ? 'act' : 'hold',
        words: 'answer', source: 'spoken', by: 'Guillaume', decided: 'act',
      });
      if (i === RULINGS_TO_CALIBRATE - 2) expect(store.agreement('permission-escalation').ready).toBe(false);
    }
    const a = store.agreement('permission-escalation');
    expect(a).toMatchObject({ counted: 20, agreed: 18, ready: true });
    expect(a.rate).toBeCloseTo(0.9);
    expect(store.countByClass()).toEqual({ 'permission-escalation': 20 });
  });
});
