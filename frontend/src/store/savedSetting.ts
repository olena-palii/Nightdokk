export type SavedSetting<T> = { status: 'loading' } | { status: 'ready'; value: T } | { status: 'unavailable'; reason: string };
