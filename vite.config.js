import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// ketcher-core's ESM build still calls require('raphael') at runtime.
// Swap it for a real import so the browser bundle works.
const ketcherRequireFix = {
  name: 'ketcher-require-raphael',
  enforce: 'pre',
  transform(code, id) {
    if (id.includes('ketcher-core') && code.includes("require('raphael')")) {
      return {
        code: "import __raphael from 'raphael';\n" + code.replace("require('raphael')", '__raphael'),
        map: null,
      };
    }
  },
};

export default defineConfig({
  // Relative base so the build works at https://<user>.github.io/<repo>/
  base: './',
  plugins: [ketcherRequireFix, react()],
  define: { 'process.env': {} },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['ketcher-standalone'] },
  build: { chunkSizeWarningLimit: 20000, rollupOptions: { output: { inlineDynamicImports: true } } },
});
