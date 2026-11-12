import fs from 'fs';
import path from 'path';
import { MEDIA_CHUNK_BYTES, MEDIA_MAX_BYTES } from '../../shared/mediaUpload.js';

const UPLOAD_ID = /^[0-9a-f-]{16,80}$/i;

export function partsDir(uploadDir: string, uploadId: string): string {
  return path.join(uploadDir, '.parts', uploadId);
}

export function chunkMarkerPath(uploadDir: string, uploadId: string): string {
  return path.join(uploadDir, '.parts', `${uploadId}.json`);
}

export function chunkLockPath(uploadDir: string, uploadId: string): string {
  return path.join(uploadDir, '.parts', `${uploadId}.lock`);
}

/** Devolve a mensagem de erro, ou null quando o pedaço é aceitável. */
export function assertChunkMeta(input: {
  uploadId: string;
  index: number;
  total: number;
  totalBytes: number;
  chunkBytes: number;
}): string | null {
  if (!UPLOAD_ID.test(input.uploadId)) return 'Identificador de envio inválido.';
  if (!Number.isInteger(input.index) || input.index < 0) return 'Pedaço inválido.';
  if (!Number.isInteger(input.total) || input.total < 1 || input.total > 60) return 'Envio inválido.';
  if (input.index >= input.total) return 'Pedaço fora da sequência.';
  if (!Number.isInteger(input.totalBytes) || input.totalBytes < 1 || input.totalBytes > MEDIA_MAX_BYTES) {
    return 'Arquivo muito grande (máx. 200 MB).';
  }
  const expectedTotal = Math.ceil(input.totalBytes / MEDIA_CHUNK_BYTES);
  if (input.total !== expectedTotal) return 'Envio inválido.';
  const isLast = input.index === input.total - 1;
  const expectedSize = isLast
    ? input.totalBytes - MEDIA_CHUNK_BYTES * (input.total - 1)
    : MEDIA_CHUNK_BYTES;
  if (input.chunkBytes !== expectedSize) return 'Pedaço com tamanho errado.';
  return null;
}

export async function storeChunk(
  uploadDir: string,
  uploadId: string,
  index: number,
  tempPath: string,
): Promise<void> {
  const dir = partsDir(uploadDir, uploadId);
  await fs.promises.mkdir(dir, { recursive: true });
  const dest = path.join(dir, String(index));
  await fs.promises.rm(dest, { force: true });
  try {
    await fs.promises.rename(tempPath, dest);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'EXDEV') throw err;
    await fs.promises.copyFile(tempPath, dest);
    await fs.promises.rm(tempPath, { force: true });
  }
}

/** Junta os pedaços em `destPath`. Não apaga os pedaços. */
export async function assembleChunks(
  uploadDir: string,
  uploadId: string,
  total: number,
  destPath: string,
): Promise<number> {
  const dir = partsDir(uploadDir, uploadId);
  await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
  const handle = await fs.promises.open(destPath, 'w');
  let size = 0;
  try {
    for (let index = 0; index < total; index += 1) {
      const data = await fs.promises.readFile(path.join(dir, String(index)));
      await handle.write(data);
      size += data.length;
    }
  } catch (err) {
    await handle.close();
    await fs.promises.rm(destPath, { force: true });
    throw err;
  }
  await handle.close();
  return size;
}

export async function sweepOldParts(uploadDir: string): Promise<void> {
  const root = path.join(uploadDir, '.parts');
  let names: string[] = [];
  try {
    names = await fs.promises.readdir(root);
  } catch {
    return;
  }
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  for (const name of names) {
    const full = path.join(root, name);
    try {
      const stat = await fs.promises.stat(full);
      if (stat.mtimeMs < cutoff) await fs.promises.rm(full, { recursive: true, force: true });
    } catch {
      // pedaço em uso ou já removido
    }
  }
}
