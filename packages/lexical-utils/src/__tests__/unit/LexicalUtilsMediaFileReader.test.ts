/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// jsdom: Node has no FileReader.

import {isMimeType, mediaFileReader} from '@lexical/utils';
import {describe, expect, onTestFinished, test, vi} from 'vitest';

const png = new File(['a'], 'a.png', {type: 'image/png'});
const txt = new File(['b'], 'b.txt', {type: 'text/plain'});
const gif = new File(['c'], 'c.gif', {type: 'image/gif'});

describe('isMimeType', () => {
  test.for([
    {accepted: ['image/'], expected: true, file: png},
    {accepted: ['text/', 'image/'], expected: true, file: png},
    {accepted: ['image/', 'text/'], expected: true, file: png},
    {accepted: ['image/png'], expected: true, file: png},
    {accepted: ['image/'], expected: false, file: txt},
    // An accepted type matches the start of the type, not any part of it.
    {accepted: ['png'], expected: false, file: png},
    // A File lowercases its type, so only the accepted types can differ in case.
    {accepted: ['IMAGE/'], expected: false, file: png},
    {accepted: [], expected: false, file: png},
  ])('$file.type with $accepted is $expected', ({accepted, expected, file}) => {
    expect(isMimeType(file, accepted)).toBe(expected);
  });
});

describe('mediaFileReader', () => {
  test('reads the accepted files as data URLs in the order given', async () => {
    const results = await mediaFileReader([png, txt, gif], ['image/']);
    expect(results).toHaveLength(2);
    expect(results[0].file).toBe(png);
    expect(results[0].result).toBe('data:image/png;base64,YQ==');
    expect(results[1].file).toBe(gif);
    expect(results[1].result).toBe('data:image/gif;base64,Yw==');
  });

  test.for([
    {accepted: ['image/'], files: [], name: 'no files'},
    {accepted: ['image/'], files: [txt], name: 'no accepted files'},
    {accepted: [], files: [png], name: 'no accepted types'},
  ])('resolves to no results for $name', async ({accepted, files}) => {
    await expect(mediaFileReader(files, accepted)).resolves.toEqual([]);
  });

  test('rejects with the error event when a file cannot be read', async () => {
    const spy = vi
      .spyOn(FileReader.prototype, 'readAsDataURL')
      .mockImplementation(function (this: FileReader) {
        this.dispatchEvent(new ProgressEvent('error'));
      });
    onTestFinished(() => spy.mockRestore());
    await expect(mediaFileReader([png], ['image/'])).rejects.toMatchObject({
      type: 'error',
    });
  });
});
