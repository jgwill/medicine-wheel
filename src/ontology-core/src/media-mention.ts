/**
 * What a turn or a diary entry speaks about, when it is a film, a piece of
 * music or another file (0.35.0, jgwill/medicine-wheel#212).
 *
 * The wheel keeps the address and checks its form. It does not read the
 * address, and it does not say what the file is or who may open it: the door
 * in front of the wheel knows that.
 */

import { z } from 'zod';

/** One file a record speaks about, by the address of that exact file. */
export interface MediaMention {
  /** Its address, e.g. `miadi-media:<sha256>`, or an `https:` address. */
  address: string;
  /** What it was called when the record was written. */
  title?: string;
}

/** How many a single record may name. */
export const MEDIA_MENTIONS_MAX = 12;

/** Schemes that carry code or content, or that open only on the writer's own machine. */
const NOT_AN_ADDRESS = new Set(['javascript', 'vbscript', 'data', 'blob', 'file', 'about']);

/** True for an address another reader could open: `<scheme>:<something>`, with no space in it. */
export function isMediaAddress(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048) return false;
  const scheme = /^([a-z][a-z0-9+.-]*):[^\s<>"\\\p{Cc}]+$/iu.exec(value)?.[1];
  return scheme !== undefined && !NOT_AN_ADDRESS.has(scheme.toLowerCase());
}

export const MediaMentionSchema = z
  .object({
    address: z.string().refine(isMediaAddress, 'An address is <scheme>:<path>, such as miadi-media:<sha256> or https://…'),
    title: z.string().trim().min(1).max(300).optional(),
  })
  .strict();

export const MediaMentionsSchema = z.array(MediaMentionSchema).max(MEDIA_MENTIONS_MAX);

/** True when a record names this address in its `media`. */
export function mentionsMedia(record: { media?: unknown }, address: string): boolean {
  return Array.isArray(record.media) && record.media.some((one) => (one as MediaMention | null)?.address === address);
}
