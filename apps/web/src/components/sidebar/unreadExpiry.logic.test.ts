import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { describe, expect, it } from "vite-plus/test";

import {
  advanceUnreadExpiryState,
  hasFreshUnseenCompletion,
  UNREAD_EXPIRY_IDLE_MS,
} from "./unreadExpiry.logic";

describe("unreadExpiry.logic", () => {
  it("expires older unreads after 6 hours of inactivity", () => {
    const start = Date.parse("2026-12-17T08:00:00.000Z");
    const init = advanceUnreadExpiryState(null, start);
    expect(init.state).toEqual({ lastActiveAt: start, expiredBefore: 0 });
    expect(init.expiryChanged).toBe(false);

    // 2 hours later: stays active, no expiry
    const twoHours = start + 2 * 60 * 60 * 1_000;
    const mid = advanceUnreadExpiryState(init.state, twoHours);
    expect(mid.state.expiredBefore).toBe(0);
    expect(mid.expiryChanged).toBe(false);
    expect(mid.shouldPersist).toBe(true);

    // 6 hours after that: expires older unseen completions
    const sixHoursLater = twoHours + UNREAD_EXPIRY_IDLE_MS;
    const expired = advanceUnreadExpiryState(mid.state, sixHoursLater);
    expect(expired.state.expiredBefore).toBe(sixHoursLater);
    expect(expired.expiryChanged).toBe(true);
    expect(expired.shouldPersist).toBe(true);
  });

  it("filters out unseen completions older than expiredBefore while keeping newer ones", () => {
    const cutoff = Date.parse("2026-12-17T12:00:00.000Z");
    const staleThread = {
      lastVisitedAt: "2026-12-17T09:00:00.000Z",
      latestRun: {
        status: "completed",
        completedAt: "2026-12-17T11:00:00.000Z",
      } as EnvironmentThreadShell["latestRun"],
    };
    const freshThread = {
      lastVisitedAt: "2026-12-17T09:00:00.000Z",
      latestRun: {
        status: "completed",
        completedAt: "2026-12-17T12:30:00.000Z",
      } as EnvironmentThreadShell["latestRun"],
    };

    expect(hasFreshUnseenCompletion(staleThread, 0)).toBe(true);
    expect(hasFreshUnseenCompletion(staleThread, cutoff)).toBe(false);
    expect(hasFreshUnseenCompletion(freshThread, cutoff)).toBe(true);
  });
});
