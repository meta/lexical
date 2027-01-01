---
'lexical': patch
---

[feature] Find the editor when a listener reads the editor state it is given without passing `{editor}`

In a listener, `editorState.read(fn)` without `{editor}` threw "Unable to find an active editor" as soon as a node or a `$` function in it needed the editor. While an editor notifies its mutation, decorator, text content and update listeners of a commit, a read of the state before or after that commit now finds that editor. Outside those listeners, and for any other state, it throws as before: keep passing `{editor}`, which also works on earlier releases.

Verify: code in a listener that catches this error, or a node that handles having no editor by catching it. It now gets the editor.
