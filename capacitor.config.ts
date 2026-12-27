import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.boutika',
  appName: 'BOUTIKA-GESTION',
  webDir: 'dist',
  plugins: {
    FirebaseAuthentication: {
      // Les sessions sont gérées par le SDK Firebase JS ; le plugin natif fournit les credentials OAuth/SMS.
      skipNativeAuth: false,
      providers: ['google.com', 'phone'],
    },
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 1000,
      backgroundColor: '#17324D',
      showSpinner: false,
    },
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#17324D',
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
