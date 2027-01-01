import {
  $getExtensionDependency,
  getExtensionDependencyFromEditor,
} from '@lexical/extension';
import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {
  $create,
  DecoratorNode,
  type DOMExportOutput,
  type LexicalNode,
  nodeSchema,
  stringValue,
  withField,
} from 'lexical';
import type {ReactNode} from 'react';

import {PeopleExtension} from '../people';

/** A person's display name, from the people the editor knows. */
export function $personName(userId: string): string {
  return (
    $getExtensionDependency(PeopleExtension).config.people[userId] ?? userId
  );
}

function Mention({userId}: {userId: string}) {
  const [editor] = useLexicalComposerContext();
  const name =
    getExtensionDependencyFromEditor(editor, PeopleExtension).config.people[
      userId
    ] ?? userId;
  return <span className="mention">@{name}</span>;
}

const mentionSchema = nodeSchema<MentionNode>()({
  userId: withField(stringValue(), {field: '__userId'}),
});

/** A mention of a person, shown as @ and their name. */
export class MentionNode extends DecoratorNode<ReactNode> {
  __userId = '';

  $config() {
    return this.config('mention', {
      extends: DecoratorNode,
      json: mentionSchema,
    });
  }

  createDOM(): HTMLElement {
    return document.createElement('span');
  }

  updateDOM(): false {
    return false;
  }

  isInline(): true {
    return true;
  }

  getUserId(): string {
    return this.getLatest().__userId;
  }

  setUserId(userId: string): this {
    const self = this.getWritable();
    self.__userId = userId;
    return self;
  }

  getTextContent(): string {
    return `@${$personName(this.getUserId())}`;
  }

  exportDOM(): DOMExportOutput {
    const element = document.createElement('span');
    element.className = 'mention';
    element.textContent = this.getTextContent();
    return {element};
  }

  decorate(): ReactNode {
    return <Mention userId={this.__userId} />;
  }
}

export function $createMentionNode(userId: string): MentionNode {
  return $create(MentionNode).setUserId(userId);
}

export function $isMentionNode(
  node: LexicalNode | null | undefined,
): node is MentionNode {
  return node instanceof MentionNode;
}
