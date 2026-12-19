import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {$getNodeByKey, COMMAND_PRIORITY_EDITOR, type NodeKey} from 'lexical';
import {useEffect, useState} from 'react';

import {$isImageNode, OPEN_IMAGE_DETAILS_COMMAND} from './nodes/ImageNode';

interface Details {
  /** The image's key: the node itself changes with every edit. */
  key: NodeKey;
  alt: string;
  caption: string;
}

/** A side panel to edit the alt text and caption of the image clicked. */
export default function ImagePanel() {
  const [editor] = useLexicalComposerContext();
  const [details, setDetails] = useState<Details | null>(null);
  useEffect(
    () =>
      editor.registerCommand(
        OPEN_IMAGE_DETAILS_COMMAND,
        key => {
          const node = $getNodeByKey(key);
          if ($isImageNode(node)) {
            setDetails({alt: node.getAlt(), caption: node.getCaption(), key});
          }
          return true;
        },
        COMMAND_PRIORITY_EDITOR,
      ),
    [editor],
  );
  if (details === null) {
    return null;
  }
  const save = () => {
    editor.update(() => {
      // The image may have been deleted since the panel opened.
      const node = $getNodeByKey(details.key);
      if ($isImageNode(node)) {
        node.setAlt(details.alt).setCaption(details.caption);
      }
    });
  };
  return (
    <aside aria-label="Image details">
      <label>
        Alt text
        <input
          value={details.alt}
          onChange={event => setDetails({...details, alt: event.target.value})}
        />
      </label>
      <label>
        Caption
        <input
          value={details.caption}
          onChange={event =>
            setDetails({...details, caption: event.target.value})
          }
        />
      </label>
      <button type="button" onClick={save}>
        Save
      </button>
    </aside>
  );
}
