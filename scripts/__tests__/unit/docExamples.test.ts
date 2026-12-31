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

  test('reads doc comments, and nothing else, of a source file', () => {
    const file = 'packages/lexical/src/a.ts';
    const text = [
      '/**',
      ' * ```ts',
      ' * if (one) {',
      ' *   two;',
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
      {code: 'if (one) {\n  two;\n}', file, lang: 'ts', line: 2},
    ]);
  });
});

describe('checkExamples', () => {
  // One program for all, for each takes seconds.
  const cases = {
    'a fence of JavaScript with types': guide('const a: number = 1;', 'js'),
    'a missing required prop': guide(
      "import {LexicalComposer} from '@lexical/react/LexicalComposer';\n<LexicalComposer />;",
      'jsx',
    ),
    'a name no package exports': guide(
      "import {$getRoots} from 'lexical';\n$getRoots();",
    ),
    'a path that is not public': guide("import {x} from '@lexical/nothing';"),
    'an argument of the wrong type': guide(
      'editor.update(() => {\n  $getRoot().append(1);\n});',
    ),
  };
  const right = {
    'a file and a package of the reader': guide(
      "import {App} from './App';\nimport thing from 'not-installed';\nthing(App);",
    ),
    'a null check left out': guide('$getSelection().getNodes();'),
    'a part of a component': guide('return <div ref={ref} />;', 'tsx'),
    'names it does not declare': guide(
      'editor.update(() => {\n  $getRoot().append($createMyNode(options as MyOptions<string>));\n});',
    ),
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

  test('names the line of the guide', () => {
    expect(problems[names.indexOf('an argument of the wrong type')][0]).toMatch(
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
