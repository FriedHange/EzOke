import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function resolveNativeMediaSrc(uri: string): string {
  if (!uri) {
    return uri;
  }
  if (Capacitor.isNativePlatform()) {
    return Capacitor.convertFileSrc(uri);
  }
  return uri;
}

export async function readNativeTextFile(
  filePath: string,
  directory: Directory = Directory.Data,
): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) {
    return null;
  }
  try {
    const result = await Filesystem.readFile({
      path: filePath,
      directory,
      encoding: Encoding.UTF8,
    });
    return typeof result.data === 'string' ? result.data : await result.data.text();
  } catch {
    return null;
  }
}

export async function writeNativeTextFile(
  filePath: string,
  data: string,
  directory: Directory = Directory.Data,
): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) {
    return null;
  }
  try {
    const result = await Filesystem.writeFile({
      path: filePath,
      data,
      directory,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    return result.uri;
  } catch {
    return null;
  }
}

export async function deleteNativeFile(
  filePath: string,
  directory: Directory = Directory.Data,
): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    return;
  }
  try {
    await Filesystem.deleteFile({ path: filePath, directory });
  } catch {
    // Ignore missing file on cleanup.
  }
}

export async function statNativeFile(
  filePath: string,
  directory: Directory = Directory.Data,
): Promise<{ size: number; uri: string } | null> {
  if (!Capacitor.isNativePlatform()) {
    return null;
  }
  try {
    const stat = await Filesystem.stat({ path: filePath, directory });
    return { size: stat.size, uri: stat.uri };
  } catch {
    return null;
  }
}
