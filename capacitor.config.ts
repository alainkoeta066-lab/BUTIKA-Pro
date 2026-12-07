import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.boutika.demo',
  appName: 'BOUTIKA-GESTION Démo',
  webDir: 'dist',
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 1000,
      backgroundColor: '#080E1E',
      showSpinner: false,
    },
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#080E1E',
    },
    SystemBars: {
      insetsHandling: 'native',
      style: 'DARK',
    },
    LocalNotifications: {
      iconColor: '#17324D',
    },
  },
};

export default config;
