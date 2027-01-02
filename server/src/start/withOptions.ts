const WRONG_USE = 2;

export async function withOptions<T>(usage: string, read: () => T, run: (options: T) => Promise<number>): Promise<number> {
  let options: T;
  try {
    options = read();
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    console.error(`${usage}\n${error.message}`);
    return WRONG_USE;
  }
  return run(options);
}
