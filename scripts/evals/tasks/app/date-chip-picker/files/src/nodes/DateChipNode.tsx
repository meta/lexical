import {
  $create,
  DecoratorNode,
  type LexicalNode,
  nodeSchema,
  stringValue,
  withField,
} from 'lexical';
import type {ReactNode} from 'react';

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

function DateChip({date}: {date: string}) {
  return <span className="date-chip-label">{formatDate(date)}</span>;
}

const dateChipSchema = nodeSchema<DateChipNode>()({
  date: withField(stringValue(), {field: '__date'}),
});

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
    element.className = isPast(this.__date)
      ? 'date-chip date-chip-past'
      : 'date-chip';
    element.dataset.date = this.__date;
    return element;
  }

  updateDOM(): boolean {
    return false;
  }

  isInline(): true {
    return true;
  }

  getDate(): string {
    return this.getLatest().__date;
  }

  getTextContent(): string {
    return formatDate(this.getDate());
  }

  decorate(): ReactNode {
    return <DateChip date={this.__date} />;
  }
}

export function $createDateChipNode(date: string): DateChipNode {
  const node = $create(DateChipNode);
  // A node made in this update is writable.
  node.__date = date;
  return node;
}

export function $isDateChipNode(
  node: LexicalNode | null | undefined,
): node is DateChipNode {
  return node instanceof DateChipNode;
}
