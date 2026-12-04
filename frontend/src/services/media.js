// Photo and video uploads from the seller's phone (Shuhrat, 2026-12-04: «formats and R2 must not break it»).
// Photos are shrunk on the phone to a 1600 px JPEG first: a 12 MB camera shot becomes ~300 KB, uploads fast on
// bazaar mobile data, and an iPhone HEIC turns into a JPEG every browser can show. Every failure gets a sentence
// the seller understands; nothing is ever put into the product as pasted-in picture text.
import { api } from './api';

export const MAX_UPLOAD_MB = 14;   // nginx takes 15 MB per request; the server answers clearly up to 14
const MAX_SIDE = 1600;

const TEXT = {
  big: { uz: `Fayl juda katta (${MAX_UPLOAD_MB} MB gacha). Videoni qisqaroq oling`, ru: `Файл слишком большой (до ${MAX_UPLOAD_MB} МБ). Снимите видео короче`, en: `File too big (up to ${MAX_UPLOAD_MB} MB). Record a shorter video` },
  type: { uz: 'Faqat rasm (JPG, PNG) yoki video (MP4, MOV)', ru: 'Только фото (JPG, PNG) или видео (MP4, MOV)', en: 'Only a photo (JPG, PNG) or a video (MP4, MOV)' },
  heic: { uz: "Bu iPhone HEIC rasmi ochilmadi: skrinshot olib yuboring yoki kamerada «Most Compatible»ni yoqing", ru: 'Фото HEIC с iPhone не открылось: пришлите скриншот или включите в камере «Наиболее совместимый»', en: 'This iPhone HEIC photo did not open: send a screenshot or switch the camera to «Most Compatible»' },
  net: { uz: "Internet uzildi, yana bir marta urinib ko'ring", ru: 'Пропал интернет, попробуйте ещё раз', en: 'The connection dropped, please try again' },
};

const say = (key, lang) => TEXT[key][lang] || TEXT[key].uz;

function isHeic(file) {
  return /image\/hei[cf]/i.test(file.type) || /\.(heic|heif)$/i.test(file.name || '');
}

async function decode(file) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* try an <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

// A photo as a JPEG of at most 1600 px; GIF stays as it is (it may move)
export async function shrinkPhoto(file) {
  if (file.type === 'image/gif') return file;
  const img = await decode(file);
  const w = img.width || img.naturalWidth;
  const h = img.height || img.naturalHeight;
  if (!w || !h) throw new Error('decode');
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
  if (scale === 1 && file.type === 'image/jpeg' && file.size < 1.5 * 1024 * 1024) return file;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';   // a transparent PNG gets a white back, not black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  if (!blob) throw new Error('encode');
  const base = (file.name || 'photo').replace(/\.[^.]+$/, '');
  return new File([blob], `${base}.jpg`, { type: 'image/jpeg' });
}

// Upload one photo or video; resolves to the URL to put on the product or stall, or throws an Error whose message
// is ready to show to the seller
export async function uploadMedia(file, lang = 'uz') {
  if (!file) throw new Error(say('type', lang));
  const isImage = file.type.startsWith('image/') || isHeic(file);
  const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|webm|3gp)$/i.test(file.name || '');
  if (!isImage && !isVideo) throw new Error(say('type', lang));

  let toSend = file;
  if (isImage) {
    try {
      toSend = await shrinkPhoto(file);
    } catch {
      if (isHeic(file)) throw new Error(say('heic', lang));
      toSend = file;   // could not shrink it here: the server still checks it
    }
  }
  if (toSend.size > MAX_UPLOAD_MB * 1024 * 1024) throw new Error(say('big', lang));

  try {
    const res = await api.uploadMedia(toSend);
    return res.url;
  } catch (e) {
    if (e.status === 413) throw new Error(say('big', lang));
    if (e instanceof TypeError || !e.status) throw new Error(say('net', lang));
    throw e;   // the server's own sentence (format, empty file)
  }
}
