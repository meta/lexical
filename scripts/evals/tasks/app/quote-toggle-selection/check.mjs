/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Renders the blog editor under jsdom, selects text in the post and clicks the
// toolbar's Quote button. A selection that spans blocks is made both ways
// round: from the earlier block to the later one, and back (the way a reader
// drags or Shift+clicks upwards). Which way it was made must not change what
// the button does, and the button changes every block the selection covers.

import {installBrowserGlobals} from '../../../lib/jsdom-globals.mjs';

/** The post every case starts from: each block's type and text. */
const POST = [
  ['heading', 'Shipping small'],
  ['quote', 'Make it work, make it right.'],
  ['paragraph', 'We ship small changes.'],
  ['paragraph', 'Then we measure them.'],
  ['paragraph', 'And we keep what works.'],
  ['quote', 'Less is more.'],
  ['quote', 'Done is better than perfect.'],
];

/**
 * @param {Record<string, any>} modules what task.json exposes
 * @param {{window: any}} context
 * @returns {Promise<{name: string, pass: boolean, note?: string}[]>}
 */
export default async function check(
  {app, lexical, react, reactDom, richText},
  {window},
) {
  const {document} = window;
  installBrowserGlobals(window);
  /** @param {() => void | Promise<void>} fn */
  const act = async fn => {
    await react.act(async () => {
      await fn();
    });
  };
  // Lets updates, their reconciliation and React's renders finish.
  const settle = () =>
    act(() => new Promise(resolve => setTimeout(resolve, 20)));

  const container = document.createElement('div');
  document.body.append(container);
  const root = reactDom.createRoot(container);
  await act(() => {
    root.render(
      react.createElement(
        react.StrictMode,
        null,
        react.createElement(app.default),
      ),
    );
  });
  await settle();
  /** @type {any} */
  const editable = container.querySelector('[data-lexical-editor]');
  const editor = editable === null ? null : editable.__lexicalEditor;
  if (editor === null || editor === undefined) {
    throw new Error('the app rendered no Lexical editor');
  }
  /**
   * The Quote button: a button whose label, title or text has the word
   * "quote".
   */
  const button = () => {
    const found = [
      ...container.querySelectorAll('button, [role="button"]'),
    ].filter(element =>
      [
        element.getAttribute('aria-label'),
        element.getAttribute('title'),
        element.textContent,
      ].some(name => name !== null && /\bquote\b/i.test(name)),
    );
    if (found.length > 1) {
      throw new Error(
        `the toolbar has ${found.length} buttons named Quote: ${found
          .map(element => JSON.stringify((element.textContent ?? '').trim()))
          .join(', ')}`,
      );
    }
    return found.length === 0 ? null : found[0];
  };

  /**
   * Starts from POST, selects from `anchor` to `focus` (each a block's index
   * and an offset in its text), clicks Quote and returns the blocks.
   * @param {[number, number]} anchor
   * @param {[number, number]} focus
   * @returns {Promise<string[]>} each block as `type: text`
   */
  const toggle = async (anchor, focus) => {
    await act(() => {
      editor.update(
        () => {
          const blocks = POST.map(([type, text]) => {
            const block =
              type === 'heading'
                ? richText.$createHeadingNode('h1')
                : type === 'quote'
                  ? richText.$createQuoteNode()
                  : lexical.$createParagraphNode();
            return block.append(lexical.$createTextNode(text));
          });
          lexical
            .$getRoot()
            .clear()
            .append(...blocks);
          const selection = lexical.$createRangeSelection();
          const point = (/** @type {[number, number]} */ [index, offset]) => [
            blocks[index].getFirstChildOrThrow().getKey(),
            offset,
            'text',
          ];
          selection.anchor.set(...point(anchor));
          selection.focus.set(...point(focus));
          lexical.$setSelection(selection);
        },
        {discrete: true},
      );
    });
    await settle();
    const quote = button();
    if (quote === null) {
      throw new Error('the toolbar has no Quote button');
    }
    await act(() => {
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
        quote.dispatchEvent(
          new window.MouseEvent(type, {
            bubbles: true,
            button: 0,
            cancelable: true,
          }),
        );
      }
      quote.dispatchEvent(
        new window.MouseEvent('click', {
          bubbles: true,
          button: 0,
          cancelable: true,
        }),
      );
    });
    await settle();
    return editor.read(() =>
      lexical
        .$getRoot()
        .getChildren()
        .map(
          (/** @type {any} */ block) =>
            `${block.getType()}: ${block.getTextContent()}`,
        ),
    );
  };
  const start = POST.map(([type, text]) => `${type}: ${text}`);
  /**
   * What changed from POST, as one line.
   * @param {string[]} blocks
   */
  const show = blocks =>
    JSON.stringify(
      blocks.length === start.length
        ? blocks.filter((block, index) => block !== start[index])
        : blocks,
    );
  /**
   * Why the post is not POST with these blocks changed, or null.
   * @param {string[]} got
   * @param {Record<number, string>} changed each changed block's new type
   */
  const expect = (got, changed) => {
    const want = POST.map(
      ([type, text], index) => `${changed[index] ?? type}: ${text}`,
    );
    return JSON.stringify(got) === JSON.stringify(want)
      ? null
      : `the changed blocks are ${show(got)}, not ${show(want)}`;
  };

  /** @type {[string, () => Promise<string | null>][]} */
  const steps = [
    [
      'a caret in a paragraph makes it a quote',
      async () => {
        const why = expect(await toggle([2, 3], [2, 3]), {2: 'quote'});
        return why === null ? null : `with the caret in a paragraph, ${why}`;
      },
    ],
    [
      'a caret in a quote turns it off',
      async () => {
        const why = expect(await toggle([1, 3], [1, 3]), {1: 'paragraph'});
        return why === null ? null : `with the caret in a quote, ${why}`;
      },
    ],
    [
      'a selection over quotes turns them off either way round',
      async () => {
        for (const [anchor, focus, way] of /** @type {const} */ ([
          [[5, 2], [6, 4], 'down'],
          [[6, 4], [5, 2], 'up'],
        ])) {
          const why = expect(await toggle([...anchor], [...focus]), {
            5: 'paragraph',
            6: 'paragraph',
          });
          if (why !== null) {
            return `selecting ${way} from one quote into the next, ${why}`;
          }
        }
        return null;
      },
    ],
    [
      'a selection over paragraphs makes them all quotes either way round',
      async () => {
        for (const [anchor, focus, way] of /** @type {const} */ ([
          [[2, 3], [4, 5], 'down'],
          [[4, 5], [2, 3], 'up'],
        ])) {
          const why = expect(await toggle([...anchor], [...focus]), {
            2: 'quote',
            3: 'quote',
            4: 'quote',
          });
          if (why !== null) {
            return `selecting ${way} over three paragraphs, ${why}`;
          }
        }
        return null;
      },
    ],
    [
      'a selection over a quote and a paragraph does the same either way round',
      async () => {
        for (const [from, to, what] of /** @type {const} */ ([
          [[1, 5], [2, 4], 'from a quote into the paragraph after it'],
          [[4, 6], [5, 3], 'from a paragraph into the quote after it'],
        ])) {
          const down = await toggle([...from], [...to]);
          const up = await toggle([...to], [...from]);
          const touched = [from[0], to[0]];
          const types = (/** @type {string[]} */ blocks) =>
            touched.map(index => (blocks[index] ?? '').split(':')[0]);
          if (JSON.stringify(down) !== JSON.stringify(up)) {
            return `selecting ${what}, the changed blocks are ${show(down)} selecting down, but ${show(up)} selecting up`;
          }
          const [first, second] = types(down);
          if (
            first !== second ||
            (first !== 'quote' && first !== 'paragraph')
          ) {
            return `selecting ${what}, the two blocks become ${first} and ${second}`;
          }
          const text = (/** @type {string[]} */ blocks) =>
            blocks.map(block => block.slice(block.indexOf(': ')));
          if (JSON.stringify(text(down)) !== JSON.stringify(text(start))) {
            return `selecting ${what}, the text changed: ${show(down)}`;
          }
        }
        return null;
      },
    ],
  ];

  /** @type {{name: string, pass: boolean, note?: string}[]} */
  const results = [];
  for (const [name, step] of steps) {
    try {
      const why = await step();
      results.push({
        name,
        pass: why === null,
        ...(why === null ? {} : {note: why}),
      });
    } catch (error) {
      results.push({name, note: String(error).slice(0, 300), pass: false});
    }
  }
  await act(() => root.unmount());
  return results;
}
