/**
 * Neon (Postgres) Storage Provider
 */

import type { DirectionName, NodeType, CeremonyType, WorkKindName } from '@medicine-wheel/ontology-core';
import type {
  StorageProvider,
  RelationalNode,
  RelationalEdge,
  CeremonyLog,
  WeaveRecord,
  InquiryWeaveFilters,
  PlanPerspectiveRecord,
  PlanPerspectiveFilters,
  DiaryEntryRecord,
  DiaryEntryFilters,
  CeremonyEventRecord,
  CeremonyEventFilters,
  CaptureRecord,
  CaptureFilters,
  NodePatch,
  EdgePatch,
  NewParticipationRecord,
  ParticipationFilters,
  ParticipationRecord,
  NewCorrectionRecord,
  CorrectionFilters,
  CorrectionRecord,
  MarkEntryFilters,
  MarkEntryRecord,
  NewMarkEntryRecord,
} from './interface.js';
import {
  NodeNotFoundError,
  EdgeNotFoundError,
  NodeHasRelationsError,
  ParticipationExistsError,
  ParticipationsUnavailableError,
  CorrectionExistsError,
  CorrectionsUnavailableError,
  MarksUnavailableError,
} from './interface.js';
import { filterAndOrderParticipations, numberParticipation } from './participation-records.js';
import { filterAndOrderCorrections, numberCorrection } from './correction-records.js';
import { matchesMarkEntryFilters, numberMarkEntry } from './mark-records.js';
import {
  mergePlanPerspectiveRecords,
  matchesPlanPerspectiveFilters,
} from './plan-perspectives.js';
import { filterInquiryWeaves } from './inquiry-weaves.js';
import { filterAndOrderDiaryEntries } from './diary-records.js';
import { matchesCeremonyEventFilters } from './ceremony-events.js';
import {
  ConversationError,
  appendTurn,
  filterConversations,
  patchConversation,
  type MemoryConversation,
  type MemoryConversationFilters,
  type MemoryConversationPatch,
  type MemoryConversationTurn,
} from '@medicine-wheel/memory';
import {
  mergeCaptureRecords,
  filterAndOrderCaptures,
} from './capture-records.js';

type QueryRow = Record<string, unknown>;
type NeonQueryFunction = (strings: TemplateStringsArray, ...params: unknown[]) => Promise<QueryRow[]>;

export class NeonProvider implements StorageProvider {
  readonly name = 'neon';
  private sql: NeonQueryFunction | null = null;
  private participationsReady: Promise<void> | null = null;
  private correctionsReady: Promise<void> | null = null;
  private marksReady: Promise<void> | null = null;
  private ceremoniesHaveWorkKind = false;

  // connect() creates the tables below when they are missing. It never creates
  // or alters `nodes`, `edges` or `ceremonies`: those come from the numbered
  // scripts in `scripts/`, run by hand. The edge operations of this provider
  // need `scripts/005-edges-kinship.sql` to have run on an existing database
  // (the `kinship_type` column and its place in the key), and fail until it has.
  async connect(): Promise<void> {
    const url = getConnectionString();
    if (!url) throw new Error('DATABASE_URL, POSTGRES_URL, or NEON_DATABASE_URL must be set');
    const { neon } = await import('@neondatabase/serverless');
    this.sql = neon(url);
    await this.ensureInquiryWeavesTable();
    await this.ensurePlanPerspectivesTable();
    await this.ensureDiaryEntriesTable();
    await this.ensureCeremonyEventsTable();
    await this.ensureCapturesTable();
    await this.ensureMemoryConversationsTable();
  }

  async disconnect(): Promise<void> {
    this.sql = null;
  }

  private get db(): NeonQueryFunction {
    if (!this.sql) throw new Error('NeonProvider not connected');
    return this.sql;
  }

  // ── Node Operations ──

  async createNode(node: RelationalNode): Promise<void> {
    await this.db`
      INSERT INTO nodes (id, type, name, description, direction, metadata, created_at, updated_at)
      VALUES (${node.id}, ${node.type}, ${node.name}, ${node.description}, 
              ${node.direction || null}, ${JSON.stringify(node.metadata)}, 
              ${node.created_at}, ${node.updated_at})
      ON CONFLICT (id) DO UPDATE SET
        type = EXCLUDED.type,
        name = EXCLUDED.name,
        description = EXCLUDED.description,
        direction = EXCLUDED.direction,
        metadata = EXCLUDED.metadata,
        updated_at = EXCLUDED.updated_at
    `;
  }

  async getNode(id: string): Promise<RelationalNode | null> {
    const rows = await this.db`SELECT * FROM nodes WHERE id = ${id}`;
    if (rows.length === 0) return null;
    return this.parseNode(rows[0]);
  }

  async getNodesByType(type: NodeType): Promise<RelationalNode[]> {
    const rows = await this.db`SELECT * FROM nodes WHERE type = ${type} ORDER BY created_at DESC`;
    return rows.map((row: Record<string, unknown>) => this.parseNode(row));
  }

  async getNodesByDirection(direction: DirectionName): Promise<RelationalNode[]> {
    const rows = await this.db`SELECT * FROM nodes WHERE direction = ${direction} ORDER BY created_at DESC`;
    return rows.map((row: Record<string, unknown>) => this.parseNode(row));
  }

  async getAllNodes(limit = 100): Promise<RelationalNode[]> {
    const rows = await this.db`SELECT * FROM nodes ORDER BY created_at DESC LIMIT ${limit}`;
    return rows.map((row: Record<string, unknown>) => this.parseNode(row));
  }

  async countNodes(): Promise<number> {
    const counts = await this.db`SELECT COUNT(*)::int AS count FROM nodes`;
    return Number(counts[0]?.count ?? 0);
  }

  async updateNode(id: string, patch: NodePatch): Promise<RelationalNode> {
    const existing = await this.getNode(id);
    if (!existing) throw new NodeNotFoundError(id);

    const next: RelationalNode = {
      ...existing,
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.type !== undefined ? { type: patch.type } : {}),
      ...(patch.description !== undefined ? { description: patch.description } : {}),
      ...(patch.metadata !== undefined ? { metadata: patch.metadata } : {}),
      updated_at: new Date().toISOString(),
    };
    if (patch.direction !== undefined) {
      next.direction = patch.direction === null ? undefined : patch.direction;
    }

    await this.db`
      UPDATE nodes SET
        name = ${next.name},
        type = ${next.type},
        description = ${next.description ?? ''},
        direction = ${next.direction || null},
        metadata = ${JSON.stringify(next.metadata)},
        updated_at = ${next.updated_at}
      WHERE id = ${id}
    `;

    return next;
  }

  async deleteNode(id: string): Promise<void> {
    const existing = await this.db`SELECT id FROM nodes WHERE id = ${id}`;
    if (existing.length === 0) throw new NodeNotFoundError(id);

    const counts = await this.db`
      SELECT COUNT(*)::int AS count FROM edges WHERE from_id = ${id} OR to_id = ${id}
    `;
    const relationCount = Number(counts[0]?.count ?? 0);
    if (relationCount > 0) throw new NodeHasRelationsError(id, relationCount);

    await this.db`DELETE FROM nodes WHERE id = ${id}`;
  }

  private parseNode(row: Record<string, unknown>): RelationalNode {
    return {
      id: row.id as string,
      type: row.type as NodeType,
      name: row.name as string,
      description: (row.description as string) || '',
      direction: (row.direction as DirectionName) || undefined,
      metadata: parseJsonValue<Record<string, unknown>>(row.metadata, {}),
      created_at: toIsoString(row.created_at),
      updated_at: toIsoString(row.updated_at),
    };
  }

  // ── Edge Operations ──

  async createEdge(edge: RelationalEdge): Promise<void> {
    await this.db`
      INSERT INTO edges (from_id, to_id, kinship_type, relationship_type, strength, ceremony_honored, last_ceremony, obligations, description, context, created_at)
      VALUES (${edge.from_id}, ${edge.to_id}, ${edge.kinship_type || ''}, ${edge.relationship_type}, ${edge.strength},
              ${edge.ceremony_honored}, ${edge.last_ceremony || null}, ${JSON.stringify(edge.obligations)},
              ${edge.description || null}, ${edge.context ? JSON.stringify(edge.context) : null}, ${edge.created_at})
      ON CONFLICT (from_id, to_id, kinship_type) DO UPDATE SET
        relationship_type = EXCLUDED.relationship_type,
        strength = EXCLUDED.strength,
        ceremony_honored = EXCLUDED.ceremony_honored,
        last_ceremony = EXCLUDED.last_ceremony,
        obligations = EXCLUDED.obligations,
        description = EXCLUDED.description,
        context = EXCLUDED.context
    `;
  }

  // `kinship_type` is part of the key (scripts/005-edges-kinship.sql). The
  // column holds '' for an edge without one, because a primary key takes no NULL.
  async getEdge(fromId: string, toId: string, kinshipType?: string): Promise<RelationalEdge | null> {
    const rows = await this.db`
      SELECT * FROM edges WHERE from_id = ${fromId} AND to_id = ${toId} AND kinship_type = ${kinshipType || ''}
    `;
    if (rows.length === 0) return null;
    return this.parseEdge(rows[0]);
  }

  async getRelatedNodes(nodeId: string, direction: 'from' | 'to' | 'both' = 'both'): Promise<string[]> {
    let rows: Record<string, unknown>[];
    if (direction === 'from') {
      rows = await this.db`SELECT to_id as id FROM edges WHERE from_id = ${nodeId}`;
    } else if (direction === 'to') {
      rows = await this.db`SELECT from_id as id FROM edges WHERE to_id = ${nodeId}`;
    } else {
      rows = await this.db`
        SELECT to_id as id FROM edges WHERE from_id = ${nodeId}
        UNION
        SELECT from_id as id FROM edges WHERE to_id = ${nodeId}
      `;
    }
    return rows.map(r => r.id as string);
  }

  async getAllEdges(limit = 100): Promise<RelationalEdge[]> {
    const rows = await this.db`SELECT * FROM edges ORDER BY created_at DESC LIMIT ${limit}`;
    return rows.map((row: Record<string, unknown>) => this.parseEdge(row));
  }

  async updateEdgeCeremony(fromId: string, toId: string, ceremonyId: string): Promise<void> {
    await this.db`
      UPDATE edges SET ceremony_honored = true, last_ceremony = ${ceremonyId}
      WHERE from_id = ${fromId} AND to_id = ${toId}
    `;
  }

  async updateEdge(fromId: string, toId: string, patch: EdgePatch, kinshipType?: string): Promise<RelationalEdge> {
    const existing = await this.getEdge(fromId, toId, kinshipType);
    if (!existing) throw new EdgeNotFoundError(fromId, toId, kinshipType);

    const next: RelationalEdge = {
      ...existing,
      ...(patch.relationship_type !== undefined
        ? { relationship_type: patch.relationship_type }
        : {}),
      ...(patch.strength !== undefined ? { strength: patch.strength } : {}),
      ...(patch.ceremony_honored !== undefined
        ? { ceremony_honored: patch.ceremony_honored }
        : {}),
      ...(patch.obligations !== undefined ? { obligations: patch.obligations } : {}),
      ...(patch.description !== undefined ? { description: patch.description } : {}),
      ...(patch.context !== undefined ? { context: patch.context } : {}),
    };

    await this.db`
      UPDATE edges SET
        relationship_type = ${next.relationship_type},
        strength = ${next.strength},
        ceremony_honored = ${next.ceremony_honored},
        obligations = ${JSON.stringify(next.obligations)},
        description = ${next.description || null},
        context = ${next.context ? JSON.stringify(next.context) : null}
      WHERE from_id = ${fromId} AND to_id = ${toId} AND kinship_type = ${kinshipType || ''}
    `;

    return next;
  }

  async deleteEdge(fromId: string, toId: string, kinshipType?: string): Promise<void> {
    const deleted = await this.db`
      DELETE FROM edges
      WHERE from_id = ${fromId} AND to_id = ${toId} AND kinship_type = ${kinshipType || ''}
      RETURNING from_id
    `;
    if (deleted.length === 0) throw new EdgeNotFoundError(fromId, toId, kinshipType);
  }

  private parseEdge(row: Record<string, unknown>): RelationalEdge {
    const kinshipType = typeof row.kinship_type === 'string' && row.kinship_type ? row.kinship_type : undefined;
    const context = parseJsonValue<RelationalEdge['context'] | null>(row.context, null);
    return {
      id: [row.from_id as string, row.to_id as string, ...(kinshipType ? [kinshipType] : [])].join(':'),
      from_id: row.from_id as string,
      to_id: row.to_id as string,
      relationship_type: row.relationship_type as string,
      strength: Number(row.strength),
      ceremony_honored: row.ceremony_honored as boolean,
      last_ceremony: (row.last_ceremony as string) || undefined,
      obligations: parseJsonValue<string[]>(row.obligations, []),
      ...(typeof row.description === 'string' && row.description ? { description: row.description } : {}),
      ...(kinshipType ? { kinship_type: kinshipType as RelationalEdge['kinship_type'] } : {}),
      ...(context && typeof context === 'object' ? { context } : {}),
      created_at: toIsoString(row.created_at),
    };
  }

  // ── Ceremony Operations ──

  async logCeremony(ceremony: CeremonyLog): Promise<void> {
    // `work_kind` (0.28.0) needs scripts/006-ceremonies-work-kind.sql on an
    // existing database. Without the column a ceremony that names a kind is
    // refused before anything is written; one that names none is written as before.
    const workKindColumn = await this.hasCeremonyWorkKindColumn();
    if (ceremony.work_kind && !workKindColumn) {
      throw new Error(
        'The ceremonies table has no work_kind column, so the kind of work cannot be stored. Run scripts/006-ceremonies-work-kind.sql on this database.',
      );
    }
    await this.db`
      INSERT INTO ceremonies (id, type, direction, participants, medicines_used, intentions, timestamp, research_context,
                              relations_honored, episode_path, episode_number, source, closes, circle_id, subject_id)
      VALUES (${ceremony.id}, ${ceremony.type}, ${ceremony.direction},
              ${JSON.stringify(ceremony.participants)}, ${JSON.stringify(ceremony.medicines_used)},
              ${JSON.stringify(ceremony.intentions)}, ${ceremony.timestamp}, ${ceremony.research_context || null},
              ${ceremony.relations_honored ? JSON.stringify(ceremony.relations_honored) : null},
              ${ceremony.episode_path ?? null}, ${ceremony.episode_number ?? null}, ${ceremony.source ?? null},
              ${ceremony.closes ?? null}, ${ceremony.circle_id ?? null}, ${ceremony.subject_id ?? null})
      ON CONFLICT (id) DO UPDATE SET
        type = EXCLUDED.type,
        direction = EXCLUDED.direction,
        participants = EXCLUDED.participants,
        medicines_used = EXCLUDED.medicines_used,
        intentions = EXCLUDED.intentions,
        timestamp = EXCLUDED.timestamp,
        research_context = EXCLUDED.research_context,
        relations_honored = EXCLUDED.relations_honored,
        episode_path = EXCLUDED.episode_path,
        episode_number = EXCLUDED.episode_number,
        source = EXCLUDED.source,
        closes = EXCLUDED.closes,
        circle_id = EXCLUDED.circle_id,
        subject_id = EXCLUDED.subject_id
    `;
    if (workKindColumn) {
      await this.db`UPDATE ceremonies SET work_kind = ${ceremony.work_kind ?? null} WHERE id = ${ceremony.id}`;
    }
  }

  /** True once the ceremonies table has the work_kind column. Only a true answer is kept. */
  private async hasCeremonyWorkKindColumn(): Promise<boolean> {
    if (this.ceremoniesHaveWorkKind) return true;
    const rows = await this.db`
      SELECT 1 FROM information_schema.columns
      WHERE table_name = 'ceremonies' AND column_name = 'work_kind'
    `;
    this.ceremoniesHaveWorkKind = rows.length > 0;
    return this.ceremoniesHaveWorkKind;
  }

  async getCeremony(id: string): Promise<CeremonyLog | null> {
    const rows = await this.db`SELECT * FROM ceremonies WHERE id = ${id}`;
    if (rows.length === 0) return null;
    return this.parseCeremony(rows[0]);
  }

  async getCeremoniesTimeline(limit = 20): Promise<CeremonyLog[]> {
    const rows = await this.db`SELECT * FROM ceremonies ORDER BY timestamp DESC LIMIT ${limit}`;
    return rows.map((row: Record<string, unknown>) => this.parseCeremony(row));
  }

  async getCeremoniesByDirection(direction: DirectionName): Promise<CeremonyLog[]> {
    const rows = await this.db`SELECT * FROM ceremonies WHERE direction = ${direction} ORDER BY timestamp DESC`;
    return rows.map((row: Record<string, unknown>) => this.parseCeremony(row));
  }

  async getCeremoniesByType(type: CeremonyType): Promise<CeremonyLog[]> {
    const rows = await this.db`SELECT * FROM ceremonies WHERE type = ${type} ORDER BY timestamp DESC`;
    return rows.map((row: Record<string, unknown>) => this.parseCeremony(row));
  }

  async getAllCeremonies(limit = 100): Promise<CeremonyLog[]> {
    return this.getCeremoniesTimeline(limit);
  }

  async countCeremonies(): Promise<number> {
    const counts = await this.db`SELECT COUNT(*)::int AS count FROM ceremonies`;
    return Number(counts[0]?.count ?? 0);
  }

  private parseCeremony(row: Record<string, unknown>): CeremonyLog {
    return {
      id: row.id as string,
      type: row.type as CeremonyType,
      direction: row.direction as DirectionName,
      participants: parseJsonValue<string[]>(row.participants, []),
      medicines_used: parseJsonValue<string[]>(row.medicines_used, []),
      intentions: parseJsonValue<string[]>(row.intentions, []),
      timestamp: toIsoString(row.timestamp),
      research_context: (row.research_context as string) || undefined,
      ...(row.relations_honored ? { relations_honored: parseJsonValue<string[]>(row.relations_honored, []) } : {}),
      ...(typeof row.episode_path === 'string' && row.episode_path ? { episode_path: row.episode_path } : {}),
      ...(typeof row.episode_number === 'number' ? { episode_number: row.episode_number } : {}),
      ...(typeof row.source === 'string' && row.source ? { source: row.source } : {}),
      ...(typeof row.closes === 'string' && row.closes ? { closes: row.closes } : {}),
      ...(typeof row.circle_id === 'string' && row.circle_id ? { circle_id: row.circle_id } : {}),
      ...(typeof row.subject_id === 'string' && row.subject_id ? { subject_id: row.subject_id } : {}),
      ...(typeof row.work_kind === 'string' && row.work_kind ? { work_kind: row.work_kind as WorkKindName } : {}),
    };
  }

  // ── Inquiry Weave Operations ──

  async registerInquiryWeave(record: WeaveRecord): Promise<void> {
    await this.db`
      INSERT INTO inquiry_weaves (id, payload, episode_path, episode_number, issue, artefact_id, updated_at)
      VALUES (
        ${record.id},
        ${JSON.stringify(record)},
        ${record.episode.path},
        ${record.episode.number},
        ${record.issue},
        ${record.artefact.id},
        NOW()
      )
      ON CONFLICT (id) DO UPDATE SET
        payload = EXCLUDED.payload,
        episode_path = EXCLUDED.episode_path,
        episode_number = EXCLUDED.episode_number,
        issue = EXCLUDED.issue,
        artefact_id = EXCLUDED.artefact_id,
        updated_at = NOW()
    `;
  }

  async getInquiryWeave(id: string): Promise<WeaveRecord | null> {
    const rows = await this.db`SELECT payload FROM inquiry_weaves WHERE id = ${id}`;
    if (rows.length === 0) return null;
    return parseJsonValue<WeaveRecord>(rows[0].payload, null as unknown as WeaveRecord);
  }

  async listInquiryWeaves(filters: InquiryWeaveFilters = {}): Promise<WeaveRecord[]> {
    return filterInquiryWeaves(await this.getAllInquiryWeaves(), filters);
  }

  private async getAllInquiryWeaves(): Promise<(WeaveRecord | null)[]> {
    const rows = await this.db`SELECT payload FROM inquiry_weaves ORDER BY updated_at DESC`;
    return rows.map((row) => parseJsonValue<WeaveRecord | null>(row.payload, null));
  }

  private async ensureInquiryWeavesTable(): Promise<void> {
    await this.db`
      CREATE TABLE IF NOT EXISTS inquiry_weaves (
        id TEXT PRIMARY KEY,
        payload JSONB NOT NULL,
        episode_path TEXT NOT NULL,
        episode_number INTEGER NOT NULL,
        issue TEXT NOT NULL,
        artefact_id TEXT NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `;
    await this.db`CREATE INDEX IF NOT EXISTS idx_inquiry_weaves_episode_path ON inquiry_weaves(episode_path)`;
    await this.db`CREATE INDEX IF NOT EXISTS idx_inquiry_weaves_episode_number ON inquiry_weaves(episode_number)`;
    await this.db`CREATE INDEX IF NOT EXISTS idx_inquiry_weaves_issue ON inquiry_weaves(issue)`;
    await this.db`CREATE INDEX IF NOT EXISTS idx_inquiry_weaves_artefact_id ON inquiry_weaves(artefact_id)`;
  }

  // ── Plan Perspective Operations ──

  async registerPlanPerspective(record: PlanPerspectiveRecord): Promise<PlanPerspectiveRecord> {
    const existing = await this.getPlanPerspective(record.id);
    const merged = existing ? mergePlanPerspectiveRecords(existing, record) : record;
    const episodePaths = merged.episodes.map((episode) => episode.path);

    await this.db`
      INSERT INTO plan_perspectives (id, payload, session_id, episode_paths, updated_at)
      VALUES (
        ${merged.id},
        ${JSON.stringify(merged)},
        ${merged.plan.session_id},
        ${episodePaths},
        NOW()
      )
      ON CONFLICT (id) DO UPDATE SET
        payload = EXCLUDED.payload,
        session_id = EXCLUDED.session_id,
        episode_paths = EXCLUDED.episode_paths,
        updated_at = NOW()
    `;

    return merged;
  }

  async getPlanPerspective(id: string): Promise<PlanPerspectiveRecord | null> {
    const rows = await this.db`SELECT payload FROM plan_perspectives WHERE id = ${id}`;
    if (rows.length === 0) return null;
    return parseJsonValue<PlanPerspectiveRecord>(
      rows[0].payload,
      null as unknown as PlanPerspectiveRecord,
    );
  }

  async listPlanPerspectives(
    filters: PlanPerspectiveFilters = {},
  ): Promise<PlanPerspectiveRecord[]> {
    let rows: QueryRow[];
    if (filters.id !== undefined) {
      rows = await this.db`SELECT payload FROM plan_perspectives WHERE id = ${filters.id}`;
    } else if (filters.session_id !== undefined) {
      rows = await this.db`
        SELECT payload FROM plan_perspectives
        WHERE session_id = ${filters.session_id}
        ORDER BY updated_at DESC
      `;
    } else if (filters.episode_path !== undefined) {
      rows = await this.db`
        SELECT payload FROM plan_perspectives
        WHERE episode_paths @> ARRAY[${filters.episode_path}]
        ORDER BY updated_at DESC
      `;
    } else {
      rows = await this.db`SELECT payload FROM plan_perspectives ORDER BY updated_at DESC`;
    }

    return rows
      .map((row) =>
        parseJsonValue<PlanPerspectiveRecord>(
          row.payload,
          null as unknown as PlanPerspectiveRecord,
        ),
      )
      .filter((record) => record !== null && matchesPlanPerspectiveFilters(record, filters));
  }

  private async ensurePlanPerspectivesTable(): Promise<void> {
    await this.db`
      CREATE TABLE IF NOT EXISTS plan_perspectives (
        id TEXT PRIMARY KEY,
        payload JSONB NOT NULL,
        session_id TEXT NOT NULL,
        episode_paths TEXT[] NOT NULL DEFAULT '{}',
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `;
    await this.db`CREATE INDEX IF NOT EXISTS idx_plan_perspectives_session_id ON plan_perspectives(session_id)`;
    await this.db`CREATE INDEX IF NOT EXISTS idx_plan_perspectives_episode_paths ON plan_perspectives USING GIN(episode_paths)`;
  }

  // ── Ceremonial Diary Operations ──

  async registerDiaryEntry(record: DiaryEntryRecord): Promise<DiaryEntryRecord> {
    await this.db`
      INSERT INTO diary_entries (id, payload, participant, phase, entry_type, chronicle, timestamp, updated_at)
      VALUES (
        ${record.id},
        ${JSON.stringify(record)},
        ${record.participant},
        ${record.phase},
        ${record.entryType},
        ${record.chronicle ?? null},
        ${record.timestamp},
        NOW()
      )
      ON CONFLICT (id) DO UPDATE SET
        payload = EXCLUDED.payload,
        participant = EXCLUDED.participant,
        phase = EXCLUDED.phase,
        entry_type = EXCLUDED.entry_type,
        chronicle = EXCLUDED.chronicle,
        timestamp = EXCLUDED.timestamp,
        updated_at = NOW()
    `;
    return record;
  }

  async getDiaryEntry(id: string): Promise<DiaryEntryRecord | null> {
    const rows = await this.db`SELECT payload FROM diary_entries WHERE id = ${id}`;
    if (rows.length === 0) return null;
    return parseJsonValue<DiaryEntryRecord>(rows[0].payload, null as unknown as DiaryEntryRecord);
  }

  async listDiaryEntries(filters: DiaryEntryFilters = {}): Promise<DiaryEntryRecord[]> {
    const rows = await this.db`SELECT payload FROM diary_entries`;
    const records = rows
      .map((row) => parseJsonValue<DiaryEntryRecord>(row.payload, null as unknown as DiaryEntryRecord))
      .filter((record): record is DiaryEntryRecord => record !== null);
    return filterAndOrderDiaryEntries(records, filters);
  }

  async deleteCeremony(id: string): Promise<void> {
    await this.db`DELETE FROM ceremonies WHERE id = ${id}`;
  }

  async deleteDiaryEntry(id: string): Promise<void> {
    await this.db`DELETE FROM diary_entries WHERE id = ${id}`;
  }

  private async ensureDiaryEntriesTable(): Promise<void> {
    await this.db`
      CREATE TABLE IF NOT EXISTS diary_entries (
        id TEXT PRIMARY KEY,
        payload JSONB NOT NULL,
        participant TEXT NOT NULL,
        phase TEXT NOT NULL,
        entry_type TEXT NOT NULL,
        chronicle TEXT,
        timestamp TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `;
    await this.db`CREATE INDEX IF NOT EXISTS idx_diary_entries_participant ON diary_entries(participant)`;
    await this.db`CREATE INDEX IF NOT EXISTS idx_diary_entries_phase ON diary_entries(phase)`;
    await this.db`CREATE INDEX IF NOT EXISTS idx_diary_entries_chronicle ON diary_entries(chronicle)`;
  }

  // ── Ceremony Event Operations ──

  async registerCeremonyEvent(record: CeremonyEventRecord): Promise<CeremonyEventRecord> {
    await this.db`
      INSERT INTO ceremony_events (id, payload, source, kind, phase, direction, repository, timestamp, updated_at)
      VALUES (
        ${record.id},
        ${JSON.stringify(record)},
        ${record.source},
        ${record.kind},
        ${record.phase},
        ${record.direction ?? null},
        ${record.repository ?? null},
        ${record.timestamp},
        NOW()
      )
      ON CONFLICT (id) DO UPDATE SET
        payload = EXCLUDED.payload,
        source = EXCLUDED.source,
        kind = EXCLUDED.kind,
        phase = EXCLUDED.phase,
        direction = EXCLUDED.direction,
        repository = EXCLUDED.repository,
        timestamp = EXCLUDED.timestamp,
        updated_at = NOW()
    `;
    return record;
  }

  async getCeremonyEvent(id: string): Promise<CeremonyEventRecord | null> {
    const rows = await this.db`SELECT payload FROM ceremony_events WHERE id = ${id}`;
    if (rows.length === 0) return null;
    return parseJsonValue<CeremonyEventRecord>(rows[0].payload, null as unknown as CeremonyEventRecord);
  }

  async listCeremonyEvents(filters: CeremonyEventFilters = {}): Promise<CeremonyEventRecord[]> {
    const rows = await this.db`SELECT payload FROM ceremony_events ORDER BY timestamp DESC`;
    return rows
      .map((row) => parseJsonValue<CeremonyEventRecord>(row.payload, null as unknown as CeremonyEventRecord))
      .filter((record): record is CeremonyEventRecord => record !== null && matchesCeremonyEventFilters(record, filters));
  }

  private async ensureCeremonyEventsTable(): Promise<void> {
    await this.db`
      CREATE TABLE IF NOT EXISTS ceremony_events (
        id TEXT PRIMARY KEY,
        payload JSONB NOT NULL,
        source TEXT NOT NULL,
        kind TEXT NOT NULL,
        phase TEXT NOT NULL,
        direction TEXT,
        repository TEXT,
        timestamp TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `;
    await this.db`CREATE INDEX IF NOT EXISTS idx_ceremony_events_kind ON ceremony_events(kind)`;
    await this.db`CREATE INDEX IF NOT EXISTS idx_ceremony_events_phase ON ceremony_events(phase)`;
    await this.db`CREATE INDEX IF NOT EXISTS idx_ceremony_events_repository ON ceremony_events(repository)`;
  }

  // ── Capture Operations (records + URIs, never bytes) ──

  async registerCapture(record: CaptureRecord): Promise<CaptureRecord> {
    const existing = await this.getCapture(record.id);
    const merged = existing ? mergeCaptureRecords(existing, record) : record;

    await this.db`
      INSERT INTO captures (id, payload, filename, kind, origin, episode_path, episode_number, composition, device, registered_at, updated_at)
      VALUES (
        ${merged.id},
        ${JSON.stringify(merged)},
        ${merged.filename},
        ${merged.kind},
        ${merged.origin},
        ${merged.episode_path ?? null},
        ${merged.episode_number ?? null},
        ${merged.composition ?? null},
        ${merged.device ?? null},
        ${merged.registered_at},
        NOW()
      )
      ON CONFLICT (id) DO UPDATE SET
        payload = EXCLUDED.payload,
        filename = EXCLUDED.filename,
        kind = EXCLUDED.kind,
        origin = EXCLUDED.origin,
        episode_path = EXCLUDED.episode_path,
        episode_number = EXCLUDED.episode_number,
        composition = EXCLUDED.composition,
        device = EXCLUDED.device,
        registered_at = EXCLUDED.registered_at,
        updated_at = NOW()
    `;

    return merged;
  }

  async getCapture(id: string): Promise<CaptureRecord | null> {
    const rows = await this.db`SELECT payload FROM captures WHERE id = ${id}`;
    if (rows.length === 0) return null;
    return parseJsonValue<CaptureRecord>(rows[0].payload, null as unknown as CaptureRecord);
  }

  async listCaptures(filters: CaptureFilters = {}): Promise<CaptureRecord[]> {
    const rows = await this.db`SELECT payload FROM captures ORDER BY updated_at DESC`;
    return filterAndOrderCaptures(
      rows.map((row) => parseJsonValue<CaptureRecord | null>(row.payload, null)),
      filters,
    );
  }

  // ── Memory conversations (jgwill/medicine-wheel#174) ──
  // A change is written only if the row still holds the version it was read at (its
  // updated_at), so two replies at once both land: the second reads again and retries.

  async getMemoryConversation(id: string): Promise<MemoryConversation | null> {
    const rows = await this.db`SELECT payload FROM memory_conversations WHERE id = ${id}`;
    if (rows.length === 0) return null;
    return parseJsonValue<MemoryConversation | null>(rows[0].payload, null);
  }

  async createMemoryConversation(record: MemoryConversation): Promise<MemoryConversation> {
    const rows = await this.db`
      INSERT INTO memory_conversations (id, payload, held_by, opened_from, shared_in, created_at, updated_at)
      VALUES (${record.id}, ${JSON.stringify(record)}, ${record.held_by}, ${record.opened_from}, ${record.shared_in}, ${record.created_at}, ${record.updated_at})
      ON CONFLICT (id) DO NOTHING
      RETURNING id
    `;
    if (rows.length === 0) throw new ConversationError(409, `Conversation ${record.id} exists`);
    return record;
  }

  async appendMemoryConversationTurn(id: string, turn: MemoryConversationTurn): Promise<MemoryConversation> {
    return this.changeMemoryConversation(id, (c) => appendTurn(c, turn));
  }

  async updateMemoryConversation(id: string, patch: MemoryConversationPatch): Promise<MemoryConversation> {
    return this.changeMemoryConversation(id, (c) => patchConversation(c, patch, new Date().toISOString()));
  }

  async listMemoryConversations(filters: MemoryConversationFilters = {}): Promise<MemoryConversation[]> {
    const rows = filters.held_by !== undefined
      ? await this.db`SELECT payload FROM memory_conversations WHERE held_by = ${filters.held_by} ORDER BY updated_at DESC`
      : filters.shared_in !== undefined
        ? await this.db`SELECT payload FROM memory_conversations WHERE shared_in = ${filters.shared_in} ORDER BY updated_at DESC`
        : await this.db`SELECT payload FROM memory_conversations ORDER BY updated_at DESC`;
    return filterConversations(rows.map((row) => parseJsonValue<MemoryConversation | null>(row.payload, null)), filters);
  }

  async deleteMemoryConversation(id: string): Promise<void> {
    await this.db`DELETE FROM memory_conversations WHERE id = ${id}`;
  }

  private async changeMemoryConversation(id: string, change: (c: MemoryConversation) => MemoryConversation): Promise<MemoryConversation> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const current = await this.getMemoryConversation(id);
      if (!current) throw new ConversationError(404, `No conversation ${id}`);
      const next = change(current);
      if (next === current) return current;
      const rows = await this.db`
        UPDATE memory_conversations
        SET payload = ${JSON.stringify(next)}, shared_in = ${next.shared_in}, updated_at = ${next.updated_at}
        WHERE id = ${id} AND payload->>'updated_at' = ${current.updated_at}
        RETURNING id
      `;
      if (rows.length > 0) return next;
    }
    throw new ConversationError(409, 'The conversation kept changing while this was written. Try again.');
  }

  // ── Participations (jgwill/medicine-wheel#198) ──
  // The table is created on the first participation operation, not in
  // connect(): a database that refuses it keeps serving everything else, and
  // the participation call answers with the reason.

  private ensureParticipationsTable(): Promise<void> {
    if (!this.participationsReady) {
      this.participationsReady = (async () => {
        await this.db`
          CREATE TABLE IF NOT EXISTS participations (
            id TEXT PRIMARY KEY,
            payload JSONB NOT NULL,
            ceremony_id TEXT NOT NULL,
            session_id TEXT NOT NULL,
            joined_at TEXT NOT NULL,
            created_at TIMESTAMPTZ DEFAULT NOW()
          )
        `;
        await this.db`CREATE INDEX IF NOT EXISTS idx_participations_ceremony_id ON participations(ceremony_id)`;
        await this.db`CREATE INDEX IF NOT EXISTS idx_participations_session_id ON participations(session_id)`;
      })().catch((error: unknown) => {
        this.participationsReady = null;
        const message = error instanceof Error ? error.message : String(error);
        throw new ParticipationsUnavailableError('neon', `the participations table could not be created (${message})`);
      });
    }
    return this.participationsReady;
  }

  private async readParticipations(filters: ParticipationFilters): Promise<ParticipationRecord[]> {
    await this.ensureParticipationsTable();
    const rows = filters.id !== undefined
      ? await this.db`SELECT payload FROM participations WHERE id = ${filters.id}`
      : filters.ceremony_id !== undefined
        ? await this.db`SELECT payload FROM participations WHERE ceremony_id = ${filters.ceremony_id}`
        : filters.session_id !== undefined
          ? await this.db`SELECT payload FROM participations WHERE session_id = ${filters.session_id}`
          : await this.db`SELECT payload FROM participations`;
    return rows
      .map((row) => parseJsonValue<ParticipationRecord | null>(row.payload, null))
      .filter((record): record is ParticipationRecord => record !== null);
  }

  async appendParticipation(record: NewParticipationRecord): Promise<ParticipationRecord> {
    // The id is the primary key: a write never replaces a stored participation.
    // Two writers that take the same next number in a ceremony collide on it,
    // and the second one numbers again.
    for (let attempt = 0; attempt < 5; attempt++) {
      const stored = numberParticipation(record, await this.readParticipations({ ceremony_id: record.ceremony_id }));
      const rows = await this.db`
        INSERT INTO participations (id, payload, ceremony_id, session_id, joined_at)
        VALUES (${stored.id}, ${JSON.stringify(stored)}, ${stored.ceremony_id}, ${stored.session.session_id}, ${stored.joined_at})
        ON CONFLICT (id) DO NOTHING
        RETURNING id
      `;
      if (rows.length > 0) return stored;
      if (record.id) throw new ParticipationExistsError(record.id);
    }
    throw new Error(`Could not number a participation in ${record.ceremony_id}: five concurrent writes took the next number.`);
  }

  async getParticipation(id: string): Promise<ParticipationRecord | null> {
    return (await this.readParticipations({ id }))[0] ?? null;
  }

  async listParticipations(filters: ParticipationFilters = {}): Promise<ParticipationRecord[]> {
    return filterAndOrderParticipations(await this.readParticipations(filters), filters);
  }

  // ── Corrections (jgwill/medicine-wheel#200) ──
  // Created on first use, as participations are. The id is the primary key, so
  // a correction is never replaced.

  private ensureCorrectionsTable(): Promise<void> {
    if (!this.correctionsReady) {
      this.correctionsReady = (async () => {
        await this.db`
          CREATE TABLE IF NOT EXISTS corrections (
            id TEXT PRIMARY KEY,
            payload JSONB NOT NULL,
            kind TEXT NOT NULL,
            target_id TEXT NOT NULL,
            by_id TEXT NOT NULL,
            at TEXT NOT NULL,
            created_at TIMESTAMPTZ DEFAULT NOW()
          )
        `;
        await this.db`CREATE INDEX IF NOT EXISTS idx_corrections_target ON corrections(kind, target_id)`;
      })().catch((error: unknown) => {
        this.correctionsReady = null;
        const message = error instanceof Error ? error.message : String(error);
        throw new CorrectionsUnavailableError('neon', `the corrections table could not be created (${message})`);
      });
    }
    return this.correctionsReady;
  }

  private async readCorrections(filters: CorrectionFilters): Promise<CorrectionRecord[]> {
    await this.ensureCorrectionsTable();
    const rows = filters.kind !== undefined && filters.target_id !== undefined
      ? await this.db`SELECT payload FROM corrections WHERE kind = ${filters.kind} AND target_id = ${filters.target_id}`
      : filters.kind !== undefined
        ? await this.db`SELECT payload FROM corrections WHERE kind = ${filters.kind}`
        : await this.db`SELECT payload FROM corrections`;
    return rows
      .map((row) => parseJsonValue<CorrectionRecord | null>(row.payload, null))
      .filter((record): record is CorrectionRecord => record !== null);
  }

  async appendCorrection(record: NewCorrectionRecord): Promise<CorrectionRecord> {
    // Two writers that take the same next number for a record collide on the
    // primary key, and the second one numbers again.
    for (let attempt = 0; attempt < 5; attempt++) {
      const stored = numberCorrection(record, await this.readCorrections({ kind: record.kind, target_id: record.target_id }));
      const rows = await this.db`
        INSERT INTO corrections (id, payload, kind, target_id, by_id, at)
        VALUES (${stored.id}, ${JSON.stringify(stored)}, ${stored.kind}, ${stored.target_id}, ${stored.by}, ${stored.at})
        ON CONFLICT (id) DO NOTHING
        RETURNING id
      `;
      if (rows.length > 0) return stored;
      if (record.id) throw new CorrectionExistsError(record.id);
    }
    throw new Error(`Could not number a correction of ${record.kind} ${record.target_id}: five concurrent writes took the next number.`);
  }

  async listCorrections(filters: CorrectionFilters = {}): Promise<CorrectionRecord[]> {
    return filterAndOrderCorrections(await this.readCorrections(filters), filters);
  }

  // ── Marks (jgwill/medicine-wheel#218) ──
  // Created on first use, as corrections are. The id is the primary key, so an
  // entry is never replaced.

  private ensureMarkEntriesTable(): Promise<void> {
    if (!this.marksReady) {
      this.marksReady = (async () => {
        await this.db`
          CREATE TABLE IF NOT EXISTS mark_entries (
            id TEXT PRIMARY KEY,
            payload JSONB NOT NULL,
            mark_id TEXT NOT NULL,
            at TEXT NOT NULL,
            created_at TIMESTAMPTZ DEFAULT NOW()
          )
        `;
        await this.db`CREATE INDEX IF NOT EXISTS idx_mark_entries_mark_id ON mark_entries(mark_id)`;
      })().catch((error: unknown) => {
        this.marksReady = null;
        const message = error instanceof Error ? error.message : String(error);
        throw new MarksUnavailableError('neon', `the mark_entries table could not be created (${message})`);
      });
    }
    return this.marksReady;
  }

  async appendMarkEntry(record: NewMarkEntryRecord): Promise<MarkEntryRecord> {
    // Two replies written at once take the same next number and collide on the
    // primary key. The second one numbers again.
    for (let attempt = 0; attempt < 5; attempt++) {
      const stored = numberMarkEntry(record, await this.listMarkEntries({ mark_id: record.mark_id }));
      const rows = await this.db`
        INSERT INTO mark_entries (id, payload, mark_id, at)
        VALUES (${stored.id}, ${JSON.stringify(stored)}, ${stored.mark_id}, ${stored.at})
        ON CONFLICT (id) DO NOTHING
        RETURNING id
      `;
      if (rows.length > 0) return stored;
    }
    throw new Error(`Could not number an entry of ${record.mark_id}: five concurrent writes took the next number.`);
  }

  async listMarkEntries(filters: MarkEntryFilters = {}): Promise<MarkEntryRecord[]> {
    await this.ensureMarkEntriesTable();
    const rows = filters.mark_id !== undefined
      ? await this.db`SELECT payload FROM mark_entries WHERE mark_id = ${filters.mark_id}`
      : await this.db`SELECT payload FROM mark_entries`;
    return rows
      .map((row) => parseJsonValue<MarkEntryRecord | null>(row.payload, null))
      .filter((record): record is MarkEntryRecord => record !== null && matchesMarkEntryFilters(record, filters));
  }

  private async ensureMemoryConversationsTable(): Promise<void> {
    await this.db`
      CREATE TABLE IF NOT EXISTS memory_conversations (
        id TEXT PRIMARY KEY,
        payload JSONB NOT NULL,
        held_by TEXT NOT NULL,
        opened_from TEXT,
        shared_in TEXT,
        created_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ
      )
    `;
    await this.db`CREATE INDEX IF NOT EXISTS idx_memory_conversations_held_by ON memory_conversations(held_by)`;
    await this.db`CREATE INDEX IF NOT EXISTS idx_memory_conversations_shared_in ON memory_conversations(shared_in)`;
  }

  private async ensureCapturesTable(): Promise<void> {
    await this.db`
      CREATE TABLE IF NOT EXISTS captures (
        id TEXT PRIMARY KEY,
        payload JSONB NOT NULL,
        filename TEXT NOT NULL,
        kind TEXT NOT NULL,
        origin TEXT NOT NULL,
        episode_path TEXT,
        episode_number INTEGER,
        composition TEXT,
        device TEXT,
        registered_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `;
    await this.db`CREATE INDEX IF NOT EXISTS idx_captures_episode_path ON captures(episode_path)`;
    await this.db`CREATE INDEX IF NOT EXISTS idx_captures_episode_number ON captures(episode_number)`;
    await this.db`CREATE INDEX IF NOT EXISTS idx_captures_composition ON captures(composition)`;
    await this.db`CREATE INDEX IF NOT EXISTS idx_captures_kind ON captures(kind)`;
  }
}

function getConnectionString(): string | undefined {
  return process.env.DATABASE_URL ?? process.env.POSTGRES_URL ?? process.env.NEON_DATABASE_URL;
}

function toIsoString(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return new Date(String(value)).toISOString();
}

function parseJsonValue<T>(value: unknown, fallback: T): T {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

