"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { replyToMark, stampMark, type WheelMark, type WheelMarkDraft } from "@medicine-wheel/graph-viz/wheel";

import { loadMarkKeeping, loadWheelMarks, persistMarkKeeping, persistWheelMarks, type MarkKeeping } from "./wheel-canvas-storage";
import { leaveMark, marksInOrder, putOnWheel, readWheelMarks, replyToWheelMark, resolveWheelMark, type KeptMark } from "./wheel-marks";

/** Who speaks in a mark that stays in this browser. */
const ME = { id: "graph-page", name: "You", role: "person" } as const;
const REFRESH_MS = 30_000;

/** What waits for the person to say where their marks go, or for their name. */
type Asking = { draft: WheelMarkDraft } | { answer: string; text?: string } | "settings";

/**
 * The marks of the graph page (jgwill/medicine-wheel#218): the wheel's, and the
 * ones a person decided to keep in this browser. The first mark asks where it
 * goes. Words that could not be sent are kept here or shown again, never lost.
 */
export function useWheelMarks() {
  const [kept, setKept] = useState<KeptMark[]>([]);
  const [shared, setShared] = useState<WheelMark[]>([]);
  const [reached, setReached] = useState(true);
  const [keeping, setKeeping] = useState<MarkKeeping>({ where: null, name: "" });
  const [asking, setAsking] = useState<Asking | null>(null);
  const [moving, setMoving] = useState(false);
  // A list asked for before a write must not replace what the write returned.
  const turn = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const marks = await readWheelMarks();
      if (mine === turn.current) setShared(marks);
      setReached(true);
    } catch {
      setReached(false);
    }
  }, []);

  useEffect(() => {
    setKept(loadWheelMarks());
    setKeeping(loadMarkKeeping());
    void refresh();
    const whenSeen = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(whenSeen, REFRESH_MS);
    document.addEventListener("visibilitychange", whenSeen);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", whenSeen);
    };
  }, [refresh]);

  const changeKept = useCallback((change: (marks: KeptMark[]) => KeptMark[]) => {
    setKept((current) => {
      const next = change(current);
      if (!persistWheelMarks(next)) toast.error("Could not keep the mark in this browser");
      return next;
    });
  }, []);

  const keepHere = useCallback(
    (draft: WheelMarkDraft) =>
      changeKept((all) => [...all, stampMark(draft, ME, `mark-${Date.now().toString(36)}`, new Date().toISOString())]),
    [changeKept],
  );

  const settle = useCallback((mark: WheelMark) => {
    turn.current++;
    setReached(true);
    setShared((all) => [...all.filter((m) => m.id !== mark.id), mark]);
  }, []);

  const leave = useCallback(
    async (name: string, draft: WheelMarkDraft) => {
      try {
        settle(await leaveMark(name, draft));
      } catch (error) {
        keepHere(draft);
        toast.error("Your mark is not on the wheel. It is kept in this browser.", { description: (error as Error).message });
      }
    },
    [keepHere, settle],
  );

  /** Say `text` in a thread of the wheel, or resolve it when there is none. */
  const answer = useCallback(
    async (name: string, id: string, text?: string) => {
      try {
        settle(text === undefined ? await resolveWheelMark(name, id) : await replyToWheelMark(name, id, text));
      } catch (error) {
        if (text === undefined) toast.error("The mark was not resolved", { description: (error as Error).message });
        else toast.error("Your reply was not sent. These are your words:", { description: text, duration: 60_000 });
      }
    },
    [settle],
  );

  const add = useCallback(
    (draft: WheelMarkDraft) => {
      if (keeping.where === "wheel") void leave(keeping.name, draft);
      else if (keeping.where === "browser") keepHere(draft);
      else setAsking({ draft });
    },
    [keeping, leave, keepHere],
  );

  const isKept = useCallback((id: string) => kept.some((m) => m.id === id), [kept]);

  const reply = useCallback(
    (id: string, text: string) => {
      if (isKept(id)) changeKept((all) => all.map((m) => (m.id === id ? { ...m, ...replyToMark(m, ME, text, new Date().toISOString()) } : m)));
      else if (keeping.name) void answer(keeping.name, id, text);
      else setAsking({ answer: id, text });
    },
    [isKept, changeKept, keeping.name, answer],
  );

  const resolve = useCallback(
    (id: string) => {
      if (isKept(id)) changeKept((all) => all.map((m) => (m.id === id ? { ...m, status: "resolved" } : m)));
      else if (keeping.name) void answer(keeping.name, id);
      else setAsking({ answer: id });
    },
    [isKept, changeKept, keeping.name, answer],
  );

  const remember = (next: MarkKeeping) => {
    setKeeping(next);
    persistMarkKeeping(next);
  };

  const toMove = kept.filter((m) => m.status !== "resolved");
  const putKeptOnWheel = async () => {
    setMoving(true);
    try {
      for (const mark of toMove) {
        await putOnWheel(keeping.name, mark, (rest) =>
          changeKept((all) => (rest ? all.map((m) => (m.id === mark.id ? rest : m)) : all.filter((m) => m.id !== mark.id))),
        );
      }
    } catch (error) {
      toast.error("Some marks are still in this browser only", { description: (error as Error).message });
    } finally {
      setMoving(false);
      void refresh();
    }
  };

  const answering = asking !== null && asking !== "settings" && "answer" in asking;
  return {
    marks: useMemo(() => marksInOrder(shared, kept), [shared, kept]),
    /** How many of the marks shown are in this browser only. */
    keptHere: kept.length,
    toMove: toMove.length,
    reached,
    keeping,
    moving,
    add,
    reply,
    resolve,
    refresh,
    putKeptOnWheel,
    askWhere: () => setAsking("settings"),
    /** What `MarkKeepingDialog` needs while it is open, else `null`. */
    dialog: asking && {
      name: keeping.name,
      wheelOnly: answering,
      onWheel: (name: string) => {
        setAsking(null);
        if (asking !== "settings" && "answer" in asking) {
          // Giving a name to answer says nothing about where new marks go.
          remember({ ...keeping, name });
          void answer(name, asking.answer, asking.text);
          return;
        }
        remember({ where: "wheel", name });
        if (asking !== "settings") void leave(name, asking.draft);
      },
      onBrowser: () => {
        setAsking(null);
        remember({ where: "browser", name: keeping.name });
        if (asking !== "settings" && "draft" in asking) keepHere(asking.draft);
      },
      onDismiss: () => {
        setAsking(null);
        if (asking === "settings") return;
        if ("draft" in asking) {
          keepHere(asking.draft);
          toast("Your mark is kept in this browser");
        } else if (asking.text !== undefined) {
          toast("Your reply was not sent. These are your words:", { description: asking.text, duration: 60_000 });
        }
      },
    },
  };
}
