import { designChange, type Design, type DesignStatus } from "@/domain/designs";
import type { DesignPictures, DesignSection } from "@/domain/designText";
import { MULTI_CURRENCY } from "./largeDesign";

type Texts = Partial<Record<DesignSection, string>>;

const document = (texts: Texts): string =>
  Object.entries(texts)
    .map(([title, body]) => `## ${title}\n\n${body}`)
    .join("\n\n");

const list = (...items: readonly string[]): string => items.map((item) => `- ${item}`).join("\n");

const parts = (...items: readonly (readonly [string, string])[]): string => items.map(([title, body]) => `### ${title}\n\n${body}`).join("\n\n");

type Seed = Pick<Design, "id" | "title" | "status" | "projectId" | "createdAt"> & Partial<Design> & { text: string; author?: string; pictures?: DesignPictures };

const design = ({ text, author = "You", pictures, ...seed }: Seed): Design => ({
  storyId: null,
  tags: [],
  workedAt: null,
  versions: [{ text, author, reason: seed.status === "idea" ? "The idea" : "The first text", at: seed.createdAt, ...(pictures ? { pictures } : {}) }],
  approvals: [],
  sources: [],
  closing: null,
  history: [],
  ...seed,
});


const DONE_WHEN = list("Every criterion shows its mark and its proof", "The most serious findings are at the top", "The report reads well on a phone");

const CHECKLIST_WHY = "Today a report is one long text. I read all of it to find one answer.";
const CHECKLIST_WORDS = list("**Point:** one line of Done when.", "**Proof:** what shows that the point is true.");

const checklist = (design: string): string =>
  document({
    Goal: "I see in ten seconds whether a run did what I asked.",
    Why: CHECKLIST_WHY,
    Words: CHECKLIST_WORDS,
    Design: design,
    Risks: list("A mark without a proof can mislead. A point without a proof is never marked as met."),
    Limitations: list("You do not edit the points from the report."),
    "Done when": DONE_WHEN,
  });

const MARK = "Each point of Done when is one line with a mark: met or not met.\n\n![The report as a checklist](checklist)";
const PROOF = "Under each line there is a link to the proof, so I can check it myself.";

const CHECKLIST = checklist(
  parts(["A mark on every point", MARK], ["A link to the proof", PROOF], ["A long list scrolls", "A long list scrolls inside the report."]),
);

const CHECKLIST_NOW = checklist(
  parts(
    ["A mark on every point", MARK.replace("met or not met", "met, not met or not checked")],
    ["The proof under the point", PROOF],
    ["Findings first", "The most serious findings stand above the list, each with its file."],
  ),
);

const checklistPicture = (second: string): DesignPictures => ({
  checklist: {
    title: "Report", columns: ["Point", "Mark"],
    before: [["One long text", ""]],
    after: [["Totals match the bank", "Met"], ["A file of 10,000 rows", second], ["Reads well on a phone", "Not met"]],
  },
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
    id: "design-12", title: "Reply to a run from the inbox", status: "implemented", storyId: "st-5", projectId: "nightdokk",
    tags: ["area/ui", "feature/inbox"], createdAt: "2026-12-08 10:20",
    text: document({
      Goal: "I answer a waiting run in one place, without looking for it.",
      Design: list("A run that waits shows its question on the Requests tab.", "Under the question there is a reply box and a Send button.", "After I send the answer, the run leaves the list."),
      Guarantees: list("An answer reaches only the run that asked."),
      "Out of scope": list("Pictures in an answer", "Answers by voice"),
      "Done when": list("The question and the reply box show on the Requests tab", "The run continues after the answer"),
    }),
    approvals: [{ version: 1, at: "2026-12-08 18:05" }],
    closing: { at: "2026-12-13 17:20", text: list(
      "The run leaves the list only when it starts to work again, not right after Send. Otherwise a lost answer would go unnoticed. See run-113.",
      "An answer can be sent again if the run did not get it. The design did not say what happens then.",
      "The reply box grows to eight lines and then scrolls. A long answer hid the question on a phone.",
    ) },
  }),
  design({
    id: "design-17", title: "Group statement lines by merchant", status: "cancelled", projectId: "grand-capital", author: "Statement import",
    tags: ["area/data", "feature/statements"], createdAt: "2026-12-07 09:00",
    text: document({
      Goal: "I see how much I spent at each merchant without a filter.",
      Design: "Statement lines with the same merchant fold into one row with a total.",
      "Out of scope": list("Categories"),
      "Done when": list("Lines of one merchant show as one row", "The total of the row matches its lines"),
    }),
    approvals: [{ version: 1, at: "2026-12-07 20:15" }],
    closing: { at: "2026-12-13 16:30", text: "Banks write the same merchant in too many ways. Half of the rows stayed apart, so the totals were wrong." },
  }),
  design({
    id: "design-20", title: "A separate app for the phone", status: "cancelled", projectId: "nightdokk",
    tags: ["area/ui"], createdAt: "2026-12-05 21:10",
    text: "An app from the store instead of the page in the browser.",
    closing: { at: "2026-12-06 09:30", text: "The page in the browser already does everything I need on the phone." },
  }),
  design({
    id: "design-23", title: "Import a statement twice without duplicates", status: "implemented", storyId: "st-11", projectId: "grand-capital", author: "CSV parser",
    tags: ["area/data", "feature/statements"], createdAt: "2026-11-21 11:00",
    text: document({
      Goal: "I can import the same file again and nothing doubles.",
      Design: "The import says how many rows are new and how many were already there.",
      Guarantees: list("A row with the same bank reference exists once."),
      "Out of scope": list("Files from different banks for the same account"),
      "Accepted limits": list("If the bank changes a reference, the row is imported again."),
      "Done when": list("A second import of the same file adds no rows", "Amounts keep every cent"),
    }),
    approvals: [{ version: 1, at: "2026-11-21 19:40" }],
    closing: { at: "2026-11-26 18:00", text: "Nothing." },
  }),
  design({
    id: "design-31", title: "Show the review report as a checklist", status: "in_progress", storyId: "st-4", projectId: "nightdokk",
    tags: ["area/ui", "feature/review"], createdAt: "2026-12-10 08:30", workedAt: "2026-12-13 23:20",
    text: CHECKLIST,
    versions: [
      { text: CHECKLIST, author: "You", reason: "The first text", at: "2026-12-10 08:30", pictures: checklistPicture("Met") },
      {
        text: CHECKLIST_NOW,
        author: "run-112", reason: "The run asked what counts as long, and what to read first.", at: "2026-12-12 15:10", small: true,
        pictures: checklistPicture("Not checked"),
      },
    ],
    approvals: [{ version: 1, at: "2026-12-10 12:00" }],
  }),
  design({
    id: "design-34", title: "A container sees only the folders it needs", status: "design", storyId: "st-7", projectId: "nightdokk", author: "Run reliability",
    tags: ["area/infra", "feature/containers"], createdAt: "2026-12-12 14:00",
    questions: [
      {
        question: "May an agent read your other projects?", askedBy: "lead-nightdokk", part: "The folders of a run",
        reason: "You have not decided this, and it changes what an agent can see.",
        options: ["No, only the project it works on", "Yes, but it cannot change them"],
        recommended: { option: "A", reason: "A mistake in one project cannot reach another one." },
      },
      {
        question: "What happens when an agent needs one more folder?", askedBy: "lead-nightdokk", part: "One more folder",
        reason: "The writer and the design reviewer do not agree.",
        options: ["It asks you", "It works without the folder"],
        recommended: { option: "A", reason: "You see why it needs the folder." },
      },
    ],
    text: document({
      Goal: "A run cannot read files of another project, even by mistake.",
      Why: "Today the container of a run can open more than its work needs.",
      Words: list("**Container:** the closed room in which an agent works."),
      Design: parts(
        ["The folders of a run", "The page of a run lists the folders its container can open.\n\n![Folders of a run](folders)"],
        ["One more folder", "A run that asks for another folder stops and asks you. The question looks like in design-12."],
      ),
      Risks: list("A run that already works keeps its wider access until it finishes."),
      Limitations: list("Limits on the network are not part of this."),
      "Done when": list("A test container cannot open a folder of another project", "The page of a run lists its folders"),
    }),
    pictures: {
      folders: {
        title: "Folders", columns: ["Folder", "Access"],
        before: [["Home folder", "Read and write"], ["All projects", "Read"], ["Package cache", "Read and write"]],
        after: [["Nightdokk", "Read and write"], ["Task files", "Read"], ["Package cache", "Read"]],
      },
    },
  }),
  design({
    id: "design-37", title: "One chime for a burst of notifications", status: "in_progress", storyId: "st-8", projectId: "orbit-audio", author: "Notification chimes",
    tags: ["area/ui", "feature/chimes"], createdAt: "2026-12-11 16:45", workedAt: "2026-12-13 23:10",
    text: document({
      Goal: "Ten notifications at once sound like one.",
      Design: list("The first notification plays the chime. The next ones within two seconds stay silent.", "The volume follows the slider in Settings."),
      Guarantees: list("A notification that asks for an answer is never silent."),
      "Out of scope": list("New sounds"),
      "Accepted limits": list("Two devices in one room can play the chime twice."),
      "Done when": list("Ten notifications in a second play one chime", "A chime never clips", "The slider changes the volume at once"),
    }),
    approvals: [{ version: 1, at: "2026-12-12 09:15" }],
  }),
  design({
    id: "design-38", title: "Sort the inbox with the keyboard", status: "design", projectId: "nightdokk",
    tags: ["area/ui", "feature/inbox"], createdAt: "2026-12-12 20:00",
    text: document({
      Goal: "I sort ten notes from the inbox in a minute.",
      Design: `Ten notes in the inbox take me ten clicks each.\n\n${list("The arrow keys move between notes.", "T, N, I and D turn the note into a task, a note, an issue or an idea.")}`,
      "Out of scope": list("Keys on other pages"),
      "Done when": list("Every action of a note has its key", "The keys do nothing while I write"),
    }),
  }),
  design({
    id: "design-41", title: "Answer a run with a picture", status: "idea", projectId: "nightdokk",
    tags: ["area/ui", "feature/inbox"], createdAt: "2026-12-13 18:00",
    text: "Sometimes a screenshot says it faster than text. Paste a picture into the reply box from design-12, like in the chat.",
  }),
  design({
    id: "design-43", title: "Remind me about a statement I have not imported", status: "idea", projectId: "grand-capital",
    createdAt: "2026-12-13 12:40",
    text: "The bank sends a statement every month. If I forget to import it, tell me on the fifth day.",
  }),
];

export const LAST_DESIGN_NUMBER = 43;

export const INITIAL_DESIGNS: readonly Design[] = DESIGNS.map(withHistory);
