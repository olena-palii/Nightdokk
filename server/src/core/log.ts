export interface Log {
  info(message: string): void;
  warning(message: string): void;
  error(message: string, error: unknown): void;
}
