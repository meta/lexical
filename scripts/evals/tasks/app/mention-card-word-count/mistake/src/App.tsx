import {getExtensionDependencyFromEditor} from '@lexical/extension';
import {HistoryExtension} from '@lexical/history';
import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {ContentEditable} from '@lexical/react/LexicalContentEditable';
import {LexicalExtensionComposer} from '@lexical/react/LexicalExtensionComposer';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $getNearestNodeFromDOMNode,
  $getRoot,
  CLICK_COMMAND,
  COMMAND_PRIORITY_LOW,
  defineExtension,
} from 'lexical';
import {useEffect, useState} from 'react';

import {$isMentionNode, MentionNode} from './nodes/MentionNode';
import {PeopleExtension} from './people';
import Toolbar from './Toolbar';

const commentExtension = defineExtension({
  dependencies: [RichTextExtension, HistoryExtension, PeopleExtension],
  name: 'comment-box',
  namespace: 'comment-box',
  nodes: () => [MentionNode],
  onError: (error: Error) => {
    throw error;
  },
});

function countWords(text: string): number {
  return text.split(/\s+/).filter(word => word !== '').length;
}

function WordCount() {
  const [editor] = useLexicalComposerContext();
  const [count, setCount] = useState(() =>
    editor.read(() => countWords($getRoot().getTextContent())),
  );
  useEffect(() => {
    editor.registerTextContentListener(text => {
      setCount(countWords(text));
    });
  }, [editor]);
  return (
    <p aria-label="Word count">
      {count} {count === 1 ? 'word' : 'words'}
    </p>
  );
}

function MentionCard() {
  const [editor] = useLexicalComposerContext();
  const [userId, setUserId] = useState<string | null>(null);
  useEffect(
    () =>
      editor.registerCommand(
        CLICK_COMMAND,
        event => {
          if (!(event.target instanceof Node)) {
            return false;
          }
          const node = $getNearestNodeFromDOMNode(event.target);
          if (!$isMentionNode(node)) {
            return false;
          }
          setUserId(node.getUserId());
          return true;
        },
        COMMAND_PRIORITY_LOW,
      ),
    [editor],
  );
  useEffect(() => {
    if (userId === null) {
      return;
    }
    const close = (event: Event) => {
      if (
        !(event.target instanceof Element) ||
        event.target.closest('.profile-card') === null
      ) {
        setUserId(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setUserId(null);
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [userId]);
  if (userId === null) {
    return null;
  }
  const person = getExtensionDependencyFromEditor(editor, PeopleExtension)
    .config.people[userId];
  if (person === undefined) {
    return null;
  }
  return (
    <div className="profile-card" role="dialog" aria-label={person.name}>
      <strong>{person.name}</strong>
      <p>{person.title}</p>
    </div>
  );
}

export default function App() {
  return (
    <LexicalExtensionComposer
      extension={commentExtension}
      contentEditable={null}>
      <Toolbar />
      <ContentEditable aria-label="Comment" className="comment-input" />
      <WordCount />
      <MentionCard />
    </LexicalExtensionComposer>
  );
}
