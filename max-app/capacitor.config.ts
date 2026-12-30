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
      iconColor: '#C65D3B',
    },
    StatusBar: {
      overlaysWebView: false,
    },
  },
};

export default config;
