import fs from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { useTemporaryDataRoot } from '../../../test-support/use-temporary-data-root.js';
import { createLlamaServerBinaryLocator } from './llama-server-binary-locator.js';

async function placeBinary(filePath: string) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, '');
}

describe('llama-server binary locator', () => {
  const dataRoot = useTemporaryDataRoot();

  function projectRoot() {
    return path.dirname(dataRoot());
  }

  it('finds bin/llama-server before a root-level binary', async () => {
    const binaryInBin = path.join(projectRoot(), 'bin', 'llama-server');
    await placeBinary(binaryInBin);
    await placeBinary(path.join(projectRoot(), 'llama-server'));

    expect(createLlamaServerBinaryLocator({ projectRoot: projectRoot() }).locate()).toEqual({
      executablePath: binaryInBin,
      runtimeRoot: projectRoot(),
    });
  });

  it('reports no binary for an empty project', () => {
    expect(createLlamaServerBinaryLocator({ projectRoot: projectRoot() }).locate()).toBeNull();
  });

  it("uses the sibling checkout's bin/ for a checkout named *_engineering", async () => {
    const engineeringRoot = `${projectRoot()}_engineering`;
    await fs.mkdir(engineeringRoot, { recursive: true });
    const siblingBinary = path.join(projectRoot(), 'bin', 'llama-server');
    await placeBinary(siblingBinary);

    expect(createLlamaServerBinaryLocator({ projectRoot: engineeringRoot }).locate()).toEqual({
      executablePath: siblingBinary,
      runtimeRoot: projectRoot(),
    });
  });
});
