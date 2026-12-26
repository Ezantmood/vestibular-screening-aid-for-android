// https://docs.expo.dev/guides/using-eslint/
import expoConfig from 'eslint-config-expo/flat.js';

export default [...expoConfig, { ignores: ['artifacts/**', 'dist/**'] }];
