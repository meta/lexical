import {TabIndentationExtension} from '@lexical/extension';
import {HistoryExtension} from '@lexical/history';
import {
  $createListItemNode,
  $createListNode,
  ListExtension,
} from '@lexical/list';
import {ContentEditable} from '@lexical/react/LexicalContentEditable';
import {LexicalExtensionComposer} from '@lexical/react/LexicalExtensionComposer';
import {useExtensionSignalValue} from '@lexical/react/useExtensionSignalValue';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  defineExtension,
} from 'lexical';

import {AutocompleteExtension} from './autocomplete';

const notesExtension = defineExtension({
  $initialEditorState: () => {
    $getRoot().append(
      $createParagraphNode().append($createTextNode('Agenda for Monday')),
      $createListNode('bullet').append(
        $createListItemNode().append($createTextNode('Review the launch plan')),
        $createListItemNode().append($createTextNode('Ship the beta')),
      ),
    );
  },
  dependencies: [
    RichTextExtension,
    HistoryExtension,
    ListExtension,
    TabIndentationExtension,
    AutocompleteExtension,
  ],
  name: 'notes',
  namespace: 'notes',
  onError: (error: Error) => {
    throw error;
  },
});

/** Shows the suggestion for the word being typed, if there is one. */
function SuggestionHint() {
  const suggestion = useExtensionSignalValue(
    AutocompleteExtension,
    'suggestion',
  );
  return (
    <p className="suggestion-hint" aria-live="polite">
      {suggestion === null ? '' : `Suggestion: ${suggestion.word}`}
    </p>
  );
}

export default function App() {
  return (
    <LexicalExtensionComposer extension={notesExtension} contentEditable={null}>
      <ContentEditable aria-label="Notes" className="notes-input" />
      <SuggestionHint />
    </LexicalExtensionComposer>
  );
}
