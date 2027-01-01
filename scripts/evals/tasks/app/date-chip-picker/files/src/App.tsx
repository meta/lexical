import {HistoryExtension} from '@lexical/history';
import {ContentEditable} from '@lexical/react/LexicalContentEditable';
import {LexicalExtensionComposer} from '@lexical/react/LexicalExtensionComposer';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  defineExtension,
} from 'lexical';

import './index.css';
import {$createDateChipNode, DateChipNode} from './nodes/DateChipNode';

const postExtension = defineExtension({
  $initialEditorState: () => {
    $getRoot().append(
      $createParagraphNode().append(
        $createTextNode('The beta ships on '),
        $createDateChipNode('2001-03-04'),
        $createTextNode('.'),
      ),
    );
  },
  dependencies: [RichTextExtension, HistoryExtension],
  name: 'blog-post',
  namespace: 'blog-post',
  nodes: () => [DateChipNode],
  onError: (error: Error) => {
    throw error;
  },
});

export default function App() {
  return (
    <LexicalExtensionComposer extension={postExtension} contentEditable={null}>
      <ContentEditable aria-label="Post" className="post-input" />
    </LexicalExtensionComposer>
  );
}
