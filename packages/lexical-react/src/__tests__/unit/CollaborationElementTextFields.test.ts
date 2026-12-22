/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// An element's textFormat and textStyle (what new text typed into it gets)
// are synced like any other element property. The reconciler copies the
// element's first text's format and style onto it after every update, also
// in an update that applies a remote change or an undo, which the binding
// does not write back. Each editor then held a value the others and the
// shared document did not have, and a fresh load showed yet another (#9568).

import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  CLEAR_HISTORY_COMMAND,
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

function firstBlockFields(editor: LexicalEditor): Fields {
  return editor.read(() => {
    const block = $firstBlock();
    return [block.getTextFormat(), block.getTextStyle()];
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

/** Types `text` at the start of the first block with a format or style on. */
function $typeAtStart(
  text: string,
  apply: {format?: TextFormatType; style?: string},
): void {
  const block = $firstBlock();
  block.selectStart();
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
      fresh.start(container, undefined, {shouldBootstrapEditor: false});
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

    async function startPair(): Promise<[Client, Client]> {
      // Both join before either writes, so each receives every update.
      const a = connector.createClient('a');
      const b = connector.createClient('b');
      clients.push(a, b);
      a.start(container);
      b.start(container);
      await Promise.resolve().then();
      await waitForReact(() => {
        a.update(() => {
          $getRoot()
            .clear()
            .append($createParagraphNode().append($createTextNode('text')));
        });
      });
      expect(b.getEditor().read(() => $getRoot().getTextContent())).toBe(
        'text',
      );
      // An undo then takes back only what a test does after this.
      await waitForReact(() => {
        a.getEditor().dispatchCommand(CLEAR_HISTORY_COMMAND, undefined);
        b.getEditor().dispatchCommand(CLEAR_HISTORY_COMMAND, undefined);
      });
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

    it.each(CASES)(
      '$name: concurrent typing at the start of a block',
      async ({a: aFields, b: bFields}) => {
        const [a, b] = await startPair();
        disconnectClients([a, b]);
        await waitForReact(() => {
          a.update(() => $typeAtStart('X', aFields));
          b.update(() => $typeAtStart('Y', bFields));
        });
        await waitForReact(() => connectClients([a, b]));
        expect(a.getEditor().read(() => $getRoot().getTextContent())).toMatch(
          /^(XY|YX)text$/,
        );
        await expectConverged(a, b, b);
      },
    );

    // B types before the block's text, then A types before B's with the same
    // format. A's text gives the block the value it already has, so A writes
    // nothing. B's undo takes back B's text and B's write of the field, so
    // the document's value is again the one from before B typed, while the
    // first text is A's. (v1 is left out: its undo of B's text here also
    // removes A's and the block's own text, whatever the fields do.)
    it.runIf(useCollabV2).each(CASES)('$name: undo', async ({b: fields}) => {
      const [a, b] = await startPair();
      await waitForReact(() => b.update(() => $typeAtStart('Y', fields)));
      await waitForReact(() => a.update(() => $typeAtStart('X', fields)));
      await waitForReact(() => {
        b.getEditor().dispatchCommand(UNDO_COMMAND, undefined);
      });
      expect(a.getEditor().read(() => $getRoot().getTextContent())).toBe(
        'Xtext',
      );
      await expectConverged(a, b, a);
    });
  },
);
