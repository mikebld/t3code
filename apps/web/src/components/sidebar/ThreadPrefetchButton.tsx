import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ComponentPropsWithoutRef } from "react";

import { useThreadIntentPrefetch } from "./useThreadIntentPrefetch";

/** Button that mounts a thread's projection after 150ms of mouse hover or on pointerdown. */
export function ThreadPrefetchButton({
  threadRef,
  onPointerEnter,
  onPointerLeave,
  onPointerDown,
  ...props
}: ComponentPropsWithoutRef<"button"> & { readonly threadRef: ScopedThreadRef }) {
  const prefetch = useThreadIntentPrefetch(threadRef);
  return (
    <button
      {...props}
      onPointerEnter={(event) => {
        prefetch.onPointerEnter(event);
        onPointerEnter?.(event);
      }}
      onPointerLeave={(event) => {
        prefetch.onPointerLeave();
        onPointerLeave?.(event);
      }}
      onPointerDown={(event) => {
        prefetch.onPointerDown();
        onPointerDown?.(event);
      }}
    />
  );
}
