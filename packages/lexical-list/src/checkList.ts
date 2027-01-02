/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {Signal} from '@lexical/extension';

import {calculateZoomLevel} from '@lexical/utils';
import {
  $addUpdateTag,
  $findMatchingParent,
  $getNearestNodeFromDOMNode,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  COMMAND_PRIORITY_LOW,
  createCommand,
  type ElementNode,
  getActiveElement,
  getNearestEditorFromDOMNode,
  getParentElement,
  IS_FIREFOX,
  isHTMLElement,
  KEY_ARROW_DOWN_COMMAND,
  KEY_ARROW_LEFT_COMMAND,
  KEY_ARROW_UP_COMMAND,
  KEY_ESCAPE_COMMAND,
  KEY_SPACE_COMMAND,
  type LexicalCommand,
  type LexicalEditor,
  mergeRegister,
  type NodeKey,
  registerEventListener,
  registerEventListeners,
  SKIP_DOM_SELECTION_TAG,
  SKIP_SELECTION_FOCUS_TAG,
} from 'lexical';

import {
  $isListItemHead,
  CHECKBOX_CONTROL_ATTRIBUTE,
  getCheckboxControl,
} from './blockListItem';
import {$insertList} from './formatList';
import {
  $getTaskListItemChecked,
  $isListItemNode,
  $setTaskListItemChecked,
  type ListItemNode,
} from './LexicalListItemNode';
import {$isListNode} from './LexicalListNode';

// What a focused check list item's own key handlers use: Space toggles it,
// the vertical arrows move to the sibling item and keep the checkbox focused,
// Escape hands the focus back itself, and the left arrow is the one key that
// means either thing -- it is what moves the focus onto the checkbox, and
// pressing it again is what leaves the item -- so its handler decides rather
// than the listener below. The modifiers are here because pressing one on its
// own operates nothing at all.
const CHECKBOX_KEYS = new Set([
  ' ',
  'Alt',
  'ArrowDown',
  'ArrowLeft',
  'ArrowUp',
  'CapsLock',
  'Control',
  'Escape',
  'Meta',
  'Shift',
]);

export const INSERT_CHECK_LIST_COMMAND: LexicalCommand<void> = createCommand(
  'INSERT_CHECK_LIST_COMMAND',
);

/**
 * Registers the checklist plugin with the editor.
 * @param editor The LexicalEditor instance.
 * @param options Optional configuration.
 *   - disableTakeFocusOnClick: If true, clicking a checklist item will not focus the editor (useful for mobile).
 */
export function registerCheckList(
  editor: LexicalEditor,
  options?: {disableTakeFocusOnClick?: boolean | Signal<boolean>},
) {
  const disableTakeFocusOnClick =
    (options && options.disableTakeFocusOnClick) || false;
  const peekDisableTakeFocusOnClick =
    typeof disableTakeFocusOnClick === 'boolean'
      ? () => disableTakeFocusOnClick
      : disableTakeFocusOnClick.peek.bind(disableTakeFocusOnClick);

  // Mobile tap fix: the touchstart listener registered below calls
  // event.preventDefault() to keep the caret away from the marker. On iOS
  // Safari and Android Chrome that suppression also cancels the synthesized
  // click, so handleClick never runs and the checkbox cannot be toggled by
  // tap. We additionally listen for pointerup with pointerType === 'touch'
  // and run the same toggle logic, deduplicating against any click that
  // does fire on browsers where preventDefault doesn't suppress it.
  //
  // Dedup state is per-target: recorded as `__lexicalCheckListLastHandled`
  // on the target element, and written only by the touch pointerup path.
  // A global window would block tapping a second checkbox within 500ms of
  // toggling the first. The click path only reads the timestamp, so rapid
  // mouse clicks on the same desktop checkbox are not throttled — only the
  // synthesized click that follows a touch pointerup is absorbed.
  const DEDUP_WINDOW_MS = 500;
  const isWithinDedupWindow = (
    event: PointerEvent | MouseEvent | TouchEvent,
  ): boolean => {
    const target = event.target;
    if (!isHTMLElement(target)) {
      return false;
    }
    // @ts-ignore internal field
    const last = target.__lexicalCheckListLastHandled as number | undefined;
    return last !== undefined && event.timeStamp - last < DEDUP_WINDOW_MS;
  };
  const recordHandled = (event: PointerEvent | MouseEvent | TouchEvent) => {
    const target = event.target;
    if (isHTMLElement(target)) {
      // @ts-ignore internal field
      target.__lexicalCheckListLastHandled = event.timeStamp;
    }
  };
  const configHandleClick = (event: PointerEvent | MouseEvent | TouchEvent) => {
    if (isWithinDedupWindow(event)) {
      return;
    }
    handleClick(event, peekDisableTakeFocusOnClick());
  };
  // Where each touch went down. Only a tap toggles: a finger that moves more
  // than TAP_SLOP_PX along either axis before it lifts was a swipe, like
  // scrolling through the list, even when it started on a check mark. This is
  // the same test as core's tap detection. Touch pointers are captured by the
  // item they went down on, so that pointerup still reaches it.
  const TAP_SLOP_PX = 10;
  const touchStarts = new Map<number, {x: number; y: number}>();
  const recordTouchStart = (event: PointerEvent) => {
    if (event.pointerType === 'touch') {
      touchStarts.set(event.pointerId, {x: event.clientX, y: event.clientY});
    }
  };
  const configHandlePointerUp = (event: PointerEvent) => {
    if (event.pointerType !== 'touch') {
      return;
    }
    const start = touchStarts.get(event.pointerId);
    touchStarts.delete(event.pointerId);
    if (
      start !== undefined &&
      (Math.abs(event.clientX - start.x) > TAP_SLOP_PX ||
        Math.abs(event.clientY - start.y) > TAP_SLOP_PX)
    ) {
      return;
    }
    if (isWithinDedupWindow(event)) {
      return;
    }
    recordHandled(event);
    handleClick(event, peekDisableTakeFocusOnClick());
  };
  // What the last pointer press landed on, recorded in the capture-phase
  // handler that runs before the browser moves focus and consumed once the
  // gesture ends. A press on the item's content is the one that has to hand
  // focus back; a press on the check mark is how the plugin focuses the item
  // on purpose; and 'none' covers a click with no press behind it, which a
  // screen reader synthesizes on the focused item and which must not move
  // focus at all.
  let lastPress: 'checkMark' | 'content' | 'none' = 'none';
  // The press of the gesture that the last primary pointerup ended, kept for
  // the click that follows it: the pointerup consumes lastPress first. A
  // press on the item's content that is released over the check mark (eg. a
  // text selection dragged onto it) must not toggle the item (#4861).
  let releasedPress: 'checkMark' | 'content' | 'none' = 'none';
  const configHandleSelectDefaults = (
    event: PointerEvent | MouseEvent | TouchEvent,
  ) => {
    releasedPress = 'none';
    lastPress = handleSelectDefaults(event, peekDisableTakeFocusOnClick())
      ? 'checkMark'
      : 'content';
  };
  const returnFocusAfterPress = () => {
    const press = lastPress === 'none' ? releasedPress : lastPress;
    if (lastPress === 'content') {
      returnFocusToRoot(editor);
    }
    lastPress = 'none';
    return press;
  };
  return mergeRegister(
    editor.registerCommand(
      INSERT_CHECK_LIST_COMMAND,
      () => {
        $insertList('check');
        return true;
      },
      COMMAND_PRIORITY_LOW,
    ),
    editor.registerCommand(
      KEY_ARROW_DOWN_COMMAND,
      event => {
        return handleArrowUpOrDown(event, editor, false);
      },
      COMMAND_PRIORITY_LOW,
    ),
    editor.registerCommand(
      KEY_ARROW_UP_COMMAND,
      event => {
        return handleArrowUpOrDown(event, editor, true);
      },
      COMMAND_PRIORITY_LOW,
    ),
    editor.registerCommand(
      KEY_ESCAPE_COMMAND,
      () => {
        const activeItem = getActiveCheckListItem(editor);

        if (activeItem != null) {
          const rootElement = editor.getRootElement();

          if (rootElement != null) {
            rootElement.focus();
          }

          return true;
        }

        return false;
      },
      COMMAND_PRIORITY_LOW,
    ),
    editor.registerCommand(
      KEY_SPACE_COMMAND,
      event => {
        const activeItem = getActiveCheckListItem(editor);

        if (activeItem != null && editor.isEditable()) {
          editor.update(() => {
            const listItemNode = $getNearestNodeFromDOMNode(activeItem);

            if ($isListItemNode(listItemNode)) {
              event.preventDefault();
              $toggleTaskListItem(listItemNode);
            }
          });
          return true;
        }

        return false;
      },
      COMMAND_PRIORITY_LOW,
    ),
    editor.registerCommand(
      KEY_ARROW_LEFT_COMMAND,
      event => {
        // The checkbox holds the focus already, so this arrow is the caret
        // moving rather than the checkbox being reached: back through the
        // label, or out of the item altogether when the caret is at its
        // start. Either way the editing host takes the focus back and the
        // caret moves as it normally would.
        if (getActiveCheckListItem(editor) !== null) {
          returnFocusToRoot(editor);
          return false;
        }

        return editor.read('latest', () => {
          const selection = $getSelection();

          if ($isRangeSelection(selection) && selection.isCollapsed()) {
            const {anchor} = selection;
            const isElement = anchor.type === 'element';

            if (isElement || anchor.offset === 0) {
              const anchorNode = anchor.getNode();
              const block = $findMatchingParent(
                anchorNode,
                node => $isElementNode(node) && !node.isInline(),
              );
              // The head of an item that holds blocks is the item's line.
              const elementNode = $isListItemHead(block)
                ? block.getParent()
                : block;
              if ($isListItemNode(elementNode)) {
                const parent = elementNode.getParent();
                if (
                  $isListNode(parent) &&
                  // A check list item, or a task item of a bullet or number list
                  $getTaskListItemChecked(elementNode) !== undefined &&
                  (isElement || elementNode.getFirstDescendant() === anchorNode)
                ) {
                  const domNode = editor.getElementByKey(elementNode.__key);

                  // getActiveElement rather than document.activeElement, which
                  // reports the shadow host in a shadow root (so this would
                  // otherwise always re-focus and swallow the arrow key).
                  const checkbox =
                    domNode == null
                      ? null
                      : getCheckboxControl(domNode) || domNode;
                  if (
                    checkbox != null &&
                    getActiveElement(checkbox) !== checkbox
                  ) {
                    checkbox.focus();
                    event.preventDefault();
                    return true;
                  }
                }
              }
            }
          }

          return false;
        });
      },
      COMMAND_PRIORITY_LOW,
    ),

    editor.registerRootListener(rootElement => {
      if (rootElement !== null) {
        return mergeRegister(
          registerEventListeners(rootElement, {
            // Whichever of the two runs first consumes the press, before the
            // toggle it wraps focuses the item again for a check mark press.
            // pointerup also covers a gesture that never produces a click,
            // such as a right click opening the context menu.
            click: event => {
              const press = returnFocusAfterPress();
              releasedPress = 'none';
              if (press !== 'content') {
                configHandleClick(event);
              }
            },
            pointerup: event => {
              const press = returnFocusAfterPress();
              // A secondary button's release is followed by no click.
              releasedPress = event.button === 0 ? press : 'none';
              if (press !== 'content') {
                configHandlePointerUp(event);
              }
            },
          }),
          // Use capture so we run before other listeners that might move focus.
          // Some browsers / integrations still generate mousedown events as well
          // as pointerdown, so handle both.
          registerEventListeners(
            rootElement,
            {
              // Entering text moves the caret, which Chrome and Safari also
              // treat as handing focus back to the editing host. Capture so
              // the focus is right before the editor handles the input.
              beforeinput: () => returnFocusToRoot(editor),
              // Correcting the focus as soon as the browser moves it, rather
              // than waiting for the release, keeps the item from holding it
              // for the length of the press. Only Firefox: Chrome and Safari
              // hand the focus back themselves as part of placing the caret,
              // and stepping in before they do puts the caret at the start of
              // the item instead. A press on an item that already holds the
              // focus moves no focus at all and so arrives at neither of
              // these, which is what the release below is still there for.
              focusin: () => {
                if (IS_FIREFOX && lastPress === 'content') {
                  returnFocusToRoot(editor);
                }
              },
              // Every other key is the text being operated rather than the
              // checkbox, the caret-moving arrows above all: the caret leaves
              // the check mark behind, so the focus has to follow it. Text
              // entry arrives here too, but not all of it comes from a key,
              // which is why beforeinput covers that separately. A Space is
              // text too while the caret is in another block, as it is after
              // a click on a check mark.
              keydown: event => {
                if (
                  !CHECKBOX_KEYS.has(event.key) ||
                  (event.key === ' ' && isSelectionOutsideActiveItem(editor))
                ) {
                  returnFocusToRoot(editor);
                }
              },
              mousedown: configHandleSelectDefaults,
              pointercancel: event => {
                touchStarts.delete(event.pointerId);
                // No release or click follows a cancelled press, so it must
                // not veto a later click that has no press of its own.
                lastPress = releasedPress = 'none';
              },
              pointerdown: event => {
                recordTouchStart(event);
                configHandleSelectDefaults(event);
              },
            },
            {capture: true},
          ),
          // Intercept touchstart to stop the mobile browser from placing the
          // caret and opening the keyboard when tapping the checklist marker.
          // passive:false lets the handler call preventDefault, so it needs its
          // own options and can't share the capture-only group above.
          registerEventListener(
            rootElement,
            'touchstart',
            configHandleSelectDefaults,
            {
              capture: true,
              passive: false,
            },
          ),
        );
      }
    }),
  );
}

function handleCheckItemEvent(
  event: PointerEvent | MouseEvent | TouchEvent,
  callback: () => void,
) {
  const target = event.target;

  if (!isHTMLElement(target)) {
    return;
  }

  // The checkbox control of an item that holds blocks: a press on it is a
  // press on the check mark.
  if (target.hasAttribute(CHECKBOX_CONTROL_ATTRIBUTE)) {
    const li = getParentElement(target);
    if (li !== null && isCheckListItem(li)) {
      callback();
    }
    return;
  }

  // Ignore clicks on LI that have nested lists
  const firstChild = target.firstChild;

  if (
    isHTMLElement(firstChild) &&
    (firstChild.tagName === 'UL' || firstChild.tagName === 'OL')
  ) {
    return;
  }

  if (!isCheckListItem(target) || getCheckboxControl(target) !== null) {
    // An item with a checkbox control of its own toggles from the control
    // only.
    return;
  }
  let clientX: number | null = null;
  let pointerType: string | null = null;

  if ('clientX' in event) {
    clientX = event.clientX;
  } else if ('touches' in event) {
    const touches = event.touches;
    if (touches.length > 0) {
      clientX = touches[0].clientX;
      pointerType = 'touch';
    }
  }

  // If we couldn't resolve a clientX (unexpected input), bail out.
  if (clientX == null) {
    return;
  }

  const rect = target.getBoundingClientRect();
  const zoom = calculateZoomLevel(target);
  const clientXInPixels = clientX / zoom;

  // Use getComputedStyle if available, otherwise fallback to 0px width
  const targetView = target.ownerDocument.defaultView;
  const beforeStyles = targetView
    ? targetView.getComputedStyle(target, '::before')
    : ({width: '0px'} as CSSStyleDeclaration);
  const beforeWidthInPixels = parseFloat(beforeStyles.width);

  // Make click area slightly larger for touch devices to improve accessibility
  // Determine whether this is a touch event; some environments may supply
  // pointerType on PointerEvent while touch events use the `touches` API above.
  const isTouchEvent =
    pointerType === 'touch' ||
    ('pointerType' in event && event.pointerType === 'touch');
  const clickAreaPadding = isTouchEvent ? 32 : 0; // Add 32px padding for touch events

  if (
    target.dir === 'rtl'
      ? clientXInPixels < rect.right + clickAreaPadding &&
        clientXInPixels > rect.right - beforeWidthInPixels - clickAreaPadding
      : clientXInPixels > rect.left - clickAreaPadding &&
        clientXInPixels < rect.left + beforeWidthInPixels + clickAreaPadding
  ) {
    callback();
  }
}

function handleClick(
  event: PointerEvent | MouseEvent | TouchEvent,
  disableFocusOnClick: boolean,
) {
  handleCheckItemEvent(event, () => {
    if (isHTMLElement(event.target)) {
      const domNode = event.target;
      const editor = getNearestEditorFromDOMNode(domNode);

      if (editor != null && editor.isEditable()) {
        editor.update(() => {
          const node = $getNearestNodeFromDOMNode(domNode);

          if ($isListItemNode(node)) {
            if (disableFocusOnClick) {
              $addUpdateTag(SKIP_SELECTION_FOCUS_TAG);
              $addUpdateTag(SKIP_DOM_SELECTION_TAG);
            } else {
              focusCheckbox(domNode);
            }
            $toggleTaskListItem(node);
          }
        });
      }
    }
  });
}

/**
 * Prevents default focus switch behavior
 *
 * @param event might be of type PointerEvent, MouseEvent, or TouchEvent, hence the generic Event type
 *
 */
function handleSelectDefaults(
  event: PointerEvent | MouseEvent | TouchEvent,
  disableTakeFocusOnClick: boolean,
): boolean {
  let isCheckMarkPress = false;

  handleCheckItemEvent(event, () => {
    isCheckMarkPress = true;
    // Prevents caret moving when clicking on check mark.
    event.preventDefault();
    if (disableTakeFocusOnClick) {
      event.stopPropagation();
    }
  });

  return isCheckMarkPress;
}

// A check list item carries tabIndex="-1" so the plugin can hand it focus for
// its checkbox role, which also makes it the nearest focusable ancestor of the
// caret. Pressing the mouse in the item's text therefore focuses the item, and
// a focused item is what the key handlers read as "the checkbox is what the
// keyboard is operating", so Space toggled the item instead of typing a space
// (#4680). Chrome and Safari hand focus back to the root once they are done
// with the press; this does the same in every browser, at the end of the
// gesture so the press has finished placing the caret first.
function returnFocusToRoot(editor: LexicalEditor): void {
  const rootElement = editor.getRootElement();
  const activeElement = rootElement ? getActiveElement(rootElement) : null;

  if (
    rootElement !== null &&
    isHTMLElement(activeElement) &&
    getCheckListItemOfCheckbox(activeElement) !== null
  ) {
    rootElement.focus({preventScroll: true});
  }
}

/**
 * Ticks or unticks an item with a checkbox: an item of a check list, or a task
 * item of a bullet or number list.
 */
function $toggleTaskListItem(listItem: ListItemNode): void {
  const parent = listItem.getParent();
  if ($isListNode(parent) && parent.getListType() === 'check') {
    // As before, so a ListItemNode subclass that overrides toggleChecked()
    // still sees the toggle.
    listItem.toggleChecked();
  } else {
    $setTaskListItemChecked(listItem, !$getTaskListItemChecked(listItem));
  }
}

/**
 * Whether `dom` is an item with a checkbox: an item of a check list, or a task
 * item in any other list, which gets `aria-checked` the same way.
 */
function isCheckListItem(dom: HTMLElement): boolean {
  const parentNode = dom.parentNode;

  return (
    dom.tagName === 'LI' &&
    parentNode != null &&
    // @ts-ignore internal field
    (parentNode.__lexicalListType === 'check' ||
      dom.hasAttribute('aria-checked') ||
      getCheckboxControl(dom) !== null)
  );
}

/**
 * The item whose checkbox `dom` is: the item itself, or the item of a
 * checkbox control (an item that holds blocks), or null.
 */
function getCheckListItemOfCheckbox(dom: HTMLElement): HTMLElement | null {
  if (dom.hasAttribute(CHECKBOX_CONTROL_ATTRIBUTE)) {
    const li = getParentElement(dom);
    return li !== null && isCheckListItem(li) ? li : null;
  }
  return isCheckListItem(dom) ? dom : null;
}

/** Focuses an item's checkbox: its control where it has one, else the item. */
function focusCheckbox(dom: HTMLElement): void {
  const li = getCheckListItemOfCheckbox(dom) || dom;
  (getCheckboxControl(li) || li).focus();
}

// A click on a check mark focuses its item but leaves the selection where it
// was, often in another block. Space then belongs to that selection, not to
// the item. This turns on where the selection is, not on how the item got the
// focus: focus moved onto the item without moving the selection, for example
// by assistive technology, also leaves Space to the selection. Both ends are
// checked, so a selection that reaches into the item from either direction
// gets the same answer.
function isSelectionOutsideActiveItem(editor: LexicalEditor): boolean {
  const activeItem = getActiveCheckListItem(editor);

  if (activeItem === null) {
    return false;
  }

  return editor.read('latest', () => {
    const item = $getNearestNodeFromDOMNode(activeItem);
    const selection = $getSelection();

    if (!$isListItemNode(item) || !$isRangeSelection(selection)) {
      return false;
    }

    return [selection.anchor, selection.focus].some(point => {
      const node = point.getNode();
      return !node.is(item) && !item.isParentOf(node);
    });
  });
}

function getActiveCheckListItem(editor: LexicalEditor): HTMLElement | null {
  // getActiveElement scoped to the editor's root rather than
  // document.activeElement, which reports the shadow host when the editor is
  // in a shadow root (so the focused <li> would otherwise be invisible here).
  const rootElement = editor.getRootElement();
  const activeElement = rootElement ? getActiveElement(rootElement) : null;

  return isHTMLElement(activeElement)
    ? getCheckListItemOfCheckbox(activeElement)
    : null;
}

function findCheckListItemSibling(
  node: ListItemNode,
  backward: boolean,
): ListItemNode | null {
  let sibling = backward ? node.getPreviousSibling() : node.getNextSibling();
  let parent: ElementNode | null = node;

  // Going up in a tree to get non-null sibling
  while (sibling == null && $isListItemNode(parent)) {
    // Get li -> parent ul/ol -> parent li
    parent = parent.getParentOrThrow().getParent();

    if (parent != null) {
      sibling = backward
        ? parent.getPreviousSibling()
        : parent.getNextSibling();
    }
  }

  // Going down in a tree to get first non-nested list item
  while ($isListItemNode(sibling)) {
    const firstChild = backward
      ? sibling.getLastChild()
      : sibling.getFirstChild();

    if (!$isListNode(firstChild)) {
      return sibling;
    }

    sibling = backward ? firstChild.getLastChild() : firstChild.getFirstChild();
  }

  return null;
}

function handleArrowUpOrDown(
  event: KeyboardEvent,
  editor: LexicalEditor,
  backward: boolean,
) {
  const activeItem = getActiveCheckListItem(editor);

  if (activeItem != null) {
    let nextItemKey: null | NodeKey = null;

    editor.update(
      () => {
        const listItem = $getNearestNodeFromDOMNode(activeItem);

        if (!$isListItemNode(listItem)) {
          return;
        }

        const nextListItem = findCheckListItemSibling(listItem, backward);

        if (nextListItem != null) {
          nextListItem.selectStart();

          if (editor.getElementByKey(nextListItem.__key) != null) {
            event.preventDefault();
            nextItemKey = nextListItem.__key;
          }
        }
      },
      {
        // The focus has to land after the reconciler has moved the selection
        // onto the next item, which is what onUpdate is for. The element is
        // resolved from the key here rather than captured above, so a
        // reconciliation that replaced it is followed to the current one.
        onUpdate: () => {
          const dom =
            nextItemKey === null ? null : editor.getElementByKey(nextItemKey);

          if (dom != null) {
            focusCheckbox(dom);
          }
        },
      },
    );
  }

  return false;
}
