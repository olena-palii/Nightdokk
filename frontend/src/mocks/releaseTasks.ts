import { newTicket } from "@/domain/tickets";
import type { BoardTask, Story } from "@/domain/types";

export const RELEASE_STORY: Story = newTicket({ id: "st-10", key: "ND-59", boardId: "brd-3", title: "Ship v0.2", type: "story" });

export const RELEASE_TASKS: readonly BoardTask[] = [
  { id: "tsk-60", key: "ND-60", boardId: "brd-3", parentId: "st-10", title: "Freeze the list of changes", priority: "P1", waitsFor: [], work: { kind: "human", column: "doing" } },
  { id: "tsk-61", key: "ND-61", boardId: "brd-3", parentId: "st-10", title: "Write the upgrade notes", priority: "P2", waitsFor: ["tsk-60"], work: { kind: "human", column: "backlog" } },
  { id: "tsk-62", key: "ND-62", boardId: "brd-3", parentId: "st-10", title: "Build the release image", priority: "P1", waitsFor: ["tsk-60"], work: { kind: "to_start" } },
  { id: "tsk-63", key: "ND-63", boardId: "brd-3", parentId: "st-10", title: "Test the upgrade on a copy of the data", priority: "P0", waitsFor: ["tsk-62"], work: { kind: "to_start" } },
  { id: "tsk-64", key: "ND-64", boardId: "brd-3", parentId: "st-10", title: "Test the rollback", priority: "P1", waitsFor: ["tsk-63"], work: { kind: "to_start" } },
  { id: "tsk-65", key: "ND-65", boardId: "brd-3", parentId: null, title: "Measure the start time", priority: "P2", waitsFor: ["tsk-62"], work: { kind: "to_start" } },
  { id: "tsk-66", key: "ND-66", boardId: "brd-3", parentId: "st-10", title: "Fix what the tests found", priority: "P1", waitsFor: ["tsk-64", "tsk-65"], work: { kind: "human", column: "backlog" } },
  { id: "tsk-67", key: "ND-67", boardId: "brd-3", parentId: "st-10", title: "Check the release on a tablet", priority: "P2", waitsFor: ["tsk-66", "tsk-20"], work: { kind: "human", column: "backlog" } },
  { id: "tsk-68", key: "ND-68", boardId: "brd-3", parentId: "st-10", title: "Approve the release", priority: "P0", waitsFor: ["tsk-67", "tsk-61"], work: { kind: "human", column: "backlog" } },
  { id: "tsk-69", key: "ND-69", boardId: "brd-3", parentId: "st-10", title: "Publish the release", priority: "P0", waitsFor: ["tsk-68"], work: { kind: "to_start" } },
  { id: "tsk-70", key: "ND-70", boardId: "brd-3", parentId: "st-10", title: "Watch the errors for a day", priority: "P1", waitsFor: ["tsk-69"], work: { kind: "to_start" } },
  { id: "tsk-71", key: "ND-71", boardId: "brd-3", parentId: null, title: "Remove the old image", priority: "P3", waitsFor: ["tsk-70"], work: { kind: "to_start" } },
  { id: "tsk-72", key: "ND-72", boardId: "brd-3", parentId: null, title: "Update the screenshots in the README", priority: "P3", waitsFor: [], work: { kind: "to_start" } },
  { id: "tsk-73", key: "ND-73", boardId: "brd-3", parentId: null, title: "Announce the release", priority: "P2", waitsFor: ["tsk-69", "tsk-72"], work: { kind: "human", column: "backlog" } },
];
