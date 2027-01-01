import {$getState, $setState, createState, type LexicalNode} from 'lexical';

/**
 * The comment thread a run of text belongs to, if any. The editor highlights
 * commented text and shows its thread in the margin.
 */
export const commentIdState = createState('commentId', {
  parse: (value: unknown) => (typeof value === 'string' ? value : null),
});

export function $getCommentId(node: LexicalNode): string | null {
  return $getState(node, commentIdState);
}

export function $setCommentId<T extends LexicalNode>(
  node: T,
  id: string | null,
): T {
  return $setState(node, commentIdState, id);
}
