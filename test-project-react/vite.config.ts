import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The page is served on localhost:5173 and the API on 127.0.0.1:3100: two origins, so real CORS.
export default defineConfig({ plugins: [react()], server: { port: 5173, strictPort: true } });
