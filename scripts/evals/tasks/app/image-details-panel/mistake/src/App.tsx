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

import ImagePanel from './ImagePanel';
import {$createImageNode, ImageNode} from './nodes/ImageNode';
import {BICYCLE, LAKE} from './photos';
import Toolbar from './Toolbar';

const blogExtension = defineExtension({
  $initialEditorState: () => {
    $getRoot().append(
      $createParagraphNode().append(
        $createTextNode('Our trip to the mountains.'),
      ),
      $createImageNode(BICYCLE, 'A red bicycle', 'Day one'),
      $createParagraphNode().append(
        $createTextNode('Then we hiked to the lake.'),
      ),
      $createImageNode(LAKE, 'A mountain lake'),
      $createParagraphNode(),
    );
  },
  dependencies: [RichTextExtension, HistoryExtension],
  name: 'blog',
  namespace: 'blog',
  nodes: () => [ImageNode],
  onError: (error: Error) => {
    throw error;
  },
});

export default function App() {
  return (
    <LexicalExtensionComposer extension={blogExtension} contentEditable={null}>
      <Toolbar />
      <ContentEditable aria-label="Post" className="post" />
      <ImagePanel />
    </LexicalExtensionComposer>
  );
}
