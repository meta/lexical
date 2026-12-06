---
id: error-handling
title: Error Handling
---

Lexical reports different failures at different layers. A small amount of
handling at the editor and React boundaries makes it possible to log useful
diagnostics without exposing internal details to readers.

## Errors from editor updates

Exceptions thrown by an update callback, a node transform, a command listener,
or a listener that runs during the update commit are reported through the
editor's `onError` handler. The failed pending update is discarded rather than
left in place for the next update.

```ts
import {createEditor} from 'lexical';

const editor = createEditor({
  namespace: 'MyEditor',
  onError(error) {
    reportEditorError(error);
  },
});
```

If no handler is supplied, Lexical logs the error through `console.error`.
An `onError` handler can report the error to your logging service and display
an optional, non-blocking message in the UI. Avoid exposing stack traces or
internal error codes to end users. Do not assume that the failed update is
still pending or automatically replay it from `onError`; reconcile any
application-specific form or document state before retrying an operation.

`onWarn` is separate from `onError`: it receives recoverable, warn-level
conditions rather than fatal update failures. `LexicalWarning` includes a
stable `code` and `data` for warnings that provide them.

## Error types and error codes

There is not one base class for every error that can reach `onError`. An error
may come from application code, serialization, DOM APIs, or a Lexical invariant
check, so preserve the original `Error` and inspect its message and any
application-specific fields when diagnosing it.

Many Lexical internal errors have stable error codes. Use the
[Error Code reference](../error.md) to look up known codes. Treat these codes
as diagnostics rather than as a complete list of every exception an embedding
application can receive.

## React rendering errors

`onError` is not a replacement for a React error boundary. Errors thrown while
rendering React decorators or other React content are handled by the nearest
React error boundary. `@lexical/react` provides `LexicalErrorBoundary`, and you
can supply a custom boundary when you need a different fallback or reporting
behavior. See the [React plugins guide](../react/plugins.md) for configuration
examples.

A typical UI strategy is to:

1. Report the original error, editor namespace, and relevant application
   context to your logging service.
2. Show a concise message such as "The editor could not complete that change."
3. Keep the rest of the application usable, and offer a retry or reload action
   when appropriate.
4. Use a React boundary fallback for rendering failures instead of relying on
   a toast alone.

For more details on the update lifecycle, see [Updates](./updates.mdx).
