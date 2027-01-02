/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Fault points for tests. A test installs hooks with setTestFaultHooks; a
// hook that throws fails the write at that point, as an exception thrown
// there by the binding itself would, and the binding's recovery runs. The
// generated-history gate (src/__tests__/gate/) arms one such fault in part
// of its runs.
//
// Every call site is guarded by `__DEV__`, which production builds replace
// with `false`: the calls compile away, and with them every import of this
// module, so a production bundle keeps none of it.

import type {Transaction} from '@y/y';

export interface TestFaultHooks {
  /**
   * At the entry of Writer#$run, before the write reads or changes
   * anything. `rewriteAll` is set on a recovery write.
   */
  writerRun?: (tr: Transaction, rewriteAll: boolean) => void;
  /**
   * At the entry of the Cursor primitives insert, insertPlain and delete,
   * before they change anything (not Cursor#format or
   * Cursor#deleteLeftOutBefore).
   */
  cursorPrimitive?: (tr: Transaction) => void;
}

let hooks: TestFaultHooks | null = null;

/**
 * Install fault hooks (null removes them). Tests only: production builds
 * never call a hook.
 */
export function setTestFaultHooks(next: TestFaultHooks | null): void {
  hooks = next;
}

export function faultAtWriterRun(tr: Transaction, rewriteAll: boolean): void {
  if (hooks !== null && hooks.writerRun !== undefined) {
    hooks.writerRun(tr, rewriteAll);
  }
}

export function faultAtCursorPrimitive(tr: Transaction): void {
  if (hooks !== null && hooks.cursorPrimitive !== undefined) {
    hooks.cursorPrimitive(tr);
  }
}
