import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.maxlife.vault',
  appName: 'MAX',
  webDir: 'dist',
  server: {
    url: 'https://max-app.flynnmaxweld.workers.dev',
    androidScheme: 'https',
  },
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_max',
      iconColor: '#D97757',
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#0C0C0C',
      overlaysWebView: false,
    },
  },
  ios: {
    contentInset: 'automatic',
    backgroundColor: '#0C0C0C',
  },
};

export default config;
