export interface StartGate {
  readonly isStopping: boolean;
  starting<T>(work: () => T | Promise<T>): Promise<T>;
  holdStop(): () => void;
  stop(milliseconds: number): { readonly deadline: number };
  allStartsEnded(): Promise<boolean>;
}
