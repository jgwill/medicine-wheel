/**
 * The shared structural tension chart contract, one import.
 * jgwill/medicine-wheel#199, Phase 1.
 *
 *   import { parseStore, getWork, ENTITY_TYPES } from '@medicine-wheel/ontology-core/stc-contract';
 *
 * From the package root the same names are under the `stc` namespace
 * (`import { stc } from '@medicine-wheel/ontology-core'`), because several of them
 * (`ActionStep`-like names, `isObject`) would otherwise meet the root's own exports.
 *
 * - ./stc-records  the records, naming, classification, reading and lifecycle (COAIA's dialect)
 * - ./stc-schemas  their runtime schemas and a store check
 * - ./stc-wheel    the wheel's chart document mapped onto the records and back
 */

export * from './stc-records';
export * from './stc-schemas';
export * from './stc-wheel';
