/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import {parse} from 'flow-parser';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';

import {collectFlowExports} from '../../lint-flow-types.mjs';

describe('Flow default exports', () => {
  it.each([
    'declare export default function createError(message: string): Error;',
    'declare export default YLayoutMigration;',
    'export default function createError() {}',
  ])('uses the public name for %s', source => {
    const ast = parse(source, {flow: 'all', sourceFilename: 'entry.js.flow'});
    const exports = collectFlowExports(ast);
    expect([...exports.keys()]).toEqual(['default']);
    expect(exports.get('default')).toMatchObject({
      loc: {source: 'entry.js.flow'},
      name: 'default',
    });
  });

  it('forwards the default only under an explicit alias', ({
    onTestFinished,
  }) => {
    const dir = mkdtempSync(join(tmpdir(), 'flow-exports-'));
    onTestFinished(() => rmSync(dir, {force: true, recursive: true}));
    const file = join(dir, 'entry.js.flow');
    writeFileSync(
      file,
      'export type Options = {}; declare export default function run(options: Options): void;',
    );
    const barrel = parse(
      `export * from 'entry'; export {default as start} from 'entry';`,
      {flow: 'all'},
    );
    const exports = collectFlowExports(barrel, () => file);
    expect([...exports.keys()].sort()).toEqual(['Options', 'start']);
  });
});
