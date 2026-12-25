import type { ProjectArea } from "@/domain/skillExpectation";
import type { Run } from "@/domain/types";

const AREA_FILES: Readonly<Record<string, readonly (readonly [ProjectArea, RegExp])[]>> = {
  nightdokk: [
    ["ui", /^frontend\/|\.(tsx|css)$/],
    ["backend", /^backend\/|^src\/.*\.ts$/],
    ["data", /^src\/db\//],
    ["infra", /^src\/containers\//],
    ["docs", /^docs\//],
  ],
  "grand-capital": [
    ["ui", /\.tsx$/],
    ["backend", /^src\/.*\.ts$/],
  ],
};

export const PROJECT_AREAS: Readonly<Record<string, readonly ProjectArea[]>> = Object.fromEntries(
  Object.entries(AREA_FILES).map(([project, areas]) => [project, areas.map(([area]) => area)]),
);

export function areasOfRun({ projectId, files }: Run): readonly ProjectArea[] | null {
  const areas = AREA_FILES[projectId];
  if (!areas) return null;
  return areas.filter(([, pattern]) => files.some(({ path }) => pattern.test(path))).map(([area]) => area);
}
