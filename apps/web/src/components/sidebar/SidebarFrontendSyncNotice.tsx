import { parseSemver } from "@t3tools/shared/semver";
import { T } from "gt-react";
import { RefreshCwIcon } from "lucide-react";

import { isFrontendBehind, SYNCED_T3_VERSION } from "~/customFrontend";
import { useRunningAppVersion } from "~/state/desktopUpdate";
import { Alert, AlertDescription, AlertTitle } from "../ui/alert";

/** The app updates itself, but this frontend only gets new features when it is synced. */
export function SidebarFrontendSyncNotice() {
  const installedVersion = useRunningAppVersion();
  if (!isFrontendBehind(installedVersion)) return null;
  return (
    <Alert
      variant="info"
      size="compact"
      controlAlignment="first-line"
      className="mx-(--sidebar-row-content-inset)"
    >
      <RefreshCwIcon />
      <AlertTitle>
        <T>Custom UI is behind T3 Code</T>
      </AlertTitle>
      <AlertDescription>
        {`${buildLabel(SYNCED_T3_VERSION)} → ${buildLabel(installedVersion)}`}
      </AlertDescription>
    </Alert>
  );
}

/** A nightly's build number, or the whole version of a stable release. */
function buildLabel(version: string): string {
  return parseSemver(version)?.prerelease.at(-1) ?? version;
}
