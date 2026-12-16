import {$create, ElementNode, type LexicalNode} from 'lexical';

/** A highlighted block of the note that holds paragraphs. */
export class CalloutNode extends ElementNode {
  $config() {
    return this.config('callout', {extends: ElementNode});
  }

  createDOM(): HTMLElement {
    const element = document.createElement('aside');
    element.className = 'callout';
    return element;
  }

  updateDOM(): boolean {
    return false;
  }
}

export function $createCalloutNode(): CalloutNode {
  return $create(CalloutNode);
}

export function $isCalloutNode(
  node: LexicalNode | null | undefined,
): node is CalloutNode {
  return node instanceof CalloutNode;
}
