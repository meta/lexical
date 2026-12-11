import {
  $create,
  ElementNode,
  type LexicalNode,
  type LexicalUpdateJSON,
  type SerializedElementNode,
} from 'lexical';

export type CalloutTone = 'info' | 'warning' | 'danger';

export type SerializedCalloutNode = SerializedElementNode & {
  tone?: CalloutTone;
};

/** A highlighted block of the note that holds paragraphs. */
export class CalloutNode extends ElementNode {
  __tone: CalloutTone = 'info';

  $config() {
    return this.config('callout', {extends: ElementNode});
  }

  createDOM(): HTMLElement {
    const element = document.createElement('aside');
    element.className = `callout callout-${this.__tone}`;
    return element;
  }

  updateDOM(prevNode: this): boolean {
    return prevNode.__tone !== this.__tone;
  }

  exportJSON(): SerializedCalloutNode {
    return {...super.exportJSON(), tone: this.getTone()};
  }

  updateFromJSON(json: LexicalUpdateJSON<SerializedCalloutNode>): this {
    return super.updateFromJSON(json).setTone(json.tone ?? 'info');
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
