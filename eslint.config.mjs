import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'dist-user/**/*', 'dist-admin/**/*', 'node_modules/**/*', 'firebase-functions/lib/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
