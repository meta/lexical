/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {expect, onTestFinished, test, vi} from 'vitest';
import {commands} from 'vitest/browser';

/**
 * The test files that share a page also share its mouse, so a drag and drop
 * must not leave the browser believing that a button is still pressed.
 */
test('mouseDrag: a press after a drag and drop reports its pointerdown', async () => {
  const box = document.createElement('div');
  box.id = 'drag-and-drop';
  box.style.cssText = 'width:200px;height:100px';
  const item = document.createElement('div');
  item.draggable = true;
  item.textContent = 'drag me';
  item.style.cssText = 'width:60px;height:30px';
  box.append(item);
  document.body.append(box);
  onTestFinished(() => box.remove());
  const events: string[] = [];
  for (const type of ['dragstart', 'pointerdown', 'mousedown']) {
    box.addEventListener(type, () => {
      events.push(type);
    });
  }
  // Not every browser starts a drag and drop without data.
  item.addEventListener('dragstart', event => {
    if (event.dataTransfer !== null) {
      event.dataTransfer.setData('text/plain', 'dragged');
    }
  });
  box.addEventListener('dragover', event => event.preventDefault());
  const dropped = vi.fn((event: Event) => event.preventDefault());
  box.addEventListener('drop', dropped);

  await commands.mouseDrag(
    '#drag-and-drop',
    [
      [20, 15],
      [40, 25],
      [120, 70],
      [120, 70],
    ],
    {hold: 200},
  );
  await vi.waitFor(() => expect(dropped).toHaveBeenCalledOnce());
  expect(events).toEqual(['pointerdown', 'mousedown', 'dragstart']);

  events.length = 0;
  await commands.mouseDrag('#drag-and-drop', [[120, 70]]);
  expect(events).toEqual(['pointerdown', 'mousedown']);
});
