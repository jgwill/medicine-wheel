/**
 * Correction tools — repair a wheel record that should not have been written
 * as it was, and read a record's history (jgwill/medicine-wheel#200). Spec:
 * rispecs/record-corrections.spec.md.
 *
 * Corrections are kept by a wheel server: these tools go to its
 * `/api/corrections` door through MW_API_URL. The MCP's local JSONL store holds
 * no participations and no corrections, so without MW_API_URL the tools answer
 * with that reason and write nothing.
 *
 * No tool here checks who is calling. The wheel checks the standing of `by`
 * (an administrator, or the record's own voice); that the caller is `by` is the
 * check of the application in front of the wheel.
 */

import { CORRECTABLE_KINDS, CORRECTION_ACTIONS, CorrectionRequestSchema, replacementProblems } from "@medicine-wheel/ontology-core";
import type { Tool } from "../types.js";

const serverUrl = () => process.env.MW_API_URL?.trim().replace(/\/+$/, "") || null;

const noServer = () => ({
  status: "error",
  message:
    "Corrections are kept by a wheel server, and MW_API_URL is not set. The MCP's local store keeps no participations " +
    "and no corrections, so nothing was written. Set MW_API_URL to the wheel (e.g. http://127.0.0.1:8040).",
});

async function server(method: "GET" | "POST", path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${serverUrl()}${path}`, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: any;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text.slice(0, 400) };
  }
  if (!res.ok) {
    return {
      status: "error",
      http_status: res.status,
      message: data?.error ?? `The wheel answered ${res.status} on ${path}`,
      ...(data?.issues ? { issues: data.issues } : {}),
    };
  }
  return data;
}

export const correctionTools: Tool[] = [
  {
    name: "correct_record",
    description:
      "Correct (replace fields), retract or restore a wheel record that should not have been written as it was: a participation, " +
      "a diary entry, a node, an edge or a ceremony. The correction is kept beside the record with who made it, when and why, " +
      "and the original stays readable (read_record_history). An administrator corrects any record; a person corrects the records " +
      "that speak as them (a participation's speaks_as, a diary entry's participant). Only an administrator changes whose voice a " +
      "record carries; only that voice changes its own words. Identity fields (ids, a participation's ceremony and session, an " +
      "edge's ends) are never replaced: retract the record and write the right one. Needs MW_API_URL.",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: [...CORRECTABLE_KINDS], description: "The kind of record" },
        target_id: {
          type: "string",
          description: "The record's id. An edge is <from_id>-><to_id>, with #<kinship_type> when it has one",
        },
        action: { type: "string", enum: [...CORRECTION_ACTIONS], description: "replace fields, retract the record, or restore a retracted one" },
        replacement: {
          type: "object",
          description: "replace only: the fields and their new values. null removes an optional field",
          additionalProperties: true,
        },
        by: { type: "string", description: "The person node making the correction" },
        reason: { type: "string", description: "Why: required" },
        ruling_ref: { type: "string", description: "The word or ruling it follows, e.g. miadi-chronicle://587 take 261208131917" },
      },
      required: ["kind", "target_id", "action", "by", "reason"],
    },
    handler: async (args) => {
      const parsed = CorrectionRequestSchema.safeParse(args);
      if (!parsed.success) {
        return {
          status: "error",
          message: "Not a correction — nothing was written.",
          issues: parsed.error.issues.map((issue) => `${issue.path.join(".") || "arguments"}: ${issue.message}`),
        };
      }
      if (parsed.data.replacement) {
        const problems = replacementProblems(parsed.data.kind, parsed.data.replacement);
        if (problems.length) return { status: "error", message: "The replacement is not one this kind takes — nothing was written.", issues: problems };
      }
      if (!serverUrl()) return noServer();
      const answer = await server("POST", "/api/corrections", parsed.data);
      if (answer.status === "error") return answer;
      return { status: answer.correction?.action ?? "corrected", correction: answer.correction, current: answer.current, retracted: answer.retracted };
    },
  },
  {
    name: "read_record_history",
    description:
      "Read a wheel record's history: the record as first written, each correction in order (who, when, why, what changed), and the " +
      "record as it reads now. Without target_id, lists corrections newest first, filtered by kind or by the person who made them. Needs MW_API_URL.",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: [...CORRECTABLE_KINDS] },
        target_id: { type: "string", description: "The record's id; an edge is <from_id>-><to_id>[#<kinship_type>]" },
        by: { type: "string", description: "List the corrections this person made" },
        limit: { type: "number", description: "List at most this many" },
      },
    },
    handler: async (args) => {
      const { kind, target_id, by, limit } = (args ?? {}) as { kind?: string; target_id?: string; by?: string; limit?: number };
      if (target_id && !kind) return { status: "error", message: "A record's history names its kind and its target_id" };
      if (!serverUrl()) return noServer();
      const qs = new URLSearchParams();
      if (kind) qs.set("kind", kind);
      if (target_id) qs.set("target_id", target_id);
      if (by) qs.set("by", by);
      if (limit !== undefined) qs.set("limit", String(limit));
      return server("GET", `/api/corrections?${qs}`);
    },
  },
];
