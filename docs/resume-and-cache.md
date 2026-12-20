# Resume and Cache

> Want resume to work after a browser change or cleared data, without relying on a cache? Add a `status` endpoint:
> see [advanced features](./advanced-features.md#resume-from-the-server-with-a-status-endpoint).

## Resume an upload after a reload

Enable upload resumption after page refresh or network failure.

```typescript
// Step 1: Enable auto-save during upload
const uploader = new ChunkedFileUploader(
  dispatcher,
  new IndexedDBCache(),
  {
    autoSave: true,    // ← Save progress after each chunk
    concurrency: 3
  }
);

// Step 2: On page load, check for saved progress
async function startOrResumeUpload(file: File) {
  const resumeData = await uploader.loadResumeData(file.name);

  uploader.withFile(file).withEndpoints(endpoints);

  if (resumeData) {
    const confirmed = confirm(
      `Resume upload from ${resumeData.uploadedChunks} chunks? ` +
      `(${Math.round(resumeData.lastBytePosition / 1024 / 1024)}MB already uploaded)`
    );

    if (confirmed) {
      // Resume from where we left off
      await uploader.resumeUpload(resumeData);
      return;
    }
  }

  // Start fresh
  await uploader.upload();
}
```

---

## The cache interface

```typescript
import type { UploadResumeCacheInterface } from '@wlindabla/file_uploader/cache';
import type { ResumeData } from '@wlindabla/file_uploader/types';
```

Your cache implementation **must** implement this interface.
The library exports `DefaultUploadResumeCacheAdapter` (in memory, lost on reload).
For persistence, write your own adapter (localStorage, IndexedDB, Redis, filesystem, etc.).

```typescript
interface UploadResumeCacheInterface {
  /** Resolve null when nothing is saved for this key. Reject only on a real error. */
  getItem(key: string): Promise<ResumeData | null>;
  setItem(key: string, value: ResumeData): Promise<void>;
  /** Optional. Called after a successful upload to delete the saved progress. */
  removeItem?(key: string): Promise<void>;
}
```

Progress is saved under the key `upload_<fileName>`.

## Example adapters

### Browser — localStorage

```typescript
class LocalStorageCache implements UploadResumeCacheInterface {
  async getItem(key: string): Promise<ResumeData | null> {
    const item = localStorage.getItem(key);
    return item ? JSON.parse(item) : null;
  }

  async setItem(key: string, value: ResumeData): Promise<void> {
    localStorage.setItem(key, JSON.stringify(value));
  }

  async removeItem(key: string): Promise<void> {
    localStorage.removeItem(key);
  }
}
```

### Browser — IndexedDB

```typescript
class IndexedDBCache implements UploadResumeCacheInterface {
  private db: IDBDatabase | null = null;

  private async openDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('file-uploader-cache', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('uploads');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async getItem(key: string): Promise<ResumeData | null> {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('uploads', 'readonly');
      const request = tx.objectStore('uploads').get(key);
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => reject(request.error);
    });
  }

  async setItem(key: string, value: ResumeData): Promise<void> {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('uploads', 'readwrite');
      tx.objectStore('uploads').put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async removeItem(key: string): Promise<void> {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('uploads', 'readwrite');
      tx.objectStore('uploads').delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}
```

### Node.js — Redis

```typescript
import { createClient } from 'redis';

class RedisCache implements UploadResumeCacheInterface {
  private client = createClient({ url: process.env.REDIS_URL });

  constructor() {
    this.client.connect();
  }

  async getItem(key: string): Promise<ResumeData | null> {
    const item = await this.client.get(key);
    return item ? JSON.parse(item) : null;
  }

  async setItem(key: string, value: ResumeData): Promise<void> {
    // TTL: 24 hours
    await this.client.set(key, JSON.stringify(value), { EX: 86400 });
  }

  async removeItem(key: string): Promise<void> {
    await this.client.del(key);
  }
}
```

### Node.js — Filesystem

```typescript
import fs from 'fs/promises';
import path from 'path';

class FileSystemCache implements UploadResumeCacheInterface {
  constructor(private readonly cacheDir: string = '/tmp/upload-cache') {
    fs.mkdir(cacheDir, { recursive: true }).catch(() => {});
  }

  private filePath(key: string): string {
    // The key contains the file name: encode it so it can never point outside cacheDir
    return path.join(this.cacheDir, `${encodeURIComponent(key)}.json`);
  }

  async getItem(key: string): Promise<ResumeData | null> {
    try {
      const content = await fs.readFile(this.filePath(key), 'utf-8');
      return JSON.parse(content);
    } catch {
      return null;
    }
  }

  async setItem(key: string, value: ResumeData): Promise<void> {
    await fs.writeFile(this.filePath(key), JSON.stringify(value), 'utf-8');
  }

  async removeItem(key: string): Promise<void> {
    await fs.unlink(this.filePath(key)).catch(() => {});
  }
}
```
