import {$getRoot} from 'lexical';

/**
 * Replaces every occurrence of `search` in the post with `replacement`, and
 * returns how many it replaced. Call it inside `editor.update()`.
 */
export function $replaceAll(search: string, replacement: string): number {
  if (search === '') {
    return 0;
  }
  let count = 0;
  for (const node of $getRoot().getAllTextNodes()) {
    const parts = node.getTextContent().split(search);
    if (parts.length > 1) {
      count += parts.length - 1;
      // Changing the text in place keeps everything else the node has: its
      // class, format, style and NodeState.
      node.setTextContent(parts.join(replacement));
    }
  }
  return count;
}
