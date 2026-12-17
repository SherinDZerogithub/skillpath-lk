// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'dist-check/*', '.expo/*'],
  },
  {
    // React Native <Text> renders apostrophes and quotes as typed; HTML entities are a web-only concern.
    rules: { 'react/no-unescaped-entities': 'off' },
  },
]);
