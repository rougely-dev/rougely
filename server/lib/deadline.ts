/**
 * Time budgets for live requests.
 *
 * A live scrape touches many pages, and every page can be slow. Without a
 * budget the request could run for minutes, which is longer than the
 * hosting proxy waits before it gives up and shows a gateway error.
 *
 * A deadline is a point in time. Everything that waits checks how much time
 * is left and never waits for longer than that, so the whole request stays
 * inside the budget.
 */

/** How much time is left before the deadline, never less than zero. */
export function remaining(deadline: number): number {
  return Math.max(0, deadline - Date.now());
}

/** True when the deadline has passed. */
export function expired(deadline: number): boolean {
  return Date.now() >= deadline;
}

/**
 * Waits for a while, but never past the deadline.
 *
 * The retry pauses are the reason a request used to overrun: every retry
 * slept for a few seconds without looking at the clock.
 */
export function sleepWithin(ms: number, deadline?: number): Promise<void> {
  const wait =
    deadline === undefined ? ms : Math.min(ms, Math.max(0, remaining(deadline)));
  return new Promise((resolve) => setTimeout(resolve, wait));
}

/**
 * Builds a deadline a fixed time from now.
 *
 * The default is short enough to stay inside what a hosting proxy is willing
 * to wait for, and long enough to fetch a page and a few quotes.
 */
export function makeDeadline(ms: number): number {
  return Date.now() + ms;
}
