// Shows a shimmer loader on every content image until it finishes loading.
// If an image fails, it is replaced with a neutral placeholder.

const PLACEHOLDER =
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

const SKIP_SELECTOR = '.login-brand img, .sidebar-brand img, [data-no-loader]';

function markLoaded(img) {
  img.dataset.imgState = 'loaded';
  img.classList.remove('img-loading');
  img.classList.add('img-ready');
}

function markError(img) {
  if (img.dataset.imgState === 'error') return;
  img.dataset.imgState = 'error';
  img.classList.remove('img-loading');
  img.classList.add('img-error');
  img.src = PLACEHOLDER;
}

function watchImage(img) {
  if (!img || img.dataset.imgState) return;
  if (img.matches(SKIP_SELECTOR)) return;

  img.dataset.imgState = 'loading';
  img.classList.add('img-loading');

  if (img.dataset.imgBound !== '1') {
    img.dataset.imgBound = '1';
    img.addEventListener('load', () => {
      if (img.dataset.imgState === 'error') return;
      markLoaded(img);
    });
    img.addEventListener('error', () => markError(img));
  }

  if (img.getAttribute('src') && img.complete) {
    if (img.naturalWidth > 0) markLoaded(img);
    else markError(img);
  }
}

function scan(root) {
  if (root.nodeType === 1 && root.tagName === 'IMG') watchImage(root);
  root.querySelectorAll?.('img').forEach(watchImage);
}

export function initImageLoaders() {
  const start = () => {
    scan(document);
    const observer = new MutationObserver((records) => {
      records.forEach((record) => {
        record.addedNodes.forEach((node) => {
          if (node.nodeType === 1) scan(node);
        });
      });
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
}
