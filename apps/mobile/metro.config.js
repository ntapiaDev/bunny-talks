/* global require, module, __dirname, process */
// Metro loads this configuration as CommonJS.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Metro cannot resolve the dynamic require calls in jsonc-parser's UMD entry.
// Use the ESM entry provided by the same installed package instead.
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (
    platform === 'android' &&
    process.env.BUNNY_CRYPTO_QUALIFICATION === 'initialization' &&
    context.originModulePath === `${__dirname}/qualification/crypto/entry.tsx` &&
    moduleName === './composition/App'
  ) {
    return context.resolveRequest(context, './composition/InitializationApp', platform);
  }
  if (
    (platform === 'android' || platform === 'ios') &&
    process.env.BUNNY_CRYPTO_QUALIFICATION === 'initialization' &&
    moduleName.startsWith('.') &&
    moduleName.endsWith('.js')
  ) {
    try {
      return context.resolveRequest(context, moduleName, platform);
    } catch {
      // NodeNext .js specifiers refer to TypeScript sources in this qualification graph.
      return context.resolveRequest(context, moduleName.slice(0, -3), platform);
    }
  }
  return context.resolveRequest(
    context,
    moduleName === 'jsonc-parser' ? 'jsonc-parser/lib/esm/main.js' : moduleName,
    platform,
  );
};

module.exports = config;
