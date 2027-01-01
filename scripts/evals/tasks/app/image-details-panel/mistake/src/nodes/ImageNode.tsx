import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {
  $create,
  $getNodeByKey,
  createCommand,
  DecoratorNode,
  type LexicalCommand,
  type LexicalNode,
  type NodeKey,
  nodeSchema,
  stringValue,
  withField,
} from 'lexical';
import type {ReactNode} from 'react';

/** Opens the image details panel for this image. */
export const OPEN_IMAGE_DETAILS_COMMAND: LexicalCommand<ImageNode> =
  createCommand('OPEN_IMAGE_DETAILS_COMMAND');

const imageSchema = nodeSchema<ImageNode>()({
  alt: withField(stringValue(), {field: '__alt'}),
  caption: withField(stringValue(), {field: '__caption'}),
  src: withField(stringValue(), {field: '__src'}),
});

function ImageView({
  src,
  alt,
  caption,
  nodeKey,
}: {
  src: string;
  alt: string;
  caption: string;
  nodeKey: NodeKey;
}) {
  const [editor] = useLexicalComposerContext();
  return (
    <figure className="image">
      <img
        src={src}
        alt={alt}
        width={160}
        height={100}
        onClick={() => {
          const node = editor
            .getEditorState()
            .read(() => $getNodeByKey(nodeKey));
          if ($isImageNode(node)) {
            editor.dispatchCommand(OPEN_IMAGE_DETAILS_COMMAND, node);
          }
        }}
      />
      {caption !== '' && <figcaption>{caption}</figcaption>}
    </figure>
  );
}

/** A photo in the post, with its alt text and an optional caption. */
export class ImageNode extends DecoratorNode<ReactNode> {
  __src = '';
  __alt = '';
  __caption = '';

  $config() {
    return this.config('image', {extends: DecoratorNode, json: imageSchema});
  }

  createDOM(): HTMLElement {
    const element = document.createElement('div');
    element.className = 'image-block';
    return element;
  }

  updateDOM(): false {
    return false;
  }

  isInline(): false {
    return false;
  }

  getSrc(): string {
    return this.getLatest().__src;
  }

  setSrc(src: string): this {
    const self = this.getWritable();
    self.__src = src;
    return self;
  }

  getAlt(): string {
    return this.getLatest().__alt;
  }

  setAlt(alt: string): this {
    const self = this.getWritable();
    self.__alt = alt;
    return self;
  }

  getCaption(): string {
    return this.getLatest().__caption;
  }

  setCaption(caption: string): this {
    const self = this.getWritable();
    self.__caption = caption;
    return self;
  }

  decorate(): ReactNode {
    return (
      <ImageView
        src={this.__src}
        alt={this.__alt}
        caption={this.__caption}
        nodeKey={this.getKey()}
      />
    );
  }
}

export function $createImageNode(
  src: string,
  alt: string,
  caption = '',
): ImageNode {
  return $create(ImageNode).setSrc(src).setAlt(alt).setCaption(caption);
}

export function $isImageNode(
  node: LexicalNode | null | undefined,
): node is ImageNode {
  return node instanceof ImageNode;
}
