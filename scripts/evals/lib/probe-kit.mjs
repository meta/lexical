/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// A small assertion kit for browser checks (tasks/app/<id>/check.mjs with
// "check": "browser").

// Generous, since a probe can run while sessions and other grades load the
// machine: a step that is right but slow must not fail.
const STEP_TIMEOUT_MS = 10_000;

export class ProbeFailure extends Error {}

/**
 * @param {unknown} condition
 * @param {string} message
 * @returns {asserts condition}
 */
export function assert(condition, message) {
  if (!condition) {
    throw new ProbeFailure(message);
  }
}

/**
 * Polls until the predicate holds: plain DOM reads do not wait on their own.
 * @param {() => Promise<boolean> | boolean} predicate
 * @param {string | (() => string | Promise<string>)} message
 */
export async function eventually(predicate, message) {
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  for (;;) {
    if (await predicate()) {
      return;
    }
    if (Date.now() > deadline) {
      throw new ProbeFailure(
        typeof message === 'function' ? await message() : message,
      );
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

/**
 * Waits until the locator matches exactly one visible element.
 * @param {import('playwright').Locator} locator
 * @param {string} description
 */
export async function one(locator, description) {
  try {
    await locator
      .filter({visible: true})
      .first()
      .waitFor({state: 'visible', timeout: STEP_TIMEOUT_MS});
  } catch {
    throw new ProbeFailure(`${description}: not visible`);
  }
  const count = await locator.filter({visible: true}).count();
  assert(
    count === 1,
    `${description}: expected 1 visible match, found ${count}`,
  );
  return locator;
}

/**
 * Runs named steps in order; the first failure ends the probe.
 * @param {[string, () => Promise<void>][]} steps
 * @returns {Promise<{name: string, pass: boolean, note?: string}[]>}
 */
export async function runSteps(steps) {
  /** @type {{name: string, pass: boolean, note?: string}[]} */
  const results = [];
  for (const [name, step] of steps) {
    try {
      await step();
      results.push({name, pass: true});
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      results.push({
        name,
        note: message.split('\n')[0].slice(0, 300),
        pass: false,
      });
      break;
    }
  }
  return results;
}
