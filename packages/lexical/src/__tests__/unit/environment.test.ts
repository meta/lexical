/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

/**
 * Tests iOS and iPadOS detection, including iPadOS environments that expose
 * a desktop-class Macintosh user agent.
 *
 * environment.ts computes its exports at module load time, so each test
 * overrides navigator values, resets the module registry, and re-imports the
 * module.
 */

import {afterEach, describe, expect, test, vi} from 'vitest';

const IPHONE_USER_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) ' +
  'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 ' +
  'Mobile/15E148 Safari/604.1';

const IPAD_USER_AGENT =
  'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) ' +
  'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 ' +
  'Mobile/15E148 Safari/604.1';

const MACINTOSH_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ' +
  'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 ' +
  'Safari/605.1.15';

const WINDOWS_TOUCH_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ' +
  'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 ' +
  'Safari/537.36';

function setNavigator(userAgent: string, maxTouchPoints: number): void {
  Object.defineProperty(navigator, 'userAgent', {
    configurable: true,
    get: () => userAgent,
  });
  Object.defineProperty(navigator, 'maxTouchPoints', {
    configurable: true,
    get: () => maxTouchPoints,
  });
}

// Remove the own properties installed by setNavigator so lookups fall back
// to the navigator prototype or other values provided by the test environment.
function resetNavigator(): void {
  Reflect.deleteProperty(navigator, 'userAgent');
  Reflect.deleteProperty(navigator, 'maxTouchPoints');
}

async function getIsIOS(
  userAgent: string,
  maxTouchPoints: number,
): Promise<boolean> {
  setNavigator(userAgent, maxTouchPoints);
  vi.resetModules();

  const {IS_IOS} = await import('../../environment');

  return IS_IOS;
}

afterEach(() => {
  resetNavigator();
  vi.resetModules();
});

describe('IS_IOS', () => {
  test.each([
    {
      expected: true,
      maxTouchPoints: 5,
      name: 'iPhone user agent',
      userAgent: IPHONE_USER_AGENT,
    },
    {
      expected: true,
      maxTouchPoints: 5,
      name: 'iPad user agent',
      userAgent: IPAD_USER_AGENT,
    },
    {
      expected: true,
      maxTouchPoints: 5,
      name: 'iPadOS desktop-class Macintosh user agent with multi-touch',
      userAgent: MACINTOSH_USER_AGENT,
    },
    {
      expected: true,
      maxTouchPoints: 2,
      name: 'Macintosh user agent at the multi-touch boundary',
      userAgent: MACINTOSH_USER_AGENT,
    },
    {
      expected: false,
      maxTouchPoints: 1,
      name: 'Macintosh user agent without multi-touch',
      userAgent: MACINTOSH_USER_AGENT,
    },
    {
      expected: false,
      maxTouchPoints: 0,
      name: 'macOS user agent without touch support',
      userAgent: MACINTOSH_USER_AGENT,
    },
    {
      expected: false,
      maxTouchPoints: 10,
      name: 'non-Apple touch device',
      userAgent: WINDOWS_TOUCH_USER_AGENT,
    },
  ])(
    'returns $expected for $name',
    async ({expected, maxTouchPoints, userAgent}) => {
      await expect(getIsIOS(userAgent, maxTouchPoints)).resolves.toBe(expected);
    },
  );
});

// User agents and navigator.platform values read on real devices
// (2026-12-14). In "Desktop site" mode the Android browsers report a desktop
// Linux user agent but keep their ARM navigator.platform.
const ANDROID_CHROME_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36';

const ANDROID_CHROME_DESKTOP_SITE_USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';

const SAMSUNG_INTERNET_DESKTOP_SITE_USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) SamsungBrowser/31.0 Chrome/148.0.0.0 Safari/537.36';

const ANDROID_FIREFOX_DESKTOP_SITE_USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0';

const LINUX_WEBKIT_USER_AGENT =
  'Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/605.1.15 ' +
  '(KHTML, like Gecko) Version/18.0 Safari/605.1.15';

async function getAndroidFlags(
  userAgent: string,
  platform: string,
  coarsePointer: boolean | null,
): Promise<{
  IS_ANDROID: boolean;
  IS_ANDROID_CHROME: boolean;
  IS_SAFARI: boolean;
}> {
  setNavigator(userAgent, coarsePointer === true ? 5 : 0);
  Object.defineProperty(navigator, 'platform', {
    configurable: true,
    get: () => platform,
  });
  // null: a DOM without matchMedia (jsdom has none).
  if (coarsePointer !== null) {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({
        matches: query === '(pointer: coarse)' && coarsePointer,
      }),
    });
  }
  vi.resetModules();

  const {IS_ANDROID, IS_ANDROID_CHROME, IS_SAFARI} =
    await import('../../environment');

  return {IS_ANDROID, IS_ANDROID_CHROME, IS_SAFARI};
}

describe('IS_ANDROID', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'platform');
    Reflect.deleteProperty(window, 'matchMedia');
  });

  test.each([
    {
      android: true,
      chrome: true,
      coarse: true,
      name: 'Android Chrome',
      platform: 'Linux armv81',
      userAgent: ANDROID_CHROME_USER_AGENT,
    },
    {
      android: true,
      chrome: true,
      coarse: true,
      name: 'Android Chrome in Desktop site mode',
      platform: 'Linux armv81',
      userAgent: ANDROID_CHROME_DESKTOP_SITE_USER_AGENT,
    },
    {
      android: true,
      chrome: true,
      coarse: true,
      name: 'Samsung Internet in Desktop site mode',
      platform: 'Linux armv81',
      userAgent: SAMSUNG_INTERNET_DESKTOP_SITE_USER_AGENT,
    },
    {
      android: true,
      chrome: false,
      coarse: true,
      name: 'Firefox for Android in Desktop site mode',
      platform: 'Linux armv81',
      userAgent: ANDROID_FIREFOX_DESKTOP_SITE_USER_AGENT,
    },
    {
      android: true,
      chrome: true,
      coarse: true,
      name: 'an ARM64 Android tablet in Desktop site mode',
      platform: 'Linux aarch64',
      userAgent: ANDROID_CHROME_DESKTOP_SITE_USER_AGENT,
    },
    {
      android: false,
      chrome: false,
      coarse: false,
      name: 'ARM64 Linux desktop with a mouse',
      platform: 'Linux aarch64',
      safari: true,
      userAgent: LINUX_WEBKIT_USER_AGENT,
    },
    {
      android: false,
      chrome: false,
      coarse: false,
      name: 'x86-64 Linux desktop',
      platform: 'Linux x86_64',
      userAgent: ANDROID_CHROME_DESKTOP_SITE_USER_AGENT,
    },
    {
      android: false,
      chrome: false,
      coarse: true,
      name: 'x86-64 Linux with a touch screen',
      platform: 'Linux x86_64',
      userAgent: ANDROID_CHROME_DESKTOP_SITE_USER_AGENT,
    },
    {
      android: false,
      chrome: false,
      coarse: false,
      name: 'Windows',
      platform: 'Win32',
      userAgent: WINDOWS_TOUCH_USER_AGENT,
    },
    {
      android: false,
      chrome: false,
      coarse: true,
      name: 'iPhone',
      platform: 'iPhone',
      safari: true,
      userAgent: IPHONE_USER_AGENT,
    },
    {
      android: false,
      chrome: false,
      coarse: false,
      name: 'ARM64 Linux Firefox with a mouse',
      platform: 'Linux aarch64',
      userAgent: ANDROID_FIREFOX_DESKTOP_SITE_USER_AGENT,
    },
    {
      android: false,
      chrome: false,
      coarse: true,
      name: 'ARM64 Linux WebKit with a touch screen',
      platform: 'Linux aarch64',
      safari: true,
      userAgent: LINUX_WEBKIT_USER_AGENT,
    },
    {
      android: false,
      chrome: false,
      coarse: null,
      name: 'an ARM Linux platform without matchMedia',
      platform: 'Linux armv81',
      userAgent: ANDROID_CHROME_DESKTOP_SITE_USER_AGENT,
    },
    {
      android: true,
      chrome: true,
      coarse: null,
      name: 'an Android user agent without matchMedia',
      platform: 'Linux armv81',
      userAgent: ANDROID_CHROME_USER_AGENT,
    },
  ])(
    'returns $android for $name',
    async ({android, chrome, coarse, platform, safari = false, userAgent}) => {
      await expect(
        getAndroidFlags(userAgent, platform, coarse),
      ).resolves.toEqual({
        IS_ANDROID: android,
        IS_ANDROID_CHROME: chrome,
        IS_SAFARI: safari,
      });
    },
  );
});
