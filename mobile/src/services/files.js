// File helpers (expo-file-system, SDK 57 File/Paths API): write text or base64 to a
// file the user can share, read a picked file as base64.
import { File, Directory, Paths } from 'expo-file-system';
import { Buffer } from 'buffer';

export function safeName(name) {
  return String(name || 'file').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 120);
}

/** Write base64 data to the cache folder; returns the file uri. */
export function writeBase64(name, base64, dir = Paths.cache) {
  const file = new File(dir, safeName(name));
  if (file.exists) file.delete();
  file.create();
  file.write(new Uint8Array(Buffer.from(base64, 'base64')));
  return file.uri;
}

export function writeText(name, text, dir = Paths.cache) {
  const file = new File(dir, safeName(name));
  if (file.exists) file.delete();
  file.create();
  file.write(text);
  return file.uri;
}

export function readBase64(uri) {
  return new File(uri).base64Sync();
}

export function documentsDir(sub) {
  const d = new Directory(Paths.document, sub);
  if (!d.exists) d.create({ intermediates: true });
  return d;
}

export { File, Directory, Paths };
