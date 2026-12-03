/**
 * @medicine-wheel/ontology-core — Kinship Edge Vocabulary
 *
 * A governed registry of named, directional kinship edges — the relational
 * replacement for the free-string `relationship_type`. Expressed as DATA,
 * not a class hierarchy: in a kinship graph the structure lives in the edges,
 * and no edge type is a subclass of another. Land, human, spirit, ancestor,
 * future, knowledge — all are connected by edges that read the same on every
 * being they touch.
 *
 * Symmetry:
 *   - 'symmetric'  — the relation reads the same in both directions
 *                    (e.g. `co-emerges-with`); no inverse.
 *   - 'asymmetric' — the relation has a directional reading and declares its
 *                    inverse (e.g. `holds-responsibility-for` ↔ `in-care-of`).
 */

import type { ObligationCategory } from './types';

export type EdgeSymmetry = 'symmetric' | 'asymmetric';

export interface KinshipEdgeType {
  /** Canonical name (kebab-case for kinship edges, RSIS verbs kept as-is). */
  name: string;
  /** Whether the relation reads the same both ways. */
  symmetry: EdgeSymmetry;
  /** For asymmetric edges, the name of the reverse-direction reading. */
  inverse?: string;
  /** Human-readable description of the relational meaning. */
  description: string;
  /** Obligation categories a relation of this type tends to carry. */
  defaultObligations?: ObligationCategory[];
}

/**
 * The canonical kinship-edge registry. The four core kinship edges express
 * non-hierarchical relation; the RSIS verbs are carried here too so the
 * vocabulary has a single governed source (consumed by Cypher generation).
 */
export const KINSHIP_EDGE_TYPES = {
  'tends-to': {
    name: 'tends-to',
    symmetry: 'asymmetric',
    inverse: 'tended-by',
    description: 'One being cares for, nurtures, or maintains another over time.',
    defaultObligations: ['land', 'future'],
  },
  'speaks-with': {
    name: 'speaks-with',
    symmetry: 'symmetric',
    description: 'Two beings are in dialogue — knowledge passes both ways.',
    defaultObligations: ['human'],
  },
  'holds-responsibility-for': {
    name: 'holds-responsibility-for',
    symmetry: 'asymmetric',
    inverse: 'in-care-of',
    description: 'One being carries accountability and obligation toward another.',
    defaultObligations: ['human', 'future'],
  },
  'co-emerges-with': {
    name: 'co-emerges-with',
    symmetry: 'symmetric',
    description: 'Two beings arise together; neither precedes the other.',
    defaultObligations: ['spirit'],
  },
  'reaches-sessions-of': {
    name: 'reaches-sessions-of',
    symmetry: 'asymmetric',
    inverse: 'sessions-reached-by',
    description:
      "One person reaches another person's sessions, at what the relation's grants name: to witness them, or in full. Without this relation, nothing of them is reached.",
    defaultObligations: ['human'],
  },
  // ── RSIS verbs (kept as-is for KuzuDB Cypher back-compat) ──────────────────
  STEWARDS: {
    name: 'STEWARDS',
    symmetry: 'asymmetric',
    inverse: 'stewarded-by',
    description: 'A person tends and takes responsibility for a symbol or place.',
    defaultObligations: ['human'],
  },
  BORN_FROM: {
    name: 'BORN_FROM',
    symmetry: 'asymmetric',
    inverse: 'gave-rise-to',
    description: 'A being emerged from a ceremony, inquiry, or ancestor.',
    defaultObligations: ['spirit'],
  },
  SERVES: {
    name: 'SERVES',
    symmetry: 'asymmetric',
    inverse: 'served-by',
    description: 'A being is in service of an inquiry or purpose.',
    defaultObligations: ['human'],
  },
  GIVES_BACK_TO: {
    name: 'GIVES_BACK_TO',
    symmetry: 'asymmetric',
    inverse: 'receives-from',
    description: 'Reciprocity flow — a being returns value to its source.',
    defaultObligations: ['future'],
  },
  ALIGNED_WITH: {
    name: 'ALIGNED_WITH',
    symmetry: 'symmetric',
    description: 'A being is in directional alignment with another.',
  },
  KINSHIP_OF: {
    name: 'KINSHIP_OF',
    symmetry: 'symmetric',
    description: 'Two hubs hold a kinship relation with one another.',
  },

  // ── Infrastructure edges (§S2) ────────────────────────────────────────────
  // A host, a tenant and a service are already beings here — `land`, `human`,
  // `knowledge`. What had no governed vocabulary was how they hold each other:
  // containment, ordering, and a claim on a scarce slot. Registered here rather
  // than forked into `@medicine-wheel/infra`, so a dependency between two
  // services reads with the same grammar as a dependency between two people.
  'part-of': {
    name: 'part-of',
    symmetry: 'asymmetric',
    inverse: 'has-part',
    description:
      'One being is contained by another and does not stand alone — a service within a tenant, a tenant upon a host.',
    defaultObligations: ['land'],
  },
  'ordered-after': {
    name: 'ordered-after',
    symmetry: 'asymmetric',
    inverse: 'ordered-before',
    description:
      'One being must come into readiness after another. Sequence, not hierarchy: the later does not answer to the earlier, it waits for it.',
    defaultObligations: ['future'],
  },
  'binds-port': {
    name: 'binds-port',
    symmetry: 'asymmetric',
    inverse: 'port-bound-by',
    description:
      'A service claims a scarce slot on a host. Scarcity is the relation: two beings cannot both hold it, so the claim carries an obligation to the land it is made on.',
    defaultObligations: ['land', 'human'],
  },

  // ── Media plan edges (jgwill/medicine-wheel#173) ───────────────────────────
  // How a plan for a piece of media is held and where it came from, before
  // anything renders. See `media-plan.ts`.
  'holds-plan': {
    name: 'holds-plan',
    symmetry: 'asymmetric',
    inverse: 'plan-held-by',
    description:
      'A notebook keeps a plan for a piece of media, an outline or producer notes, one version of what it may make.',
    defaultObligations: ['human'],
  },
  'seeded-from': {
    name: 'seeded-from',
    symmetry: 'asymmetric',
    inverse: 'seed-of',
    description:
      'A new version of a plan was started from a kept one. The earlier version stays as it was, and what people said about it stays with it.',
    defaultObligations: ['future'],
  },

  // ── Developer edges ───────────────────────────────────────────────────────
  // How repositories, the features observed in them and the capabilities of
  // the platform hold each other. Registered here for the reason the
  // infrastructure edges are: a repository mapping never forks the edge
  // vocabulary, and a fork reads with the grammar of every other kinship.
  'forked-from': {
    name: 'forked-from',
    symmetry: 'asymmetric',
    inverse: 'forked-into',
    description:
      'A repository began as a copy of another, often one held by a member of the community. The copy carries an obligation to the work and the people it came from.',
    defaultObligations: ['human'],
  },
  'grew-into': {
    name: 'grew-into',
    symmetry: 'asymmetric',
    inverse: 'grew-from',
    description:
      'What a prototype explored continues in a concrete implementation. The prototype is not replaced: it stays the place where the intent was first seen.',
    defaultObligations: ['future'],
  },
  provides: {
    name: 'provides',
    symmetry: 'asymmetric',
    inverse: 'provided-by',
    description: 'A repository or a running service offers a platform capability to whoever consumes it.',
    defaultObligations: ['human'],
  },
  realizes: {
    name: 'realizes',
    symmetry: 'asymmetric',
    inverse: 'realized-by',
    description: "A feature observed in one repository is that repository's way of giving a platform capability.",
    defaultObligations: ['future'],
  },
  consumes: {
    name: 'consumes',
    symmetry: 'asymmetric',
    inverse: 'consumed-by',
    description:
      'A repository depends on what another publishes — a package, an API, a schema — and moves when it moves.',
    defaultObligations: ['human'],
  },
  // ── Design edges (#151) ───────────────────────────────────────────────────
  'member-of': {
    name: 'member-of',
    symmetry: 'asymmetric',
    inverse: 'has-member',
    description: 'A design system lists this drawing as one of its members.',
  },
  'drawn-by': {
    name: 'drawn-by',
    symmetry: 'asymmetric',
    inverse: 'draws',
    description: 'A capability names the design system whose drawings describe it.',
  },
} as const satisfies Record<string, KinshipEdgeType>;

/** Union of governed kinship-edge names — the value stored on a Relation. */
export type KinshipEdgeName = keyof typeof KINSHIP_EDGE_TYPES;

/** All registered kinship-edge names. */
export const KINSHIP_EDGE_NAMES = Object.keys(KINSHIP_EDGE_TYPES) as KinshipEdgeName[];

/** Look up the metadata for a kinship-edge name. */
export function getKinshipEdgeType(name: string): KinshipEdgeType | undefined {
  return (KINSHIP_EDGE_TYPES as Record<string, KinshipEdgeType>)[name];
}

/** True when `name` is a governed kinship-edge name. */
export function isKinshipEdgeName(name: string): name is KinshipEdgeName {
  return Object.prototype.hasOwnProperty.call(KINSHIP_EDGE_TYPES, name);
}

/**
 * The reverse-direction reading of an edge name. Symmetric edges return their
 * own name; asymmetric edges return their declared inverse (or undefined if a
 * non-registered name is passed).
 */
export function inverseEdge(name: string): string | undefined {
  const edge = getKinshipEdgeType(name);
  if (!edge) return undefined;
  return edge.symmetry === 'symmetric' ? edge.name : edge.inverse;
}
