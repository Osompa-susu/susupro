// Phone cameras produce 3-8 MB photos. Uploading that over a weak mobile
// connection is slow, and storing it would fill the database quickly, so
// every book photo is shrunk and re-encoded as a JPEG in the browser first.
// A page of handwriting stays easily readable at this size. Re-encoding
// through a canvas also drops the camera's hidden metadata (GPS location,
// device model), which has no business being stored with a customer's book.

const MAX_BYTES = 900 * 1024; // the server refuses anything over 1 MB
const LONG_SIDE_STEPS = [1600, 1280, 1000, 800];
const QUALITY_STEPS = [0.7, 0.6, 0.5, 0.4];

async function loadBitmap(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* fall through */ }
  }
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('unreadable image'));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvasToJpeg(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/jpeg', quality);
  });
}

export async function compressPhoto(file) {
  const bitmap = await loadBitmap(file);
  const srcW = bitmap.width || bitmap.naturalWidth;
  const srcH = bitmap.height || bitmap.naturalHeight;
  if (!srcW || !srcH) throw new Error('unreadable image');

  let best = null;
  for (const longSide of LONG_SIDE_STEPS) {
    const scale = Math.min(1, longSide / Math.max(srcW, srcH));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(srcW * scale));
    canvas.height = Math.max(1, Math.round(srcH * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    for (const q of QUALITY_STEPS) {
      const blob = await canvasToJpeg(canvas, q);
      best = blob;
      if (blob.size <= MAX_BYTES) { if (bitmap.close) bitmap.close(); return blob; }
    }
  }
  if (bitmap.close) bitmap.close();
  if (best && best.size <= 1024 * 1024) return best;
  throw new Error('photo too large');
}
