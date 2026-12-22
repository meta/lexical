/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {ESLint} from 'eslint';
import {readFileSync} from 'node:fs';
import {expect, test, vi} from 'vitest';

// The first case loads the whole ESLint config, which is slow on a busy machine.
vi.setConfig({testTimeout: 60_000});

const eslint = new ESLint();
const header = readFileSync('scripts/www/headerTemplate.js', 'utf8');

async function lint(filePath: string, code: string) {
  const [result] = await eslint.lintText(`${header}\n${code}\n`, {filePath});
  return result.messages;
}

const browserTest =
  'packages/lexical-extension/src/__tests__/browser/BuildEditorFromExtensions.test.ts';
const explicitDisposal = `async function _run() {
  using editor = buildEditorFromExtensions();
  await using connection = connect();
  editor[Symbol.dispose]();
  await connection[Symbol.asyncDispose]();
  const _resource: Disposable = editor;
  const _socket: AsyncDisposable = connection;
}`;

test.each([
  browserTest,
  'packages/lexical-playground/src/__tests__/browser/SelectionToolbarTiming.test.tsx',
  'dev-examples/mdast-editor/src/__tests__/browser/MarkdownPersistence.test.ts',
  'examples/website-toolbar/src/__tests__/browser/editor.test.ts',
])('rejects explicit resource management in %s', async filePath => {
  expect(await lint(filePath, explicitDisposal)).toMatchObject([
    {ruleId: 'no-restricted-syntax', severity: 2},
    {ruleId: 'no-restricted-syntax', severity: 2},
    {ruleId: 'no-restricted-properties', severity: 2},
    {ruleId: 'no-restricted-properties', severity: 2},
    {ruleId: '@typescript-eslint/no-restricted-types', severity: 2},
    {ruleId: '@typescript-eslint/no-restricted-types', severity: 2},
  ]);
});

test.each([
  'packages/lexical-extension/src/__tests__/unit/ClearEditorExtension.test.ts',
  'packages/lexical-a11y/src/__tests__/unit/AriaLiveRegionExtension.test.ts',
])('allows explicit resource management in %s', async filePath => {
  expect(await lint(filePath, explicitDisposal)).toEqual([]);
});

test('allows ordinary browser cleanup and unrelated names', async () => {
  const code = `// Avoid using and Symbol.dispose in WebKit.
    const using = {Disposable: 'Symbol.dispose'};
    report(using.Disposable, Symbol.iterator);
    onTestFinished(() => editor.dispose());`;
  expect(await lint(browserTest, code)).toEqual([]);
});

test('keeps the base syntax restriction in browser tests', async () => {
  expect(await lint(browserTest, 'with (obj) { run(); }')).toMatchObject([
    {ruleId: 'no-restricted-syntax', severity: 2},
  ]);
});
