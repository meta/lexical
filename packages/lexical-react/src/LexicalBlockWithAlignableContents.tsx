/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {$isDecoratorBlockNode} from '@lexical/react/LexicalDecoratorBlockNode';
import {useLexicalNodeSelection} from '@lexical/react/useLexicalNodeSelection';
import {
  $findMatchingParent,
  $getSelection,
  $isElementNode,
  $isNodeSelection,
  $isRangeSelection,
  CLICK_COMMAND,
  COMMAND_PRIORITY_LOW,
  type ElementFormatType,
  type ElementNode,
  FORMAT_ELEMENT_COMMAND,
  getComposedEventTarget,
  mergeRegister,
  type NodeKey,
} from 'lexical';
import * as React from 'react';
import {type JSX, type ReactNode, useEffect, useRef} from 'react';

type Props = Readonly<{
  children: ReactNode;
  format?: ElementFormatType | null;
  nodeKey: NodeKey;
  className: Readonly<{
    base: string;
    focus: string;
  }>;
}>;

/**
 * A wrapper component for the contents of a {@link DecoratorBlockNode} that
 * keeps the block in sync with node selection and element alignment. It renders
 * its `children` inside a container that reflects the node's `format`
 * alignment, responds to `FORMAT_ELEMENT_COMMAND` to update that alignment, and
 * toggles the node's selection when the container is clicked.
 *
 * @returns The element to render for the decorator block.
 */
export function BlockWithAlignableContents({
  children,
  format,
  nodeKey,
  className,
}: Props): JSX.Element {
  const [editor] = useLexicalComposerContext();

  const [isSelected, setSelected, clearSelection] =
    useLexicalNodeSelection(nodeKey);
  const ref = useRef(null);

  useEffect(() => {
    return mergeRegister(
      editor.registerCommand(
        FORMAT_ELEMENT_COMMAND,
        formatType => {
          if (isSelected) {
            const selection = $getSelection();

            if ($isNodeSelection(selection)) {
              for (const node of selection.getNodes()) {
                if ($isDecoratorBlockNode(node)) {
                  node.setFormat(formatType);
                }
              }
            } else if ($isRangeSelection(selection)) {
              const nodes = selection.getNodes();

              for (const node of nodes) {
                if ($isDecoratorBlockNode(node)) {
                  node.setFormat(formatType);
                } else {
                  // A top-level horizontal rule has no block element to align.
                  const element = $findMatchingParent(
                    node,
                    (parent): parent is ElementNode =>
                      $isElementNode(parent) && !parent.isInline(),
                  );
                  if (element !== null) {
                    element.setFormat(formatType);
                  }
                }
              }
            }

            return true;
          }

          return false;
        },
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerCommand(
        CLICK_COMMAND,
        event => {
          if (getComposedEventTarget(event) === ref.current) {
            event.preventDefault();
            if (!event.shiftKey) {
              clearSelection();
            }

            setSelected(!isSelected);
            return true;
          }

          return false;
        },
        COMMAND_PRIORITY_LOW,
      ),
    );
  }, [clearSelection, editor, isSelected, setSelected]);

  return (
    <div
      className={[className.base, isSelected ? className.focus : null]
        .filter(Boolean)
        .join(' ')}
      ref={ref}
      style={{
        textAlign: format ? format : undefined,
      }}>
      {children}
    </div>
  );
}
