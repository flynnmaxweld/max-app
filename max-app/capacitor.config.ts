import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.maxlife.private',
  appName: 'MAX',
  webDir: 'dist',
  server: {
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
