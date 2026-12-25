import { describe, expect, it } from "vite-plus/test";

import { resolveComposerControlsOwnership } from "./composerControlsOwnership";

const base = {
  permissionsShownInStrip: false,
  collapsed: false,
  measuredHiddenBlockCount: 0,
};

describe("resolveComposerControlsOwnership", () => {
  it("always names the permissions in a chip", () => {
    expect(resolveComposerControlsOwnership(base)).toMatchObject({
      accessDisplay: "label",
      showModeBlock: true,
    });
  });

  it("leaves them to the new-thread strip", () => {
    expect(
      resolveComposerControlsOwnership({ ...base, permissionsShownInStrip: true }).showModeBlock,
    ).toBe(false);
  });

  it("moves a chip that does not fit into the overflow menu", () => {
    expect(
      resolveComposerControlsOwnership({ ...base, measuredHiddenBlockCount: 1 }),
    ).toMatchObject({ hiddenBlockIds: ["mode"], overflowShowsPermissions: true });
  });
});
