import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'rocketmoto-offline-revision',
      apply: 'build',
      // Changing offline.html must also trigger the browser's worker update check.
      writeBundle({ dir }) {
        if (!dir) throw new Error('Missing offline build directory');
        const worker = join(dir, 'sw.js');
        const source = readFileSync(worker, 'utf8');
        const marker = '__ROCKETMOTO_OFFLINE_SHA256__';
        if (source.split(marker).length !== 2) throw new Error('Expected one offline revision marker');
        const digest = createHash('sha256').update(readFileSync(join(dir, 'offline.html'))).digest('hex');
        writeFileSync(worker, source.replace(marker, digest));
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    port: 4187,
    strictPort: true,
    headers: {
      'Cache-Control': 'no-store',
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 4187,
    strictPort: true,
  },
  build: {
    sourcemap: false,
    chunkSizeWarningLimit: 700,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'supabase',
              test: /[\\/]node_modules[\\/]@supabase[\\/]/,
              includeDependenciesRecursively: true,
            },
          ],
        },
      },
    },
  },
});
