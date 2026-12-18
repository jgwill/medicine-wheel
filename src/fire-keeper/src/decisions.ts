/**
 * @medicine-wheel/fire-keeper — Human-in-the-Loop Decisions
 *
 * Determines when human involvement is required, manages permission
 * escalation, and triggers circle review processes. The Fire Keeper
 * decides autonomously except at defined decision points.
 */

import type {
  FireKeeperContext,
  PermissionTier,
  DecisionPointType,
  DecisionPoint,
} from './types.js';
import type { HumanNeededMessage } from './messages.js';

// ── Permission Tier Ordering ────────────────────────────────────────────────

const TIER_ORDER: PermissionTier[] = ['observe', 'analyze', 'propose', 'act'];

/** Tiers that require human approval */
const HUMAN_REQUIRED_TIERS: PermissionTier[] = ['act'];

// ── Human Decision Detection ────────────────────────────────────────────────

/** Result of checking whether human involvement is needed */
export interface HumanDecisionResult {
  /** Whether human involvement is required */
  needed: boolean;
  /** Which decision point was triggered, if any */
  decisionType: DecisionPointType | null;
  /** Reason human involvement is needed */
  reason: string | null;
}

/**
 * Determine if a human decision is required given the current context.
 * Checks trajectory confidence, value divergence, and decision point triggers.
 * @param context - Current Fire Keeper context
 * @param decisionPoints - Configured decision points to check
 * @param trajectoryThreshold - Minimum acceptable trajectory confidence (default: 0.65)
 */
export function humanNeeded(
  context: FireKeeperContext,
  decisionPoints: DecisionPoint[],
  trajectoryThreshold: number = 0.65,
): HumanDecisionResult {
  // Check trajectory confidence
  const history = context.ceremonyState.trajectoryHistory;
  if (history.length > 0) {
    const latest = history[history.length - 1];
    if (latest.confidence < trajectoryThreshold) {
      return {
        needed: true,
        decisionType: 'value-conflict',
        reason: `Trajectory confidence (${latest.confidence}) below threshold (${trajectoryThreshold})`,
      };
    }
  }

  // Check configured decision points
  for (const dp of decisionPoints) {
    if (dp.requiresHuman && dp.trigger(context)) {
      return {
        needed: true,
        decisionType: dp.type,
        reason: `Decision point triggered: ${dp.type}`,
      };
    }
  }

  return { needed: false, decisionType: null, reason: null };
}

// ── Permission Escalation ───────────────────────────────────────────────────

/** Result of a permission escalation request */
export interface EscalationResult {
  /** Whether escalation is allowed */
  allowed: boolean;
  /** Whether human approval is required for this escalation */
  humanRequired: boolean;
  /** The tier being escalated from */
  fromTier: PermissionTier;
  /** The tier being escalated to */
  toTier: PermissionTier;
  /** Reason for the decision */
  reason: string;
  /** Present when act facts were given: the act is the owner's own, or another person's (#207) */
  whoseAct?: WhoseAct;
  /** Present when act facts were given: the one person to ask, or null when nobody is asked */
  askOf?: string | null;
  /** Present when act facts were given: tell the owner what was done instead of asking */
  notify?: boolean;
  /** Present when act facts were given: the id a ruling on this decision is kept beside */
  decisionId?: string;
}

/** Whether an act belongs to the person it is done for, or to another person */
export type WhoseAct = 'own' | 'another';

/**
 * What is known about an act before anyone is asked about it (#207).
 * Asking a person is for acts that are theirs to decide. An act done for
 * the owner of the place it lands in, or one the owner already put out,
 * is told to them, not asked of them.
 */
export interface ActFacts {
  /** The person the place belongs to: the repository, branch, words or decision the act lands in */
  owner: string;
  /** The person the act is done for: the one acting, or the person whose agent seat acts */
  actingFor: string;
  /** Whether the owner already pushed, published or said this work */
  alreadyOut?: boolean;
  /** The caller's own id for this decision; one is made when absent */
  decisionId?: string;
}

function samePerson(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function newDecisionId(): string {
  return `fk-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Decide an escalation to the act tier from whose act it is (#207).
 * - The owner's own act: act, and tell them what went out.
 * - Another person's act that they already put out: act, and tell them.
 * - Another person's act not yet out: ask that person, and nobody else.
 */
function escalationByOwnership(
  currentTier: PermissionTier,
  requestedAction: PermissionTier,
  act: ActFacts,
): EscalationResult {
  const whoseAct: WhoseAct = samePerson(act.owner, act.actingFor) ? 'own' : 'another';
  const decisionId = act.decisionId ?? newDecisionId();
  const base = { fromTier: currentTier, toTier: requestedAction, whoseAct, decisionId };

  if (whoseAct === 'own') {
    return {
      ...base,
      allowed: true,
      humanRequired: false,
      askOf: null,
      notify: true,
      reason: `The act is ${act.owner}'s own, done for them: act, and tell them what went out`,
    };
  }
  if (act.alreadyOut === true) {
    return {
      ...base,
      allowed: true,
      humanRequired: false,
      askOf: null,
      notify: true,
      reason: `${act.owner} already put this work out: act, and tell them`,
    };
  }
  return {
    ...base,
    allowed: false,
    humanRequired: true,
    askOf: act.owner,
    notify: false,
    reason: `The act belongs to ${act.owner}: ask ${act.owner}`,
  };
}

/**
 * Evaluate a permission escalation request.
 * Without act facts, the 'act' tier always requires human approval, as in 0.32.0.
 * With act facts, a request for the 'act' tier is decided by whose act it is
 * and whether the work is already out (#207); other tiers are unchanged.
 * @param currentTier - Agent's current permission tier
 * @param requestedAction - The action the agent wants to perform
 * @param act - Optional: whose act it is and whether the work is already out
 */
export function permissionEscalation(
  currentTier: PermissionTier,
  requestedAction: PermissionTier,
  act?: ActFacts,
): EscalationResult {
  if (act && requestedAction === 'act') {
    return escalationByOwnership(currentTier, requestedAction, act);
  }

  const currentIdx = TIER_ORDER.indexOf(currentTier);
  const requestedIdx = TIER_ORDER.indexOf(requestedAction);

  if (requestedIdx <= currentIdx) {
    return {
      allowed: true,
      humanRequired: false,
      fromTier: currentTier,
      toTier: requestedAction,
      reason: 'Requested action is within current permission tier',
    };
  }

  const humanRequired = HUMAN_REQUIRED_TIERS.includes(requestedAction);

  return {
    allowed: !humanRequired,
    humanRequired,
    fromTier: currentTier,
    toTier: requestedAction,
    reason: humanRequired
      ? `Escalation to '${requestedAction}' tier requires human approval`
      : `Escalation from '${currentTier}' to '${requestedAction}' permitted`,
  };
}

// ── Circle Review ───────────────────────────────────────────────────────────

/** Result of a circle review check */
export interface CircleReviewResult {
  /** Whether a circle review should be triggered */
  reviewNeeded: boolean;
  /** The human.needed message to send, if review is needed */
  message: HumanNeededMessage | null;
}

/**
 * Trigger a circle review process when an ImportanceUnit reaches
 * circle completion (all four quadrants visited). Human must confirm
 * before the unit can be archived or pruned.
 * @param context - Current Fire Keeper context
 */
export function circleReview(context: FireKeeperContext): CircleReviewResult {
  const milestones = context.ceremonyState.relationalMilestones;
  const completeMilestones = milestones.filter(
    (m) =>
      m.quadrantsTouched.length >= m.quadrantsRequired.length &&
      !m.complete,
  );

  if (completeMilestones.length === 0) {
    return { reviewNeeded: false, message: null };
  }

  const milestone = completeMilestones[0];
  const requestId = `review-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

  return {
    reviewNeeded: true,
    message: {
      type: 'human.needed',
      payload: {
        requestId,
        reason: `Relational circle complete: "${milestone.milestone}" — all quadrants visited`,
        decisionType: 'circle-completion-review',
        context: {
          unitId: context.unitId,
          summary: `Milestone "${milestone.milestone}" has touched all required quadrants: ${milestone.quadrantsTouched.join(', ')}. Human confirmation needed before archival.`,
          options: ['approve-archive', 'request-deepening', 'continue-tending'],
        },
        suggestedModality: 'protocol',
      },
    },
  };
}
