export const LLAMA_SERVER_HOST = '127.0.0.1';
export const DEFAULT_LLAMA_SERVER_PORT = 5001;

export function llamaServerUrl(port: number): string {
  return `http://${LLAMA_SERVER_HOST}:${port}`;
}
