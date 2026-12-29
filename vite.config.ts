import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

function sanitizeViteApiBaseUrl(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (!/^https?:\/\//i.test(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
      return '';
    }
    if (parsed.username || parsed.password) return '';
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return '';
  }
}

function splitCssWhitespaceTokens(value: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let depth = 0;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (ch === '(') depth += 1;
    else if (ch === ')' && depth > 0) depth -= 1;
    if (depth === 0 && /\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current) tokens.push(current);
  return tokens;
}

function unwrapAtLayerBlocks(css: string): string {
  let result = '';
  let i = 0;
  const len = css.length;

  while (i < len) {
    // Skip comments
    if (css[i] === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      if (end === -1) {
        result += css.slice(i);
        break;
      }
      result += css.slice(i, end + 2);
      i = end + 2;
      continue;
    }

    // Check @layer
    if (css[i] === '@' && css.slice(i, i + 6) === '@layer' && /[\s{;]/.test(css[i + 6] || '')) {
      let j = i + 6;
      while (j < len && css[j] !== '{' && css[j] !== ';') {
        j += 1;
      }
      if (j < len && css[j] === ';') {
        // Bare @layer declaration (e.g. @layer properties, base, components, utilities;)
        i = j + 1;
        continue;
      }
      if (j < len && css[j] === '{') {
        let depth = 1;
        let k = j + 1;
        let inQuote: string | null = null;
        while (k < len && depth > 0) {
          const ch = css[k];
          if (inQuote) {
            if (ch === '\\') {
              k += 2;
              continue;
            }
            if (ch === inQuote) inQuote = null;
          } else {
            if (ch === '"' || ch === "'") {
              inQuote = ch;
            } else if (ch === '/' && css[k + 1] === '*') {
              const commentEnd = css.indexOf('*/', k + 2);
              if (commentEnd === -1) break;
              k = commentEnd + 2;
              continue;
            } else if (ch === '{') {
              depth += 1;
            } else if (ch === '}') {
              depth -= 1;
              if (depth === 0) break;
            }
          }
          k += 1;
        }
        if (depth === 0) {
          const inner = css.slice(j + 1, k);
          result += unwrapAtLayerBlocks(inner);
          i = k + 1;
          continue;
        }
      }
    }

    result += css[i];
    i += 1;
  }

  return result;
}

function expandFourSideProperty(
  prefix: string,
  props: [string, string, string, string],
  rawVal: string,
): string {
  const tokens = splitCssWhitespaceTokens(rawVal.trim());
  const top = tokens[0] || '0';
  const right = tokens[1] ?? top;
  const bottom = tokens[2] ?? top;
  const left = tokens[3] ?? right;
  return `${prefix}${props[0]}:${top};${props[1]}:${right};${props[2]}:${bottom};${props[3]}:${left}`;
}

function expandTwoSideProperty(
  prefix: string,
  firstProp: string,
  secondProp: string,
  rawVal: string,
): string {
  const tokens = splitCssWhitespaceTokens(rawVal.trim());
  const first = tokens[0] || '0';
  const second = tokens[1] ?? first;
  return `${prefix}${firstProp}:${first};${secondProp}:${second}`;
}

function hexAlphaToRgba(hex: string): string {
  const raw = hex.slice(1);
  let r: number;
  let g: number;
  let b: number;
  let a: number;
  if (raw.length === 4) {
    r = parseInt(raw[0] + raw[0], 16);
    g = parseInt(raw[1] + raw[1], 16);
    b = parseInt(raw[2] + raw[2], 16);
    a = parseInt(raw[3] + raw[3], 16) / 255;
  } else if (raw.length === 8) {
    r = parseInt(raw.slice(0, 2), 16);
    g = parseInt(raw.slice(2, 4), 16);
    b = parseInt(raw.slice(4, 6), 16);
    a = parseInt(raw.slice(6, 8), 16) / 255;
  } else {
    return hex;
  }
  const alpha = Math.round(a * 1000) / 1000;
  return `rgba(${r},${g},${b},${alpha})`;
}

function unwrapWherePseudoClass(css: string): string {
  let result = '';
  let i = 0;
  const len = css.length;
  const needle = ':where(';
  while (i < len) {
    const idx = css.indexOf(needle, i);
    if (idx === -1) {
      result += css.slice(i);
      break;
    }
    result += css.slice(i, idx);
    let depth = 1;
    let j = idx + needle.length;
    while (j < len && depth > 0) {
      if (css[j] === '(') depth += 1;
      else if (css[j] === ')') depth -= 1;
      j += 1;
    }
    if (depth === 0) {
      const inner = css.slice(idx + needle.length, j - 1);
      result += unwrapWherePseudoClass(inner);
      i = j;
    } else {
      result += needle;
      i = idx + needle.length;
    }
  }
  return result;
}

function unwrapSimpleIsGroupHover(css: string): string {
  return css.replace(/:is\(\.group:hover\s+([^)]+)\)/g, '.group:hover $1');
}

function patchCssForOlderAndroidWebView(css: string): string {
  const unlayered = unwrapAtLayerBlocks(css);
  const withoutLegacySelectors = unwrapSimpleIsGroupHover(
    unwrapWherePseudoClass(
      unlayered
        .replace(/button,input:where\(\[type=button\],\[type=reset\],\[type=submit\]\)/g, 'button,input[type=button],input[type=reset],input[type=submit]')
        .replace(/abbr:where\(\[title\]\)/g, 'abbr[title]')
        .replace(/:where\(select:is\(\[multiple\],\[size\]\)\)/g, 'select[multiple],select[size]'),
    ),
  );
  return withoutLegacySelectors
    .replace(/([:,(]\s*)#([0-9a-fA-F]{8}|[0-9a-fA-F]{4})(?=[;),}\s])/g, (_m, prefix: string, hexDigits: string) => `${prefix}${hexAlphaToRgba(`#${hexDigits}`)}`)
    .replace(/(^|[{;])\s*(?:-webkit-backdrop-filter\s*:\s*[^;{}]+\s*;\s*)?backdrop-filter\s*:\s*([^;{}]+)(?=[;}])/g, (_m, prefix: string, rawVal: string) => {
      const val = rawVal.trim();
      return `${prefix}-webkit-backdrop-filter:${val};backdrop-filter:${val}`;
    })
    .replace(/(^|[{;])\s*appearance\s*:\s*([^;{}]+)(?=[;}])/g, (_m, prefix: string, rawVal: string) => {
      const val = rawVal.trim();
      return `${prefix}-webkit-appearance:${val};appearance:${val}`;
    })
    .replace(/(^|[{;])\s*inset\s*:\s*([^;{}]+)(?=[;}])/g, (_m, prefix: string, rawVal: string) =>
      expandFourSideProperty(prefix, ['top', 'right', 'bottom', 'left'], rawVal),
    )
    .replace(/(^|[{;])\s*inset-inline\s*:\s*([^;{}]+)(?=[;}])/g, (_m, prefix: string, rawVal: string) =>
      expandTwoSideProperty(prefix, 'left', 'right', rawVal),
    )
    .replace(/(^|[{;])\s*inset-block\s*:\s*([^;{}]+)(?=[;}])/g, (_m, prefix: string, rawVal: string) =>
      expandTwoSideProperty(prefix, 'top', 'bottom', rawVal),
    )
    .replace(/(^|[{;])\s*padding-inline\s*:\s*([^;{}]+)(?=[;}])/g, (_m, prefix: string, rawVal: string) =>
      expandTwoSideProperty(prefix, 'padding-left', 'padding-right', rawVal),
    )
    .replace(/(^|[{;])\s*padding-block\s*:\s*([^;{}]+)(?=[;}])/g, (_m, prefix: string, rawVal: string) =>
      expandTwoSideProperty(prefix, 'padding-top', 'padding-bottom', rawVal),
    )
    .replace(/(^|[{;])\s*margin-inline\s*:\s*([^;{}]+)(?=[;}])/g, (_m, prefix: string, rawVal: string) =>
      expandTwoSideProperty(prefix, 'margin-left', 'margin-right', rawVal),
    )
    .replace(/(^|[{;])\s*margin-block\s*:\s*([^;{}]+)(?=[;}])/g, (_m, prefix: string, rawVal: string) =>
      expandTwoSideProperty(prefix, 'margin-top', 'margin-bottom', rawVal),
    )
    .replace(/(^|[{;])\s*margin-inline-start\s*:/g, '$1margin-left:')
    .replace(/(^|[{;])\s*margin-inline-end\s*:/g, '$1margin-right:')
    .replace(/(^|[{;])\s*margin-block-start\s*:/g, '$1margin-top:')
    .replace(/(^|[{;])\s*margin-block-end\s*:/g, '$1margin-bottom:')
    .replace(/(^|[{;])\s*padding-inline-start\s*:/g, '$1padding-left:')
    .replace(/(^|[{;])\s*padding-inline-end\s*:/g, '$1padding-right:')
    .replace(/(^|[{;])\s*padding-block-start\s*:/g, '$1padding-top:')
    .replace(/(^|[{;])\s*padding-block-end\s*:/g, '$1padding-bottom:')
    .replace(/(^|[{;])\s*border-block-style\s*:\s*([^;{}]+)(?=[;}])/g, (_m, prefix: string, rawVal: string) =>
      expandTwoSideProperty(prefix, 'border-top-style', 'border-bottom-style', rawVal),
    )
    .replace(/(^|[{;])\s*border-block-width\s*:\s*([^;{}]+)(?=[;}])/g, (_m, prefix: string, rawVal: string) =>
      expandTwoSideProperty(prefix, 'border-top-width', 'border-bottom-width', rawVal),
    )
    .replace(/(^|[{;])\s*border-block-start-width\s*:/g, '$1border-top-width:')
    .replace(/(^|[{;])\s*border-block-end-width\s*:/g, '$1border-bottom-width:')
    .replace(/(^|[{;])\s*border-inline-style\s*:\s*([^;{}]+)(?=[;}])/g, (_m, prefix: string, rawVal: string) =>
      expandTwoSideProperty(prefix, 'border-left-style', 'border-right-style', rawVal),
    )
    .replace(/(^|[{;])\s*border-inline-start-width\s*:/g, '$1border-left-width:')
    .replace(/(^|[{;])\s*border-inline-end-width\s*:/g, '$1border-right-width:')
    .replace(/(^|[{;])\s*translate\s*:\s*([^;{}]+)(?=[;}])/g, (_m, prefix: string, rawVal: string) => {
      const val = rawVal.trim();
      if (val === 'none') {
        return `${prefix}-webkit-transform:none;transform:none`;
      }
      const tokens = splitCssWhitespaceTokens(val);
      const x = tokens[0] || '0';
      const y = tokens[1] || '0';
      return `${prefix}-webkit-transform:translate3d(${x},${y},0);transform:translate3d(${x},${y},0)`;
    })
    .replace(/(^|[{;])\s*rotate\s*:\s*([^;{}]+)(?=[;}])/g, (_m, prefix: string, rawVal: string) => {
      const val = rawVal.trim();
      if (val === 'none') {
        return `${prefix}-webkit-transform:none;transform:none`;
      }
      return `${prefix}-webkit-transform:rotate(${val});transform:rotate(${val})`;
    });
}

export default defineConfig(() => {
  const safeApiBaseUrl = sanitizeViteApiBaseUrl(process.env.VITE_API_BASE_URL);
  return {
    define: {
      'import.meta.env.VITE_API_BASE_URL': JSON.stringify(safeApiBaseUrl),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png'],
        manifest: {
          id: '/',
          name: 'BOUTIKA-GESTION — Assistant commercial intelligent',
          short_name: 'BOUTIKA-GESTION',
          description: 'Plateforme SaaS intelligente de gestion commerciale pour les commerçants du Burkina Faso et d’Afrique francophone.',
          theme_color: '#17324D',
          background_color: '#F4F7FA',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          cleanupOutdatedCaches: true,
          skipWaiting: true,
          clientsClaim: true,
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          importScripts: ['/sw-reminders.js'],
          navigateFallbackDenylist: [/^\/api\//, /^\/__\//],
          globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,woff,woff2}'],
          globIgnores: ['**/aistudio/**'],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      }),
      {
        name: 'android-webview-css-compat',
        apply: 'build',
        enforce: 'post',
        generateBundle(_options, bundle) {
          for (const asset of Object.values(bundle)) {
            if (asset.type === 'asset' && asset.fileName.endsWith('.css') && typeof asset.source === 'string') {
              asset.source = patchCssForOlderAndroidWebView(asset.source);
            }
            if (
              asset.type === 'chunk' &&
              asset.fileName.endsWith('.js') &&
              typeof asset.code === 'string' &&
              asset.code.includes('_fromEpochNanoseconds')
            ) {
              asset.code = asset.code.replace(
                /(^|[=(+\-*/%,?:;!\s])(1000000000|0|1)n(?=[),;:\s+\-*/%}?]|$)/g,
                '$1BigInt($2)',
              );
            }
          }
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      // Keep Firebase modular packages on one component registry. The lockfile
      // currently contains two @firebase/app versions (0.16.2 and 0.16.7);
      // without deduplication Firestore may register on a different app instance.
      dedupe: ['firebase', '@firebase/app', '@firebase/auth', '@firebase/firestore', '@firebase/component'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom/client',
        'lucide-react',
        'qrcode',
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
        '@capacitor/core',
        '@capacitor/app',
        '@capacitor/filesystem',
        '@capacitor/local-notifications',
        '@capacitor/share',
        '@capacitor/splash-screen',
        '@capacitor/status-bar',
        '@capacitor-firebase/authentication',
      ],
    },
    server: {
      host: '0.0.0.0',
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    preview: {
      proxy: {
        '/api': {
          target: `http://127.0.0.1:${process.env.PORT || 3000}`,
          changeOrigin: true,
        },
      },
    },
    build: {
      target: ['es2018', 'chrome68', 'safari12'],
      cssTarget: 'chrome88',
      rolldownOptions: {
        output: {
          manualChunks(id) {
            const norm = id.replace(/\\/g, '/');
            if (
              norm.includes('/node_modules/react/') ||
              norm.includes('/node_modules/react-dom/') ||
              norm.includes('/node_modules/scheduler/')
            ) {
              return 'react-vendor';
            }
            if (norm.includes('/node_modules/@firebase/firestore')) {
              return 'firebase-firestore';
            }
            if (norm.includes('/node_modules/firebase/') || norm.includes('/node_modules/@firebase/')) {
              return 'firebase-core';
            }
            if (norm.includes('/node_modules/lucide-react/')) {
              return 'lucide-vendor';
            }
            if (norm.includes('/node_modules/@capacitor')) {
              return 'capacitor-vendor';
            }
            return undefined;
          },
        },
      },
    },
  };
});
