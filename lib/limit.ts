/**
 * A function that runs `task` once fewer than `max` of the tasks passed to it
 * are running, and resolves or rejects with `task`'s result. Tasks start in
 * the order they were passed.
 */
export function createLimiter(max: number) {
  let running = 0;
  const waiting: (() => void)[] = [];

  return async function limit<T>(task: () => Promise<T>): Promise<T> {
    if (running >= max) await new Promise<void>((resolve) => waiting.push(resolve));
    running++;
    try {
      return await task();
    } finally {
      running--;
      waiting.shift()?.();
    }
  };
}
