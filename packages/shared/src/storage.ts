import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";

export interface StorageAdapter {
  save(key: string, data: Buffer): Promise<void>;
  read(key: string): Promise<Buffer>;
  exists(key: string): Promise<boolean>;
}

/**
 * Local filesystem implementation of StorageAdapter.
 * Swapping to S3 later only requires implementing these 3 methods.
 */
export class LocalDiskStorageAdapter implements StorageAdapter {
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = resolve(baseDir);
  }

  private resolveSafePath(key: string): string {
    const target = resolve(this.baseDir, key);
    if (target !== this.baseDir && !target.startsWith(`${this.baseDir}${sep}`)) {
      throw new Error(`Invalid storage key (path traversal blocked): ${key}`);
    }
    return target;
  }

  async save(key: string, data: Buffer): Promise<void> {
    const fullPath = this.resolveSafePath(key);
    await mkdir(dirname(fullPath), { recursive: true });
    await writeFile(fullPath, data);
  }

  async read(key: string): Promise<Buffer> {
    const fullPath = this.resolveSafePath(key);
    return readFile(fullPath);
  }

  async exists(key: string): Promise<boolean> {
    try {
      await access(this.resolveSafePath(key));
      return true;
    } catch {
      return false;
    }
  }
}
