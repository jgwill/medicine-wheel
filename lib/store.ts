/**
 * Medicine Wheel — Web UI Data Store
 *
 * Provider-agnostic data layer that supports multiple backends:
 * - JSONL (default for local development)
 * - Neon/Postgres (production on Vercel)
 * - Redis/Upstash (coming soon)
 *
 * Backend selection via MW_STORAGE_PROVIDER env var:
 * - 'neon' or 'postgres' → NeonProvider (requires DATABASE_URL)
 * - 'jsonl' or unset → JsonlProvider (file-based)
 *
 * @see lib/jsonl-store.ts — the JSONL persistence engine (fallback)
 * @see src/storage-provider — the provider abstraction layer
 */

import type {
  RelationalNode,
  RelationalEdge,
  CeremonyLog,
  NarrativeBeat,
  MedicineWheelCycle,
} from '@/lib/types';

import { createBeat as authorBeat, validateBeatDraft, type BeatDraft } from '@medicine-wheel/narrative-engine';
import { extractBeats } from './beat-response';
import { extractCycles, normalizeMedicineWheelCycle } from './cycle-response';
import { getJsonlStore } from './jsonl-store';

// JSONL store for sync operations (used by seeding and legacy code paths)
// For async provider access (Neon), use API routes or import from @medicine-wheel/storage-provider directly
const store = getJsonlStore();

// ── Nodes ──

export function getAllNodes(): RelationalNode[] {
  return store.getAllNodes() as unknown as RelationalNode[];
}

export function getNodesByType(type: string): RelationalNode[] {
  return store.getNodesByType(type) as unknown as RelationalNode[];
}

export function getNodesByDirection(direction: string): RelationalNode[] {
  return store.getNodesByDirection(direction) as unknown as RelationalNode[];
}

export function getNode(id: string): RelationalNode | null {
  return (store.getNode(id) as unknown as RelationalNode) ?? null;
}

export function createNode(data: Omit<RelationalNode, 'id' | 'created_at' | 'updated_at' | 'metadata'> & { id?: string; metadata?: Record<string, unknown> }): RelationalNode {
  const id = data.id || crypto.randomUUID();
  const now = new Date().toISOString();
  const node: RelationalNode = {
    id,
    name: data.name,
    type: data.type,
    direction: data.direction,
    metadata: data.metadata ?? {},
    created_at: now,
    updated_at: now,
  };
  store.createNode(node as any);
  return node;
}

// ── Edges ──

export function getAllEdges(): RelationalEdge[] {
  return store.edges.getAll() as unknown as RelationalEdge[];
}

export function getEdgesByNode(nodeId: string): RelationalEdge[] {
  return store.getEdgesForNode(nodeId) as unknown as RelationalEdge[];
}

export function createEdge(data: Omit<RelationalEdge, 'id' | 'created_at'> & { id?: string }): RelationalEdge {
  const id = data.id || `${data.from_id}:${data.to_id}`;
  const now = new Date().toISOString();
  const edge: RelationalEdge = {
    id,
    from_id: data.from_id,
    to_id: data.to_id,
    relationship_type: data.relationship_type,
    strength: data.strength ?? 0.5,
    ceremony_honored: data.ceremony_honored ?? false,
    obligations: data.obligations ?? [],
    created_at: now,
  };
  store.createEdge(edge as any);
  return edge;
}

// ── Ceremonies ──

export function getAllCeremonies(): CeremonyLog[] {
  return store.getAllCeremonies() as unknown as CeremonyLog[];
}

export function getCeremoniesByDirection(direction: string): CeremonyLog[] {
  return store.getCeremoniesByDirection(direction) as unknown as CeremonyLog[];
}

export function getCeremoniesByType(type: string): CeremonyLog[] {
  return store.getCeremoniesByType(type) as unknown as CeremonyLog[];
}

export function createCeremony(data: Omit<CeremonyLog, 'id' | 'timestamp'> & { id?: string; timestamp?: string }): CeremonyLog {
  const id = data.id || crypto.randomUUID();
  const ceremony: CeremonyLog = {
    id,
    type: data.type,
    direction: data.direction,
    participants: data.participants ?? [],
    medicines_used: data.medicines_used ?? [],
    intentions: data.intentions ?? [],
    timestamp: data.timestamp || new Date().toISOString(),
    research_context: data.research_context,
  };
  store.logCeremony(ceremony as any);
  return ceremony;
}

// ── Narrative Beats ──

export function getAllBeats(): NarrativeBeat[] {
  // Beats written before ceremonies/learnings/relations_honored existed reach
  // readers as bare records; normalizing here keeps one legacy line from
  // taking down every arc that reads the collection.
  return extractBeats(store.getAllBeats());
}

export function getBeatsByDirection(direction: string): NarrativeBeat[] {
  return extractBeats(store.getBeatsByDirection(direction));
}

// `act` is optional because it is derived from `direction`, not supplied.
// Requiring it invited callers to pass a constant, which is how a west beat
// came to be recorded in act 1.
/**
 * Create a beat through the authoring door.
 *
 * This delegates to `@medicine-wheel/narrative-engine` rather than assembling
 * the record itself. It did assemble it, and that made the REST surface a
 * second minting site: a beat posted over HTTP was never checked by
 * `validateBeatDraft`, so the door only governed callers who happened to come
 * through MCP. Five beats were registered that way before this was noticed —
 * they were valid, but nothing had confirmed it.
 *
 * Throws on an invalid draft. The route turns that into a 400, which is the
 * honest answer: a beat that fails the wheel's laws should not be stored and
 * then reported as created.
 */
export function createBeat(
  data: Omit<NarrativeBeat, 'id' | 'timestamp' | 'act'> & { id?: string; timestamp?: string; act?: number },
): { beat: NarrativeBeat; warnings: string[] } {
  // A POST carrying an existing id is an update. Its provenance was stamped at
  // creation; re-stamping `origin` on every touch would rewrite who authored
  // the beat — the record must keep its first producer unless the caller
  // states a new one deliberately.
  const existing = data.id ? (store.getBeat(data.id) as any) : undefined;

  const draft: BeatDraft = {
    direction: data.direction,
    title: data.title,
    description: data.description,
    prose: data.prose,
    ceremonies: data.ceremonies ?? [],
    learnings: data.learnings ?? [],
    relations_honored: data.relations_honored ?? [],
    act: data.act,
    id: data.id ?? crypto.randomUUID(),
    timestamp: data.timestamp,
    cycle_id: data.cycle_id,
    parent_beat_id: data.parent_beat_id,
    origin: data.origin ?? existing?.origin ?? { producer: 'rest' },
    ...(data.speaker !== undefined ? { speaker: data.speaker } : {}),
    ...(data.witnesses !== undefined ? { witnesses: data.witnesses } : {}),
    // Like `origin`, the participation that wrote a turn is provenance: an
    // update that does not name one keeps the one the turn was written with.
    ...((data.participation_id ?? existing?.participation_id) !== undefined
      ? { participation_id: data.participation_id ?? existing?.participation_id }
      : {}),
    // A writer that does not know `media` (#212) keeps what the turn named. An
    // empty list, stated, removes it.
    ...((data.media ?? existing?.media)?.length ? { media: data.media ?? existing?.media } : {}),
  };

  // `strictAct` turns an act that contradicts the direction into an error
  // instead of a stored contradiction. The act is derived, never chosen; a
  // caller supplying the natural act is fine, a caller supplying any other is
  // told so rather than silently recorded.
  const beat = authorBeat(draft, { strictAct: true });

  // The door computes warnings on every draft; discarding them made the
  // advisory half of validation invisible on the paths people actually use.
  const warnings = validateBeatDraft(draft)
    .violations.filter(v => v.severity === 'warning')
    .map(v => `${v.field}: ${v.message}`);

  if (data.sub_beats !== undefined) beat.sub_beats = data.sub_beats;

  store.createBeat(beat as any);

  // Reciprocate the child side of any sub_beats named on this beat. A parent
  // listing children that do not point back is the same one-sided relation the
  // cycle and parent bindings below exist to prevent.
  if (beat.sub_beats?.length) {
    for (const childId of beat.sub_beats) {
      const child = store.getBeat(childId) as any;
      if (child && child.parent_beat_id !== beat.id) {
        store.createBeat({ ...child, parent_beat_id: beat.id });
      }
    }
  }

  // Bind the cycle side of the relation. A beat naming a cycle that does not
  // list it back is invisible to every arc reader that starts from the cycle.
  if (beat.cycle_id) {
    const cycle = store.getCycle(beat.cycle_id) as any;
    if (cycle && !(cycle.beats ?? []).includes(beat.id)) {
      store.createCycle({ ...cycle, beats: [...(cycle.beats ?? []), beat.id] });
    }
  }

  // Likewise the parent side of a telescoped beat.
  if (beat.parent_beat_id) {
    const parent = store.getBeat(beat.parent_beat_id) as any;
    if (parent && !(parent.sub_beats ?? []).includes(beat.id)) {
      store.createBeat({ ...parent, sub_beats: [...(parent.sub_beats ?? []), beat.id] });
    }
  }

  return { beat, warnings };
}

// ── Cycles ──

export function getAllCycles(): MedicineWheelCycle[] {
  const { active, archived } = store.getAllCycles();
  return extractCycles([...active, ...archived]);
}

export function createCycle(data: { research_question: string; current_direction?: string }): MedicineWheelCycle {
  const id = `cycle-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const cycle: MedicineWheelCycle = {
    id,
    research_question: data.research_question,
    start_date: new Date().toISOString(),
    current_direction: (data.current_direction as any) || 'east',
    beats: [],
    ceremonies_conducted: 0,
    relations_mapped: 0,
    wilson_alignment: 0,
    ocap_compliant: false,
  };
  store.createCycle(cycle as any);
  return normalizeMedicineWheelCycle(cycle) ?? cycle;
}

/**
 * Write a cycle under an id the caller already holds.
 *
 * When the id names a stored cycle this amends it, merging the patch over the
 * existing record. When it names none, the cycle is created under that id
 * rather than rejected: a client that minted its own id and is now telling us
 * about it is opening a cycle, not amending a missing one. Rejecting it left
 * MCP's create_research_cycle reporting a cycle_id for a cycle that was never
 * stored — the same divergence in a louder costume.
 */
export function upsertCycle(patch: { id: string } & Partial<MedicineWheelCycle>): MedicineWheelCycle {
  const existing = store.getCycle(patch.id) as any;

  const base = existing ?? {
    id: patch.id,
    research_question: '',
    start_date: new Date().toISOString(),
    current_direction: 'east',
    beats: [],
    ceremonies_conducted: 0,
    relations_mapped: 0,
    wilson_alignment: 0,
    ocap_compliant: false,
  };

  const merged = { ...base, ...patch, id: patch.id };
  store.createCycle(merged);
  return normalizeMedicineWheelCycle(merged) ?? merged;
}

// ── Seed Data ──

export function seedDemoData() {
  if (store.nodes.size() > 0) return; // Already seeded

  // Create some demo nodes
  createNode({ name: 'Elder Sarah', type: 'human', direction: 'north' });
  createNode({ name: 'Youth Circle', type: 'human', direction: 'south' });
  createNode({ name: 'Turtle Island', type: 'land', direction: 'east' });
  createNode({ name: 'Sacred River', type: 'land', direction: 'west' });
  createNode({ name: 'Ancestor Teachings', type: 'ancestor', direction: 'north' });
  createNode({ name: 'Dream Vision', type: 'spirit', direction: 'east' });
  createNode({ name: 'Seven Generations', type: 'future', direction: 'south' });
  createNode({ name: 'Oral Traditions', type: 'knowledge', direction: 'west' });

  const allN = getAllNodes();
  // Create edges between nodes
  if (allN.length >= 4) {
    createEdge({ from_id: allN[0].id, to_id: allN[1].id, relationship_type: 'mentorship', strength: 0.9, ceremony_honored: true, obligations: ['teaching', 'guidance'] });
    createEdge({ from_id: allN[0].id, to_id: allN[4].id, relationship_type: 'carries_teachings', strength: 0.8, ceremony_honored: true, obligations: ['remembering'] });
    createEdge({ from_id: allN[2].id, to_id: allN[3].id, relationship_type: 'stewardship', strength: 0.7, ceremony_honored: false, obligations: ['land care'] });
    createEdge({ from_id: allN[1].id, to_id: allN[6].id, relationship_type: 'responsibility', strength: 0.6, ceremony_honored: false, obligations: ['future planning'] });
    createEdge({ from_id: allN[5].id, to_id: allN[7].id, relationship_type: 'inspiration', strength: 0.8, ceremony_honored: true, obligations: ['listening'] });
  }

  // Create a demo ceremony
  createCeremony({
    type: 'smudging',
    direction: 'east',
    participants: ['Elder Sarah', 'Youth Circle'],
    medicines_used: ['sage', 'tobacco'],
    intentions: ['Opening the research journey with gratitude'],
    research_context: 'Beginning relational inquiry',
  });

  // Create a demo beat
  createBeat({
    direction: 'east',
    title: 'Vision Quest Beginning',
    description: 'Initial visioning for the research journey',
    prose: 'We begin in the East, where the sun rises...',
    ceremonies: [],
    learnings: ['Relational accountability starts with listening'],
    act: 1,
    relations_honored: [],
  });

  // Create a demo cycle
  createCycle({ research_question: 'How do we honor relational accountability in software development?' });
}

// Auto-seed on import
seedDemoData();

// ── Talking-circle doors on beats (0.14.0) ──

/** One beat by id, normalized like the collection reads. */
export function getBeat(id: string): NarrativeBeat | undefined {
  const raw = store.getBeat(id);
  if (!raw) return undefined;
  return extractBeats([raw])[0];
}

/**
 * Add witnesses to a beat (a set: a name already present is not repeated) and,
 * when given, name its speaker. Returns the stored beat, or undefined when
 * there is no such beat. What was said is never rewritten here.
 */
export function witnessBeat(
  id: string,
  patch: { witnesses?: string[]; speaker?: string },
): NarrativeBeat | undefined {
  const raw = store.getBeat(id) as (NarrativeBeat & Record<string, unknown>) | undefined;
  if (!raw) return undefined;
  const witnesses = new Set<string>(Array.isArray(raw.witnesses) ? raw.witnesses : []);
  for (const w of patch.witnesses ?? []) witnesses.add(w);
  const next = {
    ...raw,
    ...(patch.speaker !== undefined ? { speaker: patch.speaker } : {}),
    ...(witnesses.size > 0 ? { witnesses: [...witnesses] } : {}),
  };
  store.createBeat(next as any);
  return extractBeats([next])[0];
}
