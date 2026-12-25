import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ChatAttachment, MessageMediaItem } from '../shared/types.ts';

const UPLOADS_DIR = path.resolve(process.cwd(), 'data', 'uploads');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
};

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  webm: 'video/webm',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  pdf: 'application/pdf',
  txt: 'text/plain',
};

function ensureUploadsDir(baseDir = UPLOADS_DIR): void {
  if (!fs.existsSync(baseDir)) {
    fs.mkdirSync(baseDir, { recursive: true });
  }
}

export function normalizeSafeMimeType(rawMime: string): string {
  const cleaned = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (cleaned in MIME_TO_EXT) return cleaned === 'image/jpg' ? 'image/jpeg' : cleaned;
  return '';
}

export function inferExtFromMime(mimeType: string, fallbackKind: MessageMediaItem['kind']): string {
  const safe = normalizeSafeMimeType(mimeType);
  if (safe && MIME_TO_EXT[safe]) return MIME_TO_EXT[safe];
  if (fallbackKind === 'image') return 'png';
  if (fallbackKind === 'audio') return 'wav';
  if (fallbackKind === 'video') return 'mp4';
  return 'pdf';
}

export function saveMediaBuffer(
  buffer: Buffer,
  mimeType: string,
  originalName: string,
  kind: MessageMediaItem['kind'],
  baseDir = UPLOADS_DIR,
): MessageMediaItem {
  ensureUploadsDir(baseDir);
  const id = crypto.randomUUID();
  const normalizedMime =
    normalizeSafeMimeType(mimeType) ||
    EXT_TO_MIME[inferExtFromMime(mimeType, kind)] ||
    'application/octet-stream';
  const ext = inferExtFromMime(normalizedMime, kind);
  const filePath = path.join(baseDir, `${id}.${ext}`);
  fs.writeFileSync(filePath, buffer);

  const metaPath = path.join(baseDir, `${id}.meta.json`);
  fs.writeFileSync(
    metaPath,
    JSON.stringify({
      id,
      mimeType: normalizedMime,
      ext,
      kind,
      name: originalName.slice(0, 120),
    }),
    'utf8',
  );

  return {
    id,
    name: originalName.slice(0, 120),
    mimeType: normalizedMime,
    kind,
    url: `/api/media/${id}`,
  };
}

export function saveAttachmentToDisk(
  att: ChatAttachment,
  baseDir = UPLOADS_DIR,
): MessageMediaItem {
  const rawBase64 = att.dataBase64.includes(',')
    ? att.dataBase64.slice(att.dataBase64.indexOf(',') + 1)
    : att.dataBase64;
  const buffer = Buffer.from(rawBase64, 'base64');
  return saveMediaBuffer(buffer, att.mimeType, att.name, att.kind, baseDir);
}

export function resolveMediaFile(
  id: string,
  baseDir = UPLOADS_DIR,
): { filePath: string; mimeType: string; name: string } | null {
  if (!id || !UUID_REGEX.test(id)) {
    return null;
  }

  const resolvedBase = path.resolve(baseDir);
  const metaPath = path.resolve(resolvedBase, `${id}.meta.json`);
  if (!metaPath.startsWith(`${resolvedBase}${path.sep}`)) {
    return null;
  }

  if (!fs.existsSync(metaPath)) {
    return null;
  }

  try {
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as {
      ext?: string;
      mimeType?: string;
      name?: string;
    };
    const ext = typeof meta.ext === 'string' && /^[a-z0-9]{2,5}$/i.test(meta.ext) ? meta.ext : '';
    if (!ext) return null;

    const filePath = path.resolve(resolvedBase, `${id}.${ext}`);
    if (!filePath.startsWith(`${resolvedBase}${path.sep}`)) {
      return null;
    }
    if (!fs.existsSync(filePath)) {
      return null;
    }

    const mimeType =
      typeof meta.mimeType === 'string' && meta.mimeType.includes('/')
        ? meta.mimeType
        : EXT_TO_MIME[ext] ?? 'application/octet-stream';

    return {
      filePath,
      mimeType,
      name: typeof meta.name === 'string' ? meta.name : `${id}.${ext}`,
    };
  } catch {
    return null;
  }
}
