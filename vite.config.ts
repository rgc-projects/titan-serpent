import { defineConfig, type PluginOption } from 'vite';
import { rgcGameVitePlugin } from '@rgc/game-kit/vite';
import rgcConfig from './rgc.config';

const gameKitPlugin = rgcGameVitePlugin(rgcConfig) as unknown as PluginOption;

export default defineConfig({
  base: './',
  build: {
    target: ['es2018', 'chrome70', 'safari13'],
    cssTarget: 'chrome70',
  },
  plugins: [gameKitPlugin],
});
