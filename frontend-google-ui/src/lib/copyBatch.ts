// Keep polling parked jobs through completion. At most two extra jobs may wait
// for voices, so a provider outage cannot start the entire batch at once.
export async function runCopyBatch<T>(
  rows: T[], workers: number, stopped: () => boolean,
  run: (row: T, parked: () => void) => Promise<void>,
) {
  const pending = new Set<Promise<void>>();
  let next = 0;
  let failure: { error: unknown } | undefined;
  async function worker() {
    while (!failure && next < rows.length && !stopped()) {
      const row = rows[next++];
      let release!: () => void;
      const available = new Promise<void>(resolve => { release = resolve; });
      let detached = false;
      const task = Promise.resolve().then(() => run(row, () => {
        if (detached || pending.size >= 2) return;
        detached = true;
        pending.add(task);
        release();
      })).catch(error => { failure ??= { error }; }).finally(() => {
        pending.delete(task);
        release();
      });
      await available;
      if (!detached) await task;
    }
  }
  await Promise.all(Array.from({ length: Math.min(workers, rows.length) }, worker));
  await Promise.all(pending);
  if (failure) throw failure.error;
}
