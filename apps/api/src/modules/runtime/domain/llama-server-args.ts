import { LLAMA_SERVER_HOST } from './llama-server-address.js';

export interface LlamaServerLaunchSettings {
  readonly contextSize: number;
  readonly flashAttention: boolean;
  readonly gpuLayers: number;
  readonly mmprojPath?: string | undefined;
  readonly modelPath: string;
  readonly port: number;
  readonly threads: number;
}

export function buildLlamaServerArgs(settings: LlamaServerLaunchSettings): string[] {
  const args = [
    '-m',
    settings.modelPath,
    '-ngl',
    String(settings.gpuLayers),
    '-c',
    String(settings.contextSize),
    '--host',
    LLAMA_SERVER_HOST,
    '--port',
    String(settings.port),
  ];

  if (settings.mmprojPath) {
    args.push('--mmproj', settings.mmprojPath);
  }

  if (settings.flashAttention) {
    args.push('-fa', 'on');
  }

  if (settings.threads > 0) {
    args.push('--threads', String(settings.threads));
  }

  return args;
}
