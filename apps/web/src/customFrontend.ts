import { compareSemverVersions } from "@t3tools/shared/semver";

/** The T3 Code release this frontend was last synced with. scripts/sync-custom-frontend.sh writes it. */
export const SYNCED_T3_VERSION = "0.1.19-nightly.20261230.7005";

export function isFrontendBehind(
  installedVersion: string,
  syncedVersion = SYNCED_T3_VERSION,
): boolean {
  return compareSemverVersions(installedVersion, syncedVersion) > 0;
}
