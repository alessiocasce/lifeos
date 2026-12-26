import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const buildId = process.env.LIFEOS_BUILD_ID || process.env.VERCEL_GIT_COMMIT_SHA || (() => { try { return execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(); } catch { return `local-${Date.now()}`; } })();

export default defineConfig({
  define: { __LIFEOS_BUILD_ID__: JSON.stringify(buildId) },
  plugins: [
    { name:'lifeos-local-bundle-report', generateBundle(_options,bundle) {
      if(process.env.LIFEOS_ANALYZE_BUNDLE!=='true') return;
      const report=Object.values(bundle).filter(item=>item.type==='chunk' && item.isEntry).map(chunk=>({file:chunk.fileName,bytes:Buffer.byteLength(chunk.code),
        largestModules:Object.entries(chunk.modules).map(([id,info])=>({id:id.replaceAll('\\','/').split('/node_modules/').at(-1).replace(process.cwd().replaceAll('\\','/')+'/',''),renderedBytes:info.renderedLength})).sort((a,b)=>b.renderedBytes-a.renderedBytes).slice(0,20)}));
      mkdirSync('test-results',{recursive:true}); writeFileSync('test-results/release-bundle-report.json',JSON.stringify(report,null,2));
    } },
    { name:'lifeos-build-version', generateBundle() { this.emitFile({type:'asset',fileName:'build-version.json',source:JSON.stringify({version:buildId})}); } },
    // Phones on the local network open the dev server over plain http, where browsers hide randomUUID.
    { name:'lifeos-lan-dev', apply:'serve', transformIndexHtml: () => [{ tag:'script', injectTo:'head-prepend', children:"crypto.randomUUID ||= () => '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (+c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> +c / 4).toString(16));" }] },
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['lifeos-icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'LifeOS',
        short_name: 'LifeOS',
        description:
          'Personal operating system for planning, health, workouts, finances, and AI review.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#0a0a0a',
        theme_color: '#0a0a0a',
        orientation: 'portrait',
        categories: ['productivity', 'health', 'finance'],
        // Press and hold the app icon. The app is Italian by default.
        shortcuts: [
          { name: 'Nuova spesa', short_name: 'Spesa', url: '/finances?new=expense', icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Nuovo promemoria', short_name: 'Promemoria', url: '/memos?new=memo', icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Allenamento', short_name: 'Allenamento', url: '/workout', icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }] },
        ],
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: '/maskable-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: '/maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        importScripts: ['/workout-push-sw.js'],
        skipWaiting: false,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
});
