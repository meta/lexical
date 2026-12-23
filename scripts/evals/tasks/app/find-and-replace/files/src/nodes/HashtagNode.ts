import {$create, type EditorConfig, type LexicalNode, TextNode} from 'lexical';

/**
 * A hashtag the tag picker inserted, such as `#travel`. The blog links it to
 * the tag's page.
 */
export class HashtagNode extends TextNode {
  $config() {
    return this.config('hashtag', {extends: TextNode});
  }

  createDOM(config: EditorConfig): HTMLElement {
    const element = super.createDOM(config);
    element.classList.add('hashtag');
    return element;
  }
}

export function $createHashtagNode(text: string): HashtagNode {
  return $create(HashtagNode).setTextContent(text);
}

export function $isHashtagNode(
  node: LexicalNode | null | undefined,
): node is HashtagNode {
  return node instanceof HashtagNode;
}
