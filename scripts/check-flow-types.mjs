/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);

/**
 * @param {unknown} [renderer] unused legacy argument
 * @param {readonly string[]} [args] arguments to pass to the flow binary
 * @returns {void}
 */
function runFlow(renderer, args) {
  // The first failure decides the message and the exit status: a Flow that
  // could not be started emits `error` and then `close`, with a negative code.
  let failed = false;
  /**
   * @param {string} message
   * @param {number} [status]
   */
  function fail(message, status = 1) {
    if (!failed) {
      failed = true;
      console.error(message);
      console.log();
      // Not process.exit(), which can cut off output that is still being written
      process.exitCode = status;
    }
  }
  /** @param {Error} error */
  function couldNotStart(error) {
    fail(`Flow failed :( could not start Flow: ${error.message}`);
  }

  // Whatever throws here is reported and sets the exit status, so a failure
  // never depends on how Node treats an unhandled rejection.
  try {
    // flow-bin exports the path of the native Flow executable for this
    // platform, or null where it ships none. Run that directly, not the
    // node_modules/.bin/flow shim: on Windows the shim is a .cmd file, which
    // Node refuses to spawn without a shell (EINVAL, CVE-2024-27980).
    /** @type {string | null} */
    const cmd = require('flow-bin');
    if (cmd === null) {
      fail(
        `Flow failed :( flow-bin has no Flow binary for ${process.platform} ${process.arch}`,
      );
      return;
    }

    console.log('Running Flow...');

    // `spawn` has no overload for `(command, undefined, SpawnOptions)` even
    // though Node accepts `undefined` (treated as no args) at runtime, so the
    // optional `args` is narrowed to the array form expected by the overload.
    spawn(cmd, /** @type {readonly string[]} */ (args), {
      // Allow colors to pass through:
      stdio: 'inherit',
    })
      .on('error', couldNotStart)
      .on(
        'close',
        function (
          /** @type {number | null} */ code,
          /** @type {NodeJS.Signals | null} */ signal,
        ) {
          if (signal !== null) {
            fail(`Flow was terminated by ${signal} :(`);
          } else if (code !== 0) {
            fail('Flow failed :(', code ?? 1);
          }
        },
      );
  } catch (error) {
    couldNotStart(/** @type {Error} */ (error));
  }
}

// Check the whole project in the foreground without requiring a background server.
runFlow(undefined, ['full-check']);
