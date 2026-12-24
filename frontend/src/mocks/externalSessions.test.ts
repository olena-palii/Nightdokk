import { describe, expect, it } from "vitest";
import { INITIAL_RUNS } from "./mockData";

describe("sessions started outside Nightdokk", () => {
  it("are never orchestrators, because only Nightdokk starts those", () => {
    const external = INITIAL_RUNS.filter((run) => (run.origin ?? "nightdokk") !== "nightdokk");
    expect(external.length).toBeGreaterThan(0);
    expect(external.filter((run) => run.kind === "orchestrator")).toEqual([]);
  });

  it("are never waiting for you in Nightdokk, because their questions are answered where they run", () => {
    const external = INITIAL_RUNS.filter((run) => (run.origin ?? "nightdokk") !== "nightdokk");
    expect(external.filter((run) => run.status.state === "waiting_input").map(({ id }) => id)).toEqual([]);
  });
});
