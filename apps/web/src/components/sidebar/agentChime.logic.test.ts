import { describe, expect, it } from "vite-plus/test";

import {
  detectAgentChimeTransition,
  formatWindowTitleWithBadge,
  type ThreadChimeSnapshot,
} from "./agentChime.logic";

describe("agentChime.logic", () => {
  it("never triggers a chime on initial bootstrap", () => {
    const next = new Map<string, ThreadChimeSnapshot>([
      ["env:t1", { blocked: true, working: false, errored: false, unseenDone: false }],
    ]);
    expect(detectAgentChimeTransition(null, next)).toBeNull();
  });

  it("detects approval, error, and completion transitions in priority order", () => {
    const prev = new Map<string, ThreadChimeSnapshot>([
      ["env:t1", { blocked: false, working: true, errored: false, unseenDone: false }],
      ["env:t2", { blocked: false, working: true, errored: false, unseenDone: false }],
    ]);

    const completed = new Map<string, ThreadChimeSnapshot>([
      ["env:t1", { blocked: false, working: false, errored: false, unseenDone: true }],
      ["env:t2", { blocked: false, working: true, errored: false, unseenDone: false }],
    ]);
    expect(detectAgentChimeTransition(prev, completed)).toBe("done");

    const errored = new Map<string, ThreadChimeSnapshot>([
      ["env:t1", { blocked: false, working: false, errored: true, unseenDone: false }],
      ["env:t2", { blocked: false, working: false, errored: false, unseenDone: true }],
    ]);
    expect(detectAgentChimeTransition(prev, errored)).toBe("error");

    const blockedAndErrored = new Map<string, ThreadChimeSnapshot>([
      ["env:t1", { blocked: false, working: false, errored: true, unseenDone: false }],
      ["env:t2", { blocked: true, working: true, errored: false, unseenDone: false }],
    ]);
    expect(detectAgentChimeTransition(prev, blockedAndErrored)).toBe("approval");
  });

  it("prefixes and strips window title badge counts without stacking", () => {
    expect(formatWindowTitleWithBadge("T3 Code", 3)).toBe("(3) T3 Code");
    expect(formatWindowTitleWithBadge("(3) T3 Code", 1)).toBe("(1) T3 Code");
    expect(formatWindowTitleWithBadge("(1) T3 Code", 0)).toBe("T3 Code");
  });
});
