import {HistoryExtension} from '@lexical/history';
import {ContentEditable} from '@lexical/react/LexicalContentEditable';
import {LexicalExtensionComposer} from '@lexical/react/LexicalExtensionComposer';
import {RichTextExtension} from '@lexical/rich-text';
import {defineExtension} from 'lexical';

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

export default function App() {
  return (
    <LexicalExtensionComposer
      extension={commentExtension}
      contentEditable={null}>
      <Toolbar />
      <ContentEditable aria-label="Comment" className="comment-input" />
    </LexicalExtensionComposer>
  );
}
