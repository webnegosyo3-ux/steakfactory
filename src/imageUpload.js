import { supabase } from './supabaseClient';

// Images must live in Supabase Storage (served via CDN, cacheable) and only their URL goes in the
// database. Embedding base64 in table rows makes every `select('*')` download all the photos and
// quickly exhausts the free-plan egress quota.

const BUCKET = 'products';

// ── Standard image specs (applied to every admin upload) ──────────────────────
// Each upload is resized to the exact width/height below (cover-cropped, no distortion),
// converted to JPEG and must be under MAX_UPLOAD_MB.
export const MAX_UPLOAD_MB = 5;
export const IMAGE_SPECS = {
    products:      { width: 600,  height: 600,  quality: 0.6,  label: '600 × 600 px' },
    'qr-codes':    { width: 700,  height: 700,  quality: 0.9,  label: '700 × 700 px' },
    logos:         { width: 512,  height: 512,  quality: 0.9,  label: '512 × 512 px' },
    'hero-slides': { width: 1400, height: 875,  quality: 0.85, label: '1400 × 875 px' },
};

// Resize/crop the image to the exact target size and encode it as JPEG.
const resizeToJpeg = (file, { width = 640, height = 640, quality = 0.8 } = {}) => new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        // Cover-crop the source so it fills the target box without distortion.
        const scale = Math.max(width / img.width, height / img.height);
        const sw = width / scale;
        const sh = height / scale;
        const sx = (img.width - sw) / 2;
        const sy = (img.height - sh) / 2;
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);
        URL.revokeObjectURL(url);
        canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Could not process image'))), 'image/jpeg', quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Unsupported image file')); };
    img.src = url;
});

const CLOUD = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
const PRESET = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;

// Cloudinary delivers a resized, modern-format (webp/avif) copy straight from the URL, which keeps
// bandwidth tiny. Other URLs (Supabase, Unsplash, ...) are returned unchanged.
export const optimizeImage = (url, width = 400) => {
    if (typeof url !== 'string' || !url.includes('res.cloudinary.com') || !url.includes('/upload/')) return url;
    if (/\/upload\/[^/]*(w_|f_auto|q_auto)/.test(url)) return url;
    return url.replace('/upload/', `/upload/f_auto,q_auto,w_${width},c_limit/`);
};

// Resizes the image to its standard size and uploads it (Cloudinary when configured, otherwise
// Supabase Storage). Returns the public URL. Throws on invalid type/size or upload failure.
export async function uploadImage(file, folder = 'products', opts = {}) {
    if (!file) throw new Error('No image selected.');
    if (!file.type?.startsWith('image/')) throw new Error('Please choose a valid image file (JPG or PNG).');

    const maxMB = opts.maxSizeMB ?? MAX_UPLOAD_MB;
    if (file.size > maxMB * 1024 * 1024) {
        throw new Error(`Image is too large (${(file.size / 1024 / 1024).toFixed(1)}MB). Maximum is ${maxMB}MB.`);
    }

    const spec = IMAGE_SPECS[folder] || {};
    const blob = await resizeToJpeg(file, {
        width: opts.width ?? spec.width ?? 640,
        height: opts.height ?? spec.height ?? 640,
        quality: opts.quality ?? spec.quality ?? 0.8,
    });

    if (CLOUD && PRESET) {
        const form = new FormData();
        form.append('file', blob, `${Date.now()}.jpg`);
        form.append('upload_preset', PRESET);
        form.append('folder', folder);
        const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD}/image/upload`, { method: 'POST', body: form });
        const json = await res.json();
        if (!res.ok || !json.secure_url) throw new Error(json?.error?.message || 'Cloudinary upload failed');
        return json.secure_url;
    }

    const filePath = `${folder}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`;
    const { error } = await supabase.storage
        .from(BUCKET)
        .upload(filePath, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
    if (error) throw error;
    const { data } = supabase.storage.from(BUCKET).getPublicUrl(filePath);
    if (!data?.publicUrl) throw new Error('Could not get image URL');
    return data.publicUrl;
}
