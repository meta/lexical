import {HistoryExtension} from '@lexical/history';
import {$convertToMarkdownString, TRANSFORMERS} from '@lexical/markdown';
import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {ContentEditable} from '@lexical/react/LexicalContentEditable';
import {LexicalExtensionComposer} from '@lexical/react/LexicalExtensionComposer';
import {RichTextExtension} from '@lexical/rich-text';
import {defineExtension} from 'lexical';
import {useEffect, useState} from 'react';

import {MentionNode} from './nodes/MentionNode';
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

function MarkdownPreview() {
  const [editor] = useLexicalComposerContext();
  const [markdown, setMarkdown] = useState('');
  useEffect(
    () =>
      editor.registerUpdateListener(({editorState}) => {
        setMarkdown(
          editorState.read(() => $convertToMarkdownString(TRANSFORMERS), {
            editor,
          }),
        );
      }),
    [editor],
  );
  return <pre aria-label="Markdown preview">{markdown}</pre>;
}

export default function App() {
  return (
    <LexicalExtensionComposer
      extension={commentExtension}
      contentEditable={null}>
      <Toolbar />
      <ContentEditable aria-label="Comment" className="comment-input" />
      <MarkdownPreview />
    </LexicalExtensionComposer>
  );
}
