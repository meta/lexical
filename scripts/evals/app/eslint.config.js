import lexical from '@lexical/eslint-plugin';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {ignores: ['dist']},
  ...tseslint.configs.recommended,
  lexical.configs.recommended,
);
