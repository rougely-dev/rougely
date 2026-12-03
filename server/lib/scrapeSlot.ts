/**
 * Scrape scheduling.
 *
 * Amazon only answers a limited number of requests at a time, and the
 * background board build and a search the user is waiting for both use that
 * same allowance. When they ran at the same time the user search was
 * throttled and came back empty, which looked like the search was broken.
 *
 * The board therefore waits its turn. A search that a person is waiting for
 * always goes first, and the board picks up afterwards.
 */

/** How many user searches are running right now. */
let userSearches = 0;

/** True when a user search is running. */
export function userSearchActive() {
  return userSearches > 0;
}

/** Marks the start of a search that a person is waiting for. */
export function beginUserSearch() {
  userSearches += 1;
}

/** Marks the end of a search that a person was waiting for. */
export function endUserSearch() {
  userSearches = Math.max(0, userSearches - 1);
}

/**
 * Waits until no user search is running.
 *
 * The wait is capped, because a user search that takes the full budget would
 * otherwise stall the board forever. The board is background work, so it
 * gives up and tries again later instead of holding up the list.
 */
export async function waitForUserSearch(maxWaitMs = 30000): Promise<boolean> {
  const deadline = Date.now() + maxWaitMs;
  while (userSearches > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return userSearches === 0;
}
