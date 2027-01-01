export interface StartGate {
  readonly isStopping: boolean;
  starting<T>(work: () => T | Promise<T>): Promise<T>;
  stop(milliseconds: number): void;
  allStartsEnded(): Promise<boolean>;
}
