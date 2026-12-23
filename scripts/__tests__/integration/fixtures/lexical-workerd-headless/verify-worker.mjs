/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Run the bundle bundle.mjs produced in workerd. workerd implements node:vm
// without contexts, so this fails if withDOM creates a happy-dom window (or a
// child frame window) that needs one, and it fails with the browser build's
// "without a global window" invariant if the workerd condition does not
// select the happy-dom build.
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Miniflare} from 'miniflare';

const dir = path.dirname(fileURLToPath(import.meta.url));
const scriptPath = path.join(dir, 'out', 'worker.js');

const mf = new Miniflare({
  compatibilityDate: '2026-07-01',
  compatibilityFlags: ['nodejs_compat'],
  modules: true,
  script: fs.readFileSync(scriptPath, 'utf8'),
  scriptPath,
});
try {
  for (let i = 0; i < 2; i++) {
    const response = await mf.dispatchFetch('http://localhost/', {
      // happy-dom loads an iframe with srcdoc into a child frame, which must
      // not need a node:vm context either
      body: '<p>Hello <b>bold</b> <i>world</i></p><iframe srcdoc="<p>x</p>"></iframe>',
      method: 'POST',
    });
    const text = await response.text();
    assert.strictEqual(response.status, 200, text);
    assert.deepStrictEqual(JSON.parse(text), {
      output:
        '<p><span style="white-space: pre-wrap;">Hello </span><b><strong style="white-space: pre-wrap;">bold</strong></b><span style="white-space: pre-wrap;"> </span><i><em style="white-space: pre-wrap;">world</em></i></p>',
      windowAfter: false,
    });
  }
} finally {
  await mf.dispose();
}
console.log('OK');
