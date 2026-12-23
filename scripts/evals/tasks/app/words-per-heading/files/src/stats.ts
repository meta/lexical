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
  throw new Error('Not implemented yet');
}
