import fs from 'node:fs';
import path from 'node:path';

export interface LlamaServerBinaryLocation {
  readonly executablePath: string;
  readonly runtimeRoot: string;
}

export interface LlamaServerBinaryLocator {
  locate(): LlamaServerBinaryLocation | null;
}

export interface LlamaServerBinaryLocatorOptions {
  readonly projectRoot: string;
}

export function resolveRuntimeRoots(projectRoot: string): string[] {
  const roots = [projectRoot];
  const basename = path.basename(projectRoot);
  const legacySiblingName = basename.endsWith('_engineering') ? basename.replace(/_engineering$/, '') : null;

  if (legacySiblingName) {
    const siblingRoot = path.resolve(projectRoot, '..', legacySiblingName);

    if (siblingRoot !== projectRoot && fs.existsSync(siblingRoot)) {
      roots.push(siblingRoot);
    }
  }

  return roots;
}

export function createLlamaServerBinaryLocator({
  projectRoot,
}: LlamaServerBinaryLocatorOptions): LlamaServerBinaryLocator {
  return {
    locate() {
      for (const runtimeRoot of resolveRuntimeRoots(projectRoot)) {
        const searchPaths = [
          path.join(runtimeRoot, 'bin', 'llama-server.exe'),
          path.join(runtimeRoot, 'bin', 'llama-server'),
          path.join(runtimeRoot, 'llama-server.exe'),
          path.join(runtimeRoot, 'llama-server'),
        ];

        for (const executablePath of searchPaths) {
          if (fs.existsSync(executablePath)) {
            return {
              executablePath,
              runtimeRoot,
            };
          }
        }
      }

      return null;
    },
  };
}
