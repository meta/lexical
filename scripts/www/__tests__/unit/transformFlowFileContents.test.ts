/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {describe, expect, it} from 'vitest';

import transformFlowFileContents from '../../transformFlowFileContents';

const HEADER_BEFORE =
  `
/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 * @flow strict
 */
`.trim() + '\n';

const HEADER_AFTER =
  `
/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 * @flow strict
 * @generated
 * @oncall lexical_web_text_editor
 */
`.trim() + '\n';

const IMPORTS_BEFORE =
  `
import type {Doc, RelativePosition, UndoManager, XmlText} from 'yjs';
import type {
  DecoratorNode,
  EditorState,
  ElementNode,
  LexicalCommand,
  LexicalEditor,
  LexicalNode,
  LineBreakNode,
  NodeMap,
  NodeKey,
  TextNode,
} from 'lexical';
export type {YEvent} from 'yjs';
export type {AnyLexicalExtension, AnyLexicalExtensionArgument} from 'lexical';
export {configExtension, defineExtension} from 'lexical';
`.trim() + '\n';

const IMPORTS_AFTER =
  `
import type {Doc, RelativePosition, UndoManager, XmlText} from 'yjs';
import type {
  DecoratorNode,
  EditorState,
  ElementNode,
  LexicalCommand,
  LexicalEditor,
  LexicalNode,
  LineBreakNode,
  NodeMap,
  NodeKey,
  TextNode,
} from 'Lexical';
export type {YEvent} from 'yjs';
export type {AnyLexicalExtension, AnyLexicalExtensionArgument} from 'Lexical';
export {configExtension, defineExtension} from 'Lexical';
`.trim() + '\n';

const EXTRA_BLOCK_COMMENT =
  `
/**
 * LexicalDevToolsCore
 */
`.trim() + '\n';

// Modern Flow variance syntax must survive the transform verbatim. The www
// copies are checked by Flow, which rejects the legacy `+`/`-` sigils with
// "The `-` variance sigil is deprecated. Use `writeonly` instead."
const VARIANCE =
  `
export interface InlineFormattableNode {
  readonly __isInlineFormattable: true;
}
declare export class DOMSlot<out T extends HTMLElement> {
  readonly element: T;
  readonly before: Node | null;
}
export type ContextRecord = {readonly [string | symbol]: unknown};
declare export function $setState<in T>(value: T): void;
`.trim() + '\n';

const EXPORT_ALL_BEFORE =
  `
export * from '@lexical/extension/AutoFocusExtension';
export type {LexicalNode} from 'lexical';
`.trim() + '\n';

const EXPORT_ALL_AFTER =
  `
export * from 'LexicalExtensionAutoFocusExtension';
export type {LexicalNode} from 'Lexical';
`.trim() + '\n';

const LICENSE =
  `
/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
`.trim() + '\n';

// A declaration file as tsc emits it: an inline `import('lexical')` type, a
// destructured parameter in a declared signature (TypeScript syntax that
// flow-parser only reads in a `.d.ts` file), and a relative re-export of
// another entry point.
const DTS_BEFORE =
  `
import { type LexicalEditor } from 'lexical';
export * from '@lexical/utils';
export { watchedSignal } from './watchedSignal';
type Props = {
    defaultSelection?: 'rootStart' | 'rootEnd';
};
export declare function AutoFocusPlugin({ defaultSelection }: Props): null;
export declare function registerPlainText(editor: LexicalEditor): () => void;
export declare const PlainTextExtension: import("lexical").LexicalExtension<import("lexical").ExtensionConfigBase, "@lexical/plain-text", unknown, unknown>;
`.trim() + '\n';

// Printed with `trailingComma: 'none'`, so there is no trailing comma after
// the wrapped type arguments, which TypeScript rejects (TS1009).
const DTS_AFTER =
  `
import {type LexicalEditor} from 'Lexical';
export * from 'LexicalUtils';
export {watchedSignal} from 'LexicalExtensionWatchedSignal';
type Props = {
  defaultSelection?: 'rootStart' | 'rootEnd'
};
export function AutoFocusPlugin({defaultSelection}: Props): null;
export function registerPlainText(editor: LexicalEditor): () => void;
export const PlainTextExtension: import('Lexical').LexicalExtension<
  import('Lexical').ExtensionConfigBase,
  '@lexical/plain-text',
  unknown,
  unknown
>;
`.trim() + '\n';

describe('transformFlowFileContents', () => {
  [
    {
      input: [HEADER_BEFORE, IMPORTS_BEFORE, EXTRA_BLOCK_COMMENT].join('\n'),
      output: [HEADER_AFTER, IMPORTS_AFTER, EXTRA_BLOCK_COMMENT].join('\n'),
      title: 'header-imports-comment',
    },
    {
      input: [HEADER_BEFORE, EXTRA_BLOCK_COMMENT].join('\n'),
      output: [HEADER_AFTER, EXTRA_BLOCK_COMMENT].join('\n'),
      title: 'header-comment',
    },
    {
      input: [HEADER_BEFORE, IMPORTS_BEFORE].join('\n'),
      output: [HEADER_AFTER, IMPORTS_AFTER].join('\n'),
      title: 'header-imports',
    },
    {
      input: [HEADER_BEFORE].join('\n'),
      output: [HEADER_AFTER].join('\n'),
      title: 'header',
    },
    {
      input: [HEADER_BEFORE, VARIANCE].join('\n'),
      output: [HEADER_AFTER, VARIANCE].join('\n'),
      title: 'variance keywords',
    },
    {
      input: [HEADER_BEFORE, EXPORT_ALL_BEFORE].join('\n'),
      output: [HEADER_AFTER, EXPORT_ALL_AFTER].join('\n'),
      title: 'export-all',
    },
  ].forEach(({input, output, title}) => {
    it(`transforms ${title}`, async () => {
      expect(await transformFlowFileContents(input)).toBe(output);
    });
  });

  it('transforms a .d.ts file', async () => {
    expect(
      await transformFlowFileContents([LICENSE, DTS_BEFORE].join(''), {
        moduleMappings: {'./watchedSignal': 'LexicalExtensionWatchedSignal'},
        sourceFilename: 'LexicalPlainText.d.ts',
      }),
    ).toBe([LICENSE, DTS_AFTER].join(''));
  });
});
