import type {LexicalEditor} from 'lexical';

/** The note as the text the server stores. */
export function saveNote(editor: LexicalEditor): string {
  return JSON.stringify(editor.getEditorState().toJSON());
}

/** Opens a note the server stored. */
export function openNote(editor: LexicalEditor, saved: string): void {
  editor.setEditorState(editor.parseEditorState(saved));
}
