/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The node classes of the generated-history gate's documents. The composed
// text is a Text inside an Inline container inside a line; Group and Host
// wrap lines (Host also through its slots), Widget is a decorator with slots.

import {
  $create,
  $getDocument,
  $getEditor,
  $hasUpdateTag,
  COLLABORATION_TAG,
  DecoratorNode,
  ElementNode,
  type LexicalEditor,
  TextNode,
} from 'lexical';

/**
 * A reaction to run once inside TextNode#selectionTransform during the
 * editor's next read of a remote change (the read-edit mode): the update a
 * transform makes while the binding reads.
 */
export const reactions = new WeakMap<LexicalEditor, () => void>();

export class GateText extends TextNode {
  $config() {
    return this.config('gate_text', {extends: TextNode});
  }
  isSimpleText() {
    return true;
  }
  selectionTransform() {
    const editor = $getEditor();
    const reaction = reactions.get(editor);
    if (reaction && $hasUpdateTag(COLLABORATION_TAG)) {
      reactions.delete(editor);
      reaction();
    }
  }
}

export class GateInline extends ElementNode {
  $config() {
    return this.config('gate_inline', {
      children: 'inline',
      extends: ElementNode,
    });
  }
  isInline() {
    return true;
  }
  createDOM() {
    return $getDocument().createElement('span');
  }
  updateDOM() {
    return false;
  }
}

export class GateGroup extends ElementNode {
  $config() {
    return this.config('gate_group', {children: 'block', extends: ElementNode});
  }
  createDOM() {
    return $getDocument().createElement('div');
  }
  updateDOM() {
    return false;
  }
}

export class GateHost extends GateGroup {
  $config() {
    return this.config('gate_host', {
      children: 'block',
      extends: GateGroup,
      slots: ['title', 'other'],
    });
  }
}

export class GateWidget extends DecoratorNode<null> {
  $config() {
    return this.config('gate_widget', {
      extends: DecoratorNode,
      slots: ['title', 'other'],
    });
  }
  isInline() {
    return false;
  }
  createDOM() {
    return $getDocument().createElement('div');
  }
  updateDOM() {
    return false;
  }
  decorate() {
    return null;
  }
}

export const GATE_NODES = [
  GateText,
  GateInline,
  GateGroup,
  GateHost,
  GateWidget,
];

export const $text = (text: string) => $create(GateText).setTextContent(text);
