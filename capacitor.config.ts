import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.boutika',
  appName: 'BOUTIKA-Pro',
  webDir: 'dist',
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 1000,
      backgroundColor: '#090B10',
      showSpinner: false,
    },
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#090B10',
    },
    SystemBars: {
      insetsHandling: 'native',
      style: 'DARK',
    },
    LocalNotifications: {
      iconColor: '#D4AF37',
    },
  },
};

export default config;
