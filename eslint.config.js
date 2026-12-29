import react from 'eslint-plugin-react';
import globals from 'globals';

// Only what breaks the program: names that do not exist, dead code and leftovers.
export default [{
  files: ['src/**/*.js', 'src/**/*.jsx'],
  plugins: { react },
  linterOptions: { reportUnusedDisableDirectives: false },
  languageOptions: { ecmaVersion: 2024, sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } }, globals: { ...globals.browser, ...globals.node, ...globals.worker } },
  rules: {
    'no-undef': 'error', 'react/jsx-no-undef': 'error', 'react/jsx-uses-vars': 'error', 'react/jsx-uses-react': 'error',
    'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }],
    'no-dupe-keys': 'error', 'no-unreachable': 'error', 'no-const-assign': 'error',
  },
}];
