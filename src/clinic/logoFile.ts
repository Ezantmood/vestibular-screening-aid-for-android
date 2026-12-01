import { File, Paths } from 'expo-file-system';
import {
  LOGO_MAX_BYTES,
  logoBytesMatch,
  logoDataUri,
  logoMime,
  logoRejection,
  type LogoMime,
  type LogoProblem,
} from './logo';

export type LogoPickResult = 'canceled' | 'saved' | LogoProblem;

function safeUid(uid: string): string {
  const cleaned = uid.replace(/[^A-Za-z0-9_-]/g, '_');
  if (!/^[A-Za-z0-9_-]+$/.test(cleaned)) throw new Error('Missing account id.');
  return cleaned;
}

function storedLogo(uid: string, ext: 'jpg' | 'png'): File {
  return new File(Paths.document, `clinic-logo-${safeUid(uid)}.${ext}`);
}

export function findClinicLogo(uid: string): File | null {
  const png = storedLogo(uid, 'png');
  if (png.exists && png.size > 0) return png;
  const jpg = storedLogo(uid, 'jpg');
  if (jpg.exists && jpg.size > 0) return jpg;
  return null;
}

export async function clinicLogoDataUri(uid: string): Promise<string | null> {
  const file = findClinicLogo(uid);
  if (!file) return null;
  const mime: LogoMime = file.extension.toLowerCase() === '.png' ? 'image/png' : 'image/jpeg';
  return logoDataUri(await file.bytes(), mime);
}

export async function removeClinicLogo(uid: string): Promise<void> {
  for (const ext of ['jpg', 'png'] as const) {
    const file = storedLogo(uid, ext);
    if (file.exists) file.delete();
  }
}

export async function pickAndSaveClinicLogo(uid: string): Promise<LogoPickResult> {
  const picked = await File.pickFileAsync({ mimeTypes: ['image/jpeg', 'image/png'] });
  if (picked.canceled || !picked.result) return 'canceled';
  const source = picked.result;
  const mime = logoMime(source.type, source.name);
  if (!mime) return 'type';
  if (source.size > LOGO_MAX_BYTES) return 'size';
  const bytes = await source.bytes();
  const problem = logoRejection(bytes.byteLength, mime);
  if (problem) return problem;
  if (!logoBytesMatch(bytes, mime)) return 'type';
  const ext = mime === 'image/png' ? 'png' : 'jpg';
  const dest = storedLogo(uid, ext);
  const other = storedLogo(uid, ext === 'png' ? 'jpg' : 'png');
  if (other.exists) other.delete();
  if (dest.exists) dest.delete();
  dest.write(bytes);
  return 'saved';
}
