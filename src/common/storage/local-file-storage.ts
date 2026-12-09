import {
  Injectable,
  Logger,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { access, constants, mkdir, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute, join, normalize, resolve, sep } from 'node:path';

/** URL prefix under which main.ts serves UPLOAD_DIR. */
export const UPLOADS_URL_PREFIX = '/uploads/';

/** Absolute path of the upload folder (UPLOAD_DIR, default "uploads"). */
export const uploadRoot = (dir: string | undefined) => {
  const value = dir?.trim() || 'uploads';
  return isAbsolute(value) ? value : resolve(process.cwd(), value);
};

/**
 * Stores uploaded files on the local disk under UPLOAD_DIR and returns the
 * public URL path (/uploads/<folder>/<random>.<ext>). File names are random,
 * so callers never pass user input into a path. Swap this class for a cloud
 * store (S3, R2…) later without touching the callers.
 */
@Injectable()
export class LocalFileStorage implements OnModuleInit {
  private readonly logger = new Logger(LocalFileStorage.name);
  private readonly root: string;

  constructor(config: ConfigService) {
    this.root = uploadRoot(config.get<string>('UPLOAD_DIR'));
  }

  /**
   * Startup check: says in the log right away when the upload folder cannot be
   * written (missing volume, wrong owner), instead of failing on the first upload.
   */
  async onModuleInit(): Promise<void> {
    try {
      await mkdir(this.root, { recursive: true });
      await access(this.root, constants.W_OK);
    } catch (error) {
      this.logger.error(
        `UPLOAD_DIR ${this.root} is not writable: ${String(error)}. Photo and logo uploads will fail until it is (create it and give the app user write access).`,
      );
    }
  }

  /**
   * Saves the bytes; returns the public URL path. A disk problem (folder not
   * writable, disk full) is logged with its cause and answered with 503
   * UPLOAD_STORAGE_FAILED, not a bare 500.
   */
  async save(
    folder: 'users' | 'shops' | 'products',
    bytes: Buffer,
    ext: string,
  ): Promise<string> {
    const name = `${randomUUID()}.${ext}`;
    const dir = join(this.root, folder);
    try {
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, name), bytes, { flag: 'wx' });
    } catch (error) {
      this.logger.error(`Could not save an upload in ${dir}: ${String(error)}`);
      throw new ServiceUnavailableException({
        code: 'UPLOAD_STORAGE_FAILED',
        message:
          'The server could not save the file. Check that UPLOAD_DIR exists and the app can write to it.',
      });
    }
    return `${UPLOADS_URL_PREFIX}${folder}/${name}`;
  }

  /**
   * Deletes a file previously returned by save(). Ignores URLs that are not
   * ours (external photo URLs) and files that are already gone.
   */
  async remove(url: string | null | undefined): Promise<void> {
    if (!url?.startsWith(UPLOADS_URL_PREFIX)) return;
    const path = normalize(
      join(this.root, url.slice(UPLOADS_URL_PREFIX.length)),
    );
    if (!path.startsWith(this.root + sep)) return; // never leave the upload folder
    try {
      await unlink(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.logger.warn(`Could not delete ${url}: ${String(error)}`);
      }
    }
  }
}
