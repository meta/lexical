/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// A block's textFormat and textStyle (what new text typed into it gets) on
// rendered editors (#9568). Lexical's reconciler copied the block's first
// text's format and style onto it after every update, also in the update of
// a read of a collaborator's change, which the binding does not write. Two
// collaborators who typed at the start of the same block offline each held
// the first text's value after the merge, while the document held one of
// their two writes and a fresh reader showed that one. The reconciler no
// longer copies them in an update tagged COLLABORATION_TAG or HISTORIC_TAG.

import {$isLinkNode} from '@lexical/link';
import {$isListNode} from '@lexical/list';
import {
  $getRoot,
  $isElementNode,
  $isTextNode,
  type ElementNode,
  ParagraphNode,
  type TextFormatType,
} from 'lexical';
import {describe, expect, onTestFinished, test} from 'vitest';

import {shape} from '../../catalog/nodes';
import {
  expectConverged,
  type Peer,
  type Setup,
  setup,
} from '../../utils/harness';

/** Renders the peer's editor, so its reconciler runs. */
function render(peer: Peer): void {
  const host = document.createElement('div');
  host.contentEditable = 'true';
  document.body.append(host);
  peer.editor.setRootElement(host);
  onTestFinished(() => {
    peer.editor.setRootElement(null);
    host.remove();
  });
}

/** The first editable block, including the first item of a list. */
function $firstBlock(): ElementNode {
  const first = $getRoot().getFirstChild();
  const block = $isListNode(first) ? first.getFirstChild() : first;
  if (!$isElementNode(block)) {
    throw new Error('Expected an element');
  }
  return block;
}

function fields(peer: Peer): [textFormat: number, textStyle: string] {
  return peer.read(() => {
    const block = $firstBlock();
    return [block.getTextFormat(), block.getTextStyle()];
  });
}

type Formatting = {format?: TextFormatType; style?: string};

/** Types `text` at the start of the first block with a format or style on. */
function $typeAtStart(text: string, apply: Formatting): void {
  const selection = $firstBlock().selectStart();
  if (apply.format !== undefined) {
    selection.formatText(apply.format);
  }
  if (apply.style !== undefined) {
    selection.setStyle(apply.style);
  }
  selection.insertText(text);
}

const PARAGRAPH = 'paragraph/indented-aligned';
const BLOCKS = [PARAGRAPH, 'heading/h2', 'quote/text', 'list/number'];

const FIELDS = [
  {a: {format: 'strikethrough'}, b: {format: 'bold'}, name: 'textFormat'},
  {
    a: {style: 'font-family: Georgia;'},
    b: {style: 'font-family: Verdana;'},
    name: 'textStyle',
  },
] as const;

const CASES = BLOCKS.flatMap(block => FIELDS.map(f => ({block, ...f})));

async function start(name = PARAGRAPH): Promise<Setup> {
  const t = await setup(() => $getRoot().append(shape(name).$block()));
  onTestFinished(() => t.peers.forEach(p => p.stop()));
  render(t.a);
  render(t.b);
  return t;
}

// JSON can hide the block's own values. For example, a paragraph exports
// its first text child's format and style, so compare the nodes directly.
async function expectBlockFields(t: Setup): Promise<void> {
  const fresh = await expectConverged(t.peers);
  onTestFinished(fresh.stop);
  expect(fields(t.b)).toEqual(fields(t.a));
  expect(fields(fresh)).toEqual(fields(t.a));
}

/** A and B type at the start of the block offline, then sync. */
async function typeConcurrently(
  t: Setup,
  aFields: Formatting,
  bFields: Formatting,
): Promise<void> {
  const original = t.a.read(() => $firstBlock().getTextContent());
  t.offline();
  t.a.update(() => $typeAtStart('X', aFields));
  t.b.update(() => $typeAtStart('Y', bFields));
  await t.sync();
  expect(['XY' + original, 'YX' + original]).toContain(
    t.a.read(() => $firstBlock().getTextContent()),
  );
}

describe('a rendered block keeps the textFormat and textStyle the document has', () => {
  test.each(CASES)(
    '$block, $name: concurrent typing at the start of the block',
    async ({block, a: aFields, b: bFields}) => {
      const t = await start(block);
      await typeConcurrently(t, aFields, bFields);
      await expectBlockFields(t);

      // With no text left, the block shows its stored value and nothing
      // else: a value an editor holds alone becomes visible here.
      t.b.update(() => $firstBlock().clear());
      await t.sync();
      await expectBlockFields(t);
    },
  );

  test('applies the remote font size to the receiving list marker', async () => {
    const t = await start('list/number');
    await typeConcurrently(
      t,
      {style: 'font-size: 20px;'},
      {style: 'font-size: 30px;'},
    );
    // With the harness's client IDs B's write wins, so A updates its marker.
    const item = t.a.editor.getRootElement()!.querySelector('li')!;
    expect(item.style.getPropertyValue('--listitem-marker-font-size')).toBe(
      '30px',
    );
    await expectBlockFields(t);
    expect(fields(t.a)).toEqual([0, 'font-size: 30px;']);
  });

  // A guard, not a regression: this converges on main too. B types before
  // the block's text, then A types before B's with the same format, which
  // gives the block the value it already has. B's undo (a read the binding
  // tags COLLABORATION_TAG) takes back B's text while the first text is A's.
  test.each(FIELDS)('paragraph, $name: undo', async ({b: bFields}) => {
    const t = await start();
    const {a, b} = t;
    const original = a.read(() => $firstBlock().getTextContent());
    b.update(() => $typeAtStart('Y', bFields));
    await t.sync();
    a.update(() => $typeAtStart('X', bFields));
    await t.sync();
    b.undo();
    await t.sync();
    expect(a.read(() => $firstBlock().getTextContent())).toBe('X' + original);
    await expectBlockFields(t);

    a.update(() => $firstBlock().clear());
    await t.sync();
    await expectBlockFields(t);
  });

  // Registering a transform runs an update with neither COLLABORATION_TAG
  // nor HISTORIC_TAG. The reconciler copies the first text's values, but
  // the binding leaves them unwritten (D21, Writer#keepsStored, #9568).
  test.fails.each(FIELDS)(
    'paragraph, $name: registering a transform after concurrent typing',
    async ({a: aFields, b: bFields}) => {
      const t = await start();
      await typeConcurrently(t, aFields, bFields);
      onTestFinished(t.a.editor.registerNodeTransform(ParagraphNode, () => {}));
      await t.sync();
      await expectBlockFields(t);
    },
  );

  // Inline elements keep copying in a read: the binding does not store a link's
  // or a mark's textFormat and textStyle while it holds text (D82), so every
  // rendered client copies them from the text, as before.
  test('a link keeps the textFormat and textStyle of its text on every client', async () => {
    const t = await start('link/text');
    const {a, b} = t;
    const $link = () => {
      const link = $firstBlock().getChildren().find($isLinkNode);
      if (!link) {
        throw new Error('Expected a link');
      }
      return link;
    };
    const linkFields = (peer: Peer) =>
      peer.read(() => [$link().getTextFormat(), $link().getTextStyle()]);
    a.update(() => {
      const text = $link().getFirstChild();
      if (!$isTextNode(text)) {
        throw new Error('Expected text');
      }
      text.toggleFormat('italic').setStyle('color: blue;');
    });
    await t.sync();
    expect(linkFields(a)).toEqual([2, 'color: blue;']);
    expect(linkFields(b)).toEqual(linkFields(a));
  });
});
