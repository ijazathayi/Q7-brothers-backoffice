// Back Office Configuration
// IMPORTANT: The Back Office ONLY communicates with the Backend API (database layer).
// It MUST NOT contact or reference the customer-facing Frontend directly.
const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
const PRODUCTION_API_URL = 'https://q7-brothers-server.onrender.com';

export const API_BASE_URL =
  window.Q7_API_URL ||
  (!isLocal && PRODUCTION_API_URL ? PRODUCTION_API_URL : `http://${window.location.hostname || 'localhost'}:4000`);

const EMPTY_IMAGE =
  'data:image/svg+xml;charset=UTF-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 440">' +
      '<rect width="400" height="440" fill="#141418"/>' +
      '<g fill="none" stroke="#4d4d59" stroke-width="10" stroke-linecap="round" stroke-linejoin="round">' +
        '<rect x="132" y="152" width="136" height="116" rx="14"/>' +
        '<circle cx="166" cy="188" r="11"/>' +
        '<path d="M138 252l38-34 28 24 24-20 32 30"/>' +
      '</g>' +
    '</svg>'
  );

export function mediaUrl(url) {
  if (!url) return EMPTY_IMAGE;
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  if (url.startsWith('/uploads/')) return `${API_BASE_URL}${url}`;
  return url;
}
