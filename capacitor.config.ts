import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.nnwut.orbitap',
  appName: 'Orbit Tap',
  webDir: 'dist',
  backgroundColor: '#050817',
  android: {
    backgroundColor: '#050817',
    allowMixedContent: false,
  },
};

export default config;
