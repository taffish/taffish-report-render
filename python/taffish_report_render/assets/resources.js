(() => {
  const sources = new Map();
  window.trrAsset = uri => sources.get(uri) || uri;
  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("img[data-trr-key]").forEach(image => sources.set(image.dataset.trrKey, image.src));
    document.querySelectorAll("img[data-trr-src]").forEach(image => {
      image.src = sources.get(image.dataset.trrSrc);
    });
  }, { once: true });
})();
