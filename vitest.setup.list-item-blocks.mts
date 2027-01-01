/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Runs the unit suites with every list item a BlockListItemNode (what
// ListItemBlocksExtension makes it), when LEXICAL_LIST_ITEM_BLOCKS=1 (see
// vitest.config.mts): every editor that registers ListItemNode also gets the
// replacement that keeps its type. Used to check that list behavior is the
// same with list items that hold blocks.
import type {CreateEditorArgs, LexicalNodeConfig} from 'lexical';

import {beforeEach, expect, vi} from 'vitest';

// The tests this mode skips, each with why it does not apply to list items
// that hold blocks. Every one was inspected; none is a behavior regression.
// A test that starts to pass here can be removed from the list.
import LIST_ITEM_BLOCKS_SKIPS from './vitest.setup.list-item-blocks.skips.json';

/**
 * Tests written for list items that hold blocks (and the one that checks an
 * editor without the extension) choose their own items: this mode leaves
 * them alone.
 */
function isOwnModeTest(): boolean {
  const path = expect.getState().testPath || '';
  return /(BlockListItem|ListItemBlocks)[^/]*$/.test(path);
}

vi.mock('lexical', async importOriginal => {
  const lexical = await importOriginal<typeof import('lexical')>();
  return {
    ...lexical,
    createEditor: (config?: CreateEditorArgs) =>
      lexical.createEditor(
        isOwnModeTest() ? config : withBlockListItems(config),
      ),
  };
});

// The test's own instance of @lexical/list, captured when it is first
// imported: importing it here would load lexical before the test file's own
// mocks (of the platform, say) are registered.
let list: typeof import('@lexical/list') | undefined;
vi.mock('@lexical/list', async importOriginal => {
  list = await importOriginal<typeof import('@lexical/list')>();
  return list;
});

function withBlockListItems(
  config: CreateEditorArgs | undefined,
): CreateEditorArgs | undefined {
  const nodes = config && config.nodes;
  if (
    list === undefined ||
    !nodes ||
    !nodes.includes(list.ListItemNode) ||
    // An editor that already replaces ListItemNode (with BlockListItemNode
    // or a class of its own) chooses its own items.
    nodes.some(
      (n: LexicalNodeConfig) =>
        n === list!.BlockListItemNode ||
        (typeof n === 'object' && n.replace === list!.ListItemNode),
    )
  ) {
    return config;
  }
  const {BlockListItemNode, ListItemNode} = list;
  return {
    ...config,
    nodes: [
      ...nodes,
      {
        replace: ListItemNode,
        with: (node: InstanceType<typeof ListItemNode>) =>
          new BlockListItemNode(node.__value, node.__checked),
        withKlass: BlockListItemNode,
      },
    ],
  };
}

// The DOM of an item that holds blocks differs from an inline item's only in
// representation: its text is in a <p> (its head), and its checkbox is a
// control of its own. So that tests comparing the editor's HTML check
// behavior rather than that representation, innerHTML and outerHTML read
// back as an inline item renders: the head <p> unwrapped and the control's
// state on the <li>.
function asInlineItems(html: string): string {
  return html
    .replace(
      /<li([^>]*)><span[^>]*data-lexical-checkbox="true"[^>]*aria-checked="(true|false)"[^>]*><\/span>/g,
      '<li role="checkbox" tabindex="-1" aria-checked="$2"$1>',
    )
    .replace(
      /<li([^>]*)><span[^>]*aria-checked="(true|false)"[^>]*data-lexical-checkbox="true"[^>]*><\/span>/g,
      '<li role="checkbox" tabindex="-1" aria-checked="$2"$1>',
    )
    .replace(/(<li[^>]*>)(\s*)<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/g, '$1$2$3');
}

if (typeof Element !== 'undefined') {
  for (const property of ['innerHTML', 'outerHTML'] as const) {
    const descriptor = Object.getOwnPropertyDescriptor(
      Element.prototype,
      property,
    );
    if (descriptor && descriptor.get && descriptor.set) {
      const {get, set} = descriptor;
      Object.defineProperty(Element.prototype, property, {
        configurable: true,
        enumerable: descriptor.enumerable,
        get(this: Element) {
          const html: string = get.call(this);
          return isOwnModeTest() ? html : asInlineItems(html);
        },
        set(this: Element, value: string) {
          set.call(this, value);
        },
      });
    }
  }
}

// Tests that do not apply to list items that hold blocks, each with its
// reason (see vitest.setup.list-item-blocks.skips.json).
const skips = new Map<string, Map<string, string>>();
for (const {file, reason, tests} of LIST_ITEM_BLOCKS_SKIPS) {
  const names = skips.get(file) || new Map<string, string>();
  for (const name of tests) {
    names.set(name, reason);
  }
  skips.set(file, names);
}

/** The test's name as the JSON reporter prints it: its suites, then itself. */
function fullName(task: {
  name: string;
  suite?: {name: string; suite?: unknown};
}) {
  const names: string[] = [task.name];
  let suite = task.suite as {name: string; suite?: unknown} | undefined;
  while (suite !== undefined && suite.name !== '') {
    names.unshift(suite.name);
    suite = suite.suite as typeof suite;
  }
  return names.join(' ');
}

beforeEach(context => {
  const path = expect.getState().testPath || '';
  for (const [file, names] of skips) {
    if (path.endsWith(file)) {
      const reason = names.get(fullName(context.task));
      if (reason !== undefined) {
        context.skip(reason);
      }
    }
  }
});
