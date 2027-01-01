/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import {
  $copyNode,
  $create,
  $createParagraphNode,
  $getRoot,
  createEditor,
  DecoratorNode,
  type Klass,
  type LexicalNode,
  nodeSchema,
  ParagraphNode,
  type SerializedPartial,
  type SerializedTextNode,
  stringValue,
  TextNode,
  withField,
} from 'lexical';
import {assert, describe, expect, onTestFinished, test, vi} from 'vitest';

type ToneNode = LexicalNode & {__tone: unknown};

function spyOnWarn() {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  onTestFinished(() => warn.mockRestore());
  return () => warn.mock.calls.map(([message]) => String(message));
}

/** An editor with one node of the class in a paragraph. */
function editorWith<T extends LexicalNode>(klass: Klass<T>) {
  const editor = createEditor({
    nodes: [klass],
    onError: error => {
      throw error;
    },
  });
  let node: T;
  editor.update(
    () => {
      node = $create(klass);
      $getRoot().append($createParagraphNode().append(node));
    },
    {discrete: true},
  );
  return {
    edit: (fn: (latest: T) => void) =>
      editor.update(() => fn(node.getLatest()), {discrete: true}),
    editor,
    read: <V>(fn: (latest: T) => V) =>
      editor.read('latest', () => fn(node.getLatest())),
  };
}

/** The tone of a node after it is set, and after another edit of the node. */
function toneAfterEdit(klass: Klass<ToneNode>, tone: unknown) {
  const {edit, read} = editorWith(klass);
  edit(node => (node.getWritable().__tone = tone));
  edit(node => node.markDirty());
  return read(node => node.__tone);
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

describe('a node field that the $config() schema does not declare', () => {
  test.each([
    ['string', 'loud'],
    ['number', 3],
    ['falsy', ''],
    ['null', null],
    ['undefined', undefined],
  ])('is kept by an edit when it is a plain value: %s', (type, tone) => {
    expect(toneAfterEdit(undeclared(type), tone)).toBe(tone);
  });

  test.each<[string, () => unknown, unknown]>([
    ['null-to-object', () => null, {a: 1}],
    ['array', () => [], ['a']],
    ['set', () => new Set(), new Set(['a'])],
    ['map', () => new Map(), new Map([['a', 1]])],
  ])(
    'resets, with a warning, when two versions would share it: %s',
    (type, getDefault, tone) => {
      const warnings = spyOnWarn();
      const klass = undeclared(type, getDefault);
      expect(toneAfterEdit(klass, tone)).toEqual(getDefault());
      expect(toneAfterEdit(klass, tone)).not.toBe(tone);
      expect(warnings()).toHaveLength(1);
      expect(warnings()[0]).toContain(
        `UndeclaredNode (type ${type}) lost the value of __tone in an edit,`,
      );
    },
  );

  test('resets without a warning when it is still the default object', () => {
    const warnings = spyOnWarn();
    const {edit} = editorWith(undeclared('still-default', () => ({a: []})));
    edit(node => node.markDirty());
    expect(warnings()).toEqual([]);
  });

  test('is kept on a subclass of ParagraphNode, and by a direct clone', () => {
    const warnings = spyOnWarn();
    class NoteNode extends ParagraphNode {
      __tone: string = 'none';
      $config() {
        return this.config('note', {extends: ParagraphNode});
      }
    }
    const editor = createEditor({
      nodes: [NoteNode],
      onError: error => {
        throw error;
      },
    });
    editor.update(
      () => {
        const node = $create(NoteNode);
        node.__tone = 'loud';
        $getRoot().append(node);
      },
      {discrete: true},
    );
    editor.update(
      () => {
        const note = $getRoot().getFirstChildOrThrow();
        assert(note instanceof NoteNode);
        expect(note.getWritable().__tone).toBe('loud');
        expect((NoteNode.clone(note) as NoteNode).__tone).toBe('loud');
      },
      {discrete: true},
    );
    editor.toJSON();
    expect(warnings()).toHaveLength(1);
  });

  test('is kept on a DecoratorNode, and in a subclass', () => {
    class UndeclaredDecoratorNode extends DecoratorNode<null> {
      __tone: unknown = 'none';
      $config() {
        return this.config('decorator-field', {extends: DecoratorNode});
      }
    }
    class SubclassNode extends UndeclaredDecoratorNode {
      $config() {
        return this.config('decorator-field-subclass', {
          extends: UndeclaredDecoratorNode,
        });
      }
    }
    expect(toneAfterEdit(UndeclaredDecoratorNode, 'loud')).toBe('loud');
    expect(toneAfterEdit(SubclassNode, 'loud')).toBe('loud');
  });

  test('is kept on a class without $config() that has no clone', () => {
    class OldNode extends TextNode {
      __tone: unknown = 'none';
      static getType() {
        return 'old';
      }
    }
    expect(toneAfterEdit(OldNode, 'loud')).toBe('loud');
  });

  test('is kept next to one that is declared', () => {
    const schema = nodeSchema<MixedNode>()({
      mood: withField(stringValue(), {field: '__mood'}),
    });
    class MixedNode extends TextNode {
      __mood: string = '';
      __tone: unknown = 'none';
      $config() {
        return this.config('mixed', {extends: TextNode, json: schema});
      }
    }
    const {edit, read} = editorWith(MixedNode);
    edit(node => {
      node.getWritable().__mood = 'happy';
      node.getWritable().__tone = 'loud';
    });
    edit(node => node.toggleFormat('bold'));
    expect(read(({__mood, __tone}) => [__mood, __tone])).toEqual([
      'happy',
      'loud',
    ]);
  });

  test('resets, with a warning, when a new node does not have it', () => {
    const warnings = spyOnWarn();
    class NoDefaultNode extends TextNode {
      declare __tone: unknown;
      $config() {
        return this.config('no-default', {extends: TextNode});
      }
    }
    expect(toneAfterEdit(NoDefaultNode, 'loud')).toBe(undefined);
    expect(warnings()).toHaveLength(1);
  });

  test('leaves the version before the edit as it was', () => {
    const {edit, editor} = editorWith(undeclared('versions'));
    edit(node => (node.getWritable().__tone = 'loud'));
    const before = editor.getEditorState();
    edit(node => (node.getWritable().__tone = 'quiet'));
    const tones = [before, editor.getEditorState()].map(state =>
      state.read(() => {
        const [node] = $getRoot().getAllTextNodes();
        return (node as unknown as ToneNode).__tone;
      }),
    );
    expect(tones).toEqual(['loud', 'quiet']);
  });

  test('is on a copy, which has its own key and place', () => {
    const {edit} = editorWith(undeclared('copy'));
    edit(node => {
      const written = node.getWritable();
      written.__tone = 'loud';
      written.insertBefore($create(TextNode).setTextContent('before'));
      const copy = $copyNode(written);
      expect(copy.__tone).toBe('loud');
      expect(copy.getKey()).not.toBe(node.getKey());
      expect(copy.getParent()).toBe(null);
      expect(copy.getPreviousSibling()).toBe(null);
    });
  });

  test('is left to a class that does its own copying', () => {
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
      expect(toneAfterEdit(klass, 'loud')).toBe('none');
    }
  });

  test('starts over when it is computed on first use', () => {
    const compute = vi.fn(() => 'computed');
    class LazyNode extends TextNode {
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
    }
    const {edit, read} = editorWith(LazyNode);
    edit(node => node.markDirty());
    expect(compute).not.toHaveBeenCalled();
    expect(read(node => node.__lazy)).toBe('computed');
    edit(node => node.markDirty());
    expect(compute).toHaveBeenCalledTimes(1);
    expect(read(node => node.__lazy)).toBe('computed');
    expect(compute).toHaveBeenCalledTimes(2);
  });

  test('starts over when a getter of the class computes it', () => {
    class CountNode extends TextNode {
      get __words(): number {
        const value = this.__text.split(' ').length;
        Object.defineProperty(this, '__words', {
          configurable: true,
          enumerable: true,
          value,
          writable: true,
        });
        return value;
      }
      $config() {
        return this.config('count', {extends: TextNode});
      }
    }
    const {edit, read} = editorWith(CountNode);
    edit(node => node.setTextContent('a b'));
    expect(read(node => node.__words)).toBe(2);
    edit(node => node.setTextContent('a b c d'));
    expect(read(node => node.__words)).toBe(4);
  });

  test('is kept when only an ElementNode has a field of that name', () => {
    class SizedNode extends DecoratorNode<null> {
      __size: string = '';
      __style: string = '';
      $config() {
        return this.config('sized', {extends: DecoratorNode});
      }
    }
    const {edit, read} = editorWith(SizedNode);
    edit(node => {
      const self = node.getWritable();
      self.__size = 'large';
      self.__style = 'plain';
    });
    edit(node => node.markDirty());
    expect(read(({__size, __style}) => [__size, __style])).toEqual([
      'large',
      'plain',
    ]);
  });

  test("doesn't change the root's text cache, which resets", () => {
    const editor = createEditor();
    editor.update(() => $getRoot().append($createParagraphNode()), {
      discrete: true,
    });
    const root = editor.getEditorState()._nodeMap.get('root');
    assert(root !== undefined);
    (root as LexicalNode & {__cachedText: unknown}).__cachedText = 'cached';
    let cached: unknown;
    editor.update(
      () => {
        cached = (root.getWritable() as LexicalNode & {__cachedText: unknown})
          .__cachedText;
      },
      {discrete: true},
    );
    expect(cached).toBe(null);
  });
});

describe('the warning about a value that is not in the JSON', () => {
  test('is logged once per class, naming the class and the field', () => {
    const warnings = spyOnWarn();
    const {edit, editor} = editorWith(undeclared('unsaved'));
    edit(node => (node.getWritable().__tone = 'loud'));
    edit(node => node.markDirty());
    expect(warnings()).toEqual([]);
    editor.toJSON();
    editor.toJSON();
    expect(warnings()).toHaveLength(1);
    expect(warnings()[0]).toContain(
      'UndeclaredNode (type unsaved) has a value in __tone,',
    );
  });

  test('is logged for a field that a property of its name does not use', () => {
    const warnings = spyOnWarn();
    const schema = nodeSchema<TwoToneNode>()({
      tone: withField(stringValue(), {field: '__savedTone'}),
    });
    class TwoToneNode extends TextNode {
      __savedTone: string = '';
      __tone: unknown = 'none';
      $config() {
        return this.config('two-tone', {extends: TextNode, json: schema});
      }
    }
    const {edit, editor} = editorWith(TwoToneNode);
    edit(node => (node.getWritable().__tone = 'loud'));
    edit(node => node.markDirty());
    editor.toJSON();
    expect(warnings()).toHaveLength(1);
    expect(warnings()[0]).toContain('has a value in __tone,');
  });

  test('is logged after an export with nothing to report', () => {
    const warnings = spyOnWarn();
    const schema = nodeSchema<LabelNode>()({label: stringValue()});
    class LabelNode extends TextNode {
      __label: string = '';
      __tone: string = 'none';
      $config() {
        return this.config('label', {extends: TextNode, json: schema});
      }
      getLabel(): string {
        return this.getLatest().__label;
      }
      setLabel(label: string): this {
        const self = this.getWritable();
        self.__label = label;
        return self;
      }
    }
    const {edit, editor} = editorWith(LabelNode);
    edit(node => node.setLabel('a'));
    edit(node => node.markDirty());
    editor.toJSON();
    expect(warnings()).toEqual([]);
    edit(node => (node.getWritable().__tone = 'loud'));
    edit(node => node.markDirty());
    editor.toJSON();
    expect(warnings()).toHaveLength(1);
    expect(warnings()[0]).toContain('has a value in __tone,');
  });

  test('is not logged while every node has the default', () => {
    const warnings = spyOnWarn();
    for (const [type, getDefault] of [
      ['constant', () => 'none'],
      ['default-object', () => ({position: {x: 0}, tokens: []})],
      ['default-array', () => ['a']],
    ] as const) {
      const {edit, editor} = editorWith(undeclared(type, getDefault));
      edit(node => node.markDirty());
      editor.toJSON();
    }
    expect(warnings()).toEqual([]);
  });

  test('is not logged for a value that the class accounts for', () => {
    const warnings = spyOnWarn();
    const fieldSchema = nodeSchema<DeclaredNode>()({
      tone: withField(stringValue('none'), {field: '__tone'}),
    });
    class DeclaredNode extends TextNode {
      __tone: string = 'none';
      $config() {
        return this.config('declared', {extends: TextNode, json: fieldSchema});
      }
    }
    const accessorSchema = nodeSchema<AccessorNode>()({
      tone: stringValue('none'),
    });
    class AccessorNode extends TextNode {
      __tone: string = 'none';
      $config() {
        return this.config('accessor', {
          extends: TextNode,
          json: accessorSchema,
        });
      }
      getTone(): string {
        return this.getLatest().__tone;
      }
      setTone(tone: string): this {
        const self = this.getWritable();
        self.__tone = tone;
        return self;
      }
    }
    // The advice of the warning for a field that should not be saved.
    class MemoryNode extends TextNode {
      __tone: string = 'none';
      $config() {
        return this.config('memory', {extends: TextNode});
      }
      exportJSON(compact?: false): SerializedTextNode;
      exportJSON(compact: boolean): SerializedPartial<SerializedTextNode>;
      exportJSON(compact = false): SerializedPartial<SerializedTextNode> {
        return super.exportJSON(compact);
      }
    }
    for (const klass of [DeclaredNode, AccessorNode, MemoryNode]) {
      const {edit, editor} = editorWith<TextNode & {__tone: string}>(klass);
      edit(node => (node.getWritable().__tone = 'loud'));
      edit(node => node.markDirty());
      editor.toJSON();
    }
    expect(warnings()).toEqual([]);
  });
});
