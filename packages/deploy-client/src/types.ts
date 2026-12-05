/** Deploy types live in the IPC contract so main and renderer share them. */
export type {
  DeployTargetKind,
  DeployTarget,
  DeploymentStatus,
  DeployPhase,
  DeployErrorCode,
  DeployError,
  DeployEvent,
  ReleaseInfo,
  Deployment,
  ServerInfo,
  TargetCandidate
} from "@polymuse/ide-protocol";

export interface DeployOptions {
  /** Re-upload even when this exact bundle is already deployed. */
  force?: boolean;
  /** Override the slug (defaults to the target name). */
  name?: string;
  env?: Record<string, string>;
}

export interface DeployResult {
  deployment: import("@polymuse/ide-protocol").Deployment;
  /** True when the same bundle was already built and is live. */
  reused: boolean;
}
