import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {$getRoot, REDO_COMMAND, UNDO_COMMAND} from 'lexical';

import {$createImageNode} from './nodes/ImageNode';
import {NEW_PHOTO} from './photos';

export default function Toolbar() {
  const [editor] = useLexicalComposerContext();
  const insertImage = () => {
    editor.update(() => {
      $getRoot().append($createImageNode(NEW_PHOTO, 'A new photo'));
    });
  };
  return (
    <div role="toolbar" aria-label="Post tools">
      <button type="button" onClick={insertImage}>
        Insert image
      </button>
      <button
        type="button"
        onClick={() => editor.dispatchCommand(UNDO_COMMAND, undefined)}>
        Undo
      </button>
      <button
        type="button"
        onClick={() => editor.dispatchCommand(REDO_COMMAND, undefined)}>
        Redo
      </button>
    </div>
  );
}
