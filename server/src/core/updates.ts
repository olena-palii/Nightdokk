export interface CommitTitle {
  readonly commit: string;
  readonly title: string;
}

export interface MainComparison {
  readonly ahead: number;
  readonly behind: number;
  readonly missing: readonly CommitTitle[];
  readonly changed_files: readonly string[];
}

export interface RunningCode {
  readonly commit: string;
  readonly changed: boolean;
}

export type FileIds = Readonly<Record<string, string | null>>;

export interface CodeRepository {
  commit(): Promise<string>;
  runningCode(): Promise<RunningCode>;
  hasRemote(): Promise<boolean>;
  fetchMain(signal: AbortSignal): Promise<string>;
  compareWithMain(question: { commit: string; latest: string; limit: number }): Promise<MainComparison>;
  hasFiles(commit: string, files: FileIds): Promise<boolean>;
}

export interface PageVersion {
  readonly commit: string;
  readonly folder: string;
}

export type PageVersionReader = () => PageVersion | null;
