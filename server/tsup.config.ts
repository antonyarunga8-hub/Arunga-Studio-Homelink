import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node20',
  platform: 'node',
  clean: true,
  sourcemap: true,
  // The shared contracts package ships TypeScript source; bundle it into the API build.
  noExternal: ['@homelink/contracts'],
});
