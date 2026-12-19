/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Renders the notes app under jsdom and presses Tab in its editor, as a
// keyboard does (a keydown on the editor's root element): at the end of a word
// the app shows a suggestion for under the editor, where Tab must complete the
// word and nothing else; at the start of a list item, where there is no
// suggestion and the app's Tab indentation nests the item; and inside a line,
// where there is none either and it inserts a tab.

import {installBrowserGlobals} from '../../../lib/jsdom-globals.mjs';

/**
 * @param {Record<string, any>} modules what task.json exposes
 * @param {{window: any}} context
 * @returns {Promise<{name: string, pass: boolean, note?: string}[]>}
 */
export default async function check(
  {app, lexical, list, react, reactDom},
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
   * Makes the note a paragraph and a list of two items, with the caret where
   * `place` puts it.
   * @param {(nodes: {text: any, first: any, second: any}) => void} place
   */
  const note = async place => {
    await act(() => {
      editor.update(
        () => {
          const text = lexical.$createTextNode('Thanks for the revi');
          const first = lexical.$createTextNode('Plan the launch');
          const second = lexical.$createTextNode('Ship the beta');
          lexical
            .$getRoot()
            .clear()
            .append(
              lexical.$createParagraphNode().append(text),
              list
                .$createListNode('bullet')
                .append(
                  list.$createListItemNode().append(first),
                  list.$createListItemNode().append(second),
                ),
            );
          place({first, second, text});
        },
        {discrete: true},
      );
    });
    await settle();
  };
  /** Presses Tab in the editor; says whether its default was prevented. */
  const tab = async () => {
    const event = new window.KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      code: 'Tab',
      key: 'Tab',
      keyCode: 9,
    });
    await act(() => {
      editable.dispatchEvent(event);
    });
    await settle();
    return event.defaultPrevented;
  };
  /**
   * The app's text outside the editor, where it shows the suggestion, read
   * two ways: with each text node apart (`<strong>review</strong><kbd>Tab
   * </kbd>` reads "review Tab") and run together (`revi<strong>ew</strong>`
   * reads "review").
   * @returns {string[]}
   */
  const hint = () => {
    /** @type {string[]} */
    const texts = [];
    const walker = document.createTreeWalker(
      container,
      window.NodeFilter.SHOW_TEXT,
    );
    for (
      let node = walker.nextNode();
      node !== null;
      node = walker.nextNode()
    ) {
      const parent = node.parentElement;
      if (parent === null || parent.closest('[data-lexical-editor]') === null) {
        texts.push(node.textContent ?? '');
      }
    }
    return [' ', ''].map(between =>
      texts.join(between).replace(/\s+/g, ' ').trim(),
    );
  };
  /** The note's blocks, as text, with each list item's depth. */
  const blocks = () =>
    editor.read(() => {
      /** @type {string[]} */
      const out = [];
      /** @param {any} node */
      const walk = node => {
        for (const child of node.getChildren()) {
          if (list.$isListNode(child)) {
            walk(child);
          } else if (list.$isListItemNode(child)) {
            if (child.getChildren().some(list.$isListNode)) {
              walk(child);
            } else {
              out.push(
                `${'  '.repeat(child.getIndent())}- ${child.getTextContent()}`,
              );
            }
          } else {
            out.push(child.getTextContent());
          }
        }
      };
      walk(lexical.$getRoot());
      return out;
    });

  /** @type {[string, () => Promise<string | null>][]} */
  const steps = [
    [
      'Tab accepts a suggestion',
      async () => {
        await note(({text}) => text.select());
        const shown = hint();
        if (!shown.some(text => /\breview\b/.test(text))) {
          return `with the caret after "Thanks for the revi", the app shows ${JSON.stringify(shown[0].slice(0, 120))} outside the editor, not the suggestion "review"`;
        }
        const prevented = await tab();
        const [first] = blocks();
        // Accepting may add one space after the word, and nothing else.
        if (
          first !== 'Thanks for the review' &&
          first !== 'Thanks for the review '
        ) {
          return `after Tab at the end of "Thanks for the revi", the line reads ${JSON.stringify(first)}`;
        }
        return prevented
          ? null
          : "Tab accepted the suggestion but did not prevent the key's default, so the browser also moves the focus out of the editor";
      },
    ],
    [
      'Tab with no suggestion still indents a list item',
      async () => {
        await note(({second}) => second.select(0, 0));
        await tab();
        const got = blocks();
        return got.includes('  - Ship the beta')
          ? null
          : `after Tab at the start of the item "Ship the beta", the note reads ${JSON.stringify(got)}, with the item not nested`;
      },
    ],
    [
      'Tab with no suggestion still inserts a tab',
      async () => {
        await note(({first}) => first.select(4, 4));
        await tab();
        const got = blocks();
        return got.includes('- Plan\t the launch')
          ? null
          : `after Tab inside "Plan the launch", after "Plan", the note reads ${JSON.stringify(got)}`;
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
