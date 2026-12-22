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

import {$createLinkNode, $isLinkNode} from '@lexical/link';
import {$createHeadingNode, $createQuoteNode} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  type ElementNode,
  ParagraphNode,
  type TextFormatType,
} from 'lexical';
import {describe, expect, onTestFinished, test} from 'vitest';

import {
  expectConverged,
  freshReader,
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

/** The first block, an element in every case here. */
function $firstBlock(): ElementNode {
  const block = $getRoot().getFirstChild();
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

/** Types `text` at the start of the first block with a format or style on. */
function $typeAtStart(
  text: string,
  apply: {format?: TextFormatType; style?: string},
): void {
  $firstBlock().selectStart();
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) {
    throw new Error('Expected a range selection');
  }
  if (apply.format !== undefined) {
    selection.formatText(apply.format);
  }
  if (apply.style !== undefined) {
    selection.setStyle(apply.style);
  }
  selection.insertText(text);
}

const BLOCKS = [
  {$create: () => $createParagraphNode(), block: 'paragraph'},
  {$create: () => $createHeadingNode('h2'), block: 'heading'},
  {$create: () => $createQuoteNode(), block: 'quote'},
] as const;

const FIELDS = [
  {a: {format: 'strikethrough'}, b: {format: 'bold'}, name: 'textFormat'},
  {
    a: {style: 'font-family: Georgia;'},
    b: {style: 'font-family: Verdana;'},
    name: 'textStyle',
  },
] as const;

const CASES = BLOCKS.flatMap(block => FIELDS.map(f => ({...block, ...f})));

/** Two rendered peers on one document whose first block holds "text". */
async function start($create: () => ElementNode): Promise<Setup> {
  const t = await setup(() =>
    $getRoot().append($create().append($createTextNode('text'))),
  );
  onTestFinished(() => t.peers.forEach(p => p.stop()));
  render(t.a);
  render(t.b);
  return t;
}

/** A and B type at the start of the block offline, then sync. */
async function typeConcurrently(
  t: Setup,
  aFields: (typeof FIELDS)[number]['a'],
  bFields: (typeof FIELDS)[number]['b'],
): Promise<void> {
  t.offline();
  t.a.update(() => $typeAtStart('X', aFields));
  t.b.update(() => $typeAtStart('Y', bFields));
  await t.sync();
  expect(t.a.read(() => $getRoot().getTextContent())).toMatch(/^(XY|YX)text$/);
}

describe('a rendered block keeps the textFormat and textStyle the document has', () => {
  test.each(CASES)(
    '$block, $name: concurrent typing at the start of the block',
    async ({$create, a: aFields, b: bFields}) => {
      const t = await start($create);
      const {a, b} = t;
      await typeConcurrently(t, aFields, bFields);
      expect(fields(b)).toEqual(fields(a));
      // Exported JSON leaves these out while the block holds text, so
      // expectConverged does not compare them: compare them here.
      expect(fields(await freshReader(a))).toEqual(fields(a));
      await expectConverged([a, b]);

      // With no text left, the block shows its stored value and nothing
      // else: a value an editor holds alone becomes visible here.
      b.update(() => $firstBlock().clear());
      await t.sync();
      expect(fields(b)).toEqual(fields(a));
      expect(fields(await freshReader(a))).toEqual(fields(a));
      await expectConverged([a, b]);
    },
  );

  // A guard, not a regression: this converges on main too. B types before
  // the block's text, then A types before B's with the same format, which
  // gives the block the value it already has. B's undo (a read the binding
  // tags COLLABORATION_TAG) takes back B's text while the first text is A's.
  test.each(FIELDS)('paragraph, $name: undo', async ({b: bFields}) => {
    const t = await start($createParagraphNode);
    const {a, b} = t;
    b.update(() => $typeAtStart('Y', bFields));
    await t.sync();
    a.update(() => $typeAtStart('X', bFields));
    await t.sync();
    b.undo();
    await t.sync();
    expect(a.read(() => $getRoot().getTextContent())).toBe('Xtext');
    expect(fields(b)).toEqual(fields(a));
    expect(fields(await freshReader(a))).toEqual(fields(a));
    await expectConverged([a, b]);

    a.update(() => $firstBlock().clear());
    await t.sync();
    expect(fields(b)).toEqual(fields(a));
    expect(fields(await freshReader(a))).toEqual(fields(a));
    await expectConverged([a, b]);
  });

  // Not covered (#9568): an update the binding makes that is not a read
  // carries no tag, such as the one that runs a transform an app registers
  // while the document is open. The reconciler copies the first text's values
  // there, and the binding does not write them (D21, Writer#keepsStored), so
  // that editor alone holds them again.
  test.fails.each(FIELDS)(
    'paragraph, $name: an untagged follow-up after concurrent typing',
    async ({a: aFields, b: bFields}) => {
      const t = await start($createParagraphNode);
      const {a, b} = t;
      await typeConcurrently(t, aFields, bFields);
      onTestFinished(a.editor.registerNodeTransform(ParagraphNode, () => {}));
      await t.sync();
      expect(fields(b)).toEqual(fields(a));
      expect(fields(await freshReader(a))).toEqual(fields(a));
    },
  );

  // Inline elements keep copying in a read: the binding does not store a link's
  // or a mark's textFormat and textStyle while it holds text (D82), so every
  // rendered client copies them from the text, as before.
  test('a link keeps the textFormat and textStyle of its text on every client', async () => {
    const t = await start(() =>
      $createParagraphNode().append(
        $createLinkNode('https://lexical.dev').append($createTextNode('link')),
      ),
    );
    const {a, b} = t;
    const $link = () => {
      const link = $firstBlock().getFirstChild();
      if (!$isLinkNode(link)) {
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
