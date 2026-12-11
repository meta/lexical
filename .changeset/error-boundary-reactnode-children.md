---
'@lexical/react': minor
---

[breaking] `LexicalErrorBoundary` accepts any React node as `children`, not only a JSX element

Detect: TypeScript code that reads `children` from a `LexicalErrorBoundaryProps` value where a `JSX.Element` is required, such as `const child: JSX.Element = props.children`. TypeScript reports `Type 'ReactNode' is not assignable to type 'Element'` (TS2322).

Migration: type the value as `ReactNode`.
