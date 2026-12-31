/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {describe, expect, test} from 'vitest';

import {checkExamples, compare, examplesIn} from '../../check-doc-examples.mjs';

const GUIDE = 'packages/lexical-website/docs/guide.md';
const guide = (code: string, lang = 'ts') =>
  examplesIn(GUIDE, `\`\`\`${lang}\n${code}\n\`\`\``)[0];

describe('examplesIn', () => {
  test('reads the TypeScript and JavaScript fences of a guide', () => {
    const text = [
      '```ts title="a.ts"',
      'one;',
      '```',
      '',
      '- item',
      '  ````jsx',
      '  two;',
      '    ```',
      '  ````',
      '```bash',
      'three',
      '```',
    ].join('\n');
    expect(examplesIn(GUIDE, text)).toEqual([
      {code: 'one;', file: GUIDE, lang: 'ts', line: 1},
      {code: 'two;\n  ```', file: GUIDE, lang: 'jsx', line: 6},
    ]);
  });

  test('reads every form of fence, to where Markdown ends it', () => {
    const text = [
      '``` ts',
      'space;',
      '````',
      '~~~js',
      '```',
      '~~~',
      '> ```tsx',
      '> quote;',
      '>',
      '>   more;',
      '> ```',
    ].join('\n');
    expect(
      examplesIn(GUIDE, text).map(({code, lang, line}) => [line, lang, code]),
    ).toEqual([
      [1, 'ts', 'space;'],
      [4, 'jsx', '```'],
      [7, 'tsx', 'quote;\n\n  more;'],
    ]);
  });

  test('reads doc comments, and nothing else, of a source file', () => {
    const file = 'packages/lexical/src/a.ts';
    const text = [
      '/**',
      ' * ```ts',
      ' * if (one) {',
      // Without its star, as some are.
      '     two;',
      ' * }',
      ' * ```',
      ' */',
      'const text = `',
      '```ts',
      'three;',
      '```',
      '`;',
    ].join('\n');
    expect(examplesIn(file, text)).toEqual([
      {code: 'if (one) {\n     two;\n}', file, lang: 'ts', line: 2},
    ]);
  });
});

describe('checkExamples', () => {
  // One program for all, for each takes seconds.
  const cases = {
    'a fence of JavaScript with types': guide('const a: number = 1;', 'js'),
    'a file of a package': guide(
      "import {createEditor} from 'lexical/src/LexicalEditor';",
    ),
    'a missing required prop': guide(
      "import {LexicalComposer} from '@lexical/react/LexicalComposer';\n<LexicalComposer />;",
      'jsx',
    ),
    'a name no package exports': guide(
      "import {$getRoots} from 'lexical';\n$getRoots();",
    ),
    'a path below lexical': guide(
      "import {createEditor} from 'lexical/LexicalEditor';",
    ),
    'a path that is not public': guide("import {x} from '@lexical/nothing';"),
    'an argument in JavaScript, after another name': guide(
      'const x = theme;\neditor.update(1);',
      'js',
    ),
    'an argument of the wrong type': guide(
      'editor.update(() => {\n  $getRoot().append(1);\n});',
    ),
  };
  const right = {
    'a file and a package of the reader': guide(
      "import './styles.css';\nimport {App} from './App';\nimport thing from 'not-installed';\nthing(App);",
    ),
    'a name that is also a global of the browser': guide(
      "parent.append($createTextNode('a'));\ntoolbar.append(parent);\nconst {event: e2} = {event};\n$onKeyDown(event, name ?? e2.key);\nfunction $onKeyDown(e: KeyboardEvent, n: string) {}",
    ),
    'a namespace in the comments of JavaScript': guide(
      '/** @param {Y.Doc} doc */\nfunction f(doc) {\n  return new Y.Doc(doc);\n}',
      'js',
    ),
    'a namespace it does not import': guide(
      'function connect(docs: Map<string, Y.Doc>) {\n  docs.set("a", new Y.Doc());\n  return Y.$get()?.delete(1);\n}',
    ),
    'a null check left out': guide('$getSelection().getNodes();'),
    'a part of a component': guide('return <div ref={ref} />;', 'tsx'),
    'a type in the comments of JavaScript': guide(
      '/** @param {NodeKey} key */\nfunction f(key) {\n  return $getNodeByKey(key);\n}',
      'js',
    ),
    'an example at the root of the repository': examplesIn(
      'README.md',
      '```js\neditor.focus();\n```',
    )[0],
    'names it does not declare': guide(
      'editor.update(() => {\n  $getRoot().append($createMyNode(options as MyOptions<string>));\n});',
    ),
    'state that starts empty in JavaScript': guide(
      'const [node, setNode] = useState(null);\nconst [items, setItems] = useState([]);\nsetNode($getRoot());\nsetItems([1]);',
      'jsx',
    ),
    "the name of a README's own package": examplesIn(
      'packages/lexical-code-shiki/README.md',
      '```ts\nregisterCodeHighlighting(editor, ShikiTokenizer);\n```',
    )[0],
    'the same in JavaScript': guide(
      'editor.read(() => $isMyNode($getRoot()));',
      'js',
    ),
  };
  const examples = [...Object.values(cases), ...Object.values(right)];
  const problems = checkExamples(examples);
  const names = Object.keys(cases);

  test.for(names)('reports %s', name => {
    expect(problems[names.indexOf(name)]).not.toEqual([]);
  });

  test.for(Object.keys(right))('accepts %s', name => {
    expect(problems[names.length + Object.keys(right).indexOf(name)]).toEqual(
      [],
    );
  });

  test.for([
    'an argument of the wrong type',
    'an argument in JavaScript, after another name',
  ])('names the line of %s', name => {
    expect(problems[names.indexOf(name)][0]).toMatch(
      /^packages\/lexical-website\/docs\/guide\.md:3 /,
    );
  });
});

describe('compare', () => {
  const example = guide('wrong();');
  const {failures} = compare([example], [['a problem']], []);

  test('an example can be skipped, until it is edited', () => {
    const skipped = failures.map(({entry}) => entry);
    expect(compare([example], [['a problem']], skipped)).toEqual({
      failures: [],
      kept: skipped,
    });
    expect(
      compare([guide('wrong(1);')], [['a problem']], skipped),
    ).toMatchObject({failures: [{problems: ['a problem']}], kept: []});
  });

  test('an example that is right, or gone, is not kept', () => {
    const skipped = failures.map(({entry}) => entry);
    expect(compare([example], [[]], skipped).kept).toEqual([]);
    expect(compare([], [], skipped).kept).toEqual([]);
  });
});
