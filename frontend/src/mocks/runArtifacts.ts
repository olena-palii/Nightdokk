import type { RunArtifact } from "@/domain/types";

export const STREAM_ARTIFACTS: readonly RunArtifact[] = [
  { name: "stream.jsonl", kind: "log", size: "184 KB" },
];

export const LOG_ARTIFACTS: readonly RunArtifact[] = [
  ...STREAM_ARTIFACTS,
  { name: "container.log", kind: "log", size: "22 KB" },
];

export const REPORT_ARTIFACTS: readonly RunArtifact[] = [
  { name: "REPORT.md", kind: "report", size: "5.8 KB" },
  ...STREAM_ARTIFACTS,
  { name: "after-fix.png", kind: "screenshot", size: "212 KB" },
];
