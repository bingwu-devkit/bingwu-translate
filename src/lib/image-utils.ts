import {
	IMAGE_COMPRESS_THRESHOLD_BYTES,
	IMAGE_MAX_DIMENSION,
	MAX_IMAGE_DATA_URL_LENGTH,
	MAX_RAW_IMAGE_BYTES,
	MAX_UPLOAD_IMAGE_BYTES,
	isSupportedImageMime,
} from './translate-config';

export interface PreparedImage {
	blob: Blob;
	dataUrl: string;
	previewUrl: string;
	fileName: string;
	mimeType: string;
	width: number;
	height: number;
	originalSize: number;
	uploadSize: number;
	compressed: boolean;
}

const EXTENSION_MIME_MAP: Record<string, string> = {
	png: 'image/png',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	webp: 'image/webp',
	gif: 'image/gif',
};

function inferImageMime(file: File): string {
	if (file.type && isSupportedImageMime(file.type)) {
		return file.type.toLowerCase() === 'image/jpg' ? 'image/jpeg' : file.type.toLowerCase();
	}
	const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
	return EXTENSION_MIME_MAP[ext] ?? '';
}

export function formatByteSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function blobToDataUrl(blob: Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => {
			if (typeof reader.result === 'string') {
				resolve(reader.result);
			} else {
				reject(new Error('无法读取图片数据。'));
			}
		};
		reader.onerror = () => reject(new Error('读取图片数据失败。'));
		reader.readAsDataURL(blob);
	});
}

function loadImageElement(objectUrl: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.decoding = 'async';
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error('无法解析该图片，请确认文件未损坏。'));
		img.src = objectUrl;
	});
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
	return new Promise((resolve) => {
		canvas.toBlob((blob) => resolve(blob), mimeType, quality);
	});
}

function replaceExtension(fileName: string, mimeType: string): string {
	const ext = mimeType === 'image/webp' ? 'webp' : mimeType === 'image/png' ? 'png' : 'jpg';
	const base = fileName.replace(/\.[^.]+$/, '') || 'image';
	return `${base}.${ext}`;
}

export async function prepareImageForUpload(file: File): Promise<PreparedImage> {
	const mimeType = inferImageMime(file);
	if (!mimeType || !isSupportedImageMime(mimeType)) {
		throw new Error('暂不支持该图片格式，请使用 PNG、JPEG、WebP 或 GIF 图片。');
	}

	if (file.size <= 0) {
		throw new Error('图片文件为空，请重新选择。');
	}

	if (file.size > MAX_RAW_IMAGE_BYTES) {
		throw new Error(
			`图片超过 ${Math.round(MAX_RAW_IMAGE_BYTES / (1024 * 1024))} MB 上限（当前 ${formatByteSize(file.size)}），请先裁剪或压缩后再试。`,
		);
	}

	const rawPreviewUrl = URL.createObjectURL(file);
	let img: HTMLImageElement;
	try {
		img = await loadImageElement(rawPreviewUrl);
	} catch (error) {
		URL.revokeObjectURL(rawPreviewUrl);
		throw error;
	}

	const origWidth = img.naturalWidth;
	const origHeight = img.naturalHeight;
	if (!origWidth || !origHeight) {
		URL.revokeObjectURL(rawPreviewUrl);
		throw new Error('无法获取图片尺寸，请换一张图片重试。');
	}

	const maxSide = Math.max(origWidth, origHeight);
	const needsResize = maxSide > IMAGE_MAX_DIMENSION;
	const needsCompress = file.size > IMAGE_COMPRESS_THRESHOLD_BYTES;

	// Small/clean images pass through untouched to preserve maximum OCR sharpness
	if (!needsResize && !needsCompress) {
		const normalizedBlob = file.type === mimeType ? file : new Blob([file], { type: mimeType });
		const dataUrl = await blobToDataUrl(normalizedBlob);
		if (dataUrl.length <= MAX_IMAGE_DATA_URL_LENGTH) {
			return {
				blob: normalizedBlob,
				dataUrl,
				previewUrl: rawPreviewUrl,
				fileName: file.name || replaceExtension('screenshot', mimeType),
				mimeType,
				width: origWidth,
				height: origHeight,
				originalSize: file.size,
				uploadSize: normalizedBlob.size,
				compressed: false,
			};
		}
	}

	// Auto-scale and compress via canvas to stay comfortably below Vercel's 4.5 MB payload cap
	let targetScale = needsResize ? IMAGE_MAX_DIMENSION / maxSide : 1;
	const attempts: Array<{ scale: number; mime: string; quality: number }> = [
		{ scale: targetScale, mime: 'image/webp', quality: 0.9 },
		{ scale: targetScale, mime: 'image/jpeg', quality: 0.88 },
		{ scale: targetScale, mime: 'image/webp', quality: 0.78 },
		{ scale: targetScale, mime: 'image/jpeg', quality: 0.78 },
		{ scale: targetScale * 0.75, mime: 'image/jpeg', quality: 0.76 },
		{ scale: targetScale * 0.6, mime: 'image/jpeg', quality: 0.7 },
	];

	const canvas = document.createElement('canvas');
	const ctx = canvas.getContext('2d');
	if (!ctx) {
		URL.revokeObjectURL(rawPreviewUrl);
		throw new Error('当前浏览器不支持图片压缩，请先缩小图片后重试。');
	}

	let bestBlob: Blob | null = null;
	let bestWidth = origWidth;
	let bestHeight = origHeight;

	for (const attempt of attempts) {
		const w = Math.max(1, Math.round(origWidth * attempt.scale));
		const h = Math.max(1, Math.round(origHeight * attempt.scale));
		if (canvas.width !== w || canvas.height !== h) {
			canvas.width = w;
			canvas.height = h;
		}
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, w, h);
		ctx.drawImage(img, 0, 0, w, h);

		const candidate = await canvasToBlob(canvas, attempt.mime, attempt.quality);
		if (!candidate) continue;

		bestBlob = candidate;
		bestWidth = w;
		bestHeight = h;

		if (candidate.size <= MAX_UPLOAD_IMAGE_BYTES) {
			const dataUrl = await blobToDataUrl(candidate);
			if (dataUrl.length <= MAX_IMAGE_DATA_URL_LENGTH) {
				const finalMime = candidate.type || attempt.mime;
				return {
					blob: candidate,
					dataUrl,
					previewUrl: rawPreviewUrl,
					fileName: replaceExtension(file.name || 'image', finalMime),
					mimeType: finalMime,
					width: w,
					height: h,
					originalSize: file.size,
					uploadSize: candidate.size,
					compressed: true,
				};
			}
		}
	}

	if (bestBlob) {
		const dataUrl = await blobToDataUrl(bestBlob);
		if (dataUrl.length <= MAX_IMAGE_DATA_URL_LENGTH) {
			const finalMime = bestBlob.type || 'image/jpeg';
			return {
				blob: bestBlob,
				dataUrl,
				previewUrl: rawPreviewUrl,
				fileName: replaceExtension(file.name || 'image', finalMime),
				mimeType: finalMime,
				width: bestWidth,
				height: bestHeight,
				originalSize: file.size,
				uploadSize: bestBlob.size,
				compressed: true,
			};
		}
	}

	URL.revokeObjectURL(rawPreviewUrl);
	throw new Error('图片压缩后仍超出上传限制，请裁剪后重试。');
}
