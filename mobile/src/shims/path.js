// Minimal POSIX path helpers used by desktop code (basename / extname / join).
const norm = (p) => String(p || '').replace(/\\/g, '/');

module.exports = {
  sep: '/',
  basename: (p, ext) => {
    const b = norm(p).split('/').pop() || '';
    return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b;
  },
  extname: (p) => {
    const b = norm(p).split('/').pop() || '';
    const i = b.lastIndexOf('.');
    return i > 0 ? b.slice(i) : '';
  },
  dirname: (p) => {
    const parts = norm(p).split('/');
    parts.pop();
    return parts.join('/') || '.';
  },
  join: (...parts) => parts.map(norm).filter(Boolean).join('/').replace(/\/+/g, '/'),
  resolve: (...parts) => parts.map(norm).filter(Boolean).join('/').replace(/\/+/g, '/')
};
