import {$createTextNode, $getRoot} from 'lexical';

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
    const text = node.getTextContent();
    const offsets: number[] = [];
    let index = text.indexOf(search);
    while (index !== -1) {
      offsets.push(index, index + search.length);
      index = text.indexOf(search, index + search.length);
    }
    if (offsets.length === 0) {
      continue;
    }
    // Split the matches out, then swap each for the replacement text with the
    // same formatting.
    for (const part of node.splitText(...offsets)) {
      if (part.getTextContent() === search) {
        part.replace(
          $createTextNode(replacement)
            .setFormat(part.getFormat())
            .setStyle(part.getStyle()),
        );
        count++;
      }
    }
  }
  return count;
}
