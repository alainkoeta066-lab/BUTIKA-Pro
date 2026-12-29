/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  importScripts("/sw-reminders.js");
  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "sw-reminders.js",
    "revision": "0dbff8724ea36cd662447007790303ae"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "d977cc89783c0d8d3f8afec1f44e98e3"
  }, {
    "url": "pwa-512x512.png",
    "revision": "b40dc858009a6052590678bb3803b873"
  }, {
    "url": "pwa-192x192.png",
    "revision": "0f780a59614ecb5c9203d4680e164b22"
  }, {
    "url": "index.html",
    "revision": "469b2e93df755ea1868663757f3bb9a9"
  }, {
    "url": "icon.svg",
    "revision": "dffd2058c66b5ee2dd57e1dd6d8fafce"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "542feb7a8478d0b3cbfc634f65e3765c"
  }, {
    "url": "src/assets/images/product_sac_elegance_1795729698086.webp",
    "revision": "10a0bee9720ed1c31961ec97e4d85e4b"
  }, {
    "url": "src/assets/images/product_pagne_wax_1795729697349.webp",
    "revision": "6faf028a0847a3362895332292a0e1f0"
  }, {
    "url": "src/assets/images/product_boubou_brode_1795729698089.webp",
    "revision": "b35ff49471060bdafcfc366a91219088"
  }, {
    "url": "src/assets/images/boutika_hero_showcase_1795729697815.webp",
    "revision": "adb31e23a59b839f9da84d2a20a367d0"
  }, {
    "url": "fonts/plus-jakarta-sans-normal.woff2",
    "revision": "7660bd9909fb097989b19471a75f1b7a"
  }, {
    "url": "fonts/jetbrains-mono-normal.woff2",
    "revision": "b636a65da4f00129f08c7df6e5dd75ac"
  }, {
    "url": "fonts/dm-sans-normal.woff2",
    "revision": "6c1e961057d2473c0b110390bc876d36"
  }, {
    "url": "assets/workbox-window.prod.es5-zd_v-k4h.js",
    "revision": null
  }, {
    "url": "assets/whatsapp-DE_hE6Mh.js",
    "revision": null
  }, {
    "url": "assets/virtual_pwa-register-DUlkvk8W.js",
    "revision": null
  }, {
    "url": "assets/supportSchedule-BgvBOJy_.js",
    "revision": null
  }, {
    "url": "assets/safeStorage-IikZ74Aw.js",
    "revision": null
  }, {
    "url": "assets/rolldown-runtime-BLXQ4ufn.js",
    "revision": null
  }, {
    "url": "assets/react-vendor-DVhr9B9H.js",
    "revision": null
  }, {
    "url": "assets/profilePhoto-CcoeRGkZ.js",
    "revision": null
  }, {
    "url": "assets/product_sac_elegance_1795729698086-HEjF6dKU.webp",
    "revision": null
  }, {
    "url": "assets/product_pagne_wax_1795729697349-BHMn68cS.webp",
    "revision": null
  }, {
    "url": "assets/product_boubou_brode_1795729698089-B-u9A2vY.webp",
    "revision": null
  }, {
    "url": "assets/ownerSecurity-BjuCtKK7.js",
    "revision": null
  }, {
    "url": "assets/merchantRecognition-JO1ZdMhB.js",
    "revision": null
  }, {
    "url": "assets/lucide-vendor-DydQXuoq.js",
    "revision": null
  }, {
    "url": "assets/index-JnqlH8f8.css",
    "revision": null
  }, {
    "url": "assets/index-B3-7UyIz.js",
    "revision": null
  }, {
    "url": "assets/formatFCFA-3ay701U9.js",
    "revision": null
  }, {
    "url": "assets/firebase-core-CCCLy4EC.js",
    "revision": null
  }, {
    "url": "assets/capacitor-vendor-Cyi5MKZA.js",
    "revision": null
  }, {
    "url": "assets/boutika_hero_showcase_1795729697815-OvWYT4dW.webp",
    "revision": null
  }, {
    "url": "assets/bilan-Ddz39Yag.js",
    "revision": null
  }, {
    "url": "assets/aiQuotas-DW0PFokP.js",
    "revision": null
  }, {
    "url": "assets/StockManagementView-BMnH75Cq.js",
    "revision": null
  }, {
    "url": "assets/ReportsSettingsSubViews-KdamXW3x.js",
    "revision": null
  }, {
    "url": "assets/OrdersClientsExpensesViews-JT8d5wWh.js",
    "revision": null
  }, {
    "url": "assets/MerchantShell-DYC8a7zC.js",
    "revision": null
  }, {
    "url": "assets/HelpSupportView-BezGRKAu.js",
    "revision": null
  }, {
    "url": "assets/BoutikaSalesView-5tf0X5y4.js",
    "revision": null
  }, {
    "url": "assets/BoutikaProductsView-DVJlVKyY.js",
    "revision": null
  }, {
    "url": "assets/AssistantAiView-C5SyeXf1.js",
    "revision": null
  }, {
    "url": "assets/App-EkqLE-EV.js",
    "revision": null
  }, {
    "url": "assets/AdminConsoleView-DBhFeDUn.js",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "542feb7a8478d0b3cbfc634f65e3765c"
  }, {
    "url": "icon.svg",
    "revision": "dffd2058c66b5ee2dd57e1dd6d8fafce"
  }, {
    "url": "pwa-192x192.png",
    "revision": "0f780a59614ecb5c9203d4680e164b22"
  }, {
    "url": "pwa-512x512.png",
    "revision": "b40dc858009a6052590678bb3803b873"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "d977cc89783c0d8d3f8afec1f44e98e3"
  }, {
    "url": "manifest.webmanifest",
    "revision": "293e852f9be0b35630ce70760886e43f"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//, /^\/__\//]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
