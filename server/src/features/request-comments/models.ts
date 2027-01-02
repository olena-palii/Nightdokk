export interface Watched {
  readonly run: string;
  readonly node: string;
  readonly number: number;
  readonly url: string;
}

export interface SentComment {
  readonly key: number;
  readonly comment: string;
  readonly thread: string | null;
  readonly url: string;
  readonly session: string;
}
