import { expect, it } from "vitest";
import { TODAY } from "@/domain/today";
import { PROJECT_HISTORY } from "./historyData";
import { BLIND_TEST_FIXTURES } from "./blindTests";
import { INITIAL_ISSUES } from "./issues";
import { INITIAL_EXPERIMENTS, INITIAL_NOTES } from "./mockData";

it("dates nothing after the prototype's today", () => {
  const text = JSON.stringify([INITIAL_NOTES, INITIAL_ISSUES, INITIAL_EXPERIMENTS, BLIND_TEST_FIXTURES, PROJECT_HISTORY]);
  const future = [...new Set(text.match(/\d{4}-\d{2}-\d{2}/g) ?? [])].filter((day) => day > TODAY);
  expect(future).toEqual([]);
});
