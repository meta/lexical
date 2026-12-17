import {HistoryExtension} from '@lexical/history';
import {ContentEditable} from '@lexical/react/LexicalContentEditable';
import {LexicalExtensionComposer} from '@lexical/react/LexicalExtensionComposer';
import {
  $createHeadingNode,
  $createQuoteNode,
  RichTextExtension,
} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  defineExtension,
} from 'lexical';

import Toolbar from './Toolbar';

const postExtension = defineExtension({
  $initialEditorState: () => {
    $getRoot().append(
      $createHeadingNode('h1').append($createTextNode('Shipping small')),
      $createQuoteNode().append(
        $createTextNode('Make it work, make it right, make it fast.'),
      ),
      $createParagraphNode().append(
        $createTextNode('We ship small changes, and we ship them often.'),
      ),
    );
  },
  dependencies: [RichTextExtension, HistoryExtension],
  name: 'blog-post',
  namespace: 'blog-post',
  onError: (error: Error) => {
    throw error;
  },
});

export default function App() {
  return (
    <LexicalExtensionComposer extension={postExtension} contentEditable={null}>
      <Toolbar />
      <ContentEditable aria-label="Post" className="post-input" />
    </LexicalExtensionComposer>
  );
}
