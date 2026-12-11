const globals = require('globals');
module.exports = [{
  files: ['**/*.js'],
  languageOptions: { ecmaVersion: 'latest', sourceType: 'script', globals: { ...globals.browser } },
  rules: {
    'no-undef': 'error', 'no-const-assign': 'error', 'no-dupe-keys': 'error', 'no-redeclare': 'error',
    'no-func-assign': 'error', 'no-import-assign': 'error', 'no-unreachable': 'error', 'no-dupe-class-members': 'error',
    'no-unused-vars': ['warn', { vars: 'all', args: 'none', caughtErrors: 'none' }], 'no-use-before-define': ['warn', { functions: false, classes: true, variables: true }]
  }
}];
