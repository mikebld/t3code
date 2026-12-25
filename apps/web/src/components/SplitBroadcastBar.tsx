import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts/environment";
import { DEFAULT_RUNTIME_MODE } from "@t3tools/contracts/providerPolicy";
import { formatModelSlugName } from "@t3tools/shared/model";
import { useGT } from "gt-react";
import { PlusIcon, RadioIcon, SendHorizontalIcon, XIcon } from "lucide-react";
import { memo, useEffect, useEffectEvent, useRef, useState } from "react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { cn, isMacPlatform, newMessageId } from "../lib/utils";
import { isModelPickerOpen } from "../modelPickerVisibility";
import { MAX_SPLIT_PANES } from "../splitThreadStore.logic";
import { readEnvironmentScope } from "../state/session";
import { environmentThreadShells, threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { DEFAULT_INTERACTION_MODE } from "../types";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { toastManager } from "./ui/toast";

export const SplitBroadcastBar = memo(function SplitBroadcastBar({
  panes,
  primaryRef,
  primaryProjectRef,
  onNewThreadInSplit,
}: {
  readonly panes: ReadonlyArray<ScopedThreadRef>;
  readonly primaryRef: ScopedThreadRef;
  readonly primaryProjectRef: ScopedProjectRef | null;
  readonly onNewThreadInSplit: (anchorRef: ScopedThreadRef, projectRef: ScopedProjectRef) => void;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [sending, setSending] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const shells = useAtomValue(environmentThreadShells.threadShellsAtom);
  const startThreadTurn = useOrchestrationCommand(threadEnvironment.startTurn, {
    reportFailure: false,
  });

  const isMac = typeof navigator !== "undefined" && isMacPlatform(navigator.platform);
  const toggleShortcut = isMac ? "⌘⇧B" : "Ctrl+Shift+B";
  const sendShortcut = isMac ? "⌘↵" : "Ctrl+↵";

  const paneEntries = panes.map((ref) => {
    const key = scopedThreadKey(ref);
    const shell =
      shells.find(
        (candidate) =>
          candidate.environmentId === ref.environmentId && candidate.id === ref.threadId,
      ) ?? null;
    const title = shell?.title.trim() || gt`Thread`;
    const modelLabel = shell ? formatModelSlugName(shell.modelSelection.model) : null;
    return { ref, key, shell, title, modelLabel };
  });

  const toggleOpen = useEffectEvent(() => {
    setOpen((current) => {
      const next = !current;
      if (next) {
        window.requestAnimationFrame(() => inputRef.current?.focus());
      }
      return next;
    });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- global Cmd/Ctrl+Shift+B toggle for split broadcast bar
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (isCommandPaletteOpen() || isModelPickerOpen()) return;
      const modMatch = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
      if (!modMatch || !event.shiftKey || event.altKey) return;
      if (event.key.toLowerCase() !== "b") return;
      event.preventDefault();
      event.stopPropagation();
      toggleOpen();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [isMac]);

  const handleBroadcastSend = async () => {
    const text = prompt.trim();
    if (!text || sending || paneEntries.length === 0) return;

    const sendable = paneEntries.filter(
      (entry) =>
        entry.shell !== null &&
        readEnvironmentScope(entry.ref.environmentId, AuthOrchestrationOperateScope),
    );
    if (sendable.length === 0) return;

    setSending(true);
    const results = await Promise.all(
      sendable.map((entry) =>
        startThreadTurn({
          environmentId: entry.ref.environmentId,
          input: {
            threadId: entry.ref.threadId,
            message: {
              messageId: newMessageId(),
              role: "user",
              text,
              attachments: [],
            },
            modelSelection: entry.shell!.modelSelection,
            runtimeMode: entry.shell!.runtimeMode ?? DEFAULT_RUNTIME_MODE,
            interactionMode: entry.shell!.interactionMode ?? DEFAULT_INTERACTION_MODE,
          },
        }),
      ),
    );
    setSending(false);

    const failures = results.filter(
      (result) => result._tag === "Failure" && !isAtomCommandInterrupted(result),
    );
    const succeeded = results.length - failures.length;

    if (succeeded > 0) {
      setPrompt("");
      setOpen(false);
      toastManager.add({
        type: failures.length > 0 ? "warning" : "success",
        title:
          failures.length > 0
            ? gt`Sent to ${{ sent: succeeded }} of ${{ total: results.length }} panes`
            : gt`Broadcast sent to ${{ count: succeeded }} panes`,
      });
    } else if (failures[0]?._tag === "Failure") {
      const failure = squashAtomCommandFailure(failures[0]);
      toastManager.add({
        type: "error",
        title: gt`Broadcast failed`,
        description:
          failure instanceof Error ? failure.message : gt`Could not send to split panes.`,
      });
    }
  };

  if (!open) {
    return (
      <div className="pointer-events-none absolute top-2 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1">
        <SharedTooltipTrigger
          render={
            <button
              type="button"
              onClick={() => {
                setOpen(true);
                window.requestAnimationFrame(() => inputRef.current?.focus());
              }}
              aria-label={gt`Broadcast prompt to all split panes`}
              className="pointer-events-auto inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border/75 bg-popover/90 px-2.5 py-1 text-3xs font-medium text-muted-foreground shadow-sm backdrop-blur-md transition-colors outline-hidden ring-ring hover:border-primary/45 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset"
            />
          }
          label={gt`Send one prompt to all ${{ count: paneEntries.length }} panes (${{ shortcut: toggleShortcut }})`}
          side="bottom"
        >
          <RadioIcon className="size-3 text-primary" />
          <span>{gt`Broadcast (${{ count: paneEntries.length }})`}</span>
        </SharedTooltipTrigger>

        {paneEntries.length < MAX_SPLIT_PANES && primaryProjectRef !== null ? (
          <SharedTooltipTrigger
            render={
              <button
                type="button"
                onClick={() => onNewThreadInSplit(primaryRef, primaryProjectRef)}
                aria-label={gt`Compare with new split thread`}
                className="pointer-events-auto inline-flex size-6 cursor-pointer items-center justify-center rounded-full border border-border/75 bg-popover/90 text-muted-foreground shadow-sm backdrop-blur-md transition-colors outline-hidden ring-ring hover:border-primary/45 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset"
              />
            }
            label={gt`Compare with new thread in split`}
            side="bottom"
          >
            <PlusIcon className="size-3" />
          </SharedTooltipTrigger>
        ) : null}
      </div>
    );
  }

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 z-40 flex justify-center px-4">
      <div className="pointer-events-auto flex w-full max-w-xl flex-col gap-2 rounded-xl border border-primary/35 bg-popover/95 p-2.5 shadow-lg backdrop-blur-md">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            <span className="inline-flex items-center gap-1 text-3xs font-semibold uppercase tracking-wider text-primary">
              <RadioIcon className="size-3" />
              {gt`Broadcast`}
            </span>
            {paneEntries.map((entry) => (
              <span
                key={entry.key}
                className="inline-flex max-w-44 items-center gap-1 truncate rounded-md border border-border/60 bg-muted/45 px-1.5 py-0.5 text-3xs text-foreground/85"
              >
                <span className="truncate">{entry.title}</span>
                {entry.modelLabel ? (
                  <span className="shrink-0 text-muted-foreground">{`· ${entry.modelLabel}`}</span>
                ) : null}
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label={gt`Close broadcast bar`}
            className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors outline-hidden ring-ring hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset"
          >
            <XIcon className="size-3.5" />
          </button>
        </div>

        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            rows={2}
            value={prompt}
            disabled={sending}
            onChange={(event) => setPrompt(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                setOpen(false);
                return;
              }
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey || !event.shiftKey)) {
                event.preventDefault();
                void handleBroadcastSend();
              }
            }}
            placeholder={gt`Send the same prompt to all ${{ count: paneEntries.length }} panes...`}
            className="min-h-11 max-h-32 min-w-0 flex-1 resize-none rounded-lg border border-border/70 bg-background/75 px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground/70 outline-hidden focus-visible:border-primary/60"
          />
          <button
            type="button"
            disabled={sending || prompt.trim().length === 0}
            onClick={() => void handleBroadcastSend()}
            className={cn(
              "inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-45",
            )}
          >
            <SendHorizontalIcon className="size-3.5" />
            <span>{sending ? gt`Sending...` : gt`Send (${{ shortcut: sendShortcut }})`}</span>
          </button>
        </div>
      </div>
    </div>
  );
});
