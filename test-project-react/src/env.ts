/** Where the test API listens. The page runs on another origin, so every call is a real CORS call. */
export const API = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://127.0.0.1:3100';
export const endpoints = (withStatus: boolean) => ({
    init: `${API}/init`, upload: `${API}/upload`, finalize: `${API}/finalize`, ...(withStatus ? { status: `${API}/status` } : {})
});
export interface ServerState { uploadDir: string; sessions: { mediaId: string; fileName: string; size: number; held: number; assembled: string | null }[] }
export const serverState = async (): Promise<ServerState> => (await fetch(`${API}/__state`)).json();
export const serverLog = async (mediaId: string) => (await fetch(`${API}/__log/${mediaId}`)).json();
