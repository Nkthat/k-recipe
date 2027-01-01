type Waiter = { grant: () => void; reject: (error: Error) => void };

export class GenerationQueueFullError extends Error {
  constructor() {
    super("Generation queue is full");
    this.name = "GenerationQueueFullError";
  }
}

export class GenerationQueueTimeoutError extends Error {
  constructor() {
    super("Generation queue wait timed out");
    this.name = "GenerationQueueTimeoutError";
  }
}

function abortError() {
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
}

export function createConcurrencyGate(maxActive: number, maxQueued: number, maxWaitMs: number) {
  let active = 0;
  const queue: Waiter[] = [];

  async function acquire(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw abortError();
    if (active < maxActive) {
      active += 1;
      return;
    }
    if (queue.length >= maxQueued) throw new GenerationQueueFullError();

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (callback: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        callback();
      };
      const waiter: Waiter = {
        grant: () => finish(resolve),
        reject: (error) => finish(() => reject(error)),
      };
      const onAbort = () => {
        const index = queue.indexOf(waiter);
        if (index >= 0) queue.splice(index, 1);
        waiter.reject(abortError());
      };
      const timer = setTimeout(() => {
        const index = queue.indexOf(waiter);
        if (index >= 0) queue.splice(index, 1);
        waiter.reject(new GenerationQueueTimeoutError());
      }, maxWaitMs);
      signal?.addEventListener("abort", onAbort, { once: true });
      queue.push(waiter);
    });
  }

  function release() {
    const next = queue.shift();
    if (next) next.grant();
    else active -= 1;
  }

  return {
    async run<T>(operation: () => Promise<T>, signal?: AbortSignal): Promise<T> {
      await acquire(signal);
      try {
        return await operation();
      } finally {
        release();
      }
    },
  };
}
