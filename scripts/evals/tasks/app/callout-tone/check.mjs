/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Sets a callout's tone, then puts the node through what a note's life does to
// it: later updates that clone it, a save and an open, an old note saved before
// tones existed, and a copy and paste.

/** The keys a callout had in its JSON before it had a tone. */
const OLD_KEYS = [
  'children',
  'direction',
  'format',
  'indent',
  'textFormat',
  'textStyle',
  'type',
  'version',
];

/**
 * @param {Record<string, any>} modules what task.json exposes
 * @returns {Promise<{name: string, pass: boolean, note?: string}[]>}
 */
export default async function check({
  callout,
  notes,
  storage,
  lexical,
  clipboard,
}) {
  const {$createParagraphNode, $createTextNode, $getRoot} = lexical;
  /** @type {{name: string, pass: boolean, note?: string}[]} */
  const results = [];
  /**
   * @param {string} name
   * @param {() => string | null} test returns why it failed, or null
   */
  const record = (name, test) => {
    try {
      const why = test();
      results.push({
        name,
        pass: why === null,
        ...(why === null ? {} : {note: why}),
      });
    } catch (error) {
      results.push({name, note: String(error).slice(0, 300), pass: false});
    }
  };
  /**
   * @param {any} editor
   * @param {() => void} fn
   */
  const update = (editor, fn) => editor.update(fn, {discrete: true});
  /** @param {any} editor */
  const firstCallout = editor =>
    editor.read(() => {
      const node = $getRoot()
        .getChildren()
        .find((/** @type {any} */ child) => callout.$isCalloutNode(child));
      return node === undefined ? 'no callout' : node.getTone();
    });
  /** @param {string} tone */
  const noteWith = tone => {
    const editor = notes.createNotesEditor();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createParagraphNode().append($createTextNode('Before the callout')),
          callout
            .$createCalloutNode(tone)
            .append(
              $createParagraphNode().append($createTextNode('Mind the step')),
            ),
        );
    });
    return editor;
  };

  record('a new callout is info', () => {
    const editor = notes.createNotesEditor();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(callout.$createCalloutNode().append($createParagraphNode()));
    });
    const tone = firstCallout(editor);
    return tone === 'info' ? null : `a callout made without a tone is ${tone}`;
  });

  record('the tone survives later updates', () => {
    const editor = noteWith('danger');
    // Each of these updates clones the callout.
    update(editor, () => {
      const node = $getRoot().getLastChildOrThrow();
      node.append($createParagraphNode().append($createTextNode('More')));
    });
    let tone = firstCallout(editor);
    if (tone !== 'danger') {
      return `after an update that added a paragraph, the tone is ${tone}, not danger`;
    }
    update(editor, () => {
      $getRoot().getLastChildOrThrow().setTone('warning');
    });
    update(editor, () => {
      $getRoot().getLastChildOrThrow().setIndent(1);
    });
    tone = firstCallout(editor);
    return tone === 'warning'
      ? null
      : `after setTone('warning') and another update, the tone is ${tone}`;
  });

  record('the tone is saved with the note', () => {
    const saved = storage.saveNote(noteWith('danger'));
    const opened = notes.createNotesEditor();
    storage.openNote(opened, saved);
    const tone = firstCallout(opened);
    return tone === 'danger'
      ? null
      : `a note saved with a danger callout opens as ${tone}`;
  });

  record('an old note opens as info', () => {
    const json = JSON.parse(storage.saveNote(noteWith('danger')));
    const node = json.root.children.find(
      (/** @type {any} */ child) => child.type === 'callout',
    );
    for (const key of Object.keys(node)) {
      if (!OLD_KEYS.includes(key)) {
        delete node[key];
      }
    }
    const opened = notes.createNotesEditor();
    storage.openNote(opened, JSON.stringify(json));
    const tone = firstCallout(opened);
    return tone === 'info'
      ? null
      : `a callout saved before tones existed opens as ${tone}`;
  });

  record('the tone survives copy and paste', () => {
    const editor = noteWith('warning');
    /** @type {any} */
    let copied = null;
    update(editor, () => {
      lexical.$selectAll();
      copied = clipboard.$generateJSONFromSelectedNodes(
        editor,
        lexical.$getSelection(),
      );
    });
    const target = notes.createNotesEditor();
    /** @type {string | null} */
    let tone = null;
    update(target, () => {
      const nodes = clipboard.$generateNodesFromSerializedNodes(copied.nodes);
      const pasted = nodes.find((/** @type {any} */ node) =>
        callout.$isCalloutNode(node),
      );
      tone = pasted === undefined ? 'no callout' : pasted.getTone();
    });
    return tone === 'warning' ? null : `a pasted warning callout is ${tone}`;
  });

  return results;
}
