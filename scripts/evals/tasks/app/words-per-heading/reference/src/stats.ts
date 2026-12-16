import {$isCodeNode} from '@lexical/code';
import {$isHeadingNode} from '@lexical/rich-text';
import {$getRoot} from 'lexical';

export interface HeadingWords {
  /** The heading's text. */
  heading: string;
  /** The words in the content after the heading, up to the next heading. */
  words: number;
}

/**
 * Words per heading in the current editor state. Call it inside
 * `editor.read()` or `editor.update()`.
 */
export function $wordsPerHeading(): HeadingWords[] {
  const result: HeadingWords[] = [];
  let current: HeadingWords | null = null;
  for (const child of $getRoot().getChildren()) {
    if ($isHeadingNode(child)) {
      current = {heading: child.getTextContent(), words: 0};
      result.push(current);
    } else if (current !== null && !$isCodeNode(child)) {
      current.words += child
        .getTextContent()
        .split(/\s+/)
        .filter(word => word !== '').length;
    }
  }
  return result;
}
