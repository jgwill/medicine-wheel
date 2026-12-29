/**
 * Mark tools — read what people said on the wheel canvas, and answer in the
 * same thread (jgwill/medicine-wheel#218). Spec: rispecs/wheel-marks.spec.md.
 *
 * Marks are kept by a wheel server: these tools go to its `/api/marks` door
 * through MW_API_URL. Without it they answer with that reason and write nothing.
 *
 * An entry written here always carries the role `agent`. A person speaks from
 * the graph page. The wheel does not prove who `as` is.
 */

import { MARK_KINDS, MARK_STATUSES, MarkRequestSchema } from "@medicine-wheel/ontology-core";
import type { Tool } from "../types.js";

const serverUrl = () => process.env.MW_API_URL?.trim().replace(/\/+$/, "") || null;

const noServer = () => ({
  status: "error",
  message: "Marks are kept by a wheel server, and MW_API_URL is not set, so nothing was read or written. Set MW_API_URL to the wheel.",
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

/** Checks an entry here, so a malformed one never reaches the wheel, then writes it. */
async function say(entry: Record<string, unknown>): Promise<any> {
  const parsed = MarkRequestSchema.safeParse(entry);
  if (!parsed.success) {
    return {
      status: "error",
      message: "Nothing was written.",
      issues: parsed.error.issues.map((issue) => `${issue.path.join(".") || "arguments"}: ${issue.message}`),
    };
  }
  if (!serverUrl()) return noServer();
  return server("POST", "/api/marks", parsed.data);
}

type Args = Record<string, any>;
const speaker = (args: Args) => ({ id: args.as_id ?? "agent", name: args.as, role: "agent" });

const AS = { type: "string", description: "Your own name, shown beside your words" } as const;
const AS_ID = { type: "string", description: "Your node on the wheel, when you have one" } as const;

export const markTools: Tool[] = [
  {
    name: "read_wheel_marks",
    description:
      "Read the marks people left on the wheel canvas (the graph page): each is something said about a being, a kind, a direction or an " +
      "area, with its thread. By default, the ones that wait on an agent. `elements` name what a mark is about: `being:<node id>` is a " +
      "node get_relational_node reads. What a mark says is a person's words about the wheel. Answer with answer_wheel_mark. Needs MW_API_URL.",
    inputSchema: {
      type: "object",
      properties: {
        all: { type: "boolean", description: "Every mark, resolved ones too, not only those that wait on an agent" },
        status: { type: "string", enum: [...MARK_STATUSES], description: "Only the marks that stand so" },
        element: { type: "string", description: "Only the marks about this element, e.g. being:<node id> or direction:west" },
        mark_id: { type: "string", description: "One mark" },
        limit: { type: "number", description: "At most this many, oldest first" },
      },
    },
    handler: async (raw) => {
      if (!serverUrl()) return noServer();
      const args = (raw ?? {}) as Args;
      const qs = new URLSearchParams();
      if (args.mark_id) qs.set("id", args.mark_id);
      if (args.status) qs.set("status", args.status);
      if (args.element) qs.set("element", args.element);
      if (args.limit !== undefined) qs.set("limit", String(args.limit));
      if (!args.all && !args.status && !args.mark_id) qs.set("waiting_on", "agent");
      return server("GET", `/api/marks?${qs}`);
    },
  },
  {
    name: "answer_wheel_mark",
    description:
      "Answer a mark in its thread, as yourself. The person finds the answer at the place they marked. With `resolve`, close the thread " +
      "too, with or without words: do it when the person asked for something and it is done. Needs MW_API_URL.",
    inputSchema: {
      type: "object",
      properties: {
        mark_id: { type: "string", description: "The mark, from read_wheel_marks" },
        text: { type: "string", description: "What you answer" },
        resolve: { type: "boolean", description: "Close the thread" },
        as: AS,
        as_id: AS_ID,
      },
      required: ["mark_id", "as"],
    },
    handler: async (raw) => {
      const args = (raw ?? {}) as Args;
      if (!args.text && !args.resolve) return { status: "error", message: "Nothing was written: give the text of an answer, or resolve: true." };
      const author = speaker(args);
      let answer: any;
      if (args.text) {
        answer = await say({ act: "reply", mark_id: args.mark_id, author, text: args.text });
        if (answer.status === "error") return answer;
      }
      if (args.resolve) {
        const resolved = await say({ act: "resolve", mark_id: args.mark_id, author });
        // The words are already written: say so, rather than an error that hides them.
        if (resolved.status === "error") return answer ? { status: "answered", mark: answer.mark, not_resolved: resolved.message } : resolved;
        answer = resolved;
      }
      return { status: args.resolve ? "resolved" : "answered", mark: answer.mark };
    },
  },
  {
    name: "leave_wheel_mark",
    description:
      "Leave a mark of your own on the wheel canvas: a question or a comment, at the being, kind or direction it is about, for people to " +
      "find there. Whoever can open this wheel reads it. Needs MW_API_URL.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "What you say" },
        elements: {
          type: "array",
          items: { type: "string" },
          description: "What it is about: being:<node id>, kind:<direction>/<kind> or direction:<name>",
        },
        kind: { type: "string", enum: [...MARK_KINDS], description: "comment when left out. delete: it should go" },
        as: AS,
        as_id: AS_ID,
      },
      required: ["text", "elements", "as"],
    },
    handler: async (raw) => {
      const args = (raw ?? {}) as Args;
      // Without a place the canvas has nowhere to show it.
      if (!Array.isArray(args.elements) || !args.elements.length) return { status: "error", message: "Nothing was written: name at least one element the mark is about." };
      const answer = await say({ act: "mark", author: speaker(args), text: args.text, elements: args.elements, ...(args.kind ? { kind: args.kind } : {}) });
      return answer.status === "error" ? answer : { status: "left", mark: answer.mark };
    },
  },
];
