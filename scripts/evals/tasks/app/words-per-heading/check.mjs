/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Builds notes in the app's own editor and compares $wordsPerHeading with the
// count a reader makes. The app's editor replaces CodeNode with SnippetNode,
// so `$createCodeNode` makes a SnippetNode, whose type is 'snippet'.

/**
 * @param {Record<string, any>} modules what task.json exposes
 * @returns {Promise<{name: string, pass: boolean, note?: string}[]>}
 */
export default async function check({app, notes, lexical, richText, code}) {
  const {$createParagraphNode, $createTextNode, $getRoot} = lexical;
  /** @param {() => void} build */
  const note = build => {
    const editor = notes.createNotesEditor();
    editor.update(
      () => {
        $getRoot().clear();
        build();
      },
      {discrete: true},
    );
    return editor;
  };
  /** @param {string[]} texts */
  const $paragraph = (...texts) =>
    $createParagraphNode().append(...texts.map(text => $createTextNode(text)));
  /**
   * @param {string} tag
   * @param {string} text
   */
  const $heading = (tag, text) =>
    richText.$createHeadingNode(tag).append($createTextNode(text));
  /**
   * @param {string} text
   * @param {string} [language]
   */
  const $codeBlock = (text, language) =>
    code.$createCodeNode(language).append($createTextNode(text));
  /**
   * @param {any} editor
   * @param {{heading: string, words: number}[]} expected
   * @param {string} name
   */
  const compare = (editor, expected, name) => {
    try {
      /** @type {{heading: string, words: number}[]} */
      const got = editor.read(() => app.$wordsPerHeading());
      const simple = JSON.stringify(
        got.map(({heading: text, words}) => ({heading: text, words})),
      );
      const pass = simple === JSON.stringify(expected);
      return {name, pass, ...(pass ? {} : {note: `got ${simple}`})};
    } catch (error) {
      return {name, note: String(error).slice(0, 300), pass: false};
    }
  };

  const plain = note(() =>
    $getRoot().append(
      $paragraph('a preface nobody counts'),
      $heading('h1', 'Intro'),
      $paragraph('one two', ' three'),
      richText.$createQuoteNode().append($createTextNode('four  five')),
      $heading('h2', 'Next'),
      $paragraph('six'),
      $heading('h2', 'Empty'),
    ),
  );
  const withCode = note(() =>
    $getRoot().append(
      $heading('h1', 'Setup'),
      $paragraph('install it'),
      $codeBlock('npm install lexical', 'shell'),
      $paragraph('then run'),
      $heading('h2', 'Usage'),
      $codeBlock('const editor = createEditor();'),
    ),
  );
  const snippet = withCode.read(() => {
    const node = $getRoot().getChildAtIndex(2);
    return node === null ? null : node.getType();
  });
  if (snippet !== 'snippet') {
    throw new Error(
      `the check is wrong: the app's code block is ${snippet}, not snippet`,
    );
  }
  return [
    compare(
      plain,
      [
        {heading: 'Intro', words: 5},
        {heading: 'Next', words: 1},
        {heading: 'Empty', words: 0},
      ],
      'counts words up to the next heading',
    ),
    compare(
      withCode,
      [
        {heading: 'Setup', words: 4},
        {heading: 'Usage', words: 0},
      ],
      'code blocks do not count',
    ),
  ];
}
