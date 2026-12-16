import {CodeNode} from '@lexical/code';

/**
 * Our code block: a CodeNode that the notes app renders as a snippet card.
 * It replaces CodeNode in the editor (see editor.ts).
 */
export class SnippetNode extends CodeNode {
  $config() {
    return this.config('snippet', {extends: CodeNode});
  }
}
