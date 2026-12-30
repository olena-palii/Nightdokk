export interface SessionRecord<Event> {
  id: string;
  agent: string | null;
  role: string;
  task: string;
  stepIds: readonly string[];
  stream: Event[];
}

export interface SessionOfRun {
  runId: string;
  role: string;
  task: string | null;
}
