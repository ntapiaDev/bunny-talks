/* global require, module, __dirname */
// Metro loads this configuration as CommonJS.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// The UMD entry hides jsonc-parser's internal imports from Metro.
// Use the ESM entry provided by the same installed package instead.
config.resolver.resolveRequest = (context, moduleName, platform) => {
  return context.resolveRequest(
    context,
    moduleName === 'jsonc-parser' ? 'jsonc-parser/lib/esm/main.js' : moduleName,
    platform,
  );
};

module.exports = config;
