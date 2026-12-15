/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Contract C1 across an undo history handed from one binding to the next
// (YBinding#detachUndo, YBindingOptions.undo.adopt; D141), over every node
// shape with every block id setting and comment flavor: a binding that adopted the
// history shows what a fresh headless reader of the document shows after its
// first read, after undoing the steps the first binding made (and then the
// editor shows what the first binding showed before them), and after redoing
// them. The handoff is a YBinding's: YCollabExtension takes no handle (D141).

import {
  BlockIdExtension,
  buildEditorFromExtensions,
  configExtension,
} from '@lexical/extension';
import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isTextNode,
  defineExtension,
  type LexicalEditor,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {createYDoc, YBinding, type YBindingOptions} from '../../..';
import {
  catalogAppExtension,
  type CatalogConfig,
  CONFIG_DIMENSIONS,
  configLabel,
  DEFAULT_CONFIG,
  firstDifference,
  freshSnapshot,
  NODE_SHAPES,
  type NodeShape,
  seedShapes,
  snapshot,
} from '../../catalog';

type Bound = {editor: LexicalEditor; binding: YBinding; dispose(): void};

function bind(
  doc: Y.Doc,
  config: CatalogConfig,
  options: Partial<YBindingOptions> = {},
): Bound {
  const editor = buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        catalogAppExtension(config),
        // As YCollabExtension declares it (D72): a YBinding's editor writes
        // only with BlockIdExtension's repair transforms off.
        ...(config.blockIds !== 'absent'
          ? [configExtension(BlockIdExtension, {repairTransforms: false})]
          : []),
      ],
      name: 'catalog-undo-handoff',
      onError: e => {
        throw e;
      },
    }),
  );
  const binding = new YBinding(editor, doc as never, {
    captureTimeout: 0,
    onStatus: null,
    schemaVersion: 1,
    selfCheck: true,
    ...options,
  });
  const stop = binding.start();
  binding.initialize();
  return {
    binding,
    dispose: () => {
      stop();
      binding.dispose();
      editor.dispose();
    },
    editor,
  };
}

/** Without nested editors' states, which settle a task after their host. */
function withoutNestedEditors(json: unknown): unknown {
  return JSON.parse(JSON.stringify(json), (key, value) =>
    key === 'editorState' && value !== null && typeof value === 'object'
      ? '(nested editor)'
      : value,
  );
}

function shown(editor: LexicalEditor): unknown {
  return withoutNestedEditors(snapshot(editor).json);
}

/** What differs between the editor and a fresh reader of its document. */
function c1(b: Bound, doc: Y.Doc, config: CatalogConfig, when: string) {
  const editor = shown(b.editor);
  const fresh = withoutNestedEditors(
    freshSnapshot(Y.encodeStateAsUpdate(doc), config).json,
  );
  return JSON.stringify(editor) === JSON.stringify(fresh)
    ? []
    : [
        `${when}: differs from a fresh reader at ${firstDifference(editor, fresh)}`,
      ];
}

describe('C1 across an undo history handoff', () => {
  // Every node shape with every block id setting and comment flavor. jsdom
  // is left out: the handoff draws nothing of its own, and C1's DOM checks
  // run in C1ReadEqualsFresh.
  const cells: [CatalogConfig, readonly NodeShape[]][] = [];
  for (const blockIds of CONFIG_DIMENSIONS.blockIds) {
    for (const marks of CONFIG_DIMENSIONS.marks) {
      cells.push([{...DEFAULT_CONFIG, blockIds, marks}, NODE_SHAPES]);
    }
  }
  for (const [config, shapes] of cells) {
    for (const shape of shapes) {
      test(`${shape.name} (${configLabel(config) || 'defaults'})`, () => {
        const doc = createYDoc(null, {gc: false});
        Y.applyUpdate(doc, seedShapes([shape], config), 'load');
        const first = bind(doc, config);
        const before = shown(first.editor);
        // Two steps: a paragraph added at the end, then its text bolded.
        first.binding.undoManager!.stopCapturing();
        first.editor.update(
          () => {
            $getRoot().append(
              $createParagraphNode().append($createTextNode('handoff')),
            );
          },
          {discrete: true},
        );
        first.binding.undoManager!.stopCapturing();
        first.editor.update(
          () => {
            const text = $getRoot().getLastDescendant();
            if ($isTextNode(text)) {
              text.select(0, text.getTextContentSize()).formatText('bold');
            }
          },
          {discrete: true},
        );
        first.binding.undoManager!.stopCapturing();
        const after = shown(first.editor);
        const handle = first.binding.detachUndo()!;
        first.dispose();

        const second = bind(doc, config, {undo: {adopt: handle}});
        const out = c1(second, doc, config, 'adopted');
        expect(second.binding.undo()).toBe(true);
        expect(second.binding.undo()).toBe(true);
        out.push(...c1(second, doc, config, 'undone'));
        if (JSON.stringify(shown(second.editor)) !== JSON.stringify(before)) {
          out.push(
            `undone: differs from before the steps at ${firstDifference(shown(second.editor), before)}`,
          );
        }
        expect(second.binding.redo()).toBe(true);
        expect(second.binding.redo()).toBe(true);
        out.push(...c1(second, doc, config, 'redone'));
        if (JSON.stringify(shown(second.editor)) !== JSON.stringify(after)) {
          out.push(
            `redone: differs from after the steps at ${firstDifference(shown(second.editor), after)}`,
          );
        }
        second.dispose();
        expect(out).toEqual([]);
      });
    }
  }
});
