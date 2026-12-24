import { defineConfig } from 'vite';

// '::' — двойной стек: сервер отвечает и на 127.0.0.1, и на ::1 (localhost в Chrome).
export default defineConfig({
  server: { host: '::', port: 3000, strictPort: true },
  preview: { host: '::', port: 3000, strictPort: true },
});
