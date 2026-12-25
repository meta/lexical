/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import {
  $cloneWithPropertiesEphemeral,
  $create,
  $createParagraphNode,
  $getRoot,
  $setState,
  createEditor,
  createState,
  DecoratorNode,
  type Klass,
  type LexicalNode,
  nodeSchema,
  stringValue,
  TextNode,
  withField,
} from 'lexical';
import {assert, describe, expect, onTestFinished, test, vi} from 'vitest';

type ToneNode = LexicalNode & {__tone: unknown};

/**
 * Create a node, then twice set `__tone` and edit the node again, so that the
 * field can be lost twice. Return its last value and what was logged.
 */
function edit(klass: Klass<ToneNode>, tone?: unknown) {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  onTestFinished(() => warn.mockRestore());
  // No onWarn: the default one throws in development, which undoes the edit.
  const editor = createEditor({
    nodes: [klass],
    onError: error => {
      throw error;
    },
  });
  let node: ToneNode;
  editor.update(
    () => {
      node = $create(klass);
      $getRoot().append($createParagraphNode().append(node));
    },
    {discrete: true},
  );
  for (let i = 0; i < 2; i++) {
    if (tone !== undefined) {
      editor.update(() => (node.getWritable().__tone = tone), {discrete: true});
    }
    // A clone that isn't an edit, as copying part of a text node makes.
    editor.read('latest', () =>
      $cloneWithPropertiesEphemeral(node.getLatest()),
    );
    if (i === 0) {
      expect(warn).not.toHaveBeenCalled();
    }
    editor.update(() => node.markDirty(), {discrete: true});
  }
  return {
    tone: editor.read('latest', () => node.getLatest().__tone),
    warnings: warn.mock.calls.map(([message]) => String(message)),
  };
}

/** A text node class with a `__tone` that its `$config()` doesn't declare. */
function undeclared(type: string, getDefault: () => unknown = () => 'none') {
  return class UndeclaredNode extends TextNode {
    __tone: unknown = getDefault();
    $config() {
      return this.config(type, {extends: TextNode});
    }
  };
}

describe('a node field that nothing copies to the next version', () => {
  test('is reported once per class, naming the class and the field', () => {
    const {tone, warnings} = edit(undeclared('text-field'), ['loud']);
    expect(tone).toBe('none');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('UndeclaredNode (type text-field)');
    expect(warnings[0]).toContain('__tone');
  });

  test('is reported on a DecoratorNode', () => {
    class UndeclaredDecoratorNode extends DecoratorNode<null> {
      __tone: unknown = 'none';
      $config() {
        return this.config('decorator-field', {extends: DecoratorNode});
      }
    }
    expect(edit(UndeclaredDecoratorNode, ['loud']).warnings).toHaveLength(1);
  });

  test.each<[string, () => unknown, unknown]>([
    ['null-to-object', () => null, {a: 1}],
    ['array', () => [], ['a']],
    ['set', () => new Set(), new Set(['a'])],
    ['map', () => new Map(), new Map([['a', 1]])],
  ])('is reported for a lost value: %s', (type, getDefault, tone) => {
    expect(edit(undeclared(type, getDefault), tone).warnings).toHaveLength(1);
  });

  test.each<[string, () => unknown]>([
    ['default-string', () => 'none'],
    ['default-array', () => ['a']],
    ['default-nested', () => ({position: {x: 0}, tokens: []})],
    ['default-function', () => () => {}],
  ])('is not reported while it has its default: %s', (type, getDefault) => {
    expect(edit(undeclared(type, getDefault)).warnings).toEqual([]);
  });

  test('is reported for a field without a default, unless it is undefined', () => {
    const withoutDefault = (type: string, tone: unknown) =>
      class NoDefaultNode extends TextNode {
        declare __tone: unknown;
        $config() {
          return this.config(type, {extends: TextNode});
        }
        setTextContent(text: string): this {
          const self = super.setTextContent(text);
          self.__tone = tone;
          return self;
        }
      };
    for (const [type, tone, count] of [
      ['no-default', 'loud', 1],
      ['no-default-undefined', undefined, 0],
    ] as const) {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const klass = withoutDefault(type, tone);
      const editor = createEditor({nodes: [klass]});
      let node: LexicalNode;
      editor.update(
        () => {
          node = $create(klass).setTextContent('a');
          $getRoot().append($createParagraphNode().append(node));
        },
        {discrete: true},
      );
      editor.update(() => node.markDirty(), {discrete: true});
      expect(warn).toHaveBeenCalledTimes(count);
      warn.mockRestore();
    }
  });

  test('is not reported when the schema declares it', () => {
    const schema = nodeSchema<DeclaredNode>()({
      tone: withField(stringValue('none'), {field: '__tone'}),
    });
    class DeclaredNode extends TextNode {
      __tone: string = 'none';
      $config() {
        return this.config('declared', {extends: TextNode, json: schema});
      }
    }
    expect(edit(DeclaredNode, 'loud')).toEqual({tone: 'loud', warnings: []});
  });

  test('is not reported when the class does its own copying', () => {
    // Each resets the field on purpose, as a cache would.
    class AfterCloneFromNode extends TextNode {
      __tone: unknown = 'none';
      $config() {
        return this.config('after-clone-from', {extends: TextNode});
      }
      afterCloneFrom(prevNode: this): void {
        super.afterCloneFrom(prevNode);
      }
    }
    class InheritedNode extends AfterCloneFromNode {
      $config() {
        return this.config('inherited', {extends: AfterCloneFromNode});
      }
    }
    class CloneNode extends TextNode {
      __tone: unknown = 'none';
      $config() {
        return this.config('own-clone', {extends: TextNode});
      }
      static clone(node: CloneNode): CloneNode {
        return new CloneNode(node.__text, node.__key);
      }
    }
    for (const klass of [AfterCloneFromNode, InheritedNode, CloneNode]) {
      expect(edit(klass, 'loud')).toEqual({tone: 'none', warnings: []});
    }
  });

  test('does not run a getter on the node, or report it once cached', () => {
    const compute = vi.fn(() => 'computed');
    class LazyNode extends TextNode {
      __tone: unknown = 'none';
      declare __lazy: string;
      constructor(text: string = '', key?: string) {
        super(text, key);
        Object.defineProperty(this, '__lazy', {
          configurable: true,
          enumerable: true,
          get() {
            const value = compute();
            Object.defineProperty(this, '__lazy', {enumerable: true, value});
            return value;
          },
        });
      }
      $config() {
        return this.config('lazy', {extends: TextNode});
      }
      markDirty(): void {
        // Cache it on the old version. The new one has the getter again.
        expect(this.getLatest().__lazy).toBe('computed');
        compute.mockClear();
        super.markDirty();
        expect(compute).not.toHaveBeenCalled();
      }
    }
    expect(edit(LazyNode).warnings).toEqual([]);
    const {warnings} = edit(LazyNode, ['loud']);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('lost the value of __tone in');
  });

  test('says how to keep a value and how to cache one', () => {
    const [warning] = edit(undeclared('advice'), ['loud']).warnings;
    expect(warning).toContain('To keep it and save it to JSON');
    expect(warning).toContain(
      'copies every field of the class, including those in the schema',
    );
    expect(warning).toContain('use a WeakMap keyed by the node');
  });

  test('gives advice that works', () => {
    const cache = new WeakMap<LexicalNode, string>();
    const moodState = createState('mood', {parse: stringValue('none')});
    const schema = nodeSchema<KeptNode>()({
      tone: withField(stringValue('none'), {field: '__tone'}),
    });
    class KeptNode extends TextNode {
      __tone: string = 'none';
      $config() {
        return this.config('kept', {extends: TextNode, json: schema});
      }
    }
    // One more field, kept without saving it. The schema's copying is replaced.
    class DraftNode extends TextNode {
      __tone: string = 'none';
      __draft: string = '';
      $config() {
        return this.config('draft', {
          extends: TextNode,
          json: nodeSchema<DraftNode>()({
            tone: withField(stringValue('none'), {field: '__tone'}),
          }),
        });
      }
      afterCloneFrom(prevNode: this): void {
        super.afterCloneFrom(prevNode);
        this.__tone = prevNode.__tone;
        this.__draft = prevNode.__draft;
      }
    }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const editor = createEditor({nodes: [KeptNode, DraftNode]});
    let kept: KeptNode;
    let draft: DraftNode;
    editor.update(
      () => {
        kept = $create(KeptNode);
        kept.__tone = 'loud';
        $setState(kept, moodState, 'happy');
        draft = $create(DraftNode);
        draft.__tone = 'loud';
        draft.__draft = 'unsaved';
        $getRoot().append($createParagraphNode().append(kept, draft));
      },
      {discrete: true},
    );
    editor.read(() => cache.set(kept.getLatest(), 'filled'));
    editor.update(() => {
      kept.markDirty();
      draft.markDirty();
    });
    editor.read(() => {
      expect(cache.has(kept.getLatest())).toBe(false);
      expect(kept.getLatest().exportJSON()).toMatchObject({
        $: {mood: 'happy'},
        tone: 'loud',
      });
      expect(draft.getLatest().__draft).toBe('unsaved');
      expect(draft.getLatest().exportJSON()).toMatchObject({tone: 'loud'});
      expect(draft.getLatest().exportJSON()).not.toHaveProperty('draft');
    });
    expect(warn).not.toHaveBeenCalled();
  });

  test("is not reported for the root's text cache", () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const editor = createEditor();
    editor.update(() => $getRoot().append($createParagraphNode()), {
      discrete: true,
    });
    const root = editor.getEditorState()._nodeMap.get('root');
    assert(root !== undefined);
    (root as LexicalNode & {__cachedText: unknown}).__cachedText = 'cached';
    editor.update(() => root.markDirty(), {discrete: true});
    expect(warn).not.toHaveBeenCalled();
  });
});
