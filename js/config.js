// Back Office Configuration
// IMPORTANT: The Back Office ONLY communicates with the Backend API (database layer).
// It MUST NOT contact or reference the customer-facing Frontend directly.
const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
const PRODUCTION_API_URL = ''; // Set your live Render backend URL here after deploying, e.g. https://q7-brothers-server.onrender.com

export const API_BASE_URL =
  window.Q7_API_URL ||
  (!isLocal && PRODUCTION_API_URL ? PRODUCTION_API_URL : `http://${window.location.hostname || 'localhost'}:4000`);

export function mediaUrl(url) {
  if (!url) return './assets/q7-logo.png';
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  if (url.startsWith('/uploads/')) return `${API_BASE_URL}${url}`;
  return url;
}
