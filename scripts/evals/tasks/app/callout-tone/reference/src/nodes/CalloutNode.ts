import {
  $create,
  ElementNode,
  enumValue,
  type LexicalNode,
  nodeSchema,
  withField,
} from 'lexical';

export type CalloutTone = 'info' | 'warning' | 'danger';

const calloutSchema = nodeSchema<CalloutNode>()({
  tone: withField(enumValue(['info', 'warning', 'danger']), {field: '__tone'}),
});

/** A highlighted block of the note that holds paragraphs. */
export class CalloutNode extends ElementNode {
  __tone: CalloutTone = 'info';

  $config() {
    return this.config('callout', {extends: ElementNode, json: calloutSchema});
  }

  createDOM(): HTMLElement {
    const element = document.createElement('aside');
    element.className = `callout callout-${this.__tone}`;
    return element;
  }

  updateDOM(prevNode: this): boolean {
    return prevNode.__tone !== this.__tone;
  }

  getTone(): CalloutTone {
    return this.getLatest().__tone;
  }

  setTone(tone: CalloutTone): this {
    const self = this.getWritable();
    self.__tone = tone;
    return self;
  }
}

export function $createCalloutNode(tone: CalloutTone = 'info'): CalloutNode {
  return $create(CalloutNode).setTone(tone);
}

export function $isCalloutNode(
  node: LexicalNode | null | undefined,
): node is CalloutNode {
  return node instanceof CalloutNode;
}
