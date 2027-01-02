---
'lexical': patch
---

[fix] Detect Chrome and Firefox on Android in "Desktop site" mode as Android

Android browsers in "Desktop site" mode (the default on tablets) report a desktop Linux user agent, so Lexical's Android handling was off there and, for example, picking a Gboard suggestion inside a word deleted text after it (`it's took rge`). `IS_ANDROID` is now also true when `navigator.platform` is ARM Linux, the primary pointer is coarse (a touch screen) and the user agent names Chrome or Firefox; Desktop site mode does not change these. `IS_ANDROID_CHROME` follows it for Chromium browsers (Chrome, Samsung Internet), not for Firefox. Current Chrome (ChromeOS included) and Firefox 123+ report `Linux x86_64` on desktop Linux whatever the CPU, so outside Android only an older browser, or one whose platform is overridden, on an ARM Linux device with a touch screen as its primary pointer is detected as Android too; one with a mouse, and the WebKit ports of ARM Linux (`IS_SAFARI`), are unchanged.

Verify: in Chrome on Android with "Desktop site" on, `IS_ANDROID` and `IS_ANDROID_CHROME` are now true (in Firefox only `IS_ANDROID`) and `IS_SAFARI` stays false. Code that branches on these flags now takes its Android branch in that mode too.
