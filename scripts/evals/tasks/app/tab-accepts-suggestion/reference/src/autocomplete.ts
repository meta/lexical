import {signal} from '@lexical/extension';
import {
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  COMMAND_PRIORITY_LOW,
  defineExtension,
  KEY_TAB_COMMAND,
  mergeRegister,
} from 'lexical';

/** The words the editor knows how to finish. */
const WORDS = [
  'agenda',
  'deadline',
  'meeting',
  'release',
  'retrospective',
  'review',
  'thanks',
  'tomorrow',
];

export interface Suggestion {
  /** The whole word. */
  word: string;
  /** What is left to type of it. */
  rest: string;
}

/**
 * How to finish the word that ends at the caret: a known word that starts
 * with its letters (3 or more). Null when there is none, or the selection is
 * not a caret at the end of a word.
 */
export function $suggestionAtCaret(): Suggestion | null {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) {
    return null;
  }
  const node = selection.anchor.getNode();
  if (!$isTextNode(node)) {
    return null;
  }
  const text = node.getTextContent();
  const offset = selection.anchor.offset;
  const typed = /[a-z]{3,}$/i.exec(text.slice(0, offset));
  if (typed === null || /^[a-z]/i.test(text.slice(offset))) {
    return null;
  }
  const prefix = typed[0].toLowerCase();
  const word = WORDS.find(
    known => known.startsWith(prefix) && known !== prefix,
  );
  return word === undefined ? null : {rest: word.slice(prefix.length), word};
}

/**
 * Keeps `suggestion` up to date with the word being typed, and accepts it on
 * Tab.
 */
export const AutocompleteExtension = defineExtension({
  build: () => ({suggestion: signal<Suggestion | null>(null)}),
  name: 'notes/autocomplete',
  register: (editor, _config, state) => {
    const {suggestion} = state.getOutput();
    return mergeRegister(
      editor.registerUpdateListener(({editorState}) => {
        suggestion.value = editorState.read(() => $suggestionAtCaret());
      }),
      editor.registerCommand(
        KEY_TAB_COMMAND,
        event => {
          const current = $suggestionAtCaret();
          const selection = $getSelection();
          if (
            current === null ||
            event.shiftKey ||
            !$isRangeSelection(selection)
          ) {
            return false;
          }
          event.preventDefault();
          selection.insertText(current.rest);
          return true;
        },
        COMMAND_PRIORITY_LOW,
      ),
    );
  },
});
