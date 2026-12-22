/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions, defineExtension} from '@lexical/extension';
import {$generateHtmlFromNodes, $generateNodesFromDOM} from '@lexical/html';
import {
  $createListItemNode,
  $createListNode,
  CheckListExtension,
  ListItemBlocksExtension,
  type ListItemNode,
  type ListNode,
} from '@lexical/list';
import {RichTextExtension} from '@lexical/rich-text';
import {$createTableNodeWithDimensions, TableExtension} from '@lexical/table';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $insertNodes,
  KEY_ARROW_DOWN_COMMAND,
  KEY_ARROW_LEFT_COMMAND,
  KEY_SPACE_COMMAND,
  type LexicalEditor,
  type RangeSelection,
} from 'lexical';
import {afterEach, describe, expect, test} from 'vitest';

function build(): LexicalEditor & Disposable {
  const editor = buildEditorFromExtensions(
    defineExtension({
      $initialEditorState: () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('check').append(
              $createListItemNode(false).append(
                $createParagraphNode().append($createTextNode('todo')),
                $createTableNodeWithDimensions(1, 1, false),
              ),
              $createListItemNode(true).append($createTextNode('done')),
            ),
          );
      },
      dependencies: [
        RichTextExtension,
        CheckListExtension,
        ListItemBlocksExtension,
        TableExtension,
      ],
      name: 'check-block-item',
      onError: e => {
        throw e;
      },
      theme: {list: {listitemCheckbox: 'checkbox'}},
    }),
  );
  const root = document.createElement('div');
  root.contentEditable = 'true';
  document.body.append(root);
  editor.setRootElement(root);
  return editor;
}

afterEach(() => {
  document.body.innerHTML = '';
});

const $items = () =>
  (
    $getRoot().getFirstChildOrThrow() as ListNode
  ).getChildren() as ListItemNode[];

describe('the checkbox of an item that holds blocks is a control of its own', () => {
  test('the <li> keeps its list item role; a <span role="checkbox"> before its content has the state', () => {
    using editor = build();
    const lis = editor.getRootElement()!.querySelectorAll('li');
    expect(lis).toHaveLength(2);
    for (const [li, checked] of [
      [lis[0], 'false'],
      [lis[1], 'true'],
    ] as const) {
      expect(li.hasAttribute('role')).toBe(false);
      expect(li.hasAttribute('aria-checked')).toBe(false);
      const control = li.firstElementChild as HTMLElement;
      expect(control.tagName).toBe('SPAN');
      expect(control.getAttribute('role')).toBe('checkbox');
      expect(control.getAttribute('aria-checked')).toBe(checked);
      expect(control.className).toBe('checkbox');
      expect(control.contentEditable).toBe('false');
    }
    // The item's content follows the control, the table included.
    expect(lis[0].children[1].tagName).toBe('P');
    expect(lis[0].querySelector('table')).not.toBe(null);
  });

  test('a click on the control toggles the item, and it updates the control', () => {
    using editor = build();
    const control = editor.getRootElement()!.querySelector('li > span')!;
    control.dispatchEvent(new MouseEvent('click', {bubbles: true}));
    expect(editor.read(() => $items().map(i => i.getChecked()))).toEqual([
      true,
      true,
    ]);
    expect(
      editor
        .getRootElement()!
        .querySelector('li > span')!
        .getAttribute('aria-checked'),
    ).toBe('true');
  });

  test('Space on the focused control toggles the item', () => {
    using editor = build();
    const control = editor
      .getRootElement()!
      .querySelectorAll('li > span')[1] as HTMLElement;
    control.focus();
    const event = new KeyboardEvent('keydown', {cancelable: true, key: ' '});
    editor.dispatchCommand(KEY_SPACE_COMMAND, event);
    expect(editor.read(() => $items().map(i => i.getChecked()))).toEqual([
      false,
      false,
    ]);
  });

  test('turning the list into a bullet list removes the control', () => {
    using editor = build();
    editor.update(
      () => {
        ($getRoot().getFirstChildOrThrow() as ListNode).setListType('bullet');
      },
      {discrete: true},
    );
    expect(editor.getRootElement()!.querySelector('li > span')).toBe(null);
  });

  test('exported HTML: an item with blocks keeps its checkbox a control named by its text; one with only text writes the check state on the <li>', () => {
    using editor = build();
    const html = editor.read(() => $generateHtmlFromNodes(editor, null));
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const lis = doc.querySelectorAll('li');
    // 'todo' holds a table: the <li> stays a list item.
    expect(lis[0].hasAttribute('role')).toBe(false);
    expect(lis[0].hasAttribute('aria-checked')).toBe(false);
    const control = lis[0].firstElementChild!;
    expect(control.outerHTML).toBe(
      '<span role="checkbox" class="checkbox" aria-checked="false" aria-label="todo"></span>',
    );
    // 'done' holds only its text: the HTML of an item without blocks.
    expect(lis[1].getAttribute('role')).toBe('checkbox');
    expect(lis[1].getAttribute('aria-checked')).toBe('true');
    expect(doc.querySelector('span[data-lexical-checkbox]')).toBe(null);
  });

  test.each([true, false])(
    'exported HTML imports back with its check states (extension: %s)',
    blocks => {
      using editor = build();
      const html = editor.read(() => $generateHtmlFromNodes(editor, null));
      using target = buildEditorFromExtensions(
        defineExtension({
          dependencies: [
            RichTextExtension,
            CheckListExtension,
            TableExtension,
            ...(blocks ? [ListItemBlocksExtension] : []),
          ],
          name: 'import',
          onError: e => {
            throw e;
          },
        }),
      );
      target.update(
        () => {
          $getRoot().clear().select();
          $insertNodes(
            $generateNodesFromDOM(
              target,
              new DOMParser().parseFromString(html, 'text/html'),
            ),
          );
        },
        {discrete: true},
      );
      expect(
        target.read(() =>
          ($getRoot().getFirstChildOrThrow() as ListNode)
            .getChildren()
            .map(item => [
              (item as ListItemNode).getChecked(),
              item.getTextContent().trim(),
            ]),
        ),
      ).toEqual([
        [false, 'todo'],
        [true, 'done'],
      ]);
      // The table stays in its item, and the control's name is no text.
      expect(
        target.read(() =>
          (
            (
              $getRoot().getFirstChildOrThrow() as ListNode
            ).getFirstChildOrThrow() as ListItemNode
          )
            .getChildren()
            .map(child => child.getType()),
        ),
      ).toEqual(blocks ? ['paragraph', 'table'] : ['text', 'table']);
    },
  );

  test.each([true, false])(
    'an item that is only a checkbox control imports checked (extension: %s)',
    blocks => {
      using target = buildEditorFromExtensions(
        defineExtension({
          dependencies: [
            RichTextExtension,
            CheckListExtension,
            ...(blocks ? [ListItemBlocksExtension] : []),
          ],
          name: 'import-control',
          onError: e => {
            throw e;
          },
        }),
      );
      target.update(
        () => {
          $getRoot().clear().select();
          $insertNodes(
            $generateNodesFromDOM(
              target,
              new DOMParser().parseFromString(
                '<ul><li><span role="checkbox" aria-checked="true"></span></li></ul>',
                'text/html',
              ),
            ),
          );
        },
        {discrete: true},
      );
      expect(
        target.read(() => {
          const list = $getRoot().getFirstChildOrThrow() as ListNode;
          return [
            list.getListType(),
            (list.getFirstChildOrThrow() as ListItemNode).getChecked(),
          ];
        }),
      ).toEqual(['check', true]);
    },
  );
});

test('the checkbox control is named by the item text (aria-labelledby its head)', () => {
  using editor = build();
  const lis = editor.getRootElement()!.querySelectorAll('li');
  for (const [li, text] of [
    [lis[0], 'todo'],
    [lis[1], 'done'],
  ] as const) {
    const control = li.querySelector(':scope > [data-lexical-checkbox]')!;
    const id = control.getAttribute('aria-labelledby');
    expect(id).toBeTruthy();
    const label = editor.getRootElement()!.ownerDocument.getElementById(id!);
    expect(label && label.textContent).toBe(text);
    expect(label && label.parentElement).toBe(li);
  }
});

describe('keyboard focus moves to the checkbox control', () => {
  const control = (editor: LexicalEditor, index: number) =>
    editor
      .getRootElement()!
      .querySelectorAll('li')
      [index].querySelector(':scope > [data-lexical-checkbox]') as HTMLElement;

  test('ArrowLeft at the start of the head focuses the item checkbox', () => {
    using editor = build();
    editor.update(
      () => {
        $getRoot().getAllTextNodes()[0].select(0, 0);
      },
      {discrete: true},
    );
    const event = new KeyboardEvent('keydown', {
      cancelable: true,
      key: 'ArrowLeft',
    });
    expect(editor.dispatchCommand(KEY_ARROW_LEFT_COMMAND, event)).toBe(true);
    expect(document.activeElement).toBe(control(editor, 0));
    expect(event.defaultPrevented).toBe(true);
  });

  test('ArrowDown from a focused checkbox focuses the next item checkbox', async () => {
    using editor = build();
    control(editor, 0).focus();
    editor.dispatchCommand(
      KEY_ARROW_DOWN_COMMAND,
      new KeyboardEvent('keydown', {cancelable: true, key: 'ArrowDown'}),
    );
    // The focus moves once the update that selects the next item commits.
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(control(editor, 1));
  });
});

describe('touch on the checkbox control', () => {
  const control = (editor: LexicalEditor, index: number) =>
    editor
      .getRootElement()!
      .querySelectorAll('li')
      [index].querySelector(':scope > [data-lexical-checkbox]') as HTMLElement;
  const checked = (editor: LexicalEditor, index: number) =>
    editor.read(() =>
      (
        ($getRoot().getLastChildOrThrow() as ListNode).getChildAtIndex(
          index,
        ) as ListItemNode
      ).getChecked(),
    );

  test('a tap toggles the item once, the click a browser fires after it included', () => {
    using editor = build();
    const target = control(editor, 0);
    const pointerUp = new PointerEvent('pointerup', {
      bubbles: true,
      cancelable: true,
      pointerType: 'touch',
    });
    Object.defineProperty(pointerUp, 'timeStamp', {value: 1000});
    target.dispatchEvent(pointerUp);
    expect(checked(editor, 0)).toBe(true);
    const click = new MouseEvent('click', {bubbles: true, cancelable: true});
    Object.defineProperty(click, 'timeStamp', {value: 1050});
    target.dispatchEvent(click);
    expect(checked(editor, 0)).toBe(true);
  });

  test('Space on the focused control with the caret in another block leaves the item alone', () => {
    using editor = build();
    editor.update(
      () => {
        // A paragraph before the list holds the caret.
        const paragraph = $createParagraphNode().append(
          $createTextNode('outside'),
        );
        $getRoot().getFirstChildOrThrow().insertBefore(paragraph);
        paragraph.selectEnd();
      },
      {discrete: true},
    );
    const target = control(editor, 0);
    target.focus();
    const event = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      key: ' ',
    });
    target.dispatchEvent(event);
    expect(checked(editor, 0)).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  });
});

test('a list pasted into the middle of a checked item keeps the check on the text before the caret, and the pasted item its own', () => {
  using editor = build();
  editor.update(
    () => {
      // 'done' is checked: paste one unchecked item in its middle.
      $getRoot().getAllTextNodes()[1].select(2, 2);
      ($getSelection() as RangeSelection).insertNodes([
        $createListNode('check').append(
          $createListItemNode(false).append($createTextNode('x')),
        ),
      ]);
    },
    {discrete: true},
  );
  expect(
    editor.read(() =>
      $items().map(item => [item.getTextContent(), item.getChecked()]),
    ),
  ).toEqual([
    ['todo\n\n', false],
    ['do', true],
    ['xne', false],
  ]);
});
