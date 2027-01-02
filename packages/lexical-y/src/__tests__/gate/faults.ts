/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Error-path testing: one writer exception before mutation, through the
// binding's test fault hooks (internal/TestFaults.ts). It fires either at
// the entry of the k-th Writer#$run on one document, or at the first Cursor
// primitive of the k-th run while that run's transaction is still unchanged.
// The binding's recovery write then runs.

import type {TestFaultHooks} from '../../internal/TestFaults';
import type {FaultPoint} from './recipe';
import type {Transaction} from '@y/y';

import {INJECTED_FAULT} from './oracle';

// The hooks are loaded only where the tree has them. On a base from before
// they existed (the gate copied over an older tree to compare with it), no
// fault fires, and the run's summary says so (see faultsRan in report.ts),
// instead of every worker failing to load.
type HookModule = {
  setTestFaultHooks: (hooks: TestFaultHooks | null) => void;
};
const hookModules = import.meta.glob<HookModule>(
  '../../internal/TestFaults.ts',
  {eager: true},
);
const setTestFaultHooks: HookModule['setTestFaultHooks'] =
  Object.values(hookModules)[0]?.setTestFaultHooks ?? (() => {});

export type FaultRecord = {phase: string; run: number; point: FaultPoint};

export class OneShotFault {
  /** Writer runs on the document since install. */
  runs = 0;
  /** Faults fire only while armed. */
  armed = false;
  triggered: FaultRecord | null = null;
  /** Set when the fault fires; the next transaction is the failed write's. */
  pending = false;
  readonly trace: {phase: string; rewriteAll: boolean}[] = [];
  private currentRun = 0;

  /**
   * @param doc - the document whose writes count and fail
   * @param point - where the fault fires
   * @param run - the writer run it fires in (1-based); null: the first
   * @param phase - the session's phase, for the record
   */
  constructor(
    readonly doc: unknown,
    readonly point: FaultPoint,
    readonly run: number | null,
    readonly phase: () => string,
  ) {}

  install() {
    setTestFaultHooks({
      cursorPrimitive: tr => this.atPrimitive(tr),
      writerRun: (tr, rewriteAll) => this.atRun(tr, rewriteAll),
    });
  }

  uninstall() {
    this.armed = false;
    setTestFaultHooks(null);
  }

  private fire(run: number, where: string): never {
    this.triggered = {phase: this.phase(), point: this.point, run};
    this.pending = true;
    throw Error(`${INJECTED_FAULT} (${where})`);
  }

  private atRun(tr: Transaction, rewriteAll: boolean) {
    if (tr.doc !== this.doc) {
      return;
    }
    this.runs++;
    this.currentRun = this.runs;
    this.trace.push({phase: this.phase(), rewriteAll});
    if (
      this.armed &&
      this.triggered === null &&
      this.point === 'run-entry' &&
      (this.run === null || this.runs === this.run)
    ) {
      this.fire(this.runs, 'run entry');
    }
  }

  private atPrimitive(tr: Transaction) {
    if (
      this.armed &&
      this.triggered === null &&
      this.point === 'first-primitive' &&
      tr.doc === this.doc &&
      (this.run === null || this.currentRun === this.run) &&
      tr.insertSet.isEmpty() &&
      tr.deleteSet.isEmpty()
    ) {
      this.fire(this.currentRun, 'first primitive');
    }
  }
}
