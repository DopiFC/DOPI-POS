import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const GH_PAGES_REDIRECT_BLOCK_RE =
  /<!--\s*GH_PAGES_ROOT_REDIRECT_START\s*-->[\s\S]*?<!--\s*GH_PAGES_ROOT_REDIRECT_END\s*-->\s*/g;

export default defineConfig(() => {
  return {
    // Relative asset paths so static builds run seamlessly on GitHub Pages subpaths (/ and /docs)
    base: './',
    plugins: [
      {
        name: 'strip-gh-pages-root-redirect',
        transformIndexHtml: {
          order: 'pre',
          handler(html: string): string {
            return html.replace(GH_PAGES_REDIRECT_BLOCK_RE, '');
          },
        },
      },
      react(),
      tailwindcss(),
      {
        name: 'emit-gh-pages-static-docs',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(ROOT_DIR, 'dist');
          const docsDir = path.resolve(ROOT_DIR, 'docs');
          const srcAssets = path.resolve(ROOT_DIR, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
          if (fs.existsSync(distDir)) {
            fs.rmSync(docsDir, { recursive: true, force: true });
            fs.cpSync(distDir, docsDir, { recursive: true, force: true });
            const docsIndex = path.resolve(docsDir, 'index.html');
            if (fs.existsSync(docsIndex)) {
              fs.copyFileSync(docsIndex, path.resolve(docsDir, '404.html'));
            }
            fs.writeFileSync(path.resolve(docsDir, '.nojekyll'), '');
            fs.writeFileSync(path.resolve(ROOT_DIR, '.nojekyll'), '');
          }
        },
      },
    ],
    build: {
      chunkSizeWarningLimit: 700,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'firebase-firestore',
                test: /node_modules[\\/](@firebase[\\/]firestore|firebase[\\/]firestore)/,
                priority: 30,
              },
              {
                name: 'firebase-auth',
                test: /node_modules[\\/](@firebase[\\/]auth|firebase[\\/]auth)/,
                priority: 25,
              },
              {
                name: 'firebase-core',
                test: /node_modules[\\/](@firebase|firebase)/,
                priority: 20,
              },
              {
                name: 'react-vendor',
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                priority: 15,
              },
              {
                name: 'ui-vendor',
                test: /node_modules[\\/](lucide-react|motion|framer-motion)[\\/]/,
                priority: 10,
              },
            ],
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': ROOT_DIR,
      },
    },
    server: {
      host: true,
      port: 3000,
      allowedHosts: true as const,
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    preview: {
      host: true,
      port: 3000,
      allowedHosts: true as const,
    },
  };
});
