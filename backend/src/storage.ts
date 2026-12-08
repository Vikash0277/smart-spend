import fs from 'fs';
import path from 'path';
import { v2 as cloudinary, UploadApiResponse } from 'cloudinary';
import { DocumentRecord } from './types';
import { logger } from './logger';

export type StorageProvider = 'local' | 'cloudinary';

export function getUploadDir() {
  return process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads');
}

function hasCloudinaryCredentials() {
  if (process.env.CLOUDINARY_URL) return true;
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET,
  );
}

function configureCloudinary() {
  if (process.env.CLOUDINARY_URL) {
    // Reload env config now that dotenv has run (SDK reads CLOUDINARY_URL lazily).
    cloudinary.config(true);
    return;
  }
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

/**
 * Resolve the storage backend. Set STORAGE_DRIVER=cloudinary in deployed
 * environments to force Cloudinary; otherwise it is used automatically when
 * credentials are present.
 */
export function getStorageProvider(): StorageProvider {
  const requested = (process.env.STORAGE_DRIVER || '').toLowerCase();
  if (requested === 'local') return 'local';
  if (requested === 'cloudinary') {
    if (!hasCloudinaryCredentials()) {
      throw new Error(
        'STORAGE_DRIVER=cloudinary requires CLOUDINARY_URL or CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET',
      );
    }
    return 'cloudinary';
  }
  return hasCloudinaryCredentials() ? 'cloudinary' : 'local';
}

function uploadBuffer(buffer: Buffer, publicId: string): Promise<UploadApiResponse> {
  configureCloudinary();
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        resource_type: 'raw',
        public_id: publicId,
        overwrite: false,
        unique_filename: false,
      },
      (error, result) => {
        if (error || !result) reject(error || new Error('Cloudinary upload failed'));
        else resolve(result);
      },
    );
    stream.end(buffer);
  });
}

export async function saveUploadedFile(
  tempPath: string,
  originalName: string,
  id: string,
  buffer: Buffer,
): Promise<{ provider: StorageProvider; storagePath: string; storageKey: string | null; storedName: string }> {
  const ext = path.extname(originalName).toLowerCase();
  const storedName = `${id}${ext}`;
  const provider = getStorageProvider();

  if (provider === 'cloudinary') {
    const publicId = `smartspend/${storedName}`;
    logger.info('cloudinary upload started', { public_id: publicId, bytes: buffer.length });
    const result = await uploadBuffer(buffer, publicId);
    logger.info('cloudinary upload complete', { public_id: result.public_id, bytes: result.bytes });
    // Temp file is no longer needed; the asset lives in Cloudinary.
    try { fs.unlinkSync(tempPath); } catch {}
    return {
      provider,
      storagePath: result.secure_url,
      storageKey: result.public_id,
      storedName,
    };
  }

  const uploadDir = getUploadDir();
  fs.mkdirSync(uploadDir, { recursive: true });
  const storagePath = path.join(uploadDir, storedName);
  // copy+unlink keeps this working when the temp dir and upload dir are on different mounts
  fs.copyFileSync(tempPath, storagePath);
  try { fs.unlinkSync(tempPath); } catch {}
  logger.info('local file stored', { path: storagePath, bytes: buffer.length });
  return { provider, storagePath, storageKey: null, storedName };
}

/**
 * Return a local file path the parsers can read. Cloudinary assets are
 * downloaded into the local temp directory and removed after processing.
 */
export async function materializeDocument(doc: DocumentRecord): Promise<{ filePath: string; cleanup: () => Promise<void> }> {
  const isRemote =
    doc.storage_provider === 'cloudinary' || /^https?:\/\//i.test(doc.storage_path || '');

  if (!isRemote) {
    return { filePath: doc.storage_path, cleanup: async () => {} };
  }

  logger.info('cloudinary download started', { id: doc.id, public_id: doc.storage_key });
  const res = await fetch(doc.storage_path);
  if (!res.ok) {
    throw new Error(`Failed to download stored document from Cloudinary (${res.status} ${res.statusText})`);
  }
  const tmpDir = path.join(getUploadDir(), 'tmp');
  fs.mkdirSync(tmpDir, { recursive: true });
  const ext = path.extname(doc.original_name).toLowerCase();
  const tmpPath = path.join(tmpDir, `cloud-${doc.id}${ext}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(tmpPath, bytes);
  logger.info('cloudinary download complete', { id: doc.id, public_id: doc.storage_key, bytes: bytes.length });

  return {
    filePath: tmpPath,
    cleanup: async () => {
      try { fs.unlinkSync(tmpPath); } catch {}
    },
  };
}

export async function deleteStoredFile(doc: Pick<DocumentRecord, 'storage_provider' | 'storage_path' | 'storage_key'>) {
  if (doc.storage_provider === 'cloudinary' && doc.storage_key) {
    configureCloudinary();
    await cloudinary.uploader.destroy(doc.storage_key, { resource_type: 'raw', invalidate: true });
    logger.info('cloudinary asset deleted', { public_id: doc.storage_key });
    return;
  }
  try {
    if (doc.storage_path && fs.existsSync(doc.storage_path)) {
      fs.unlinkSync(doc.storage_path);
      logger.info('local file deleted', { path: doc.storage_path });
    }
  } catch (e) {
    logger.warn('failed to delete local file', e);
  }
}
