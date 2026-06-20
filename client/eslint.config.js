import js from '@eslint/js';
import globals from 'globals';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';

export default [
  { ignores: ['dist'] },
  { ...js.configs.recommended, files: ['**/*.{js,jsx}'] },
  { ...reactHooks.configs.flat.recommended, files: ['**/*.{js,jsx}'] },
  { ...reactRefresh.configs.vite, files: ['**/*.{js,jsx}'] },
  {
    files: ['**/*.{js,jsx}'],
    plugins: { react },
    rules: {
      'react/jsx-uses-vars': 'error',
      'react-refresh/only-export-components': 'off',
      'react-hooks/set-state-in-effect': 'off',
    },
    languageOptions: {
      ecmaVersion: 'latest',
      globals: globals.browser,
      parserOptions: { ecmaVersion: 'latest', ecmaFeatures: { jsx: true }, sourceType: 'module' },
    },
  },
];
