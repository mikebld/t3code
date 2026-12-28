import { describe, expect, it } from "vite-plus/test";

import { isFrontendBehind } from "./customFrontend";

describe("isFrontendBehind", () => {
  const synced = "0.1.19-nightly.20261227.6898";

  it.each([
    ["a newer nightly", "0.1.19-nightly.20261228.6911", true],
    ["a newer stable release", "0.1.19", true],
    ["the synced version", synced, false],
    ["an older app, when the frontend was synced ahead", "0.1.18-nightly.20261225.6800", false],
  ])("with %s", (_, installed, behind) => {
    expect(isFrontendBehind(installed, synced)).toBe(behind);
  });
});
