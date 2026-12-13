export function randomDelay(maxMilliseconds) {
  return Math.floor(Math.random() * (Math.max(0, maxMilliseconds) + 1));
}

export async function retryWithBackoff(operation, options = {}) {
  const base = options.baseMilliseconds ?? options.baseMs ?? 10;
  const max = options.maxMilliseconds ?? options.maxMs ?? 1000;
  const deadline = options.deadlineMilliseconds ?? options.deadlineMs ?? 5000;
  const started = Date.now();
  let attempt = 0;

  while (true) {
    try {
      return await operation(attempt);
    } catch (error) {
      attempt++;
      const elapsed = Date.now() - started;
      if (elapsed >= deadline) throw error;

      const exponential = Math.min(max, base * (2 ** (attempt - 1)));
      const delay = randomDelay(exponential);
      const remaining = deadline - elapsed;
      if (delay >= remaining) throw error;
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}

export const withRetry = retryWithBackoff;
export const retry = retryWithBackoff;
export const retryWithFullJitter = retryWithBackoff;
export const fullJitterRetry = retryWithBackoff;
