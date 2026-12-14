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
    "revision": "a8926eebdb4b41452ad60665dc2dd054"
  }, {
    "url": "pwa-512x512.png",
    "revision": "72c646f5cff93b0a21e8bef7d37afbe0"
  }, {
    "url": "pwa-192x192.png",
    "revision": "e4142f67f6037a26e0e5c9ba8b6d537f"
  }, {
    "url": "index.html",
    "revision": "018865cbdb53d97b594a89bac6a6bbe6"
  }, {
    "url": "icon.svg",
    "revision": "24a3bff58e26651827010b67d606c56e"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "bea9f8fa8569139e4ba41f0a176bf698"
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
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/web-nT84C0FO.js",
    "revision": null
  }, {
    "url": "assets/web-_Dvh2hVU.js",
    "revision": null
  }, {
    "url": "assets/web-Uw9wlWPJ.js",
    "revision": null
  }, {
    "url": "assets/web-DXFCCD6t.js",
    "revision": null
  }, {
    "url": "assets/web-DAFK3ruB.js",
    "revision": null
  }, {
    "url": "assets/web-BWEYx7XL.js",
    "revision": null
  }, {
    "url": "assets/index-CwOSp2x_.css",
    "revision": null
  }, {
    "url": "assets/index-C28xeDrN.js",
    "revision": null
  }, {
    "url": "assets/aistudio/image_38f9a4ae.png",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "bea9f8fa8569139e4ba41f0a176bf698"
  }, {
    "url": "icon.svg",
    "revision": "24a3bff58e26651827010b67d606c56e"
  }, {
    "url": "pwa-192x192.png",
    "revision": "e4142f67f6037a26e0e5c9ba8b6d537f"
  }, {
    "url": "pwa-512x512.png",
    "revision": "72c646f5cff93b0a21e8bef7d37afbe0"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "a8926eebdb4b41452ad60665dc2dd054"
  }, {
    "url": "manifest.webmanifest",
    "revision": "caae930377a083515642bf8353e0fec7"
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
