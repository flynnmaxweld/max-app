export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const DRIVE_ROOT_FOLDER = 'MAX';

export interface RemoteFileMeta {
  id: string;
  name: string;
  path: string; // e.g. 'MAX/vault.json' or 'MAX/changes/dev-1/000001.enc'
  size: number;
  modifiedTime: string;
  md5Checksum?: string;
}

export class SyncAuthError extends Error {
  constructor(message = 'Google Drive authentication expired. Reconnect to sync.') {
    super(message);
    this.name = 'SyncAuthError';
  }
}

export class SyncNetworkError extends Error {
  constructor(message = 'Network unavailable while syncing with Drive.') {
    super(message);
    this.name = 'SyncNetworkError';
  }
}

export interface SyncAdapter {
  readonly name: string;
  isConnected(): boolean;
  connect(interactive?: boolean): Promise<{ email: string | null }>;
  disconnect(): Promise<void>;
  ensureLayout(deviceId: string): Promise<void>;
  listFiles(folderPath: string): Promise<RemoteFileMeta[]>;
  listSubfolders(folderPath: string): Promise<string[]>;
  readText(path: string): Promise<string | null>;
  readBytes(path: string): Promise<Uint8Array | null>;
  writeText(path: string, content: string, mimeType?: string): Promise<RemoteFileMeta>;
  writeBytes(path: string, content: Uint8Array, mimeType?: string): Promise<RemoteFileMeta>;
  deleteFile(path: string): Promise<void>;
}

export interface NativeGoogleTokenProvider {
  getAccessToken(interactive: boolean): Promise<{
    accessToken: string;
    email?: string | null;
    expiresInSeconds?: number;
  }>;
  signOut?: () => Promise<void>;
}

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GisWindow {
  google?: {
    accounts?: {
      oauth2?: {
        initTokenClient: (config: {
          client_id: string;
          scope: string;
          prompt?: string;
          callback: (resp: GisTokenResponse) => void;
          error_callback?: (err: { type?: string; message?: string }) => void;
        }) => { requestAccessToken: (overrideConfig?: { prompt?: string }) => void };
        revoke?: (token: string, done: () => void) => void;
      };
    };
  };
  __MAX_ANDROID_GOOGLE_AUTH__?: NativeGoogleTokenProvider;
}

export interface GoogleDriveAdapterOptions {
  clientId: string;
  nativeTokenProvider?: NativeGoogleTokenProvider;
  fetchImpl?: typeof fetch;
}

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';

function normalizePath(path: string): string {
  return path.replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/');
}

function splitParentAndName(path: string): { parent: string; name: string } {
  const clean = normalizePath(path);
  const idx = clean.lastIndexOf('/');
  if (idx === -1) return { parent: '', name: clean };
  return { parent: clean.slice(0, idx), name: clean.slice(idx + 1) };
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export class GoogleDriveAdapter implements SyncAdapter {
  readonly name = 'GoogleDrive';
  private clientId: string;
  private nativeTokenProvider?: NativeGoogleTokenProvider;
  private fetchImpl: typeof fetch;
  private accessToken: string | null = null;
  private tokenExpiresAtMs = 0;
  private userEmail: string | null = null;
  private folderIdCache = new Map<string, string>();
  private fileIdCache = new Map<string, string>();

  constructor(options: GoogleDriveAdapterOptions) {
    this.clientId = options.clientId.trim();
    this.nativeTokenProvider = options.nativeTokenProvider;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  setClientId(clientId: string): void {
    this.clientId = clientId.trim();
  }

  setAccessToken(token: string | null, expiresInSeconds = 3500, email?: string | null): void {
    this.accessToken = token;
    this.tokenExpiresAtMs = token ? Date.now() + expiresInSeconds * 1000 : 0;
    if (email !== undefined) {
      this.userEmail = email;
    }
  }

  isConnected(): boolean {
    return Boolean(this.accessToken && Date.now() < this.tokenExpiresAtMs - 15_000);
  }

  async connect(interactive = true): Promise<{ email: string | null }> {
    const win = globalThis as unknown as GisWindow;
    const nativeProvider = this.nativeTokenProvider ?? win.__MAX_ANDROID_GOOGLE_AUTH__;
    if (nativeProvider) {
      const res = await nativeProvider.getAccessToken(interactive);
      this.setAccessToken(res.accessToken, res.expiresInSeconds ?? 3500, res.email ?? null);
      return { email: this.userEmail };
    }

    if (!this.clientId) {
      throw new SyncAuthError('Google OAuth Client ID is not configured in Settings.');
    }

    await this.ensureGisScriptLoaded();
    const oauth2 = win.google?.accounts?.oauth2;
    if (!oauth2) {
      throw new SyncAuthError('Google Identity Services failed to load.');
    }

    const tokenResp = await new Promise<GisTokenResponse>((resolve, reject) => {
      const client = oauth2.initTokenClient({
        client_id: this.clientId,
        scope: DRIVE_FILE_SCOPE,
        callback: (resp) => {
          if (resp.error || !resp.access_token) {
            reject(new SyncAuthError(resp.error_description || resp.error || 'OAuth denied.'));
          } else {
            resolve(resp);
          }
        },
        error_callback: (err) => {
          reject(new SyncAuthError(err?.message || err?.type || 'Google sign-in cancelled.'));
        },
      });
      client.requestAccessToken({ prompt: interactive ? '' : 'none' });
    });

    this.setAccessToken(tokenResp.access_token ?? null, tokenResp.expires_in ?? 3500);
    this.userEmail = await this.fetchUserEmail().catch(() => this.userEmail);
    return { email: this.userEmail };
  }

  async disconnect(): Promise<void> {
    const win = globalThis as unknown as GisWindow;
    const token = this.accessToken;
    this.accessToken = null;
    this.tokenExpiresAtMs = 0;
    this.userEmail = null;
    this.folderIdCache.clear();
    this.fileIdCache.clear();

    const nativeProvider = this.nativeTokenProvider ?? win.__MAX_ANDROID_GOOGLE_AUTH__;
    if (nativeProvider?.signOut) {
      await nativeProvider.signOut().catch(() => {});
    }
    if (token && win.google?.accounts?.oauth2?.revoke) {
      await new Promise<void>((resolve) => {
        win.google!.accounts!.oauth2!.revoke!(token, () => resolve());
      });
    }
  }

  private async ensureGisScriptLoaded(): Promise<void> {
    const win = globalThis as unknown as GisWindow;
    if (win.google?.accounts?.oauth2) return;
    if (typeof document === 'undefined') {
      throw new SyncAuthError('Browser document unavailable for Google Identity Services.');
    }
    await new Promise<void>((resolve, reject) => {
      const existing = document.querySelector('script[data-max-gis="true"]');
      if (existing) {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new SyncAuthError('Failed to load GIS.')), {
          once: true,
        });
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.dataset.maxGis = 'true';
      script.onload = () => resolve();
      script.onerror = () => reject(new SyncAuthError('Failed to load Google Identity Services.'));
      document.head.appendChild(script);
    });
  }

  private async fetchUserEmail(): Promise<string | null> {
    const resp = await this.authedFetch(`${DRIVE_API_BASE}/about?fields=user(emailAddress)`);
    const data = (await resp.json()) as { user?: { emailAddress?: string } };
    return data.user?.emailAddress ?? null;
  }

  private async authedFetch(url: string, init?: RequestInit): Promise<Response> {
    if (!this.isConnected() || !this.accessToken) {
      throw new SyncAuthError();
    }
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        ...init,
        headers: {
          ...(init?.headers ?? {}),
          Authorization: `Bearer ${this.accessToken}`,
        },
      });
    } catch (err) {
      throw new SyncNetworkError(err instanceof Error ? err.message : 'Drive request failed.');
    }

    if (response.status === 401 || response.status === 403) {
      if (response.status === 401) {
        this.accessToken = null;
        this.tokenExpiresAtMs = 0;
        throw new SyncAuthError();
      }
    }
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(`Google Drive API error ${response.status}: ${body}`);
    }
    return response;
  }

  private async resolveFolderId(folderPath: string, createIfMissing: boolean): Promise<string | null> {
    const clean = normalizePath(folderPath);
    if (!clean) return 'root';
    const cached = this.folderIdCache.get(clean);
    if (cached) return cached;

    const parts = clean.split('/');
    let parentId = 'root';
    let currentPath = '';
    for (const part of parts) {
      currentPath = currentPath ? `${currentPath}/${part}` : part;
      const partCached = this.folderIdCache.get(currentPath);
      if (partCached) {
        parentId = partCached;
        continue;
      }

      const q = `'${escapeDriveQueryValue(parentId)}' in parents and name='${escapeDriveQueryValue(
        part
      )}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
      const url = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=10`;
      const resp = await this.authedFetch(url);
      const data = (await resp.json()) as { files?: Array<{ id: string; name: string }> };
      let folderId = data.files?.[0]?.id;

      if (!folderId) {
        if (!createIfMissing) return null;
        const createResp = await this.authedFetch(`${DRIVE_API_BASE}/files?fields=id`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: part,
            mimeType: 'application/vnd.google-apps.folder',
            parents: [parentId],
          }),
        });
        const created = (await createResp.json()) as { id: string };
        folderId = created.id;
      }
      this.folderIdCache.set(currentPath, folderId);
      parentId = folderId;
    }

    return parentId;
  }

  private async findFileMeta(path: string): Promise<RemoteFileMeta | null> {
    const clean = normalizePath(path);
    const { parent, name } = splitParentAndName(clean);
    const parentId = await this.resolveFolderId(parent, false);
    if (!parentId) return null;

    const q = `'${escapeDriveQueryValue(parentId)}' in parents and name='${escapeDriveQueryValue(
      name
    )}' and mimeType!='application/vnd.google-apps.folder' and trashed=false`;
    const url = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(
      q
    )}&fields=files(id,name,size,modifiedTime,md5Checksum)&pageSize=10`;
    const resp = await this.authedFetch(url);
    const data = (await resp.json()) as {
      files?: Array<{
        id: string;
        name: string;
        size?: string;
        modifiedTime?: string;
        md5Checksum?: string;
      }>;
    };
    const f = data.files?.[0];
    if (!f) return null;
    this.fileIdCache.set(clean, f.id);
    return {
      id: f.id,
      name: f.name,
      path: clean,
      size: Number(f.size ?? 0),
      modifiedTime: f.modifiedTime ?? new Date().toISOString(),
      md5Checksum: f.md5Checksum,
    };
  }

  async ensureLayout(deviceId: string): Promise<void> {
    await this.resolveFolderId(DRIVE_ROOT_FOLDER, true);
    await this.resolveFolderId(`${DRIVE_ROOT_FOLDER}/changes`, true);
    await this.resolveFolderId(`${DRIVE_ROOT_FOLDER}/changes/${deviceId}`, true);
    await this.resolveFolderId(`${DRIVE_ROOT_FOLDER}/snapshots`, true);
    await this.resolveFolderId(`${DRIVE_ROOT_FOLDER}/attachments`, true);
    await this.resolveFolderId(`${DRIVE_ROOT_FOLDER}/backups`, true);
  }

  async listFiles(folderPath: string): Promise<RemoteFileMeta[]> {
    const cleanFolder = normalizePath(folderPath);
    const folderId = await this.resolveFolderId(cleanFolder, false);
    if (!folderId) return [];

    const q = `'${escapeDriveQueryValue(
      folderId
    )}' in parents and mimeType!='application/vnd.google-apps.folder' and trashed=false`;
    const url = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(
      q
    )}&fields=files(id,name,size,modifiedTime,md5Checksum)&pageSize=1000`;
    const resp = await this.authedFetch(url);
    const data = (await resp.json()) as {
      files?: Array<{
        id: string;
        name: string;
        size?: string;
        modifiedTime?: string;
        md5Checksum?: string;
      }>;
    };
    return (data.files ?? []).map((f) => {
      const path = `${cleanFolder}/${f.name}`;
      this.fileIdCache.set(path, f.id);
      return {
        id: f.id,
        name: f.name,
        path,
        size: Number(f.size ?? 0),
        modifiedTime: f.modifiedTime ?? new Date().toISOString(),
        md5Checksum: f.md5Checksum,
      };
    });
  }

  async listSubfolders(folderPath: string): Promise<string[]> {
    const cleanFolder = normalizePath(folderPath);
    const folderId = await this.resolveFolderId(cleanFolder, false);
    if (!folderId) return [];

    const q = `'${escapeDriveQueryValue(
      folderId
    )}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`;
    const url = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=1000`;
    const resp = await this.authedFetch(url);
    const data = (await resp.json()) as { files?: Array<{ id: string; name: string }> };
    return (data.files ?? []).map((f) => {
      const subPath = `${cleanFolder}/${f.name}`;
      this.folderIdCache.set(subPath, f.id);
      return f.name;
    });
  }

  async readText(path: string): Promise<string | null> {
    const bytes = await this.readBytes(path);
    if (!bytes) return null;
    return new TextDecoder().decode(bytes);
  }

  async readBytes(path: string): Promise<Uint8Array | null> {
    const clean = normalizePath(path);
    let fileId: string | undefined = this.fileIdCache.get(clean);
    if (!fileId) {
      const meta = await this.findFileMeta(clean);
      fileId = meta?.id;
    }
    if (!fileId) return null;

    try {
      const resp = await this.authedFetch(`${DRIVE_API_BASE}/files/${fileId}?alt=media`);
      const buf = await resp.arrayBuffer();
      return new Uint8Array(buf);
    } catch (err) {
      if (err instanceof Error && err.message.includes('404')) {
        this.fileIdCache.delete(clean);
        return null;
      }
      throw err;
    }
  }

  async writeText(
    path: string,
    content: string,
    mimeType = 'application/json'
  ): Promise<RemoteFileMeta> {
    return this.writeBytes(path, new TextEncoder().encode(content), mimeType);
  }

  async writeBytes(
    path: string,
    content: Uint8Array,
    mimeType = 'application/octet-stream'
  ): Promise<RemoteFileMeta> {
    const clean = normalizePath(path);
    const { parent, name } = splitParentAndName(clean);
    const parentId = (await this.resolveFolderId(parent, true)) ?? 'root';
    const existing = await this.findFileMeta(clean);

    const boundary = `max_boundary_${Math.random().toString(36).slice(2)}`;
    const metadataObj = existing ? { name } : { name, parents: [parentId] };
    const preamble =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadataObj)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${mimeType}\r\n\r\n`;
    const epilogue = `\r\n--${boundary}--`;

    const enc = new TextEncoder();
    const preBytes = enc.encode(preamble);
    const epiBytes = enc.encode(epilogue);
    const body = new Uint8Array(preBytes.length + content.length + epiBytes.length);
    body.set(preBytes, 0);
    body.set(content, preBytes.length);
    body.set(epiBytes, preBytes.length + content.length);

    const url = existing
      ? `${DRIVE_UPLOAD_BASE}/files/${existing.id}?uploadType=multipart&fields=id,name,size,modifiedTime,md5Checksum`
      : `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,size,modifiedTime,md5Checksum`;

    const resp = await this.authedFetch(url, {
      method: existing ? 'PATCH' : 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    });
    const f = (await resp.json()) as {
      id: string;
      name: string;
      size?: string;
      modifiedTime?: string;
      md5Checksum?: string;
    };
    this.fileIdCache.set(clean, f.id);
    return {
      id: f.id,
      name: f.name,
      path: clean,
      size: Number(f.size ?? content.byteLength),
      modifiedTime: f.modifiedTime ?? new Date().toISOString(),
      md5Checksum: f.md5Checksum,
    };
  }

  async deleteFile(path: string): Promise<void> {
    const clean = normalizePath(path);
    const meta = await this.findFileMeta(clean);
    if (!meta) return;
    await this.authedFetch(`${DRIVE_API_BASE}/files/${meta.id}`, { method: 'DELETE' });
    this.fileIdCache.delete(clean);
  }
}

interface SimulatedFileRecord {
  id: string;
  path: string;
  name: string;
  bytes: Uint8Array;
  modifiedTime: string;
}

/**
 * Shared in-memory cloud backend for testing multi-device offline sync,
 * partial upload failures, duplicate uploads, and Drive file tampering.
 */
export class SimulatedDriveCloud {
  private files = new Map<string, SimulatedFileRecord>();
  private folders = new Set<string>([DRIVE_ROOT_FOLDER]);
  private nextId = 1;

  ensureFolder(folderPath: string): void {
    const clean = normalizePath(folderPath);
    if (!clean) return;
    const parts = clean.split('/');
    let curr = '';
    for (const p of parts) {
      curr = curr ? `${curr}/${p}` : p;
      this.folders.add(curr);
    }
  }

  listFiles(folderPath: string): RemoteFileMeta[] {
    const clean = normalizePath(folderPath);
    const prefix = `${clean}/`;
    const out: RemoteFileMeta[] = [];
    for (const rec of this.files.values()) {
      if (rec.path.startsWith(prefix)) {
        const rest = rec.path.slice(prefix.length);
        if (!rest.includes('/')) {
          out.push({
            id: rec.id,
            name: rec.name,
            path: rec.path,
            size: rec.bytes.byteLength,
            modifiedTime: rec.modifiedTime,
          });
        }
      }
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  listSubfolders(folderPath: string): string[] {
    const clean = normalizePath(folderPath);
    const prefix = `${clean}/`;
    const subs = new Set<string>();
    for (const folder of this.folders) {
      if (folder.startsWith(prefix)) {
        const rest = folder.slice(prefix.length);
        const first = rest.split('/')[0];
        if (first) subs.add(first);
      }
    }
    for (const rec of this.files.values()) {
      if (rec.path.startsWith(prefix)) {
        const rest = rec.path.slice(prefix.length);
        if (rest.includes('/')) {
          subs.add(rest.split('/')[0]);
        }
      }
    }
    return Array.from(subs).sort();
  }

  readBytes(path: string): Uint8Array | null {
    const rec = this.files.get(normalizePath(path));
    return rec ? new Uint8Array(rec.bytes) : null;
  }

  writeBytes(path: string, bytes: Uint8Array, customModifiedTime?: string): RemoteFileMeta {
    const clean = normalizePath(path);
    const { parent, name } = splitParentAndName(clean);
    if (parent) this.ensureFolder(parent);
    const existing = this.files.get(clean);
    const id = existing?.id ?? `sim-file-${this.nextId++}`;
    const modifiedTime = customModifiedTime ?? new Date().toISOString();
    this.files.set(clean, {
      id,
      path: clean,
      name,
      bytes: new Uint8Array(bytes),
      modifiedTime,
    });
    return {
      id,
      name,
      path: clean,
      size: bytes.byteLength,
      modifiedTime,
    };
  }

  deletePath(path: string): void {
    this.files.delete(normalizePath(path));
  }

  corruptText(path: string, corruptedContent: string): void {
    const clean = normalizePath(path);
    const existing = this.files.get(clean);
    if (!existing) return;
    existing.bytes = new TextEncoder().encode(corruptedContent);
    existing.modifiedTime = new Date().toISOString();
  }

  listAllPaths(): string[] {
    return Array.from(this.files.keys()).sort();
  }
}

export class LocalDriveSimulatorAdapter implements SyncAdapter {
  readonly name = 'LocalDriveSimulator';
  readonly cloud: SimulatedDriveCloud;
  private connected = true;
  private online = true;
  private email: string | null;
  private failNextWriteMatch: RegExp | null = null;

  constructor(
    cloud = new SimulatedDriveCloud(),
    options?: { connected?: boolean; online?: boolean; email?: string | null }
  ) {
    this.cloud = cloud;
    this.connected = options?.connected ?? true;
    this.online = options?.online ?? true;
    this.email = options?.email ?? 'simulator@max.local';
  }

  setOnline(online: boolean): void {
    this.online = online;
  }

  setConnected(connected: boolean): void {
    this.connected = connected;
  }

  failNextWriteFor(pattern: RegExp): void {
    this.failNextWriteMatch = pattern;
  }

  isConnected(): boolean {
    return this.connected;
  }

  async connect(): Promise<{ email: string | null }> {
    this.connected = true;
    return { email: this.email };
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  private assertReady(): void {
    if (!this.connected) throw new SyncAuthError();
    if (!this.online) throw new SyncNetworkError();
  }

  async ensureLayout(deviceId: string): Promise<void> {
    this.assertReady();
    this.cloud.ensureFolder(DRIVE_ROOT_FOLDER);
    this.cloud.ensureFolder(`${DRIVE_ROOT_FOLDER}/changes/${deviceId}`);
    this.cloud.ensureFolder(`${DRIVE_ROOT_FOLDER}/snapshots`);
    this.cloud.ensureFolder(`${DRIVE_ROOT_FOLDER}/attachments`);
    this.cloud.ensureFolder(`${DRIVE_ROOT_FOLDER}/backups`);
  }

  async listFiles(folderPath: string): Promise<RemoteFileMeta[]> {
    this.assertReady();
    return this.cloud.listFiles(folderPath);
  }

  async listSubfolders(folderPath: string): Promise<string[]> {
    this.assertReady();
    return this.cloud.listSubfolders(folderPath);
  }

  async readText(path: string): Promise<string | null> {
    const bytes = await this.readBytes(path);
    return bytes ? new TextDecoder().decode(bytes) : null;
  }

  async readBytes(path: string): Promise<Uint8Array | null> {
    this.assertReady();
    return this.cloud.readBytes(path);
  }

  async writeText(path: string, content: string): Promise<RemoteFileMeta> {
    return this.writeBytes(path, new TextEncoder().encode(content));
  }

  async writeBytes(path: string, content: Uint8Array): Promise<RemoteFileMeta> {
    this.assertReady();
    if (this.failNextWriteMatch && this.failNextWriteMatch.test(path)) {
      this.failNextWriteMatch = null;
      throw new SyncNetworkError(`Simulated interrupted upload for ${path}`);
    }
    return this.cloud.writeBytes(path, content);
  }

  async deleteFile(path: string): Promise<void> {
    this.assertReady();
    this.cloud.deletePath(path);
  }
}
