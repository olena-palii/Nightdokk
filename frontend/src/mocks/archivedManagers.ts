import type { BoardLead, Manager } from "@/domain/managers";

const FINISHED: readonly (readonly [emoji: string, name: string, projectId: string, archivedOn: string, goal: string])[] = [
  ["🏗️", "Prototype refactor", "nightdokk", "2026-12-09", "Every page of the prototype lives in its own folder."],
  ["🧾", "CSV parser", "grand-capital", "2026-12-04", "A CSV file of any bank opens as a table."],
  ["💾", "Backup", "nightdokk", "2026-11-25", "A backup restores on another computer."],
  ["📷", "Inbox images", "nightdokk", "2026-11-20", "A screenshot can be captured into the Inbox."],
  ["🔑", "Sign-in", "nightdokk", "2026-11-18", "Another device signs in with a one-time link."],
  ["🏷️", "Tags", "nightdokk", "2026-11-15", "Every issue and note uses the same tags."],
  ["🎚️", "Mixer layout", "orbit-audio", "2026-11-13", "The mixer fits on a laptop screen."],
  ["📰", "Run history", "nightdokk", "2026-11-08", "Every finished run can be found by its day."],
  ["💳", "Card accounts", "grand-capital", "2026-11-03", "Card accounts import like bank accounts."],
  ["⌨️", "Keyboard shortcuts", "orbit-audio", "2026-10-27", "The mixer works without a mouse."],
  ["📄", "Report pages", "nightdokk", "2026-10-22", "A report says what changed on one page."],
  ["💶", "Exchange rates", "grand-capital", "2026-10-17", "Every amount shows its rate and date."],
  ["🗄️", "Log archive", "nightdokk", "2026-10-12", "Old logs take less than 1 GB."],
  ["📌", "Task keys", "nightdokk", "2026-10-08", "Every task has a short key."],
  ["🎧", "Audio export", "orbit-audio", "2026-10-05", "A mix exports as WAV and FLAC."],
  ["💰", "Budget stops", "nightdokk", "2026-10-01", "A run stops at its budget."],
  ["🌳", "Notes tree", "nightdokk", "2026-09-27", "The vault shows as a tree."],
  ["🔊", "Sound settings", "orbit-audio", "2026-09-23", "Every sound can be turned off."],
  ["📋", "Statement list", "grand-capital", "2026-09-19", "All imports are in one list."],
  ["👀", "Review steps", "nightdokk", "2026-09-16", "Review steps run in a fixed order."],
  ["🎨", "Project colours", "nightdokk", "2026-09-12", "Each project has its own colour."],
  ["💡", "Quick capture", "nightdokk", "2026-09-09", "A thought is saved in one line."],
  ["⚖️", "Category rules", "grand-capital", "2026-09-05", "A rule gives a transfer its category."],
  ["🌱", "First start", "nightdokk", "2026-09-01", "Nightdokk starts with one command."],
];

const BOARDS: Readonly<Record<string, readonly BoardLead[]>> = {
  "Prototype refactor": [{ boardId: "brd-1", from: "2026-11-16 09:00", to: "2026-12-09 17:30" }],
  "Inbox images": [{ boardId: "brd-4", from: "2026-11-12 09:00", to: "2026-11-20 17:30" }],
  "CSV parser": [{ boardId: "brd-arch-2", from: "2026-11-24 09:00", to: null }],
};

export const ARCHIVED_MANAGERS: readonly Manager[] = FINISHED.map(([emoji, name, projectId, archivedOn, goal]) => ({
  id: name.toLowerCase().replaceAll(" ", "-"),
  name, projectId, goal, archivedOn: `${archivedOn} 17:30`,
  emoji,
  boards: BOARDS[name] ?? [], profile: "Feature lead", overrides: {}, approver: "auto",
  criteria: [{ text: goal, done: true }],
  outOfScope: [], regularWork: [],
  log: [{ id: "log-0", day: archivedOn, time: "17:30", by: "You", kind: "yours", what: "Archived the manager.", result: "The goal is reached." }],
  proofs: [], questions: [],
}));
