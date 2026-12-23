import {buildEditorFromExtensions, defineExtension} from '@lexical/extension';
import {RichTextExtension} from '@lexical/rich-text';

import {HashtagNode} from './nodes/HashtagNode';

export const BlogExtension = defineExtension({
  dependencies: [RichTextExtension],
  name: 'blog',
  nodes: () => [HashtagNode],
  onError: (error: Error) => {
    throw error;
  },
});

export function createBlogEditor() {
  return buildEditorFromExtensions(BlogExtension);
}
