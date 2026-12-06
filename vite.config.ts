import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';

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
          const distDir = path.resolve(__dirname, 'dist');
          const docsDir = path.resolve(__dirname, 'docs');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
          if (fs.existsSync(distDir)) {
            fs.rmSync(docsDir, { recursive: true, force: true });
            fs.cpSync(distDir, docsDir, { recursive: true, force: true });
            fs.writeFileSync(path.resolve(docsDir, '.nojekyll'), '');
            fs.writeFileSync(path.resolve(__dirname, '.nojekyll'), '');
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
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
