/**
 * @medicine-wheel/ontology-core — the vocabularies as documents
 *
 * The governed vocabularies a consumer reads without building TypeScript:
 * jgwill/miadi-orchestration-kit is markdown, JSON, bash and plugins
 * (Episode 592, recommendation K2). The package build writes each document
 * below to `dist/vocabularies/<name>.json` from this source, with the
 * package's version, and publishes them as
 * `@medicine-wheel/ontology-core/vocabularies/<name>.json`. A test fails when
 * a written copy differs from this source.
 */

import { CEREMONY_ICONS, CEREMONY_TYPES } from './constants';
import { WORK_KINDS } from './work-kinds';
import { PARTICIPATION_ORIGINS, PARTICIPATION_ROLES } from './participation';

export const VOCABULARY_NAMES = [
  'ceremony-forms',
  'work-kinds',
  'participation-roles',
  'participation-origins',
] as const;

export type VocabularyName = (typeof VOCABULARY_NAMES)[number];

export interface VocabularyDocument {
  vocabulary: VocabularyName;
  /** What the names are, and where they are stored. */
  description: string;
  /** The TypeScript export the document is written from. */
  source: string;
  entries: Array<Record<string, unknown>>;
}

/** Every vocabulary document, built from the TypeScript source. */
export function vocabularyDocuments(): Record<VocabularyName, VocabularyDocument> {
  return {
    'ceremony-forms': {
      vocabulary: 'ceremony-forms',
      description: "The forms of a ceremony, stored on CeremonyLog.type.",
      source: 'CEREMONY_TYPES, CEREMONY_ICONS',
      entries: CEREMONY_TYPES.map((name) => ({ name, icon: CEREMONY_ICONS[name] })),
    },
    'work-kinds': {
      vocabulary: 'work-kinds',
      description:
        'The kinds of work a ceremony holds, stored on CeremonyLog.work_kind. A kind is added by a person through a circle and released as a minor version.',
      source: 'WORK_KINDS',
      entries: Object.values(WORK_KINDS).map((kind) => ({
        name: kind.name,
        description: kind.description,
        forms: [...kind.forms],
        roles: [...kind.roles],
      })),
    },
    'participation-roles': {
      vocabulary: 'participation-roles',
      description: 'What a session does in the ceremony it takes part in, stored on Participation.role.',
      source: 'PARTICIPATION_ROLES',
      entries: Object.values(PARTICIPATION_ROLES).map((role) => ({ ...role })),
    },
    'participation-origins': {
      vocabulary: 'participation-origins',
      description: 'How a session came to take part in a ceremony, stored on Participation.origin.',
      source: 'PARTICIPATION_ORIGINS',
      entries: Object.values(PARTICIPATION_ORIGINS).map((origin) => ({ ...origin })),
    },
  };
}
