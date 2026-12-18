/**
 * @medicine-wheel/fire-keeper — Rulings
 *
 * A person's answer to a decision, kept beside the decision it judged (#207).
 * The shape follows the Factory's Jev study, step S5 (miadi-chronicle://564,
 * jev-study-261026.md): a verdict, the person's words verbatim, a typed
 * source, and the draft or card judged. After twenty rulings in a class, the
 * rate at which the keeper agreed with the person can be reported, so a bar
 * is set from people's answers rather than assumed.
 *
 * Lines are written as JSONL in the shape the Factory's decision ledgers
 * already use (`kind: "ruling"`, `decision_id`), so a ruling can sit in the
 * same file as the decision it answers. This module reads and writes text;
 * where the file lives is the caller's choice.
 */

/** What the person ruled (Jev study S5) */
export type RulingVerdict = 'act' | 'hold' | 'deepen' | 'return' | 'defer' | 'no';

/** How the answer reached the record (Jev study S5) */
export type RulingSource = 'question-box' | 'spoken' | 'circle-turn' | 'thumb';

/** What the decision itself answered, so agreement can be counted */
export type DecidedOutcome = 'act' | 'ask';

/** The verdicts a ruling may carry */
export const RULING_VERDICTS: readonly RulingVerdict[] = ['act', 'hold', 'deepen', 'return', 'defer', 'no'];

/** The sources a ruling may come from */
export const RULING_SOURCES: readonly RulingSource[] = ['question-box', 'spoken', 'circle-turn', 'thumb'];

/** Rulings in one class before agreement is reported (Jev study S5) */
export const RULINGS_TO_CALIBRATE = 20;

/** A person's answer on one decision, kept beside it */
export interface Ruling {
  kind: 'ruling';
  /** The decision this ruling judged */
  decision_id: string;
  /** The class of decision, e.g. 'permission-escalation' */
  class: string;
  verdict: RulingVerdict;
  /** The person's words, verbatim. Empty only for a thumb */
  words: string;
  source: RulingSource;
  /** The person who ruled. A ruling is a person's, never a computed step */
  by: string;
  /** The draft or card the person judged, when there is one */
  judged: string | null;
  /** What the decision answered, when known */
  decided: DecidedOutcome | null;
  /** ISO timestamp */
  at: string;
}

/** What a caller gives to record a ruling */
export interface RulingInput {
  decisionId: string;
  class: string;
  verdict: RulingVerdict;
  words: string;
  source: RulingSource;
  by: string;
  judged?: string | null;
  decided?: DecidedOutcome | null;
  at?: string;
}

/** Agreement between the keeper's decisions and the people's rulings in one class */
export interface RulingAgreement {
  class: string;
  /** Rulings in the class that name what the decision answered */
  counted: number;
  /** Of those, how many the person's verdict agreed with */
  agreed: number;
  /** agreed / counted, or null when nothing is counted */
  rate: number | null;
  /** Whether the class holds enough rulings to report a bar */
  ready: boolean;
}

/**
 * Make a ruling record, refusing one that a person did not give.
 * @throws when `by` is empty, the verdict or source is unknown, or the words
 *   are empty for anything but a thumb
 */
export function createRuling(input: RulingInput): Ruling {
  if (!input.decisionId?.trim()) throw new Error('A ruling names the decision it judged');
  if (!input.by?.trim()) throw new Error('A ruling names the person who ruled');
  if (!RULING_VERDICTS.includes(input.verdict)) throw new Error(`Unknown verdict: ${input.verdict}`);
  if (!RULING_SOURCES.includes(input.source)) throw new Error(`Unknown source: ${input.source}`);
  if (input.source !== 'thumb' && !input.words?.trim()) {
    throw new Error('A ruling keeps the person\'s words verbatim; only a thumb comes without words');
  }
  return {
    kind: 'ruling',
    decision_id: input.decisionId,
    class: input.class,
    verdict: input.verdict,
    words: input.words ?? '',
    source: input.source,
    by: input.by,
    judged: input.judged ?? null,
    decided: input.decided ?? null,
    at: input.at ?? new Date().toISOString(),
  };
}

/** One JSONL line for a ruling, ending with a newline */
export function rulingToLine(ruling: Ruling): string {
  return `${JSON.stringify(ruling)}\n`;
}

/**
 * Read the rulings out of a ledger's text. Lines of other kinds (the
 * decisions the rulings sit beside) and lines that do not parse are skipped.
 */
export function parseRulings(text: string): Ruling[] {
  const out: Ruling[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      continue;
    }
    const r = value as Partial<Ruling>;
    if (r && r.kind === 'ruling' && typeof r.decision_id === 'string' && typeof r.by === 'string') {
      out.push({
        kind: 'ruling',
        decision_id: r.decision_id,
        class: r.class ?? '',
        verdict: r.verdict as RulingVerdict,
        words: r.words ?? '',
        source: r.source as RulingSource,
        by: r.by,
        judged: r.judged ?? null,
        decided: r.decided ?? null,
        at: r.at ?? '',
      });
    }
  }
  return out;
}

/** Whether a verdict agrees with what the decision answered */
function agrees(decided: DecidedOutcome, verdict: RulingVerdict): boolean {
  return decided === 'act' ? verdict === 'act' : verdict !== 'act';
}

/**
 * Rulings kept beside the decisions they judged. Holds them in memory; the
 * caller appends `rulingToLine` to its ledger and loads it with `parseRulings`.
 */
export class RulingsStore {
  private readonly rulings: Ruling[];

  constructor(rulings: Ruling[] = []) {
    this.rulings = [...rulings];
  }

  /** Record a person's ruling and return it */
  record(input: RulingInput): Ruling {
    const ruling = createRuling(input);
    this.rulings.push(ruling);
    return ruling;
  }

  /** Every ruling, in the order recorded */
  all(): Ruling[] {
    return [...this.rulings];
  }

  /** The rulings on one decision, in the order recorded */
  forDecision(decisionId: string): Ruling[] {
    return this.rulings.filter((r) => r.decision_id === decisionId);
  }

  /** The last ruling on one decision, which is the one that stands */
  standing(decisionId: string): Ruling | null {
    const found = this.forDecision(decisionId);
    return found.length > 0 ? found[found.length - 1] : null;
  }

  /** How many rulings each class holds */
  countByClass(): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const r of this.rulings) counts[r.class] = (counts[r.class] ?? 0) + 1;
    return counts;
  }

  /**
   * How often the keeper's decisions agreed with the people's rulings in a
   * class. `ready` once the class holds RULINGS_TO_CALIBRATE counted rulings.
   */
  agreement(cls: string, bar: number = RULINGS_TO_CALIBRATE): RulingAgreement {
    const counted = this.rulings.filter((r) => r.class === cls && r.decided !== null);
    const agreed = counted.filter((r) => agrees(r.decided as DecidedOutcome, r.verdict)).length;
    return {
      class: cls,
      counted: counted.length,
      agreed,
      rate: counted.length > 0 ? agreed / counted.length : null,
      ready: counted.length >= bar,
    };
  }
}
