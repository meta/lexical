/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {type BaseBinding, createUndoManager} from '@lexical/yjs';
import {
  $create,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  $isTextNode,
  $setState,
  createState,
  nodeSchema,
  optional,
  REDO_COMMAND,
  stringValue,
  TextNode,
  UNDO_COMMAND,
  withField,
} from 'lexical';
import {expect, it} from 'vitest';
import {
  applyUpdate,
  Doc,
  encodeStateAsUpdate,
  type UndoManager,
  XmlText,
} from 'yjs';

import {type Client, createTestConnection, waitForReact} from '../utils';

it.each([
  [false, false],
  [false, true],
  [true, false],
  [true, true],
])(
  'local undo preserves remote text (v2: %s, new paragraph: %s)',
  async (useV2, newParagraph) => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const connection = createTestConnection(useV2);
    const a = connection.createClient('1');
    const b = connection.createClient('2');
    let reloaded: Client | undefined;
    a.start(container);
    b.start(container);
    try {
      await waitForReact(() => {});
      await waitForReact(() =>
        a.update(() => {
          $getRoot()
            .clear()
            .append(
              $createParagraphNode().append($createTextNode('Release notes')),
            );
          if (!newParagraph) $getRoot().append($createParagraphNode());
        }),
      );
      const manager = (a.getEditor() as unknown as Record<symbol, UndoManager>)[
        Symbol.for('@lexical/yjs/UndoManager')
      ];
      manager.stopCapturing();
      await waitForReact(() =>
        a.update(() => {
          if (newParagraph) $getRoot().append($createParagraphNode());
          $getRoot()
            .getLastChildOrThrow()
            .selectEnd()
            .insertText('This is a test. ');
        }),
      );
      await waitForReact(() =>
        b.update(() => {
          const paragraph = $getRoot().getLastChildOrThrow();
          if (!$isElementNode(paragraph)) throw new Error('Expected paragraph');
          const last = paragraph.getLastDescendant();
          if (!$isTextNode(last)) throw new Error('Expected shared text');
          last.selectEnd().insertText('Word');
        }),
      );
      const text = () =>
        a.getEditor().read('latest', () => $getRoot().getTextContent());
      expect(text()).toBe('Release notes\n\nThis is a test. Word');
      await waitForReact(() =>
        a.getEditor().dispatchCommand(UNDO_COMMAND, undefined),
      );
      expect(text()).toBe('Release notes\n\nWord');
      expect(
        b.getEditor().read('latest', () => $getRoot().getTextContent()),
      ).toBe(text());
      await waitForReact(() =>
        b.getEditor().dispatchCommand(UNDO_COMMAND, undefined),
      );
      expect(text()).toBe('Release notes\n\n');
      await waitForReact(() =>
        b.getEditor().dispatchCommand(REDO_COMMAND, undefined),
      );
      expect(text()).toBe('Release notes\n\nWord');
      reloaded = connection.createClient('3');
      reloaded._updates.push(encodeStateAsUpdate(a.getDoc()));
      reloaded.start(container);
      await waitForReact(() => {});
      expect(
        reloaded.getEditor().read('latest', () => $getRoot().getTextContent()),
      ).toBe(text());
      await waitForReact(() =>
        a.getEditor().dispatchCommand(REDO_COMMAND, undefined),
      );
      expect(text()).toBe('Release notes\n\nThis is a test. Word');
      await waitForReact(() =>
        b.update(() => {
          $getRoot().getLastChildOrThrow().selectEnd().insertText(' Later');
        }),
      );
      for (const client of [a, b, reloaded]) {
        expect(
          client.getEditor().read('latest', () => $getRoot().getTextContent()),
        ).toBe('Release notes\n\nThis is a test. Word Later');
      }
    } finally {
      reloaded?.stop();
      a.stop();
      b.stop();
      container.remove();
    }
  },
);

const paragraphState = createState('review', {
  parse: value => (typeof value === 'string' ? value : ''),
});

it.each(
  [
    [false, false, false],
    [false, false, true],
    [false, true, false],
    [false, true, true],
    [true, false, false],
    [true, false, true],
    [true, true, false],
    [true, true, true],
  ].flatMap(([useV2, styled, reverse]) => [
    {later: false, propertyUndo: false, remote: false, reverse, styled, useV2},
    {later: false, propertyUndo: false, remote: true, reverse, styled, useV2},
    {later: false, propertyUndo: true, remote: true, reverse, styled, useV2},
    ...(styled
      ? [
          {
            later: true,
            propertyUndo: false,
            remote: true,
            reverse,
            styled,
            useV2,
          },
        ]
      : []),
  ]),
)(
  'paragraph properties (v2: $useV2, styled: $styled, reversed IDs: $reverse, remote: $remote, later properties: $later, undo later properties: $propertyUndo)',
  async ({useV2, styled, reverse, remote, later, propertyUndo}) => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const connection = createTestConnection(useV2);
    const a = connection.createClient('1');
    const b = connection.createClient('2');
    a.getDoc().clientID = reverse ? 200 : 100;
    b.getDoc().clientID = reverse ? 100 : 200;
    let reloaded: Client | undefined;
    a.start(container);
    b.start(container);
    try {
      await waitForReact(() => {});
      await waitForReact(() =>
        a.update(() => {
          $getRoot()
            .clear()
            .append($createParagraphNode().append($createTextNode('Title')));
        }),
      );
      const manager = (a.getEditor() as unknown as Record<symbol, UndoManager>)[
        Symbol.for('@lexical/yjs/UndoManager')
      ];
      // Keep consecutive editor updates in one capture even on slow CI.
      manager.captureTimeout = Infinity;
      manager.stopCapturing();
      await waitForReact(() =>
        a.update(() => {
          const paragraph = $createParagraphNode();
          if (styled && !later) {
            paragraph
              .setFormat('right')
              .setIndent(2)
              .setDirection('rtl')
              .setStyle('color: red;');
            $setState(paragraph, paragraphState, 'original');
          }
          $getRoot().append(paragraph.append($createTextNode('Local ')));
        }),
      );
      if (later)
        await waitForReact(() =>
          a.update(() => {
            const paragraph = $getRoot().getLastChildOrThrow();
            if (!$isElementNode(paragraph))
              throw new Error('Expected paragraph');
            paragraph
              .setFormat('right')
              .setIndent(2)
              .setDirection('rtl')
              .setStyle('color: red;');
            $setState(paragraph, paragraphState, 'original');
          }),
        );
      const properties = (client: Client) =>
        client.getEditor().read('latest', () => {
          const paragraph = $getRoot().getLastChildOrThrow();
          if (!$isElementNode(paragraph)) throw new Error('Expected paragraph');
          const {children: _children, ...rest} = paragraph.exportJSON();
          return {...rest, style: paragraph.getStyle()};
        });
      const expected = properties(a);
      if (remote)
        await waitForReact(() =>
          b.update(() => {
            $getRoot().getLastChildOrThrow().selectEnd().insertText('Remote');
          }),
        );
      if (propertyUndo) {
        manager.stopCapturing();
        await waitForReact(() =>
          a.update(() => {
            const paragraph = $getRoot().getLastChildOrThrow();
            if (!$isElementNode(paragraph))
              throw new Error('Expected paragraph');
            paragraph.setIndent(1).setFormat('center').setStyle('color: blue;');
            if (styled) $setState(paragraph, paragraphState, 'later');
          }),
        );
        // Restoring an attribute creates a new Yjs item. Repeat the cycle to
        // check that protection follows restoration, not later assignments.
        for (let cycle = 0; cycle < 2; cycle++) {
          await waitForReact(() =>
            a.getEditor().dispatchCommand(UNDO_COMMAND, undefined),
          );
          for (const client of [a, b])
            expect(properties(client)).toEqual(expected);
          if (cycle === 0) {
            await waitForReact(() =>
              a.getEditor().dispatchCommand(REDO_COMMAND, undefined),
            );
            for (const client of [a, b])
              expect(properties(client)).toEqual({
                ...expected,
                ...(styled ? {$: {review: 'later'}} : {}),
                format: 'center',
                indent: 1,
                style: 'color: blue;',
              });
          }
        }
      }
      await waitForReact(() =>
        a.getEditor().dispatchCommand(UNDO_COMMAND, undefined),
      );
      if (!remote) {
        for (const client of [a, b]) {
          expect(
            client
              .getEditor()
              .read('latest', () => $getRoot().getTextContent()),
          ).toBe('Title');
        }
        await waitForReact(() =>
          a.getEditor().dispatchCommand(REDO_COMMAND, undefined),
        );
        for (const client of [a, b])
          expect(properties(client)).toEqual(expected);
        return;
      }
      await waitForReact(() =>
        a.getEditor().dispatchCommand(REDO_COMMAND, undefined),
      );
      for (const client of [a, b]) {
        expect(properties(client)).toEqual(expected);
        expect(
          client.getEditor().read('latest', () => $getRoot().getTextContent()),
        ).toBe('Title\n\nLocal Remote');
      }
      await waitForReact(() =>
        a.getEditor().dispatchCommand(UNDO_COMMAND, undefined),
      );
      reloaded = connection.createClient('3');
      reloaded._updates.push(encodeStateAsUpdate(a.getDoc()));
      reloaded.start(container);
      await waitForReact(() => {});
      for (const client of [a, b, reloaded]) {
        expect(
          client.getEditor().read('latest', () => $getRoot().getTextContent()),
        ).toBe('Title\n\nRemote');
        expect(properties(client)).toEqual(expected);
      }
      manager.stopCapturing();
      await waitForReact(() =>
        a.update(() => {
          const paragraph = $getRoot().getLastChildOrThrow();
          if (!$isElementNode(paragraph)) throw new Error('Expected paragraph');
          paragraph.setIndent(paragraph.getIndent() + 1);
          if (styled) $setState(paragraph, paragraphState, 'edited');
        }),
      );
      const edited = {
        ...expected,
        ...(styled ? {$: {review: 'edited'}} : {}),
        indent: styled ? 3 : 1,
      };
      for (const client of [a, b, reloaded])
        expect(properties(client)).toEqual(edited);
      await waitForReact(() =>
        a.getEditor().dispatchCommand(UNDO_COMMAND, undefined),
      );
      for (const client of [a, b, reloaded])
        expect(properties(client)).toEqual(expected);
      await waitForReact(() =>
        a.getEditor().dispatchCommand(REDO_COMMAND, undefined),
      );
      for (const client of [a, b, reloaded])
        expect(properties(client)).toEqual(edited);
    } finally {
      reloaded?.stop();
      a.stop();
      b.stop();
      container.remove();
    }
  },
);

it.each([false, true])(
  'undo skips a fully retained paragraph creation (v2: %s)',
  async useV2 => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const connection = createTestConnection(useV2);
    const a = connection.createClient('1');
    const b = connection.createClient('2');
    a.start(container);
    b.start(container);
    try {
      await waitForReact(() => {});
      await waitForReact(() =>
        a.update(() => {
          $getRoot()
            .clear()
            .append($createParagraphNode().append($createTextNode('Title')));
        }),
      );
      const manager = (a.getEditor() as unknown as Record<symbol, UndoManager>)[
        Symbol.for('@lexical/yjs/UndoManager')
      ];
      manager.stopCapturing();
      await waitForReact(() =>
        a.update(() => {
          $getRoot().getLastChildOrThrow().selectEnd().insertText(' more');
        }),
      );
      manager.stopCapturing();
      await waitForReact(() =>
        a.update(() => {
          $getRoot().append($createParagraphNode());
        }),
      );
      await waitForReact(() =>
        b.update(() => {
          $getRoot().getLastChildOrThrow().selectEnd().insertText('Word');
        }),
      );
      await waitForReact(() =>
        a.getEditor().dispatchCommand(UNDO_COMMAND, undefined),
      );
      for (const client of [a, b])
        expect(
          client.getEditor().read('latest', () => $getRoot().getTextContent()),
        ).toBe('Title\n\nWord');
      await waitForReact(() =>
        a.getEditor().dispatchCommand(REDO_COMMAND, undefined),
      );
      for (const client of [a, b])
        expect(
          client.getEditor().read('latest', () => $getRoot().getTextContent()),
        ).toBe('Title more\n\nWord');
    } finally {
      a.stop();
      b.stop();
      container.remove();
    }
  },
);

it.each(
  [false, true].flatMap(useV2 =>
    [false, true].flatMap(reverse =>
      [false, true].map(styled => ({reverse, styled, useV2})),
    ),
  ),
)(
  'text properties survive later property undo then creation undo (v2: $useV2, reversed IDs: $reverse, styled: $styled)',
  async ({useV2, reverse, styled}) => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const connection = createTestConnection(useV2);
    const a = connection.createClient('1');
    const b = connection.createClient('2');
    a.getDoc().clientID = reverse ? 200 : 100;
    b.getDoc().clientID = reverse ? 100 : 200;
    let reloaded: Client | undefined;
    a.start(container);
    b.start(container);
    const $textNode = () => {
      const paragraph = $getRoot().getLastChildOrThrow();
      if (!$isElementNode(paragraph)) throw new Error('Expected paragraph');
      const text = paragraph.getFirstChildOrThrow();
      if (!$isTextNode(text)) throw new Error('Expected text');
      return text;
    };
    const properties = (client: Client) =>
      client.getEditor().read('latest', () => {
        const {text: _text, ...rest} = $textNode().exportJSON();
        return rest;
      });
    try {
      await waitForReact(() => {});
      await waitForReact(() =>
        a.update(() => {
          $getRoot()
            .clear()
            .append($createParagraphNode().append($createTextNode('Title')));
        }),
      );
      const manager = (a.getEditor() as unknown as Record<symbol, UndoManager>)[
        Symbol.for('@lexical/yjs/UndoManager')
      ];
      manager.captureTimeout = Infinity;
      manager.stopCapturing();
      await waitForReact(() =>
        a.update(() => {
          const text = $createTextNode('Local ');
          if (styled) text.setFormat('italic').setStyle('color: red;');
          $getRoot().append($createParagraphNode().append(text));
        }),
      );
      const expected = properties(a);
      await waitForReact(() =>
        b.update(() => {
          const text = $textNode();
          text.spliceText(text.getTextContentSize(), 0, 'Remote');
        }),
      );
      manager.stopCapturing();
      await waitForReact(() =>
        a.update(() => $textNode().setFormat('bold').setStyle('color: blue;')),
      );
      for (let cycle = 0; cycle < 2; cycle++) {
        await waitForReact(() =>
          a.getEditor().dispatchCommand(UNDO_COMMAND, undefined),
        );
        for (const client of [a, b])
          expect(properties(client)).toEqual(expected);
        if (cycle === 0)
          await waitForReact(() =>
            a.getEditor().dispatchCommand(REDO_COMMAND, undefined),
          );
      }
      await waitForReact(() =>
        a.getEditor().dispatchCommand(UNDO_COMMAND, undefined),
      );
      reloaded = connection.createClient('3');
      reloaded._updates.push(encodeStateAsUpdate(a.getDoc()));
      reloaded.start(container);
      await waitForReact(() => {});
      for (const client of [a, b, reloaded]) {
        expect(
          client.getEditor().read('latest', () => $getRoot().getTextContent()),
        ).toBe('Title\n\nRemote');
        // V2 stores formatting in the text delta; creation Undo removes
        // those original formatting operations with the local text.
        expect(properties(client)).toEqual(
          useV2 ? {...expected, format: 0, style: ''} : expected,
        );
      }
      await waitForReact(() =>
        a.getEditor().dispatchCommand(REDO_COMMAND, undefined),
      );
      for (const client of [a, b, reloaded]) {
        expect(
          client.getEditor().read('latest', () => $getRoot().getTextContent()),
        ).toBe('Title\n\nLocal Remote');
        expect(properties(client)).toEqual(expected);
      }
    } finally {
      reloaded?.stop();
      a.stop();
      b.stop();
      container.remove();
    }
  },
);

const optionalTextSchema = nodeSchema<OptionalTextNode>()({
  review: withField(optional(stringValue()), {field: '__review'}),
});
class OptionalTextNode extends TextNode {
  __review: string | undefined = undefined;
  $config() {
    return this.config('optional-text', {
      extends: TextNode,
      json: optionalTextSchema,
    });
  }
}

it.each([false, true])(
  'later first-assigned text property stays undoable (v2: %s)',
  async useV2 => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const connection = createTestConnection(useV2);
    const a = connection.createClient('1');
    a.start(container, undefined, {nodes: [OptionalTextNode]});
    const $textNode = () => {
      const paragraph = $getRoot().getLastChildOrThrow();
      if (!$isElementNode(paragraph)) throw new Error('Expected paragraph');
      const text = paragraph.getFirstChildOrThrow();
      if (!(text instanceof OptionalTextNode))
        throw new Error('Expected optional text');
      return text;
    };
    try {
      await waitForReact(() => {});
      await waitForReact(() =>
        a.update(() => {
          $getRoot()
            .clear()
            .append(
              $createParagraphNode().append(
                $create(OptionalTextNode).setTextContent('Local'),
              ),
            );
        }),
      );
      const manager = (a.getEditor() as unknown as Record<symbol, UndoManager>)[
        Symbol.for('@lexical/yjs/UndoManager')
      ];
      manager.stopCapturing();
      await waitForReact(() =>
        a.update(() => {
          $textNode().getWritable().__review = 'later';
        }),
      );
      expect(a.getEditor().read('latest', () => $textNode().__review)).toBe(
        'later',
      );
      await waitForReact(() =>
        a.getEditor().dispatchCommand(UNDO_COMMAND, undefined),
      );
      expect(
        a.getEditor().read('latest', () => $textNode().__review),
      ).toBeUndefined();
      await waitForReact(() =>
        a.getEditor().dispatchCommand(REDO_COMMAND, undefined),
      );
      expect(a.getEditor().read('latest', () => $textNode().__review)).toBe(
        'later',
      );
    } finally {
      a.stop();
      container.remove();
    }
  },
);

it('null-origin updates retain the existing undo and redo-stack behavior', () => {
  const doc = new Doc();
  const peer = new Doc();
  const root = doc.get('root', XmlText);
  const binding = {isBootstrapping: false} as BaseBinding;
  const manager = createUndoManager(binding, root);
  try {
    doc.transact(() => root.insert(0, 'local'), binding);
    manager.undo();
    expect(manager.redoStack).toHaveLength(1);
    applyUpdate(peer, encodeStateAsUpdate(doc));
    peer.get('root', XmlText).insert(0, 'incoming');
    applyUpdate(doc, encodeStateAsUpdate(peer));
    expect(root.toString()).toBe('incoming');
    expect(manager.redoStack).toHaveLength(0);
    expect(manager.undoStack).toHaveLength(1);
    manager.undo();
    expect(root.toString()).toBe('');
    manager.redo();
    expect(root.toString()).toBe('incoming');
  } finally {
    manager.destroy();
    doc.destroy();
    peer.destroy();
  }
});
