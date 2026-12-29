"use client";

import { useState } from "react";

/**
 * Asked at a person's first mark, and from the panel afterwards: where their
 * marks are kept, and under which name. Nothing is sent before they answer.
 */
export function MarkKeepingDialog({
  name: known = "",
  wheelOnly = false,
  onWheel,
  onBrowser,
  onDismiss,
}: {
  name?: string;
  /** Answering a mark that is on the wheel can only be kept there. */
  wheelOnly?: boolean;
  onWheel: (name: string) => void;
  onBrowser: () => void;
  onDismiss: () => void;
}) {
  const [name, setName] = useState(known);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4" onClick={onDismiss}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="mark-keeping-title"
        className="w-full max-w-sm space-y-3 rounded-xl border border-white/15 bg-[#12122a] p-4 text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          onDismiss();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onWheel(name.trim());
        }}
      >
        <h2 id="mark-keeping-title" className="text-base font-semibold">
          {wheelOnly ? "Your name" : "Where should your marks be kept?"}
        </h2>
        <p className="text-sm text-gray-300">
          On the wheel, anyone who can open it reads your marks under your name, and an agent can answer them.
          {!wheelOnly && " In this browser, only you see them."}
        </p>
        <label className="block text-sm text-gray-300">
          {wheelOnly ? "Shown beside your words" : "Your name"}
          {/* 16px, so an iPhone does not zoom the page into the field. */}
          <input
            autoFocus
            value={name}
            maxLength={120}
            autoComplete="name"
            onChange={(e) => setName(e.target.value)}
            className="mt-1 block min-h-11 w-full rounded-md border border-white/20 bg-white/5 px-3 text-base text-white"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={!name.trim()}
            className="min-h-11 rounded-md bg-yellow-400/20 px-3 text-sm text-yellow-200 hover:bg-yellow-400/30 disabled:opacity-50"
          >
            Keep them on the wheel
          </button>
          <button
            type="button"
            onClick={wheelOnly ? onDismiss : onBrowser}
            className="min-h-11 rounded-md bg-white/10 px-3 text-sm hover:bg-white/15"
          >
            {wheelOnly ? "Cancel" : "Keep them in this browser"}
          </button>
        </div>
      </form>
    </div>
  );
}
