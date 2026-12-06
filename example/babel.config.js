// React Native Harness defines a global `jest` stub, which makes Reanimated and Worklets
// pick their Jest (JS-only) implementation. Their check is pinned to the real-app value.
const RUNTIME_CHECK_FILES = /react-native-(reanimated|worklets)[\\/].*(platform|platformChecker)\.[jt]s$/;

function realRuntimeJestCheck({ types: t }) {
  return {
    visitor: {
      UnaryExpression(path, state) {
        if (!RUNTIME_CHECK_FILES.test(state.filename ?? '')) return;
        const arg = path.node.argument;
        if (
          path.node.operator === 'typeof' &&
          t.isMemberExpression(arg) &&
          t.isIdentifier(arg.object, { name: 'globalThis' }) &&
          t.isIdentifier(arg.property, { name: 'jest' })
        ) {
          path.replaceWith(t.stringLiteral('undefined'));
        }
      },
    },
  };
}

module.exports = {
  presets: ['module:@react-native/babel-preset'],
  // Must stay last: it turns gesture callbacks and 'worklet' functions into UI-thread worklets.
  plugins: [realRuntimeJestCheck, 'react-native-worklets/plugin'],
};
