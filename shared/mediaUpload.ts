/** Cada pedaço fica abaixo do corte de ~100s da Cloudflare. */
export const MEDIA_CHUNK_BYTES = 4 * 1024 * 1024;

/** Mesmo teto do multer em `server/index.ts`. */
export const MEDIA_MAX_BYTES = 200 * 1024 * 1024;
