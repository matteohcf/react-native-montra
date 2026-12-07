// Pure logic only: native modules and React Native are stubbed, so @react-native-montra/core's model functions load in Node.
module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/src/**/__tests__/**/*.test.ts'],
  moduleNameMapper: {
    '^react-native$': '<rootDir>/src/__tests__/stubs/native.ts',
    '^react-native-nitro-modules$': '<rootDir>/src/__tests__/stubs/native.ts',
    '^react-native-gesture-handler$': '<rootDir>/src/__tests__/stubs/native.ts',
  },
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        tsconfig: {
          verbatimModuleSyntax: false,
          module: 'commonjs',
          esModuleInterop: true,
          jsx: 'react-jsx',
          resolveJsonModule: true,
          types: ['jest'],
        },
        diagnostics: false,
      },
    ],
  },
};
