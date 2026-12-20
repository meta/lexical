/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// A class that holds inline content and a class that always holds blocks as
// a shadow root is stored nested, as it was before list items that hold
// blocks: only an item of its own groups (a list item) stores such a child
// inside its line (D149). Otherwise its kind changed to `line` for apps
// without list items that hold blocks, and a client of the previous release
// opened a room the new one wrote read only (it derives `nested`).
import {
  $create,
  $createTextNode,
  $getDocument,
  $getRoot,
  ElementNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {describeStorage} from '../../..';
import {deriveStorageKind} from '../../../internal/Schema';
import {NODES, setup} from '../../utils/harness';
import {
  TestBodyListItemNode,
  TestListItemBodyNode,
} from '../../utils/listItemBlocks';

class CalloutBodyNode extends ElementNode {
  /** @internal */
  $config() {
    return this.config('callout-body', {
      children: 'block',
      extends: ElementNode,
    });
  }
  isShadowRoot(): true {
    return true;
  }
  createDOM(): HTMLElement {
    return $getDocument().createElement('div');
  }
  updateDOM(): false {
    return false;
  }
}

class CalloutNode extends ElementNode {
  /** @internal */
  $config() {
    return this.config('callout', {
      children: ['inline', CalloutBodyNode],
      extends: ElementNode,
    });
  }
  createDOM(): HTMLElement {
    return $getDocument().createElement('aside');
  }
  updateDOM(): false {
    return false;
  }
}

describe('a class holding inline content and a block shadow root', () => {
  test('is stored nested, unless it is an item of its own groups', () => {
    expect(deriveStorageKind(CalloutNode)).toBe('nested');
    expect(deriveStorageKind(CalloutBodyNode)).toBe('nested');
    // A list item that holds a body (meta/lexical#10141's shape) is a line.
    expect(deriveStorageKind(TestBodyListItemNode)).toBe('line');
    expect(deriveStorageKind(TestListItemBodyNode)).toBe('nested');
  });

  test('a new room records it nested, and describeStorage says so', async () => {
    const t = await setup(
      () =>
        $getRoot().append(
          $create(CalloutNode).append(
            $createTextNode('title'),
            $create(CalloutBodyNode).append(
              $create(CalloutNode).append($createTextNode('inner')),
            ),
          ),
        ),
      {nodes: [...NODES, CalloutNode, CalloutBodyNode]},
    );
    expect(describeStorage(t.a.editor, t.a.binding).callout).toBe('nested');
    expect(t.a.doc.get('lexical-y').getAttr('k:callout')).toBe('nested');
    expect(t.b.describe()).toBe(t.a.describe());
  });
});
