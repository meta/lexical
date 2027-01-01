import {
  $create,
  type EditorConfig,
  type LexicalNode,
  nodeSchema,
  stringValue,
  TextNode,
  withField,
} from 'lexical';

const mentionSchema = nodeSchema<MentionNode>()({
  userId: withField(stringValue(), {field: '__userId'}),
});

/** A mention of a person: `@` and their name, kept whole as one token. */
export class MentionNode extends TextNode {
  __userId = '';

  $config() {
    return this.config('mention', {extends: TextNode, json: mentionSchema});
  }

  createDOM(config: EditorConfig): HTMLElement {
    const element = super.createDOM(config);
    element.classList.add('mention');
    element.dataset.userId = this.__userId;
    return element;
  }

  getUserId(): string {
    return this.getLatest().__userId;
  }

  setUserId(userId: string): this {
    const self = this.getWritable();
    self.__userId = userId;
    return self;
  }
}

/** A mention of a person, with the name it shows. */
export function $createMentionNode(userId: string, name: string): MentionNode {
  return $create(MentionNode)
    .setUserId(userId)
    .setTextContent(`@${name}`)
    .setMode('token');
}

export function $isMentionNode(
  node: LexicalNode | null | undefined,
): node is MentionNode {
  return node instanceof MentionNode;
}
