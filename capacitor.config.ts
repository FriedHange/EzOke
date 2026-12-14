import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.karaokeflow.app',
  appName: 'KaraokeFlow',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
