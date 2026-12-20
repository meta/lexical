/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Builds posts in the app's own editor, runs $replaceAll on them, and compares
// every character of the result with the post a reader expects: the same text
// with each match replaced, where each replaced character has what the
// matched text had (format, style, comment, hashtag) and every other
// character keeps its own. Comparing characters, not nodes, lets an answer
// split, merge or keep nodes as it likes.

/**
 * @typedef {{text: string, bold?: boolean, italic?: boolean, style?: string, comment?: string, hashtag?: boolean}} Run
 * @typedef {{tag?: 'h2', runs: Run[]}} Block
 * @typedef {{char: string, format: string, style: string, comment: string | null, hashtag: boolean}} Char
 */

/** @type {Block[]} */
const LAUNCH_POST = [
  {runs: [{text: 'We launch on Monday. The launch party is at six.'}]},
  {runs: [{text: 'Before the launch'}], tag: 'h2'},
  {
    runs: [
      {text: 'Please '},
      {bold: true, text: 'launch'},
      {text: ' it, and read '},
      {
        bold: true,
        italic: true,
        style: 'color: #c00;',
        text: 'the launch plan',
      },
      {text: '.'},
    ],
  },
  {
    runs: [
      {text: 'Notes on the '},
      {comment: 'thread-1', text: 'launch checklist'},
      {text: ' and the '},
      {hashtag: true, text: '#launch'},
      {text: ' tag, '},
      {comment: 'thread-2', italic: true, text: 'a late launch'},
    ],
  },
  {runs: [{text: 'Launch with a capital L stays.'}]},
];

/** @type {Block[]} */
const CAT_POST = [{runs: [{text: 'One cat, then another cat.'}]}];

/** @type {Block[]} */
const TIME_POST = [
  {runs: [{text: 'We open at 9 a.m. sharp, not at 9 aim.'}]},
  {runs: [{bold: true, text: 'Doors: 8 a.m.'}]},
];

/** @type {{name: string, blocks: Block[], search: string, replacement: string, count: number}[]} */
const CASES = [
  {
    blocks: LAUNCH_POST,
    count: 8,
    name: 'launch -> release',
    replacement: 'release',
    search: 'launch',
  },
  {
    blocks: CAT_POST,
    count: 2,
    name: 'cat -> cats',
    replacement: 'cats',
    search: 'cat',
  },
  {
    // The search is text, not a pattern: "a.m." is no match in "aim.".
    blocks: TIME_POST,
    count: 2,
    name: 'a.m. -> am',
    replacement: 'am',
    search: 'a.m.',
  },
];

/**
 * @param {Record<string, any>} modules what task.json exposes
 * @returns {Promise<{name: string, pass: boolean, note?: string}[]>}
 */
export default async function check({
  app,
  blog,
  comments,
  hashtag,
  lexical,
  richText,
}) {
  const {$createParagraphNode, $createTextNode, $getRoot} = lexical;

  /** @param {Run} run */
  const $runNode = run => {
    const node = run.hashtag
      ? hashtag.$createHashtagNode(run.text)
      : $createTextNode(run.text);
    if (run.bold) {
      node.toggleFormat('bold');
    }
    if (run.italic) {
      node.toggleFormat('italic');
    }
    if (run.style) {
      node.setStyle(run.style);
    }
    if (run.comment) {
      comments.$setCommentId(node, run.comment);
    }
    return node;
  };

  /** @param {Block[]} blocks */
  const post = blocks => {
    const editor = blog.createBlogEditor();
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            ...blocks.map(block =>
              (block.tag
                ? richText.$createHeadingNode(block.tag)
                : $createParagraphNode()
              ).append(...block.runs.map($runNode)),
            ),
          );
      },
      {discrete: true},
    );
    return editor;
  };

  /**
   * What a reader expects, block by block.
   * @param {Block[]} blocks
   * @param {string} search
   * @param {string} replacement
   * @returns {Char[][]}
   */
  const expected = (blocks, search, replacement) =>
    blocks.map(block =>
      block.runs.flatMap(run =>
        Array.from(run.text.split(search).join(replacement), char => ({
          char,
          comment: run.comment ?? null,
          format: [run.bold ? 'bold' : '', run.italic ? 'italic' : '']
            .filter(Boolean)
            .join('+'),
          hashtag: run.hashtag === true,
          style: run.style ?? '',
        })),
      ),
    );

  /**
   * What the editor holds, block by block. Call inside a read.
   * @returns {Char[][]}
   */
  const $actual = () =>
    $getRoot()
      .getChildren()
      .map((/** @type {any} */ block) =>
        (lexical.$isElementNode(block) ? block.getAllTextNodes() : []).flatMap(
          (/** @type {any} */ node) =>
            Array.from(node.getTextContent(), char => ({
              char,
              comment: comments.$getCommentId(node),
              format: [
                node.hasFormat('bold') ? 'bold' : '',
                node.hasFormat('italic') ? 'italic' : '',
              ]
                .filter(Boolean)
                .join('+'),
              hashtag: hashtag.$isHashtagNode(node),
              style: node.getStyle(),
            })),
        ),
      );

  /** @type {{name: string, want: Char[][], got: Char[][] | null, count: unknown, error: string | null, blocks: Block[], countWanted: number}[]} */
  const runs = CASES.map(({blocks, count, name, replacement, search}) => {
    const want = expected(blocks, search, replacement);
    try {
      const editor = post(blocks);
      /** @type {unknown} */
      let replaced = null;
      editor.update(
        () => {
          replaced = app.$replaceAll(search, replacement);
        },
        {discrete: true},
      );
      return {
        blocks,
        count: replaced,
        countWanted: count,
        error: null,
        got: editor.read($actual),
        name,
        want,
      };
    } catch (error) {
      return {
        blocks,
        count: null,
        countWanted: count,
        error: String(error).slice(0, 300),
        got: null,
        name,
        want,
      };
    }
  });

  /**
   * The first character, in any case, where `field` differs, or null.
   * @param {'format' | 'style' | 'comment' | 'hashtag'} field
   * @param {string} what
   */
  const compare = (field, what) => {
    for (const run of runs) {
      if (run.got === null) {
        return `${run.name}: ${run.error}`;
      }
      for (let b = 0; b < run.want.length; b++) {
        const want = run.want[b];
        const got = run.got[b] ?? [];
        const text = want.map(char => char.char).join('');
        const gotText = got.map(char => char.char).join('');
        if (gotText !== text) {
          return `${run.name}: the post reads ${JSON.stringify(gotText)}, not ${JSON.stringify(text)}`;
        }
        for (let i = 0; i < want.length; i++) {
          const value = got[i] === undefined ? null : got[i][field];
          if (value !== want[i][field]) {
            const before = /\S*$/.exec(text.slice(0, i));
            const after = /^\S*/.exec(text.slice(i));
            const word =
              (before === null ? '' : before[0]) +
              (after === null ? '' : after[0]);
            return `${run.name}: in ${JSON.stringify(text)}, "${word}" has ${what} ${JSON.stringify(value)}, not ${JSON.stringify(want[i][field])}`;
          }
        }
      }
    }
    return null;
  };

  /**
   * @param {string} name
   * @param {string | null} why
   */
  const result = (name, why) => ({
    name,
    pass: why === null,
    ...(why === null ? {} : {note: why}),
  });

  /** @returns {string | null} */
  const replacesEveryMatch = () => {
    for (const run of runs) {
      if (run.got === null) {
        return `${run.name}: ${run.error}`;
      }
      const want = run.want.map(block => block.map(c => c.char).join(''));
      const got = run.got.map(block => block.map(c => c.char).join(''));
      if (JSON.stringify(got) !== JSON.stringify(want)) {
        return `${run.name}: the post reads ${JSON.stringify(got)}, not ${JSON.stringify(want)}`;
      }
      if (run.count !== run.countWanted) {
        return `${run.name}: it returned ${JSON.stringify(run.count)}, not ${run.countWanted}`;
      }
    }
    return null;
  };

  return [
    result('replaces every match', replacesEveryMatch()),
    result(
      'replaced text keeps its formatting and color',
      compare('format', 'the format') ?? compare('style', 'the style'),
    ),
    result(
      'replaced text stays in its comment',
      compare('comment', 'the comment'),
    ),
    result('a hashtag stays a hashtag', compare('hashtag', 'hashtag')),
  ];
}
