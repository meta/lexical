import {ContentEditable} from '@lexical/react/LexicalContentEditable';
import {LexicalExtensionComposer} from '@lexical/react/LexicalExtensionComposer';

import {NotesExtension} from './editor';

export default function App() {
  return (
    <LexicalExtensionComposer extension={NotesExtension} contentEditable={null}>
      <ContentEditable aria-label="Note" className="note" />
    </LexicalExtensionComposer>
  );
}
