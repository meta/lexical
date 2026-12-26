/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {LexicalComposer} from '@lexical/react/LexicalComposer';
import {ContentEditable} from '@lexical/react/LexicalContentEditable';
import {DraggableBlockPlugin_EXPERIMENTAL} from '@lexical/react/LexicalDraggableBlockPlugin';
import {EditorRefPlugin} from '@lexical/react/LexicalEditorRefPlugin';
import {RichTextPlugin} from '@lexical/react/LexicalRichTextPlugin';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  type LexicalEditor,
} from 'lexical';
import {act, createRef, type RefObject, useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {describe, expect, onTestFinished, test} from 'vitest';

// Where the drag handle and the drop line land depends on how the browser
// reports a scaled anchor, so this runs against a real layout engine (#6748).

const MENU_CLASS = 'draggable-block-menu';
const LINE_HEIGHT = 20;
const MENU_HEIGHT = 16;
// The plugin's TEXT_BOX_HORIZONTAL_PADDING - SPACE, in the anchor's own pixels.
const LINE_INSET = 24;
const ANCHOR_WIDTH = 600;

function Editor({
  anchorElem,
  editorRef,
  editorZoom,
}: {
  anchorElem: HTMLElement;
  editorRef: RefObject<LexicalEditor | null>;
  editorZoom: number;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const targetLineRef = useRef<HTMLDivElement | null>(null);
  return (
    <LexicalComposer
      initialConfig={{
        namespace: 'draggable-block-scale',
        onError: (error: Error) => {
          throw error;
        },
      }}>
      <EditorRefPlugin editorRef={editorRef} />
      <RichTextPlugin
        contentEditable={
          <ContentEditable
            style={{
              lineHeight: `${LINE_HEIGHT}px`,
              padding: '0 28px',
              ...(editorZoom !== 1 ? {zoom: editorZoom} : {}),
            }}
          />
        }
        ErrorBoundary={({children}) => <>{children}</>}
      />
      <DraggableBlockPlugin_EXPERIMENTAL
        anchorElem={anchorElem}
        menuRef={menuRef}
        targetLineRef={targetLineRef}
        menuComponent={
          <div
            ref={menuRef}
            className={MENU_CLASS}
            style={{
              height: `${MENU_HEIGHT}px`,
              left: 0,
              position: 'absolute',
              top: 0,
              width: '16px',
            }}
          />
        }
        targetLineComponent={
          <div
            ref={targetLineRef}
            style={{
              height: '4px',
              left: 0,
              opacity: 0,
              position: 'absolute',
              top: 0,
            }}
          />
        }
        isOnMenu={element => element.closest(`.${MENU_CLASS}`) !== null}
      />
    </LexicalComposer>
  );
}

interface Case {
  scale: number;
  zoom: number;
  // CSS zoom on the contenteditable itself.
  editorZoom?: number;
  // A fixed (possibly fractional) anchor height, with the content overflowing.
  anchorHeight?: string;
  blockCount?: number;
}

function setUp({
  scale,
  zoom,
  editorZoom = 1,
  anchorHeight,
  blockCount = 4,
}: Case) {
  const outer = document.createElement('div');
  outer.style.transform = `scale(${scale})`;
  outer.style.transformOrigin = '0 0';
  outer.style.position = 'absolute';
  outer.style.top = '0';
  outer.style.left = '0';
  const scroller = document.createElement('div');
  scroller.style.position = 'relative';
  if (zoom !== 1) {
    scroller.style.zoom = String(zoom);
  }
  const anchorElem = document.createElement('div');
  anchorElem.style.position = 'relative';
  anchorElem.style.width = `${ANCHOR_WIDTH}px`;
  if (anchorHeight !== undefined) {
    anchorElem.style.height = anchorHeight;
  }
  scroller.append(anchorElem);
  outer.append(scroller);
  document.body.append(outer);

  const container = document.createElement('div');
  anchorElem.append(container);
  const root = createRoot(container);
  const editorRef = createRef<LexicalEditor>();
  act(() => {
    root.render(
      <Editor
        anchorElem={anchorElem}
        editorRef={editorRef}
        editorZoom={editorZoom}
      />,
    );
  });
  onTestFinished(() => {
    act(() => {
      root.unmount();
    });
    outer.remove();
  });

  const editor = editorRef.current!;
  act(() => {
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            ...Array.from({length: blockCount}, (_, i) =>
              $createParagraphNode().append($createTextNode(`block ${i}`)),
            ),
          );
      },
      {discrete: true},
    );
  });
  const paragraphs = Array.from(editor.getRootElement()!.querySelectorAll('p'));
  for (const p of paragraphs) {
    p.style.margin = '0';
  }
  return {anchorElem, paragraphs};
}

function hover(target: HTMLElement) {
  const rect = target.getBoundingClientRect();
  act(() => {
    target.dispatchEvent(
      new MouseEvent('mousemove', {
        bubbles: true,
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2,
      }),
    );
  });
}

describe('DraggableBlockPlugin under CSS scale (#6748)', () => {
  // scale 1 is the control: it must keep behaving exactly as before. The zoom
  // cases put CSS zoom on an ancestor of the anchor, alone and with a scale.
  const cases: Case[] = [
    {scale: 1, zoom: 1},
    {scale: 0.5, zoom: 1},
    {scale: 2, zoom: 1},
    {scale: 1, zoom: 2},
    {scale: 0.5, zoom: 2},
  ];
  for (const c of cases) {
    const name = `scale ${c.scale}, zoom ${c.zoom}`;
    // On-screen pixels per pixel of the anchor's own.
    const ratio = c.scale * c.zoom;
    test(`places the drag handle beside the hovered block at ${name}`, () => {
      const {anchorElem, paragraphs} = setUp(c);
      const third = paragraphs[2];
      hover(third);

      const menu = anchorElem.querySelector<HTMLElement>(`.${MENU_CLASS}`)!;
      const menuRect = menu.getBoundingClientRect();
      const blockRect = third.getBoundingClientRect();
      // The handle's centre sits on the block's first line.
      const menuCentre = menuRect.top + menuRect.height / 2;
      expect(menuCentre).toBeGreaterThanOrEqual(blockRect.top);
      expect(menuCentre).toBeLessThanOrEqual(
        blockRect.top + LINE_HEIGHT * ratio,
      );
    });

    test(`puts the drop line in the gap between blocks at ${name}`, () => {
      const {anchorElem, paragraphs} = setUp(c);
      const [first, second] = paragraphs;
      hover(first);

      const handle = anchorElem.querySelector<HTMLElement>(
        `.${MENU_CLASS}`,
      )!.parentElement!;
      const dataTransfer = new DataTransfer();
      act(() => {
        handle.dispatchEvent(
          new DragEvent('dragstart', {bubbles: true, dataTransfer}),
        );
      });
      const secondRect = second.getBoundingClientRect();
      act(() => {
        second.dispatchEvent(
          new DragEvent('dragover', {
            bubbles: true,
            cancelable: true,
            clientX: secondRect.left + 10,
            clientY: secondRect.bottom - 2,
            dataTransfer,
          }),
        );
      });

      const line = anchorElem.lastElementChild as HTMLElement;
      const lineRect = line.getBoundingClientRect();
      const anchorRect = anchorElem.getBoundingClientRect();
      // Dropping in the lower half of the second block goes after it.
      expect(lineRect.top + lineRect.height / 2).toBeCloseTo(
        secondRect.bottom,
        0,
      );
      expect(lineRect.width).toBeCloseTo(
        anchorRect.width - 2 * LINE_INSET * ratio,
        0,
      );
      act(() => {
        handle.dispatchEvent(
          new DragEvent('dragend', {bubbles: true, dataTransfer}),
        );
      });
    });
  }
  test('places the drag handle beside the hovered block with CSS zoom on the contenteditable', () => {
    const {anchorElem, paragraphs} = setUp({editorZoom: 2, scale: 1, zoom: 1});
    const third = paragraphs[2];
    hover(third);

    const menuRect = anchorElem
      .querySelector<HTMLElement>(`.${MENU_CLASS}`)!
      .getBoundingClientRect();
    const blockRect = third.getBoundingClientRect();
    const menuCentre = menuRect.top + menuRect.height / 2;
    expect(menuCentre).toBeGreaterThanOrEqual(blockRect.top);
    expect(menuCentre).toBeLessThanOrEqual(blockRect.top + LINE_HEIGHT * 2);
  });

  test('keeps an unscaled anchor with a fractional height exact far down', () => {
    // offsetHeight rounds 100.5 to 101, which must not read as a scale.
    const {anchorElem, paragraphs} = setUp({
      anchorHeight: '100.5px',
      blockCount: 80,
      scale: 1,
      zoom: 1,
    });
    const target = paragraphs[70];
    hover(target);

    const menuRect = anchorElem
      .querySelector<HTMLElement>(`.${MENU_CLASS}`)!
      .getBoundingClientRect();
    const blockRect = target.getBoundingClientRect();
    expect(menuRect.top).toBeCloseTo(blockRect.top, 0);
  });
});
