import type { CloneState } from "@/domain/newProject";

export const CLONE_DELAY_MS = 2500;

export function mockCloneResult(remote: string): Exclude<CloneState, { status: "cloning" }> {
  if (/does-not-exist|missing/i.test(remote)) {
    return {
      status: "failed",
      message: `git clone ${remote.trim()}: Repository not found. Check the remote and that you have access to it.`,
    };
  }
  return { status: "ready" };
}
