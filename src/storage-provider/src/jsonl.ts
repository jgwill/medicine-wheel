import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import type { DirectionName, NodeType, CeremonyType, RelationContext } from '@medicine-wheel/ontology-core';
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
} from './interface.js';
import {
  mergePlanPerspectiveRecords,
  matchesPlanPerspectiveFilters,
} from './plan-perspectives.js';
import {
  ConversationError,
  conversationRecords,
  filterConversations,
  type MemoryConversation,
  type MemoryConversationFilters,
  type MemoryConversationPatch,
  type MemoryConversationTurn,
} from '@medicine-wheel/memory';
import { filterInquiryWeaves } from './inquiry-weaves.js';
import { filterAndOrderDiaryEntries } from './diary-records.js';
import { filterAndOrderParticipations, numberParticipation } from './participation-records.js';
import { filterAndOrderCorrections, numberCorrection } from './correction-records.js';
import { matchesMarkEntryFilters, numberMarkEntry } from './mark-records.js';
import { matchesCeremonyEventFilters } from './ceremony-events.js';
import {
  mergeCaptureRecords,
  filterAndOrderCaptures,
} from './capture-records.js';

interface StoredNode {
  id: string;
  type: NodeType;
  name: string;
  description?: string;
  direction?: DirectionName;
  metadata?: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

interface StoredEdge {
  id?: string;
  from_id: string;
  to_id: string;
  relationship_type: string;
  strength: number;
  ceremony_honored: boolean;
  ceremony_id?: string;
  last_ceremony?: string;
  obligations?: string[];
  description?: string;
  kinship_type?: string;
  context?: RelationContext;
  created_at: string;
}

interface StoredCeremony {
  id: string;
  type: CeremonyType;
  direction: DirectionName;
  participants?: string[];
  medicines_used?: string[];
  intentions?: string[];
  timestamp: string;
  research_context?: string;
}

export class JsonlProvider implements StorageProvider {
  readonly name = 'jsonl';
  readonly dataDir: string;

  private readonly nodesFile: string;
  private readonly edgesFile: string;
  private readonly ceremoniesFile: string;
  private readonly inquiryWeavesFile: string;
  private readonly planPerspectivesFile: string;
  private readonly diaryEntriesFile: string;
  private readonly ceremonyEventsFile: string;
  private readonly capturesFile: string;
  private readonly memoryConversationsFile: string;
  private readonly participationsFile: string;
  private readonly correctionsFile: string;
  private readonly marksFile: string;

  constructor(dataDir?: string) {
    this.dataDir = path.resolve(dataDir ?? resolveProjectDataDir());
    this.nodesFile = path.join(this.dataDir, 'nodes.jsonl');
    this.edgesFile = path.join(this.dataDir, 'edges.jsonl');
    this.ceremoniesFile = path.join(this.dataDir, 'ceremonies.jsonl');
    this.inquiryWeavesFile = path.join(this.dataDir, 'inquiry-weaves.jsonl');
    this.planPerspectivesFile = path.join(this.dataDir, 'plan-perspectives.jsonl');
    this.diaryEntriesFile = path.join(this.dataDir, 'diary-entries.jsonl');
    this.ceremonyEventsFile = path.join(this.dataDir, 'ceremony-events.jsonl');
    this.capturesFile = path.join(this.dataDir, 'captures.jsonl');
    this.memoryConversationsFile = path.join(this.dataDir, 'memory-conversations.jsonl');
    this.participationsFile = path.join(this.dataDir, 'participations.jsonl');
    this.correctionsFile = path.join(this.dataDir, 'corrections.jsonl');
    this.marksFile = path.join(this.dataDir, 'marks.jsonl');
  }

  async connect(): Promise<void> {
    ensureDirectory(this.dataDir);
  }

  async disconnect(): Promise<void> {
    // File-backed provider has no long-lived connection to tear down.
  }

  async createNode(node: RelationalNode): Promise<void> {
    await this.upsertById(this.nodesFile, node);
  }

  async getNode(id: string): Promise<RelationalNode | null> {
    const node = this.readNodes().find((candidate) => candidate.id === id);
    return node ? this.parseNode(node) : null;
  }

  async getNodesByType(type: NodeType): Promise<RelationalNode[]> {
    return this.readNodes()
      .filter((node) => node.type === type)
      .sort(sortByNewest('created_at'))
      .map((node) => this.parseNode(node));
  }

  async getNodesByDirection(direction: DirectionName): Promise<RelationalNode[]> {
    return this.readNodes()
      .filter((node) => node.direction === direction)
      .sort(sortByNewest('created_at'))
      .map((node) => this.parseNode(node));
  }

  async getAllNodes(limit = 100): Promise<RelationalNode[]> {
    return this.readNodes()
      .sort(sortByNewest('created_at'))
      .slice(0, limit)
      .map((node) => this.parseNode(node));
  }

  async countNodes(): Promise<number> {
    return countJsonl(this.nodesFile);
  }

  async updateNode(id: string, patch: NodePatch): Promise<RelationalNode> {
    return withWriteLock(this.nodesFile, () => {
      const nodes = this.readNodes();
      const index = nodes.findIndex((candidate) => candidate.id === id);
      if (index === -1) throw new NodeNotFoundError(id);

      const current = nodes[index];
      const next: StoredNode = {
        ...current,
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.type !== undefined ? { type: patch.type } : {}),
        ...(patch.description !== undefined ? { description: patch.description } : {}),
        ...(patch.metadata !== undefined ? { metadata: patch.metadata } : {}),
        updated_at: new Date().toISOString(),
      };
      if (patch.direction !== undefined) {
        next.direction = patch.direction === null ? undefined : patch.direction;
      }

      nodes[index] = next;
      writeJsonl(this.nodesFile, nodes);
      return this.parseNode(next);
    });
  }

  async deleteNode(id: string): Promise<void> {
    await withWriteLock(this.nodesFile, () => {
      const nodes = this.readNodes();
      if (!nodes.some((candidate) => candidate.id === id)) {
        throw new NodeNotFoundError(id);
      }

      const relationCount = this.readEdges().filter(
        (edge) => edge.from_id === id || edge.to_id === id,
      ).length;
      if (relationCount > 0) {
        throw new NodeHasRelationsError(id, relationCount);
      }

      writeJsonl(
        this.nodesFile,
        nodes.filter((candidate) => candidate.id !== id),
      );
    });
  }

  async createEdge(edge: RelationalEdge): Promise<void> {
    await this.upsertEdge({
      ...edge,
      ceremony_id: edge.last_ceremony,
    });
  }

  async getEdge(fromId: string, toId: string, kinshipType?: string): Promise<RelationalEdge | null> {
    const edge = this.readEdges().find((candidate) => isEdge(candidate, fromId, toId, kinshipType));
    return edge ? this.parseEdge(edge) : null;
  }

  async getRelatedNodes(
    nodeId: string,
    direction: 'from' | 'to' | 'both' = 'both',
  ): Promise<string[]> {
    const related = new Set<string>();

    for (const edge of this.readEdges()) {
      if ((direction === 'from' || direction === 'both') && edge.from_id === nodeId) {
        related.add(edge.to_id);
      }
      if ((direction === 'to' || direction === 'both') && edge.to_id === nodeId) {
        related.add(edge.from_id);
      }
    }

    return Array.from(related);
  }

  async getAllEdges(limit = 100): Promise<RelationalEdge[]> {
    return this.readEdges()
      .sort(sortByNewest('created_at'))
      .slice(0, limit)
      .map((edge) => this.parseEdge(edge));
  }

  async updateEdgeCeremony(fromId: string, toId: string, ceremonyId: string): Promise<void> {
    await withWriteLock(this.edgesFile, () => {
      const nextEdges = this.readEdges().map((edge) => {
        if (edge.from_id !== fromId || edge.to_id !== toId) return edge;

        return {
          ...edge,
          ceremony_honored: true,
          ceremony_id: ceremonyId,
          last_ceremony: ceremonyId,
        };
      });

      writeJsonl(this.edgesFile, nextEdges);
    });
  }

  async updateEdge(fromId: string, toId: string, patch: EdgePatch, kinshipType?: string): Promise<RelationalEdge> {
    return withWriteLock(this.edgesFile, () => {
      const edges = this.readEdges();
      const index = edges.findIndex((candidate) => isEdge(candidate, fromId, toId, kinshipType));
      if (index === -1) throw new EdgeNotFoundError(fromId, toId, kinshipType);

      const next: StoredEdge = {
        ...edges[index],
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

      edges[index] = next;
      writeJsonl(this.edgesFile, edges);
      return this.parseEdge(next);
    });
  }

  async deleteEdge(fromId: string, toId: string, kinshipType?: string): Promise<void> {
    await withWriteLock(this.edgesFile, () => {
      const edges = this.readEdges();
      const remaining = edges.filter((candidate) => !isEdge(candidate, fromId, toId, kinshipType));
      if (remaining.length === edges.length) {
        throw new EdgeNotFoundError(fromId, toId, kinshipType);
      }
      writeJsonl(this.edgesFile, remaining);
    });
  }

  async logCeremony(ceremony: CeremonyLog): Promise<void> {
    await this.upsertById(this.ceremoniesFile, ceremony);
  }

  async getCeremony(id: string): Promise<CeremonyLog | null> {
    const ceremony = this.readCeremonies().find((candidate) => candidate.id === id);
    return ceremony ? this.parseCeremony(ceremony) : null;
  }

  async getCeremoniesTimeline(limit = 20): Promise<CeremonyLog[]> {
    return this.readCeremonies()
      .sort(sortByNewest('timestamp'))
      .slice(0, limit)
      .map((ceremony) => this.parseCeremony(ceremony));
  }

  async getCeremoniesByDirection(direction: DirectionName): Promise<CeremonyLog[]> {
    return this.readCeremonies()
      .filter((ceremony) => ceremony.direction === direction)
      .sort(sortByNewest('timestamp'))
      .map((ceremony) => this.parseCeremony(ceremony));
  }

  async getCeremoniesByType(type: CeremonyType): Promise<CeremonyLog[]> {
    return this.readCeremonies()
      .filter((ceremony) => ceremony.type === type)
      .sort(sortByNewest('timestamp'))
      .map((ceremony) => this.parseCeremony(ceremony));
  }

  async getAllCeremonies(limit = 100): Promise<CeremonyLog[]> {
    return this.readCeremonies()
      .sort(sortByNewest('timestamp'))
      .slice(0, limit)
      .map((ceremony) => this.parseCeremony(ceremony));
  }

  async countCeremonies(): Promise<number> {
    return countJsonl(this.ceremoniesFile);
  }

  async deleteCeremony(id: string): Promise<void> {
    await withWriteLock(this.ceremoniesFile, () => {
      writeJsonl(this.ceremoniesFile, this.readCeremonies().filter((record) => record.id !== id));
    });
  }

  async registerInquiryWeave(record: WeaveRecord): Promise<void> {
    await this.upsertById(this.inquiryWeavesFile, record);
  }

  async getInquiryWeave(id: string): Promise<WeaveRecord | null> {
    return this.readInquiryWeaves().find((record) => record.id === id) ?? null;
  }

  async listInquiryWeaves(filters: InquiryWeaveFilters = {}): Promise<WeaveRecord[]> {
    return filterInquiryWeaves(this.readInquiryWeaves(), filters);
  }

  async registerPlanPerspective(record: PlanPerspectiveRecord): Promise<PlanPerspectiveRecord> {
    let merged = record;
    await withWriteLock(this.planPerspectivesFile, () => {
      const records = readJsonl<PlanPerspectiveRecord>(this.planPerspectivesFile);
      const existing = records.find((candidate) => candidate.id === record.id);
      merged = existing ? mergePlanPerspectiveRecords(existing, record) : record;
      const nextRecords = records.filter((candidate) => candidate.id !== record.id);
      nextRecords.push(merged);
      writeJsonl(this.planPerspectivesFile, nextRecords);
    });
    return merged;
  }

  async getPlanPerspective(id: string): Promise<PlanPerspectiveRecord | null> {
    return this.readPlanPerspectives().find((record) => record.id === id) ?? null;
  }

  async listPlanPerspectives(
    filters: PlanPerspectiveFilters = {},
  ): Promise<PlanPerspectiveRecord[]> {
    return this.readPlanPerspectives().filter((record) =>
      matchesPlanPerspectiveFilters(record, filters),
    );
  }

  async registerDiaryEntry(record: DiaryEntryRecord): Promise<DiaryEntryRecord> {
    await this.upsertById(this.diaryEntriesFile, record);
    return record;
  }

  async getDiaryEntry(id: string): Promise<DiaryEntryRecord | null> {
    return this.readDiaryEntries().find((record) => record.id === id) ?? null;
  }

  async listDiaryEntries(filters: DiaryEntryFilters = {}): Promise<DiaryEntryRecord[]> {
    return filterAndOrderDiaryEntries(this.readDiaryEntries(), filters);
  }

  async deleteDiaryEntry(id: string): Promise<void> {
    await withWriteLock(this.diaryEntriesFile, () => {
      const remaining = this.readDiaryEntries().filter((record) => record.id !== id);
      writeJsonl(this.diaryEntriesFile, remaining);
    });
  }

  async registerCeremonyEvent(record: CeremonyEventRecord): Promise<CeremonyEventRecord> {
    await this.upsertById(this.ceremonyEventsFile, record);
    return record;
  }

  async getCeremonyEvent(id: string): Promise<CeremonyEventRecord | null> {
    return this.readCeremonyEvents().find((record) => record.id === id) ?? null;
  }

  async listCeremonyEvents(filters: CeremonyEventFilters = {}): Promise<CeremonyEventRecord[]> {
    return this.readCeremonyEvents()
      .filter((record) => matchesCeremonyEventFilters(record, filters))
      .sort(sortByNewest('timestamp'));
  }

  async registerCapture(record: CaptureRecord): Promise<CaptureRecord> {
    let merged = record;
    await withWriteLock(this.capturesFile, () => {
      const records = readJsonl<CaptureRecord>(this.capturesFile);
      const existing = records.find((candidate) => candidate.id === record.id);
      merged = existing ? mergeCaptureRecords(existing, record) : record;
      const nextRecords = records.filter((candidate) => candidate.id !== record.id);
      nextRecords.push(merged);
      writeJsonl(this.capturesFile, nextRecords);
    });
    return merged;
  }

  async getCapture(id: string): Promise<CaptureRecord | null> {
    return this.readCaptures().find((record) => record.id === id) ?? null;
  }

  async listCaptures(filters: CaptureFilters = {}): Promise<CaptureRecord[]> {
    return filterAndOrderCaptures(this.readCaptures(), filters);
  }

  private readNodes(): StoredNode[] {
    return readJsonl<StoredNode>(this.nodesFile);
  }

  private readEdges(): StoredEdge[] {
    return readJsonl<StoredEdge>(this.edgesFile);
  }

  private readCeremonies(): StoredCeremony[] {
    return readJsonl<StoredCeremony>(this.ceremoniesFile);
  }

  private readInquiryWeaves(): WeaveRecord[] {
    return readJsonl<WeaveRecord>(this.inquiryWeavesFile);
  }

  private readPlanPerspectives(): PlanPerspectiveRecord[] {
    return readJsonl<PlanPerspectiveRecord>(this.planPerspectivesFile);
  }

  private readDiaryEntries(): DiaryEntryRecord[] {
    return readJsonl<DiaryEntryRecord>(this.diaryEntriesFile);
  }

  private readCeremonyEvents(): CeremonyEventRecord[] {
    return readJsonl<CeremonyEventRecord>(this.ceremonyEventsFile);
  }

  // ── Memory conversations (jgwill/medicine-wheel#174) ──

  async getMemoryConversation(id: string): Promise<MemoryConversation | null> {
    return readJsonl<MemoryConversation>(this.memoryConversationsFile).find((c) => c.id === id) ?? null;
  }

  async createMemoryConversation(record: MemoryConversation): Promise<MemoryConversation> {
    await withWriteLock(this.memoryConversationsFile, () => {
      const all = readJsonl<MemoryConversation>(this.memoryConversationsFile);
      if (all.some((c) => c.id === record.id)) throw new ConversationError(409, `Conversation ${record.id} exists`);
      writeJsonl(this.memoryConversationsFile, [...all, record]);
    });
    return record;
  }

  async appendMemoryConversationTurn(id: string, turn: MemoryConversationTurn): Promise<MemoryConversation> {
    return withWriteLock(this.memoryConversationsFile, () => {
      const { list, kept } = conversationRecords.append(readJsonl<MemoryConversation>(this.memoryConversationsFile), id, turn);
      writeJsonl(this.memoryConversationsFile, list);
      return kept;
    });
  }

  async updateMemoryConversation(id: string, patch: MemoryConversationPatch): Promise<MemoryConversation> {
    return withWriteLock(this.memoryConversationsFile, () => {
      const { list, kept } = conversationRecords.patch(readJsonl<MemoryConversation>(this.memoryConversationsFile), id, patch, new Date().toISOString());
      writeJsonl(this.memoryConversationsFile, list);
      return kept;
    });
  }

  async listMemoryConversations(filters: MemoryConversationFilters = {}): Promise<MemoryConversation[]> {
    return filterConversations(readJsonl<MemoryConversation>(this.memoryConversationsFile), filters);
  }

  async deleteMemoryConversation(id: string): Promise<void> {
    await withWriteLock(this.memoryConversationsFile, () => {
      const all = readJsonl<MemoryConversation>(this.memoryConversationsFile);
      writeJsonl(this.memoryConversationsFile, all.filter((c) => c.id !== id));
    });
  }

  private readCaptures(): CaptureRecord[] {
    return readJsonl<CaptureRecord>(this.capturesFile);
  }

  // ── Participations (jgwill/medicine-wheel#198) ──
  // participations.jsonl is append-only: a write adds one line and never
  // rewrites the file, so a participation that was moved from stays as written.

  async appendParticipation(record: NewParticipationRecord): Promise<ParticipationRecord> {
    return withWriteLock(this.participationsFile, () => {
      const stored = numberParticipation(record, readJsonl<ParticipationRecord>(this.participationsFile));
      appendJsonl(this.participationsFile, stored);
      return stored;
    });
  }

  async getParticipation(id: string): Promise<ParticipationRecord | null> {
    return readJsonl<ParticipationRecord>(this.participationsFile).find((record) => record.id === id) ?? null;
  }

  async listParticipations(filters: ParticipationFilters = {}): Promise<ParticipationRecord[]> {
    return filterAndOrderParticipations(readJsonl<ParticipationRecord>(this.participationsFile), filters);
  }

  // ── Corrections (jgwill/medicine-wheel#200) ──
  // corrections.jsonl is append-only, as participations.jsonl is: a correction
  // is one new line, and no line is ever rewritten.

  async appendCorrection(record: NewCorrectionRecord): Promise<CorrectionRecord> {
    return withWriteLock(this.correctionsFile, () => {
      const stored = numberCorrection(record, readJsonl<CorrectionRecord>(this.correctionsFile));
      appendJsonl(this.correctionsFile, stored);
      return stored;
    });
  }

  async listCorrections(filters: CorrectionFilters = {}): Promise<CorrectionRecord[]> {
    return filterAndOrderCorrections(readJsonl<CorrectionRecord>(this.correctionsFile), filters);
  }

  // ── Marks (jgwill/medicine-wheel#218) ──
  // marks.jsonl is append-only: a mark, a reply and a resolution are one new
  // line each, and no line is ever rewritten.

  async appendMarkEntry(record: NewMarkEntryRecord): Promise<MarkEntryRecord> {
    return withWriteLock(this.marksFile, () => {
      const stored = numberMarkEntry(record, readJsonl<MarkEntryRecord>(this.marksFile));
      appendJsonl(this.marksFile, stored);
      return stored;
    });
  }

  async listMarkEntries(filters: MarkEntryFilters = {}): Promise<MarkEntryRecord[]> {
    return readJsonl<MarkEntryRecord>(this.marksFile).filter((record) => matchesMarkEntryFilters(record, filters));
  }

  private async upsertById<T extends { id: string }>(filePath: string, item: T): Promise<void> {
    await withWriteLock(filePath, () => {
      const nextRecords = readJsonl<T>(filePath).filter((candidate) => candidate.id !== item.id);
      nextRecords.push(item);
      writeJsonl(filePath, nextRecords);
    });
  }

  private async upsertEdge(edge: StoredEdge): Promise<void> {
    await withWriteLock(this.edgesFile, () => {
      const edges = this.readEdges();
      const key = edgeKey(edge);
      // A governed edge keeps the date it was first written through every
      // write: that date is how long the relation has held, and a ceremony
      // that honours it or a person who says it again does not restart it.
      const held = edge.kinship_type ? edges.find((candidate) => edgeKey(candidate) === key) : undefined;
      const nextEdges = edges.filter((candidate) => edgeKey(candidate) !== key);
      nextEdges.push(held ? { ...edge, created_at: held.created_at } : edge);
      writeJsonl(this.edgesFile, nextEdges);
    });
  }

  private parseNode(node: StoredNode): RelationalNode {
    return {
      id: node.id,
      type: node.type,
      name: node.name,
      description: node.description ?? '',
      direction: node.direction,
      metadata: node.metadata ?? {},
      created_at: node.created_at,
      updated_at: node.updated_at,
    };
  }

  private parseEdge(edge: StoredEdge): RelationalEdge {
    return {
      id: edge.id ?? [edge.from_id, edge.to_id, ...(edge.kinship_type ? [edge.kinship_type] : [])].join(':'),
      from_id: edge.from_id,
      to_id: edge.to_id,
      relationship_type: edge.relationship_type,
      strength: Number(edge.strength),
      ceremony_honored: Boolean(edge.ceremony_honored),
      last_ceremony: edge.last_ceremony ?? edge.ceremony_id,
      obligations: Array.isArray(edge.obligations) ? edge.obligations : [],
      ...(typeof edge.description === 'string' && edge.description ? { description: edge.description } : {}),
      ...(typeof edge.kinship_type === 'string' && edge.kinship_type
        ? { kinship_type: edge.kinship_type as RelationalEdge['kinship_type'] }
        : {}),
      ...(edge.context && typeof edge.context === 'object' ? { context: edge.context } : {}),
      created_at: edge.created_at,
    };
  }

  private parseCeremony(ceremony: StoredCeremony): CeremonyLog {
    const extra = ceremony as unknown as Record<string, unknown>;
    return {
      id: ceremony.id,
      type: ceremony.type,
      direction: ceremony.direction,
      participants: Array.isArray(ceremony.participants) ? ceremony.participants : [],
      medicines_used: Array.isArray(ceremony.medicines_used) ? ceremony.medicines_used : [],
      intentions: Array.isArray(ceremony.intentions) ? ceremony.intentions : [],
      timestamp: ceremony.timestamp,
      research_context: ceremony.research_context,
      // Fields added after the whitelist above was written (relations_honored,
      // ocap; and in 0.14.0 the typed episode binding, closes, circle_id). A
      // parser that rebuilds from a whitelist silently drops whatever the type
      // learned later — measured 2026-09-18 when a ceremony written with
      // episode_path read back without it.
      ...(Array.isArray(extra.relations_honored)
        ? { relations_honored: extra.relations_honored as string[] }
        : {}),
      ...(extra.ocap && typeof extra.ocap === 'object'
        ? { ocap: extra.ocap as CeremonyLog['ocap'] }
        : {}),
      ...(typeof extra.episode_path === 'string'
        ? { episode_path: extra.episode_path as string }
        : {}),
      ...(typeof extra.episode_number === 'number'
        ? { episode_number: extra.episode_number as number }
        : {}),
      ...(typeof extra.source === 'string'
        ? { source: extra.source as string }
        : {}),
      ...(typeof extra.closes === 'string'
        ? { closes: extra.closes as string }
        : {}),
      ...(typeof extra.circle_id === 'string'
        ? { circle_id: extra.circle_id as string }
        : {}),
      ...(typeof extra.subject_id === 'string'
        ? { subject_id: extra.subject_id as string }
        : {}),
      ...(typeof extra.work_kind === 'string'
        ? { work_kind: extra.work_kind as CeremonyLog['work_kind'] }
        : {}),
    };
  }
}

function ensureDirectory(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function readJsonl<T>(filePath: string): T[] {
  if (!fs.existsSync(filePath)) return [];

  const records: T[] = [];
  const content = fs.readFileSync(filePath, 'utf-8');

  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    try {
      records.push(JSON.parse(trimmed) as T);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[storage-provider/jsonl] Skipping malformed line in ${filePath}: ${message}`);
    }
  }

  return records;
}

/**
 * How many records the file holds, without building them.
 *
 * Counts exactly what `readJsonl` would have returned — a malformed line is
 * skipped by both, so a count can never disagree with a read — but retains no
 * objects, sorts nothing, and parses no record into its domain shape. Skipping
 * is silent here: `readJsonl` already warns about the same line, and counting
 * must not double the noise.
 */
function countJsonl(filePath: string): number {
  if (!fs.existsSync(filePath)) return 0;

  let count = 0;
  const content = fs.readFileSync(filePath, 'utf-8');

  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    try {
      JSON.parse(trimmed);
      count += 1;
    } catch {
      // Same skip readJsonl performs; it owns the warning.
    }
  }

  return count;
}

function writeJsonl<T>(filePath: string, records: T[]): void {
  ensureDirectory(path.dirname(filePath));
  const tmpPath = `${filePath}.tmp.${process.pid}`;
  const content = records.map((record) => JSON.stringify(record)).join('\n');
  fs.writeFileSync(tmpPath, content.length > 0 ? `${content}\n` : '', 'utf-8');
  fs.renameSync(tmpPath, filePath);
}

/** Adds one record as a line, after a newline when the file does not end with one. Never rewrites. */
function appendJsonl<T>(filePath: string, record: T): void {
  ensureDirectory(path.dirname(filePath));
  let prefix = '';
  if (fs.existsSync(filePath)) {
    const size = fs.statSync(filePath).size;
    if (size > 0) {
      const fd = fs.openSync(filePath, 'r');
      try {
        const last = Buffer.alloc(1);
        fs.readSync(fd, last, 0, 1, size - 1);
        if (last[0] !== 0x0a) prefix = '\n';
      } finally {
        fs.closeSync(fd);
      }
    }
  }
  fs.appendFileSync(filePath, `${prefix}${JSON.stringify(record)}\n`, 'utf-8');
}

async function withWriteLock<T>(filePath: string, fn: () => T | Promise<T>): Promise<T> {
  const lockPath = `${filePath}.lock`;
  const ownerToken = await acquireWriteLock(lockPath);

  try {
    return await fn();
  } finally {
    releaseWriteLock(lockPath, ownerToken);
  }
}

function resolveProjectDataDir(currentDir?: string): string {
  if (process.env.MW_DATA_DIR) return process.env.MW_DATA_DIR;

  const cwd = currentDir ?? process.cwd();
  if (cwd.endsWith('/mcp') || cwd.endsWith('\\mcp')) {
    return path.join(path.dirname(cwd), '.mw', 'store');
  }

  let dir = cwd;
  for (let depth = 0; depth < 5; depth++) {
    const packageJsonPath = path.join(dir, 'package.json');
    if (fs.existsSync(packageJsonPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf-8')) as { name?: string };
        if (pkg.name === 'medicine-wheel') {
          return path.join(dir, '.mw', 'store');
        }
      } catch {
        // Keep walking upward.
      }
    }

    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  return path.join(cwd, '.mw', 'store');
}

/**
 * What makes two stored edges the same edge: the ordered pair, and the kinship
 * type when the edge carries one. An edge without a kinship type shares its
 * key with no edge that has one, so writing either never replaces the other.
 */
function edgeKey(edge: Pick<StoredEdge, 'from_id' | 'to_id' | 'kinship_type'>): string {
  // JSON-array encoding avoids false collisions when IDs contain the delimiter.
  return JSON.stringify(
    edge.kinship_type ? [edge.from_id, edge.to_id, edge.kinship_type] : [edge.from_id, edge.to_id],
  );
}

/** True for the edge of this pair with this kinship type, or with none when none is named. */
function isEdge(candidate: StoredEdge, fromId: string, toId: string, kinshipType?: string): boolean {
  return (
    candidate.from_id === fromId &&
    candidate.to_id === toId &&
    (candidate.kinship_type || '') === (kinshipType || '')
  );
}

function sortByNewest<T extends Record<K, string>, K extends keyof T>(field: K) {
  return (left: T, right: T): number => Date.parse(right[field]) - Date.parse(left[field]);
}


function isProcessAlive(pid: number): boolean {
  try {
    // Signal 0 checks process existence without sending a real signal.
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function isLockStale(lockPath: string): boolean {
  let mtimeMs: number;
  try {
    mtimeMs = fs.statSync(lockPath).mtimeMs;
  } catch {
    return false; // Lock already gone — nothing to reap.
  }

  try {
    const content = fs.readFileSync(lockPath, 'utf-8').trim();
    const parsed = JSON.parse(content) as { pid?: unknown; created_at?: unknown };

    const pid = typeof parsed.pid === 'number' ? parsed.pid : null;
    const createdAt =
      typeof parsed.created_at === 'string' ? Date.parse(parsed.created_at) : NaN;

    // A lock held by a live process is never stale.
    if (pid !== null && isProcessAlive(pid)) {
      return false;
    }

    // PID is dead or unreadable — treat as stale after a 30-second grace period.
    const lockAgeMs = isNaN(createdAt) ? Infinity : Date.now() - createdAt;
    return lockAgeMs > 30_000;
  } catch {
    // A lock file we cannot read names no owner: a writer that died between
    // creating the file and stamping it, or a foreign lock format. Judging it
    // permanently held would leave the entity unwritable forever, so fall back
    // to its age — the same grace period a stamped lock gets.
    return Date.now() - mtimeMs > 30_000;
  }
}

async function acquireWriteLock(lockPath: string): Promise<string> {
  const ownerToken = `${process.pid}:${Date.now()}:${randomUUID()}`;
  const payload = JSON.stringify({
    token: ownerToken,
    pid: process.pid,
    created_at: new Date().toISOString(),
  });

  for (let attempt = 0; attempt < 20; attempt++) {
    let fd: number | undefined;

    try {
      fd = fs.openSync(lockPath, 'wx');
      fs.writeFileSync(fd, payload, 'utf-8');
      return ownerToken;
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'EEXIST') {
        throw error;
      }

      // Only remove the lock file when we are certain its owner is gone.
      if (isLockStale(lockPath)) {
        try {
          fs.unlinkSync(lockPath);
          console.warn(`[storage-provider/jsonl] Removed stale lock: ${lockPath}`);
        } catch {
          // Another process may have removed it first — that is fine.
        }
      } else {
        await sleep(Math.min(25 * (attempt + 1), 250));
      }
    } finally {
      if (fd !== undefined) {
        fs.closeSync(fd);
      }
    }
  }

  throw new Error(`[storage-provider/jsonl] Failed to acquire write lock: ${lockPath}`);
}

function releaseWriteLock(lockPath: string, ownerToken: string): void {
  try {
    const currentOwner = readLockOwner(lockPath);
    if (currentOwner !== ownerToken) {
      return;
    }

    fs.unlinkSync(lockPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      throw error;
    }
  }
}

function readLockOwner(lockPath: string): string | null {
  const content = fs.readFileSync(lockPath, 'utf-8').trim();
  if (!content) return null;

  try {
    const parsed = JSON.parse(content) as { token?: unknown };
    return typeof parsed.token === 'string' ? parsed.token : null;
  } catch {
    return null;
  }
}

function sleep(delayMs: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, delayMs);
  });
}
