import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {COMMAND_PRIORITY_EDITOR} from 'lexical';
import {useEffect, useState} from 'react';

import {type ImageNode, OPEN_IMAGE_DETAILS_COMMAND} from './nodes/ImageNode';

interface Details {
  image: ImageNode;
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
        image => {
          setDetails({alt: image.getAlt(), caption: image.getCaption(), image});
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
      details.image.setAlt(details.alt).setCaption(details.caption);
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
