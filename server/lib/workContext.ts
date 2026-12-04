/**
 * The kind of work a request is doing.
 *
 * The background board build and a search that a person is waiting for both
 * ask Amazon for pages, but they do not have the same urgency. The board runs
 * all day and would happily use up the whole request allowance, leaving
 * nothing for the person on the site. This keeps track of which is which, so
 * the request allowance can be shared out fairly.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

type WorkContext = {
  /** true when the work runs in the background, for the board */
  background: boolean;
};

const storage = new AsyncLocalStorage<WorkContext>();

/**
 * Runs a piece of work as background work.
 */
export function runInBackground<T>(fn: () => Promise<T>): Promise<T> {
  return storage.run({ background: true }, fn);
}

/**
 * True when the current work runs in the background.
 */
export function isBackgroundWork(): boolean {
  return storage.getStore()?.background === true;
}
