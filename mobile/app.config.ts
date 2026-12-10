import type { ExpoConfig } from 'expo/config';

/**
 * APP_VARIANT is set per EAS build profile in eas.json (development | preview | production).
 * Local `npx expo start` / `npm run android` / `npm run usb` leave it unset, which means development.
 */
const variant = process.env.APP_VARIANT ?? 'development';
const isProduction = variant === 'production';

if (isProduction && !process.env.EXPO_PUBLIC_API_URL?.startsWith('https://')) {
  throw new Error('Production builds need EXPO_PUBLIC_API_URL set to an https:// address.');
}

const config: ExpoConfig = {
  name: 'SkillPath LK',
  slug: 'skillpath-lk',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  android: {
    adaptiveIcon: {
      backgroundColor: '#0F3D3E',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    package: 'lk.ac.sjp.skillpath',
  },
  web: {
    favicon: './assets/favicon.png',
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    [
      'expo-build-properties',
      {
        android: {
          // Plain http:// is only for local testing (emulator 10.0.2.2, LAN IP, adb reverse).
          // The production build only talks to the https:// backend.
          usesCleartextTraffic: !isProduction,
        },
      },
    ],
    'expo-sharing',
    '@react-native-community/datetimepicker',
    'expo-localization',
  ],
  scheme: 'skillpathlk',
  experiments: {
    typedRoutes: true,
  },
  platforms: ['android'],
  extra: {
    variant,
  },
};

export default config;
