/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The reconciler used to copy the first text's format and style onto the
// block during a remote change or an undo. The binding does not write these
// updates back, so rendered editors could disagree with a fresh load (#9568).

import {
  $createListItemNode,
  $createListNode,
  $isListNode,
  ListItemNode,
  ListNode,
} from '@lexical/list';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  type ElementNode,
  type LexicalEditor,
  type TextFormatType,
  UNDO_COMMAND,
} from 'lexical';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import * as Y from 'yjs';

import {
  type Client,
  connectClients,
  createTestConnection,
  disconnectClients,
  type TestConnection,
  waitForReact,
} from '../utils';

type Fields = [textFormat: number, textStyle: string];
type Formatting = {format?: TextFormatType; style?: string};
const nodes = [ListNode, ListItemNode];

function firstBlockFields(editor: LexicalEditor): Fields {
  return editor.read(() => {
    const block = $firstBlock();
    return [block.getTextFormat(), block.getTextStyle()];
  });
}

/** The first block, an element in every case here. */
function $firstBlock(): ElementNode {
  const first = $getRoot().getFirstChild();
  const block = $isListNode(first) ? first.getFirstChild() : first;
  if (!$isElementNode(block)) {
    throw new Error('Expected an element');
  }
  return block;
}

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

const CASES = [
  {
    a: {format: 'strikethrough'},
    b: {format: 'bold'},
    name: 'textFormat',
  },
  {
    a: {style: 'font-family: Georgia;'},
    b: {style: 'font-family: Verdana;'},
    name: 'textStyle',
  },
] as const;

describe.each([[false], [true]])(
  'Collaboration element text fields (useCollabV2: %s)',
  (useCollabV2: boolean) => {
    let container: HTMLDivElement;
    let connector: TestConnection;
    let clients: Client[];

    beforeEach(() => {
      container = document.createElement('div');
      document.body.appendChild(container);
      connector = createTestConnection(useCollabV2);
      clients = [];
    });

    afterEach(() => {
      for (const client of clients) {
        client.stop();
      }
      document.body.removeChild(container);
    });

    /** Opens a new editor on the shared document as `from` holds it. */
    async function freshFields(from: Client): Promise<Fields> {
      const fresh = connector.createClient(`fresh-${clients.length}`);
      clients.push(fresh);
      fresh.start(container, undefined, {nodes, shouldBootstrapEditor: false});
      await Promise.resolve().then();
      // The provider delivers the stored document after the editor mounts.
      await waitForReact(() => {
        Y.applyUpdate(
          fresh.getDoc(),
          Y.encodeStateAsUpdate(from.getDoc()),
          connector,
        );
      });
      return firstBlockFields(fresh.getEditor());
    }

    async function startPair({
      list,
      initial,
    }: {list?: boolean; initial?: Formatting} = {}): Promise<[Client, Client]> {
      // Both join before either writes, so each receives every update.
      const a = connector.createClient('a');
      const b = connector.createClient('b');
      clients.push(a, b);
      a.start(container, undefined, {nodes});
      b.start(container, undefined, {nodes, shouldBootstrapEditor: false});
      await Promise.resolve().then();
      await waitForReact(() => {
        a.update(() => {
          const text = $createTextNode('text');
          if (initial?.style) {
            text.setStyle(initial.style);
          }
          if (initial?.format) {
            text.setFormat(initial.format);
          }
          $getRoot()
            .clear()
            .append(
              list
                ? $createListNode('number').append(
                    $createListItemNode().append(text),
                  )
                : $createParagraphNode().append(text),
            );
        });
      });
      expect(b.getEditor().read(() => $getRoot().getTextContent())).toBe(
        'text',
      );
      return [a, b];
    }

    /**
     * Every editor holds the same value, and so does a fresh load, also once
     * `emptier` has removed the block's text: a block with no text shows its
     * stored value and nothing else, so a value an editor holds alone
     * becomes visible there.
     */
    async function expectConverged(
      a: Client,
      b: Client,
      emptier: Client,
    ): Promise<void> {
      expect(a.getEditor().getEditorState().toJSON()).toEqual(
        b.getEditor().getEditorState().toJSON(),
      );
      const fields = firstBlockFields(a.getEditor());
      expect(firstBlockFields(b.getEditor()), 'B').toEqual(fields);
      expect(await freshFields(a), 'fresh load').toEqual(fields);

      await waitForReact(() => {
        emptier.update(() => {
          $firstBlock().clear();
        });
      });
      const emptied = firstBlockFields(a.getEditor());
      expect(firstBlockFields(b.getEditor()), 'B, emptied').toEqual(emptied);
      expect(await freshFields(a), 'fresh load, emptied').toEqual(emptied);
    }

    async function typeConcurrently(
      [a, b]: [Client, Client],
      aFields: Formatting,
      bFields: Formatting,
    ) {
      disconnectClients([a, b]);
      await waitForReact(() => {
        a.update(() => $typeAtStart('X', aFields));
        b.update(() => $typeAtStart('Y', bFields));
      });
      await waitForReact(() => connectClients([a, b]));
      expect(a.getEditor().read(() => $getRoot().getTextContent())).toMatch(
        /^(XY|YX)text$/,
      );
    }

    it.each(CASES)(
      '$name: concurrent typing at the start of a block',
      async ({a: aFields, b: bFields}) => {
        const [a, b] = await startPair();
        await typeConcurrently([a, b], aFields, bFields);
        await expectConverged(a, b, b);
      },
    );

    it('applies the remote font size to the receiving list marker', async () => {
      const [a, b] = await startPair({list: true});
      const small = {style: 'font-size: 20px;'};
      const large = {style: 'font-size: 30px;'};
      await typeConcurrently([a, b], small, large);
      const stored = await freshFields(a);
      expect([small.style, large.style]).toContain(stored[1]);
      // Only the peer receiving a different style updates its marker DOM.
      // The local copy runs after the DOM update, so its marker can lag.
      const receiver = stored[1] === small.style ? b : a;
      const marker = receiver.getContainer().querySelector('li')!.style;
      const size = marker.getPropertyValue('--listitem-marker-font-size');
      expect(`font-size: ${size};`).toBe(stored[1]);
      expect(firstBlockFields(a.getEditor())).toEqual(stored);
      expect(firstBlockFields(b.getEditor())).toEqual(stored);
    });

    // B types before the block's text, then A types before B's with the same
    // format. A's text gives the block the value it already has, so A writes
    // nothing. B's undo takes back B's text and B's write of the field, so
    // the document's value is again the one from before B typed, while the
    // first text is A's.
    it.each(CASES)('$name: undo', async ({b: fields}) => {
      // In v1, insert into an existing run. Undoing a newly created run
      // can also remove A's text and the original text (see #6614).
      const [a, b] = await startPair({
        initial: useCollabV2 ? undefined : fields,
      });
      expect(firstBlockFields(b.getEditor())).toEqual([0, '']);
      await waitForReact(() => b.update(() => $typeAtStart('Y', fields)));
      expect(firstBlockFields(b.getEditor())).not.toEqual([0, '']);
      await waitForReact(() => a.update(() => $typeAtStart('X', fields)));
      await waitForReact(() => {
        b.getEditor().dispatchCommand(UNDO_COMMAND, undefined);
      });
      expect(a.getEditor().read(() => $getRoot().getTextContent())).toBe(
        'Xtext',
      );
      expect(firstBlockFields(b.getEditor())).toEqual([0, '']);
      await expectConverged(a, b, a);
    });
  },
);
