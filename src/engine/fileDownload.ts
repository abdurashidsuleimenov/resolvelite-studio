import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export function isCapacitorNative(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Capacitor' in (window as unknown as Record<string, unknown>)
  );
}

export function isAndroidOrCapacitor(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent || '') || isCapacitorNative();
}

export function canNativeShareFile(filename: string, mimeType: string): boolean {
  if (isCapacitorNative()) return true;
  if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function') return false;
  try {
    const sample = new File([new Uint8Array([0])], filename, { type: mimeType || 'application/octet-stream' });
    return navigator.canShare({ files: [sample] });
  } catch {
    return false;
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error || new Error('Failed to read blob'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const commaIdx = dataUrl.indexOf(',');
      resolve(commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl);
    };
    reader.readAsDataURL(blob);
  });
}

export async function shareBlobFile(
  blob: Blob,
  filename: string,
  mimeType: string
): Promise<boolean> {
  if (isCapacitorNative()) {
    try {
      const base64 = await blobToBase64(blob);
      const safeName = filename.replace(/[^a-zA-Z0-9а-яА-Я._-]/g, '_');
      await Filesystem.writeFile({
        path: safeName,
        data: base64,
        directory: Directory.Cache,
        recursive: true
      });
      const uriRes = await Filesystem.getUri({
        path: safeName,
        directory: Directory.Cache
      });
      await Share.share({
        title: filename,
        url: uriRes.uri
      });
      return true;
    } catch {
      return false;
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], filename, { type: mimeType || 'application/octet-stream' });
      if (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [file] })) {
        return false;
      }
      await navigator.share({ title: filename, files: [file] });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export async function saveBlobFile(
  blob: Blob,
  filename: string,
  mimeType: string
): Promise<'capacitor' | 'shared' | 'download'> {
  if (isCapacitorNative()) {
    try {
      const base64 = await blobToBase64(blob);
      const safeName = filename.replace(/[^a-zA-Z0-9а-яА-Я._-]/g, '_');
      await Filesystem.writeFile({
        path: `ResolveLite/${safeName}`,
        data: base64,
        directory: Directory.Documents,
        recursive: true
      });
      return 'capacitor';
    } catch {
      const ok = await shareBlobFile(blob, filename, mimeType);
      if (ok) return 'shared';
      throw new Error('Не удалось сохранить файл на Android');
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return 'download';
}
