import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.boutika',
  appName: 'BOUTIKA-GESTION',
  webDir: 'dist',
  plugins: {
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
    FirebaseAuthentication: {
      skipNativeAuth: false,
      providers: ['google.com', 'phone'],
    },
  },
};

export default config;
