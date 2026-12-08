/**
 * Medicine Wheel Data Store — Session-Ceremony Linking
 *
 * Bidirectional linking between agent sessions and ceremonies.
 *
 * Since 0.28.0 (jgwill/medicine-wheel#198) a link can name the participation
 * it indexes, with its role and origin. The participation record itself is
 * kept by the storage provider (`appendParticipation`). Redis stays an index
 * of the same records, keyed both ways. A link is one per ceremony and
 * session: when a session holds two participations in one ceremony, the link
 * names the one indexed last.
 */

import type {
  Participation,
  ParticipationOriginName,
  ParticipationRoleName,
} from '@medicine-wheel/ontology-core';
import { getRedis } from './connection.js';

export interface CeremonySessionLink {
  ceremony_id: string;
  session_id: string;
  linked_at: string;
  notes?: string;
  /** The participation this link indexes (0.28.0). */
  participation_id?: string;
  role?: ParticipationRoleName;
  origin?: ParticipationOriginName;
}

/** What a link says of the participation it indexes. */
export type SessionLinkParticipation = Pick<CeremonySessionLink, 'participation_id' | 'role' | 'origin'>;

export async function linkSessionToCeremony(
  ceremonyId: string,
  sessionId: string,
  notes?: string,
  participation?: SessionLinkParticipation
): Promise<void> {
  const redis = await getRedis();
  const now = new Date().toISOString();
  await redis.sAdd(`ceremony-sessions:${ceremonyId}`, sessionId);
  await redis.sAdd(`session-ceremony:${sessionId}`, ceremonyId);
  await redis.hSet(`ceremony-session-link:${ceremonyId}:${sessionId}`, {
    ceremony_id: ceremonyId,
    session_id: sessionId,
    linked_at: now,
    ...(notes && { notes }),
    ...(participation?.participation_id && { participation_id: participation.participation_id }),
    ...(participation?.role && { role: participation.role }),
    ...(participation?.origin && { origin: participation.origin }),
  });
}

/**
 * Indexes a stored participation: links its session and its ceremony both
 * ways and names the participation, its role and its origin on the link.
 */
export async function indexParticipation(participation: Participation): Promise<void> {
  await linkSessionToCeremony(participation.ceremony_id, participation.session.session_id, undefined, {
    participation_id: participation.id,
    role: participation.role,
    origin: participation.origin,
  });
}

export async function unlinkSessionFromCeremony(
  ceremonyId: string,
  sessionId: string
): Promise<void> {
  const redis = await getRedis();
  await redis.sRem(`ceremony-sessions:${ceremonyId}`, sessionId);
  await redis.sRem(`session-ceremony:${sessionId}`, ceremonyId);
  await redis.del(`ceremony-session-link:${ceremonyId}:${sessionId}`);
}

export async function getSessionsForCeremony(ceremonyId: string): Promise<string[]> {
  const redis = await getRedis();
  return redis.sMembers(`ceremony-sessions:${ceremonyId}`);
}

export async function getCeremoniesForSession(sessionId: string): Promise<string[]> {
  const redis = await getRedis();
  return redis.sMembers(`session-ceremony:${sessionId}`);
}

export async function getLinkMetadata(
  ceremonyId: string,
  sessionId: string
): Promise<CeremonySessionLink | null> {
  const redis = await getRedis();
  const data = await redis.hGetAll(`ceremony-session-link:${ceremonyId}:${sessionId}`);
  if (!data || Object.keys(data).length === 0) return null;
  return {
    ceremony_id: data.ceremony_id,
    session_id: data.session_id,
    linked_at: data.linked_at,
    notes: data.notes || undefined,
    ...(data.participation_id ? { participation_id: data.participation_id } : {}),
    ...(data.role ? { role: data.role as ParticipationRoleName } : {}),
    ...(data.origin ? { origin: data.origin as ParticipationOriginName } : {}),
  };
}
