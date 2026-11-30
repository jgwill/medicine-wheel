/**
 * @medicine-wheel/developer-repository-mapping
 *
 * Repository mapping for the Medicine Wheel Developer Suite: the rows an
 * owner hub (`<owner>/<owner>/.miadi/repository-mapping/`) holds, the
 * lifecycle state machine, the comparison of a declared lifecycle with git,
 * the meta mapping that reads several hubs without copying them, and the
 * projection of a mapping into wheel nodes and edges.
 *
 * Consumes `@medicine-wheel/capabilities` (a feature realizes a capability,
 * every row carries its attribution) and `@medicine-wheel/ontology-core`
 * (`DEVELOPER_ENTITY_BINDING`, the developer kinship edges).
 *
 * This entry point is pure. File, git and HTTP access live in
 * `@medicine-wheel/developer-repository-mapping/node`, and the `mw-repomap`
 * CLI is built on that.
 *
 * Spec: rispecs/developer-suite/repository-mapping/ in jgwill/medicine-wheel.
 *
 * @packageDocumentation
 */

// ── Types ───────────────────────────────────────────────────────────────────
export type {
  Lifecycle,
  LifecycleEvent,
  Origin,
  ActivityClass,
  LifecycleDrift,
  ActivityReading,
  RepositoryFacet,
  FeatureFacet,
  DeveloperEdgeName,
  RelationRow,
  OwnerRegistration,
  MappingManifest,
  RepositoryMapping,
  MappingIssue,
} from './types';

export { MAPPING_DIR, MAPPING_FILES, MAPPING_SCHEMA, PROTOTYPE_CORE_FEATURES } from './types';

// ── Ids ─────────────────────────────────────────────────────────────────────
export {
  REPOSITORY_ID,
  FEATURE_ID,
  RESEARCH_FIELD_ID,
  PROTOTYPE_ID,
  repositoryNodeId,
  parseRepositoryNodeId,
  toRepositoryNodeId,
  featureNodeId,
  featureRepository,
  repositoryUrl,
  parseGithubRemote,
} from './ids';

// ── Zod schemas ─────────────────────────────────────────────────────────────
export {
  LifecycleSchema,
  LifecycleEventSchema,
  OriginSchema,
  DeveloperEdgeNameSchema,
  RepositoryNodeIdSchema,
  FeatureNodeIdSchema,
  ResearchFieldNodeIdSchema,
  PrototypeNodeIdSchema,
  ActivityReadingSchema,
  RepositoryFacetSchema,
  FeatureFacetSchema,
  RelationRowSchema,
  OwnerRegistrationSchema,
  MappingManifestSchema,
} from './schemas';

export type {
  ValidatedActivityReading,
  ValidatedRepositoryFacet,
  ValidatedFeatureFacet,
  ValidatedRelationRow,
  ValidatedOwnerRegistration,
  ValidatedMappingManifest,
} from './schemas';

// ── Lifecycle ───────────────────────────────────────────────────────────────
export {
  LIFECYCLE_TRANSITIONS,
  ACTIVITY_THRESHOLDS,
  transition,
  daysSinceLastCommit,
  classifyActivity,
  reconcileLifecycle,
} from './lifecycle';

export type { TransitionResult, ActivityThresholds, LifecycleReading } from './lifecycle';

// ── Reading and checking ────────────────────────────────────────────────────
export { parseJsonl, parseJsonDocument, toJsonl } from './jsonl';
export type { ParsedRows } from './jsonl';

export { checkMapping, hasErrors, relationKey } from './check';
export type { CheckOptions } from './check';

// ── The meta mapping ────────────────────────────────────────────────────────
export { mergeMappings } from './merge';
export type { HubReading, MergedMapping } from './merge';

// ── Summary and the wheel ───────────────────────────────────────────────────
export { summarize, mappingCapabilityClaims } from './summary';
export type { MappingSummary } from './summary';

export { toWheelNodes, toWheelEdges } from './wheel';

// ── Reading a folder through any reader ─────────────────────────────────────
export { readMapping } from './read';
export type { MappingReader, MappingRead } from './read';

// Capabilities: what a repository provides, read from its files, and the file it keeps them in
export {
  CAPABILITY_KINDS,
  CODE_READERS,
  capabilityAddress,
  capabilityId,
  capabilityRows,
  capabilitiesOf,
  kindOf,
  medicineWheelSkills,
  miadiModelRouting,
  mergeCapabilityRows,
  packageManifests,
  packageFolder,
  shipsFile,
  unreadPackageManifests,
  parsePackageJson,
  parseSkillFrontMatter,
  providesEdges,
  skillFiles,
  workspaceGlobs,
  UNSAFE_CHARACTER,
  holdsUnsafeCharacter,
  codePoints,
  STATEMENT_MAX_CHARACTERS,
  statementFromFiles,
} from './capability-scan';
export type { Artefact, CapabilityKind, CapabilityRowContext, CodeReader, ProvidesEdge } from './capability-scan';
export { PackageReadingSchema, bumpVersion, consumesEdges, impactOf, readingKey, satisfies } from './capability-impact';
export type { BumpLevel, ConsumesEdge, ImpactAnswer, ImpactConsumer, ImpactLink, PackageReading } from './capability-impact';
export { PackageEvidenceSchema, parsePackageEvidence } from './package-evidence';
export type { PackageEvidence } from './package-evidence';
export {
  CAPABILITY_FILE,
  CAPABILITY_FILE_ROW_KEYS,
  CAPABILITY_FILE_SCHEMA,
  CAPABILITY_FILE_VERSION,
  CAPABILITY_FILE_V2_KEYS,
  CAPABILITY_FILE_V3_KEYS,
  CAPABILITY_FILE_V3_KINDS,
  CAPABILITY_FILE_V4_KEYS,
  CAPABILITY_FILE_V4_KINDS,
  CAPABILITY_FILE_V5_KEYS,
  PackageFolderSchema,
  appManifestIn,
  appManifestOf,
  builtElsewhere,
  commandCliName,
  commandFileIn,
  SpecificationInFileSchema,
  specificationAddress,
  stagedWithoutCode,
  CapabilityNameSchema,
  CapabilityFileHeaderSchema,
  CapabilityFileRowSchema,
  SCAN_AUTHOR,
  capabilityFileFacets,
  capabilityFileRows,
  mergeCapabilityFile,
  parseCapabilityFile,
  renderCapabilityFile,
  stateCapabilityRow,
  CapabilityInputError,
  REPOSITORY_NAME,
} from './capability-file';
export type { CapabilityFileHeader, CapabilityFileMerge, CapabilityFileRow, CapabilityStatementInput, ParseCapabilityFileOptions, ParsedCapabilityFile } from './capability-file';
