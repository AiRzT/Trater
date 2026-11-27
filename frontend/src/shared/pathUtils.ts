import type { OsFlavor } from './types';

export function detectRemoteOs(pathSample: string, unameOutput?: string): OsFlavor {
  if (unameOutput) {
    const lower = unameOutput.toLowerCase();
    if (
      lower.includes('windows') ||
      lower.includes('mingw') ||
      lower.includes('cygwin') ||
      lower.includes('msys')
    ) {
      return 'win32';
    }
    if (
      lower.includes('darwin') ||
      lower.includes('linux') ||
      lower.includes('freebsd') ||
      lower.includes('unix')
    ) {
      return 'posix';
    }
  }
  if (/^\/?[A-Za-z]:([\\/]|$)/.test(pathSample.trim())) {
    return 'win32';
  }
  return 'posix';
}

export function normalizePosixPath(input: string): string {
  const cleaned = input.replace(/\\/g, '/').replace(/\/+/g, '/');
  if (!cleaned || cleaned === '/') return '/';
  return cleaned.length > 1 && cleaned.endsWith('/') ? cleaned.slice(0, -1) : cleaned;
}

export function normalizeWinLocalPath(input: string): string {
  let cleaned = input.trim().replace(/\//g, '\\').replace(/\\+/g, '\\');
  if (/^[A-Za-z]:$/.test(cleaned)) {
    return `${cleaned.toUpperCase()}\\`;
  }
  if (/^\\[A-Za-z]:/.test(cleaned)) {
    cleaned = cleaned.slice(1);
  }
  if (/^[A-Za-z]:\\/.test(cleaned)) {
    cleaned = `${cleaned[0].toUpperCase()}:${cleaned.slice(2)}`;
  }
  if (cleaned.length > 3 && cleaned.endsWith('\\')) {
    cleaned = cleaned.slice(0, -1);
  }
  return cleaned || 'C:\\';
}

export function normalizeWinSftpPath(input: string): string {
  let cleaned = input.trim().replace(/\\/g, '/').replace(/\/+/g, '/');
  if (!cleaned || cleaned === '/') return '/';
  // Turn C:/Users/... into /C:/Users/... for consistent OpenSSH SFTP behavior
  if (/^[A-Za-z]:(\/|$)/.test(cleaned)) {
    cleaned = `/${cleaned[0].toUpperCase()}:${cleaned.slice(2)}`;
  } else if (/^\/[A-Za-z]:(\/|$)/.test(cleaned)) {
    cleaned = `/${cleaned[1].toUpperCase()}:${cleaned.slice(3)}`;
  }
  if (/^\/[A-Za-z]:$/.test(cleaned)) {
    return `${cleaned}/`;
  }
  if (cleaned.length > 4 && cleaned.endsWith('/')) {
    cleaned = cleaned.slice(0, -1);
  }
  return cleaned;
}

export function normalizePath(input: string, os: OsFlavor, isSftpRemote = false): string {
  if (os === 'posix') {
    return normalizePosixPath(input);
  }
  return isSftpRemote ? normalizeWinSftpPath(input) : normalizeWinLocalPath(input);
}

export function toScpRemotePath(remotePath: string, os: OsFlavor): string {
  if (os === 'posix') {
    return normalizePosixPath(remotePath);
  }
  // Windows OpenSSH scp.exe expects C:/Users/... rather than /C:/Users/...
  let p = remotePath.replace(/\\/g, '/').replace(/\/+/g, '/');
  if (/^\/[A-Za-z]:(\/|$)/.test(p)) {
    p = p.slice(1);
  }
  if (/^[A-Za-z]:$/.test(p)) {
    p = `${p}/`;
  }
  return p;
}

export function joinPath(base: string, name: string, os: OsFlavor, isSftpRemote = false): string {
  const cleanName = name.replace(/^[\\/]+/, '');
  if (!cleanName) return normalizePath(base, os, isSftpRemote);
  if (os === 'posix') {
    const norm = normalizePosixPath(base);
    return norm === '/' ? `/${cleanName}` : `${norm}/${cleanName}`;
  }
  if (isSftpRemote) {
    const norm = normalizeWinSftpPath(base);
    if (norm === '/') return normalizeWinSftpPath(`/${cleanName}`);
    return norm.endsWith('/') ? `${norm}${cleanName}` : `${norm}/${cleanName}`;
  }
  const norm = normalizeWinLocalPath(base);
  return norm.endsWith('\\') ? `${norm}${cleanName}` : `${norm}\\${cleanName}`;
}

export function dirnamePath(target: string, os: OsFlavor, isSftpRemote = false): string | null {
  if (os === 'posix') {
    const norm = normalizePosixPath(target);
    if (norm === '/') return null;
    const idx = norm.lastIndexOf('/');
    if (idx <= 0) return '/';
    return norm.slice(0, idx);
  }
  if (isSftpRemote) {
    const norm = normalizeWinSftpPath(target);
    if (norm === '/') return null;
    if (/^\/[A-Za-z]:\/?$/.test(norm)) return '/';
    const idx = norm.lastIndexOf('/');
    if (idx <= 0) return '/';
    const parent = norm.slice(0, idx);
    return /^\/[A-Za-z]:$/.test(parent) ? `${parent}/` : parent;
  }
  const norm = normalizeWinLocalPath(target);
  if (/^[A-Za-z]:\\$/.test(norm)) return null;
  const idx = norm.lastIndexOf('\\');
  if (idx < 0) return null;
  const parent = norm.slice(0, idx);
  if (/^[A-Za-z]:$/.test(parent)) return `${parent}\\`;
  return parent;
}

export function basenamePath(target: string, os: OsFlavor): string {
  const norm = target.replace(/\\/g, '/').replace(/\/+$/, '');
  if (!norm || norm === '/') return os === 'posix' ? '/' : target;
  if (/^\/?[A-Za-z]:$/.test(norm)) return norm.replace(/^\//, '');
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}

export interface BreadcrumbSegment {
  label: string;
  path: string;
}

export function splitBreadcrumbs(
  target: string,
  os: OsFlavor,
  isSftpRemote = false
): BreadcrumbSegment[] {
  if (os === 'posix') {
    const norm = normalizePosixPath(target);
    const segments: BreadcrumbSegment[] = [{ label: '/', path: '/' }];
    if (norm === '/') return segments;
    const parts = norm.slice(1).split('/').filter(Boolean);
    let current = '';
    for (const part of parts) {
      current = `${current}/${part}`;
      segments.push({ label: part, path: current });
    }
    return segments;
  }

  if (isSftpRemote) {
    const norm = normalizeWinSftpPath(target);
    if (norm === '/') return [{ label: '/', path: '/' }];
    const parts = norm.slice(1).split('/').filter(Boolean);
    const segments: BreadcrumbSegment[] = [];
    let current = '';
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      current = `${current}/${part}`;
      const segPath = i === 0 && /^[A-Za-z]:$/.test(part) ? `${current}/` : current;
      segments.push({ label: part, path: segPath });
    }
    return segments;
  }

  const norm = normalizeWinLocalPath(target);
  const parts = norm.split('\\').filter(Boolean);
  const segments: BreadcrumbSegment[] = [];
  let current = '';
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (i === 0 && /^[A-Za-z]:$/.test(part)) {
      current = `${part}\\`;
      segments.push({ label: part, path: current });
    } else {
      current = current.endsWith('\\') ? `${current}${part}` : `${current}\\${part}`;
      segments.push({ label: part, path: current });
    }
  }
  return segments;
}

export function makeRenamedCandidate(filename: string, attempt: number): string {
  const dotIdx = filename.lastIndexOf('.');
  if (dotIdx <= 0) {
    return `${filename} (${attempt})`;
  }
  const stem = filename.slice(0, dotIdx);
  const ext = filename.slice(dotIdx);
  return `${stem} (${attempt})${ext}`;
}

export function quoteRemoteShellArg(arg: string, os: OsFlavor): string {
  if (os === 'posix') {
    return `'${arg.replace(/'/g, `'\\''`)}'`;
  }
  // Windows OpenSSH / cmd double-quote escaping
  return `"${arg.replace(/"/g, '\\"')}"`;
}

export function formatOctalMode(mode: number): string {
  const perms = mode & 0o777;
  const rwx = (val: number) =>
    `${val & 4 ? 'r' : '-'}${val & 2 ? 'w' : '-'}${val & 1 ? 'x' : '-'}`;
  return `${rwx((perms >> 6) & 7)}${rwx((perms >> 3) & 7)}${rwx(perms & 7)}`;
}
