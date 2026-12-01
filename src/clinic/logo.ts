/** Keep the PDF embed small enough that printing stays responsive on the phone. */
export const LOGO_MAX_BYTES = 1_500_000;

export type LogoMime = 'image/jpeg' | 'image/png';
export type LogoProblem = 'type' | 'size' | 'empty';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const DATA_URI = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;

export function logoMime(type: string, name: string): LogoMime | null {
  const mime = type.toLowerCase().split(';')[0]?.trim() ?? '';
  if (mime === 'image/png') return 'image/png';
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'image/jpeg';
  if (mime.startsWith('image/')) return null;
  const lower = name.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return null;
}

export function logoBytesMatch(bytes: Uint8Array, mime: LogoMime): boolean {
  if (mime === 'image/png') {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    );
  }
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

export function logoRejection(byteLength: number, mime: LogoMime | null): LogoProblem | null {
  if (!mime) return 'type';
  if (!Number.isFinite(byteLength) || byteLength <= 0) return 'empty';
  if (byteLength > LOGO_MAX_BYTES) return 'size';
  return null;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const left = bytes.length - index;
    const a = bytes[index] ?? 0;
    const b = left > 1 ? (bytes[index + 1] ?? 0) : 0;
    const c = left > 2 ? (bytes[index + 2] ?? 0) : 0;
    const chunk = (a << 16) | (b << 8) | c;
    out += ALPHABET[(chunk >> 18) & 63];
    out += ALPHABET[(chunk >> 12) & 63];
    out += left > 1 ? ALPHABET[(chunk >> 6) & 63] : '=';
    out += left > 2 ? ALPHABET[chunk & 63] : '=';
  }
  return out;
}

export function logoDataUri(bytes: Uint8Array, mime: LogoMime): string {
  return `data:${mime};base64,${bytesToBase64(bytes)}`;
}

/** Returns an img tag only for a logo data URI this app produced. */
export function logoMarkup(dataUri: string | null | undefined): string {
  if (!dataUri || !DATA_URI.test(dataUri)) return '';
  return `<img src="${dataUri}" alt="" height="48" style="display:block;height:48px;width:auto;max-width:180px;margin:0 0 8px"/>`;
}
