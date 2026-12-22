import { useGT } from "gt-react";
import { Columns2Icon, MessagesSquareIcon } from "lucide-react";
import { createPortal } from "react-dom";

import { textDirection } from "~/textDirection";

import { useThreadContextDragGhost } from "./threadContextDrag";

export function ThreadContextDragGhost() {
  const gt = useGT();
  const ghost = useThreadContextDragGhost();
  if (ghost === null) return null;

  const splitBadge = (() => {
    const preview = ghost.splitPreview;
    if (preview === null) return null;
    switch (preview.kind) {
      case "pair-thread":
        return gt`Split`;
      case "reorder-thread":
        return gt`Reorder`;
      case "detach-thread":
        return gt`Detach`;
      case "move":
        return gt`Move`;
      case "replace":
        return gt`Replace`;
      case "insert":
        return preview.insertIndex === 0 ? gt`Split left` : gt`Split`;
    }
  })();

  return createPortal(
    <div
      aria-hidden="true"
      className="pointer-events-none fixed left-0 top-0 z-[100] flex max-w-72 items-center gap-2 rounded-lg border bg-popover px-3 py-2 text-sm shadow-lg"
      style={{ transform: `translate(${ghost.x + 12}px, ${ghost.y + 12}px)` }}
    >
      {splitBadge ? (
        <Columns2Icon className="size-4 shrink-0 text-primary" />
      ) : (
        <MessagesSquareIcon className="size-4 shrink-0 text-secondary-label" />
      )}
      <span className="truncate" dir={textDirection(ghost.title)}>
        {ghost.title}
      </span>
      {splitBadge ? (
        <span className="shrink-0 rounded-full bg-primary/12 px-1.5 py-0.5 text-2xs font-medium text-primary">
          {splitBadge}
        </span>
      ) : ghost.count > 1 ? (
        <span className="shrink-0 rounded-full bg-muted px-1.5 text-xs text-secondary-label">
          +{ghost.count - 1}
        </span>
      ) : null}
    </div>,
    document.body,
  );
}
