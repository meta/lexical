import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {
  $create,
  $getNodeByKey,
  DecoratorNode,
  type LexicalNode,
  type NodeKey,
  nodeSchema,
  stringValue,
  withField,
} from 'lexical';
import {type ReactNode, useState} from 'react';

/** Today, as a `YYYY-MM-DD` string in local time. */
export function today(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

/** Whether a `YYYY-MM-DD` date is before today. */
export function isPast(date: string): boolean {
  return date < today();
}

/** A `YYYY-MM-DD` date as readers see it, such as "Mar 4, 2001". */
export function formatDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, day ?? 1).toLocaleDateString(
    'en-US',
    {day: 'numeric', month: 'short', year: 'numeric'},
  );
}

function DateChip({date, nodeKey}: {date: string; nodeKey: NodeKey}) {
  const [editor] = useLexicalComposerContext();
  const [open, setOpen] = useState(false);
  return (
    <>
      <span className="date-chip-label" onClick={() => setOpen(!open)}>
        {formatDate(date)}
      </span>
      {open && (
        <span className="date-chip-popover" role="dialog">
          <input
            aria-label="Date"
            type="date"
            value={date}
            onChange={event => {
              const next = event.target.value;
              if (next === '') {
                return;
              }
              editor.update(() => {
                const node = $getNodeByKey(nodeKey);
                if ($isDateChipNode(node)) {
                  node.setDate(next);
                }
              });
            }}
          />
        </span>
      )}
    </>
  );
}

const dateChipSchema = nodeSchema<DateChipNode>()({
  date: withField(stringValue(), {field: '__date'}),
});

/** What a chip's element shows of its date. */
function renderDate(element: HTMLElement, date: string): void {
  element.className = isPast(date) ? 'date-chip date-chip-past' : 'date-chip';
  element.dataset.date = date;
}

/**
 * A date in the text of a post, shown as a chip. The chip is grey when the
 * date is in the past (see `.date-chip-past` in src/index.css).
 */
export class DateChipNode extends DecoratorNode<ReactNode> {
  /** The date, as `YYYY-MM-DD`. */
  __date = '';

  $config() {
    return this.config('date-chip', {
      extends: DecoratorNode,
      json: dateChipSchema,
    });
  }

  createDOM(): HTMLElement {
    const element = document.createElement('span');
    renderDate(element, this.__date);
    return element;
  }

  updateDOM(prevNode: this, element: HTMLElement): boolean {
    if (prevNode.__date !== this.__date) {
      renderDate(element, this.__date);
    }
    return false;
  }

  isInline(): true {
    return true;
  }

  getDate(): string {
    return this.getLatest().__date;
  }

  setDate(date: string): this {
    const self = this.getWritable();
    self.__date = date;
    return self;
  }

  getTextContent(): string {
    return formatDate(this.getDate());
  }

  decorate(): ReactNode {
    return <DateChip date={this.__date} nodeKey={this.getKey()} />;
  }
}

export function $createDateChipNode(date: string): DateChipNode {
  return $create(DateChipNode).setDate(date);
}

export function $isDateChipNode(
  node: LexicalNode | null | undefined,
): node is DateChipNode {
  return node instanceof DateChipNode;
}
