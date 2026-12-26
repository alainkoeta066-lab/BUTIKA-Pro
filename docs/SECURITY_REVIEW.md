# Revue de sécurité des dépendances — 26 décembre 2026

## Résultat npm audit

La CI a exécuté `npm audit --json` sur le verrouillage actuel et a relevé :

- 4 vulnérabilités modérées ;
- 7 vulnérabilités élevées ;
- 1 vulnérabilité critique.

Le rapport inclut notamment `cross-spawn` (critique), `firebase`, `@firebase/firestore`, `@grpc/grpc-js`, `@capacitor-firebase/authentication`, `tar`, `websocket-driver`, `vite-plugin-pwa` et `workbox-build`.

## Décision de correction

Aucun `npm audit fix --force` n’a été appliqué automatiquement. Les corrections proposées par npm comprennent des mises à niveau majeures, notamment autour de Firebase et du plugin d’authentification Capacitor. Les appliquer sans aligner les versions Capacitor/Firebase risquerait de casser l’authentification native ou la compilation Android.

Le projet a passé les contrôles TypeScript, tests unitaires, build Web et synchronisation Capacitor, mais **ne doit pas être considéré prêt pour un déploiement de production** tant que les vulnérabilités élevées et critiques n’ont pas été corrigées et retestées.

## Prochaine campagne de remédiation

1. Aligner les versions majeures de Capacitor, du plugin Firebase Authentication et du SDK Firebase.
2. Mettre à jour les dépendances transitives compatibles (`cross-spawn`, `@grpc/grpc-js`, `tar`, `websocket-driver`).
3. Mettre à niveau Workbox/PWA sans perdre la compatibilité Vite 8.
4. Relancer `npm audit`, TypeScript, tous les tests, le build Web et une compilation APK Debug avec la configuration Firebase Android réelle.
