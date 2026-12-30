import { designChange, type Design, type DesignProof, type DesignStatus } from "@/domain/designs";
import { MULTI_CURRENCY } from "./largeDesign";

type Texts = Partial<Record<"Goal" | "Design" | "Guarantees" | "Out of scope" | "Accepted limits" | "Acceptance criteria", string>>;

const document = (texts: Texts): string =>
  Object.entries(texts)
    .map(([title, body]) => `## ${title}\n\n${body}`)
    .join("\n\n");

const list = (...items: readonly string[]): string => items.map((item) => `- ${item}`).join("\n");

type Seed = Pick<Design, "id" | "title" | "status" | "projectId" | "createdAt"> & Partial<Design> & { text: string };

const design = ({ text, ...seed }: Seed): Design => ({
  manager: null,
  place: null,
  tags: [],
  workedAt: null,
  versions: [{ text, author: seed.manager ?? "You", reason: seed.status === "idea" ? "The idea" : "The first text", at: seed.createdAt }],
  approvals: [],
  proofs: [],
  images: [],
  pictures: {},
  waves: [],
  closing: null,
  history: [],
  ...seed,
});

type ProofSeed = Pick<DesignProof, "id" | "title" | "refs" | "criterion" | "claim"> & { output: string; state?: DesignProof["state"] };

const proof = ({ output, state = "proven", ...seed }: ProofSeed): DesignProof => ({ ...seed, state, evidence: { kind: "command", output } });

const CHECKLIST = document({
  Goal: "I see in ten seconds whether a run did what I asked.",
  Design: `The report is a wall of text now. It becomes a checklist of what is done and what is not.\n\n${list(
    "Each criterion is one line with a mark: met or not met.",
    "Under the line there is a link to its proof.",
    "A long list scrolls inside the report.",
  )}`,
  Guarantees: list("A criterion without a proof is never marked as met."),
  "Out of scope": list("Editing criteria from the report"),
  "Acceptance criteria": list("Every criterion shows its mark and its proof", "The most serious findings are at the top", "The report reads well on a phone"),
});

function withHistory(design: Design): Design {
  const { status, createdAt, approvals, closing } = design;
  const discussed: readonly [DesignStatus, string][] = status === "idea" || (closing && approvals.length === 0) ? [] : [["design", createdAt]];
  const worked: readonly [DesignStatus, string][] = status === "design" ? [] : approvals.slice(0, 1).map(({ at }) => ["in_progress", at]);
  const closed: readonly [DesignStatus, string][] = closing ? [[status, closing.at]] : [];
  const steps: readonly [DesignStatus, string][] = [["idea", createdAt], ...discussed, ...worked, ...closed];
  return { ...design, history: steps.map(([to, at], index) => designChange(steps[index - 1]?.[0] ?? null, to, at)) };
}

const DESIGNS: readonly Design[] = [
  MULTI_CURRENCY,
  design({
    id: "note-12", title: "Reply to a run from the inbox", status: "implemented", place: { kind: "ticket", id: "st-5" }, projectId: "nightdokk",
    tags: ["area/ui", "feature/inbox"], createdAt: "2026-12-08 10:20",
    text: document({
      Goal: "I answer a waiting run in one place, without looking for it.",
      Design: list("A run that waits shows its question on the Requests tab.", "Under the question there is a reply box and a Send button.", "After I send the answer, the run leaves the list."),
      Guarantees: list("An answer reaches only the run that asked."),
      "Out of scope": list("Pictures in an answer", "Answers by voice"),
      "Acceptance criteria": list("The question and the reply box show on the Requests tab", "The run continues after the answer"),
    }),
    approvals: [{ version: 1, at: "2026-12-08 18:05" }],
    proofs: [
      proof({ id: "proof-1", title: "Reply box", refs: "ND-18, run-113", criterion: "The question and the reply box show on the Requests tab", claim: "A waiting run shows its question and a reply box.", output: "$ npm run test -- requests\n\n PASS  requests/reply.test.ts (6 tests)\n\n 6 passed, 0 failed" }),
      proof({ id: "proof-2", title: "The run goes on", refs: "ND-18, run-113", criterion: "The run continues after the answer", claim: "A test answers a waiting run and sees it continue.", output: "$ npm run test -- continue\n\n PASS  runs/continue.test.ts (4 tests)\n\n 4 passed, 0 failed" }),
    ],
    waves: [{ from: "13 Dec, 08:40", to: "13 Dec, 17:20", tasks: [{ ticket: "ND-18" }] }],
    closing: { at: "2026-12-13 17:20", text: list(
      "The run leaves the list only when it starts to work again, not right after Send. Otherwise a lost answer would go unnoticed. See run-113.",
      "An answer can be sent again if the run did not get it. The design did not say what happens then.",
      "The reply box grows to eight lines and then scrolls. A long answer hid the question on a phone.",
    ) },
  }),
  design({
    id: "note-17", title: "Group statement lines by merchant", status: "cancelled", projectId: "grand-capital", manager: "Statement import",
    tags: ["area/data", "feature/statements"], createdAt: "2026-12-07 09:00",
    text: document({
      Goal: "I see how much I spent at each merchant without a filter.",
      Design: "Statement lines with the same merchant fold into one row with a total.",
      "Out of scope": list("Categories"),
      "Acceptance criteria": list("Lines of one merchant show as one row", "The total of the row matches its lines"),
    }),
    approvals: [{ version: 1, at: "2026-12-07 20:15" }],
    waves: [{ from: "13 Dec, 15:50", tasks: [{ ticket: "", runId: "run-120" }] }],
    closing: { at: "2026-12-13 16:30", text: "Banks write the same merchant in too many ways. Half of the rows stayed apart, so the totals were wrong." },
  }),
  design({
    id: "note-20", title: "A separate app for the phone", status: "cancelled", projectId: "nightdokk",
    tags: ["area/ui"], createdAt: "2026-12-05 21:10",
    text: "An app from the store instead of the page in the browser.",
    closing: { at: "2026-12-06 09:30", text: "The page in the browser already does everything I need on the phone." },
  }),
  design({
    id: "note-23", title: "Import a statement twice without duplicates", status: "implemented", place: { kind: "board", id: "brd-arch-2" }, projectId: "grand-capital", manager: "Statement import",
    tags: ["area/data", "feature/statements"], createdAt: "2026-11-21 11:00",
    text: document({
      Goal: "I can import the same file again and nothing doubles.",
      Design: "The import says how many rows are new and how many were already there.",
      Guarantees: list("A row with the same bank reference exists once."),
      "Out of scope": list("Files from different banks for the same account"),
      "Accepted limits": list("If the bank changes a reference, the row is imported again."),
      "Acceptance criteria": list("A second import of the same file adds no rows", "Amounts keep every cent"),
    }),
    approvals: [{ version: 1, at: "2026-11-21 19:40" }],
    proofs: [
      proof({ id: "proof-1", title: "Second import", refs: "run-061", criterion: "A second import of the same file adds no rows", claim: "A test imports one file twice and compares the rows.", output: "$ npm run test -- reimport\n\n PASS  import/twice.test.ts (3 tests)\n\n 3 passed, 0 failed" }),
      proof({ id: "proof-2", title: "Amounts", refs: "run-064", criterion: "Amounts keep every cent", claim: "A test compares 5 000 amounts with the file.", output: "$ npm run test -- amounts\n\n PASS  import/amounts.test.ts (2 tests)\n\n 2 passed, 0 failed" }),
    ],
    waves: [
      { from: "23 Nov, 15:30", to: "23 Nov, 18:10", tasks: [{ ticket: "", runId: "run-061" }] },
      { from: "26 Nov, 11:00", to: "26 Nov, 18:00", tasks: [{ ticket: "", runId: "run-064" }] },
    ],
    closing: { at: "2026-11-26 18:00", text: "Nothing." },
  }),
  design({
    id: "note-31", title: "Show the review report as a checklist", status: "in_progress", place: { kind: "ticket", id: "st-4" }, projectId: "nightdokk",
    tags: ["area/ui", "feature/review"], createdAt: "2026-12-10 08:30", workedAt: "2026-12-13 23:20",
    text: CHECKLIST,
    versions: [
      { text: CHECKLIST, author: "You", reason: "The first text", at: "2026-12-10 08:30" },
      {
        text: CHECKLIST.replace("A long list scrolls", "A list of more than 20 criteria scrolls"),
        author: "run-112", reason: "The run asked what counts as long: more than 20 criteria.", at: "2026-12-12 15:10", small: true,
      },
    ],
    approvals: [{ version: 1, at: "2026-12-10 12:00" }],
    proofs: [
      proof({ id: "proof-1", title: "Marks and proofs", refs: "ND-13, run-112", criterion: "Every criterion shows its mark and its proof", claim: "Reports with 3 and with 40 criteria show a mark and a proof on every line.", output: "$ npm run test -- report\n\n PASS  report/marks.test.ts (8 tests)\n\n 8 passed, 0 failed" }),
      proof({ id: "proof-2", title: "Serious findings first", refs: "ND-13, run-112", criterion: "The most serious findings are at the top", claim: "A test puts a P0 finding last and sees it first in the report.", output: "$ npm run test -- order\n\n PASS  report/order.test.ts (5 tests)\n\n 5 passed, 0 failed", state: "review" }),
      {
        id: "proof-3", title: "Report on a phone", refs: "ND-13, run-112", criterion: "The report reads well on a phone", state: "review",
        claim: "At 412 pixels every criterion is one line with its result.",
        evidence: {
          kind: "comparison", title: "Report", columns: ["Criterion", "Result"],
          before: [["The page loads, see the text below", "See the text"], ["Files import, see the text below", "See the text"], ["Totals match, see the text below", "See the text"]],
          after: [["The page loads", "Met"], ["Files import", "Met"], ["Totals match", "Not met"]],
        },
      },
    ],
    waves: [{ from: "13 Dec, 09:50", tasks: [{ ticket: "ND-13" }, { ticket: "ND-15" }] }],
  }),
  design({
    id: "note-34", title: "A container sees only the folders it needs", status: "design", place: { kind: "ticket", id: "st-7" }, projectId: "nightdokk", manager: "Run reliability",
    tags: ["area/infra", "feature/containers"], createdAt: "2026-12-12 14:00",
    text: document({
      Goal: "A run cannot read files of another project, even by mistake.",
      Design: `The page of a run lists the folders its container can open.\n\n![Folders of a run, before and after](folders)\n\nA run that asks for another folder stops and asks you. The question looks like in note-12.`,
      Guarantees: list("A container never gets the home folder."),
      "Out of scope": list("Limits on the network"),
      "Accepted limits": list("Runs that already work keep their wider access until they finish."),
      "Acceptance criteria": list("A test container cannot open a folder of another project", "The page of a run lists its folders"),
    }),
    pictures: {
      folders: {
        kind: "comparison", title: "Folders", columns: ["Folder", "Access"],
        before: [["Home folder", "Read and write"], ["All projects", "Read"], ["Package cache", "Read and write"]],
        after: [["Nightdokk", "Read and write"], ["Task files", "Read"], ["Package cache", "Read"]],
      },
    },
    waves: [{ waitsFor: "your approval", tasks: [{ ticket: "ND-27" }] }],
  }),
  design({
    id: "note-37", title: "One chime for a burst of notifications", status: "in_progress", place: { kind: "ticket", id: "st-8" }, projectId: "orbit-audio", manager: "Notification chimes",
    tags: ["area/ui", "feature/chimes"], createdAt: "2026-12-11 16:45", workedAt: "2026-12-13 23:10",
    text: document({
      Goal: "Ten notifications at once sound like one.",
      Design: list("The first notification plays the chime. The next ones within two seconds stay silent.", "The volume follows the slider in Settings."),
      Guarantees: list("A notification that asks for an answer is never silent."),
      "Out of scope": list("New sounds"),
      "Accepted limits": list("Two devices in one room can play the chime twice."),
      "Acceptance criteria": list("Ten notifications in a second play one chime", "A chime never clips", "The slider changes the volume at once"),
    }),
    approvals: [{ version: 1, at: "2026-12-12 09:15" }],
    proofs: [proof({ id: "proof-1", title: "No clipping", refs: "OA-3, run-101", criterion: "A chime never clips", claim: "None of 200 recorded chimes is above the limit.", output: "$ npm run bench -- chimes\n\n chimes       200\n above limit  0" })],
    waves: [
      { from: "13 Dec, 20:30", tasks: [{ ticket: "OA-3" }] },
      { from: "13 Dec, 22:55", tasks: [{ ticket: "OA-4" }, { ticket: "OA-5" }] },
    ],
  }),
  design({
    id: "note-38", title: "Sort the inbox with the keyboard", status: "design", place: { kind: "ticket", id: "tsk-14" }, projectId: "nightdokk",
    tags: ["area/ui", "feature/inbox"], createdAt: "2026-12-12 20:00",
    text: document({
      Goal: "I sort ten notes from the inbox in a minute.",
      Design: `Ten notes in the inbox take me ten clicks each.\n\n${list("The arrow keys move between notes.", "T, N, I and D turn the note into a task, a note, an issue or an idea.")}`,
      "Out of scope": list("Keys on other pages"),
      "Acceptance criteria": list("Every action of a note has its key", "The keys do nothing while I write"),
    }),
    approvals: [{ version: 1, at: "2026-12-13 08:10" }],
    waves: [{ tasks: [{ ticket: "ND-20" }] }],
  }),
  design({
    id: "note-41", title: "Answer a run with a picture", status: "idea", projectId: "nightdokk",
    tags: ["area/ui", "feature/inbox"], createdAt: "2026-12-13 18:00",
    text: "Sometimes a screenshot says it faster than text. Paste a picture into the reply box from note-12, like in the chat.",
  }),
  design({
    id: "note-43", title: "Remind me about a statement I have not imported", status: "idea", projectId: "grand-capital",
    createdAt: "2026-12-13 12:40",
    text: "The bank sends a statement every month. If I forget to import it, tell me on the fifth day.",
  }),
];

export const LAST_DESIGN_NUMBER = 43;

export const INITIAL_DESIGNS: readonly Design[] = DESIGNS.map(withHistory);
