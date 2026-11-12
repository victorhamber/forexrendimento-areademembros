import { MEDIA_CHUNK_BYTES } from '@shared/mediaUpload';
import { adminFetch } from './adminSession';

type UploadOptions = {
  file: File;
  folderId: string;
  headers: Record<string, string>;
  onProgress?: (label: string) => void;
};

function chunkForm(file: File, folderId: string, uploadId: string, index: number, total: number): FormData {
  const start = index * MEDIA_CHUNK_BYTES;
  const blob = file.slice(start, Math.min(file.size, start + MEDIA_CHUNK_BYTES));
  const form = new FormData();
  form.append('uploadId', uploadId);
  form.append('index', String(index));
  form.append('total', String(total));
  form.append('totalBytes', String(file.size));
  form.append('originalName', file.name);
  if (folderId) form.append('folderId', folderId);
  form.append('file', blob, file.name);
  return form;
}

async function postChunk(
  headers: Record<string, string>,
  buildBody: () => FormData,
): Promise<Response> {
  let lastResponse: Response | null = null;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const res = await adminFetch('/api/admin/media/chunk', {
        method: 'POST',
        headers: { ...headers },
        body: buildBody(),
      });
      if (res.ok || res.status === 400 || res.status === 401 || res.status === 409 || res.status === 413) {
        return res;
      }
      lastResponse = res;
    } catch (err) {
      lastError = err;
    }
    await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
  }
  if (lastResponse) return lastResponse;
  throw lastError instanceof Error ? lastError : new Error('Erro de conexão no upload.');
}

/** Arquivo pequeno segue num POST só. Vídeo grande vai em pedaços de 4 MB. */
export async function postMediaAsset(options: UploadOptions): Promise<Response> {
  const { file, folderId, headers, onProgress } = options;
  if (file.size <= MEDIA_CHUNK_BYTES) {
    onProgress?.('Enviando...');
    const form = new FormData();
    form.append('file', file);
    if (folderId) form.append('folderId', folderId);
    return adminFetch('/api/admin/media', {
      method: 'POST',
      headers: { ...headers },
      body: form,
    });
  }

  const uploadId = crypto.randomUUID();
  const total = Math.ceil(file.size / MEDIA_CHUNK_BYTES);
  let last: Response | null = null;
  for (let index = 0; index < total; index += 1) {
    onProgress?.(`Enviando ${index + 1} de ${total}...`);
    const buildBody = () => chunkForm(file, folderId, uploadId, index, total);
    last = await postChunk(headers, buildBody);
    if (last.status === 409 && index === total - 1) {
      const body = await last.clone().json().catch(() => ({} as { error?: string }));
      const stillSaving = String(body.error || '').includes('ainda está sendo salvo');
      for (let wait = 0; wait < 5 && stillSaving && last.status === 409; wait += 1) {
        onProgress?.('Salvando o vídeo...');
        await new Promise((resolve) => setTimeout(resolve, 3000));
        last = await postChunk(headers, buildBody);
      }
    }
    if (!last.ok) return last;
  }
  if (!last) throw new Error('Erro de conexão no upload.');
  return last;
}
