import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const THUMBS_PUBLIC_DIR = path.resolve(process.cwd(), "public/_thumbs");
const inflightMap = new Map<string, Promise<string>>();

export interface LocalThumbOptions {
	prefix: "album" | "post" | "project";
	width: number;
	height: number;
	quality?: number;
}

/**
 * 将本地原图（public/ 下路径或绝对文件路径）使用高质量 Lanczos3 抗锯齿重采样生成 Retina 缩略图：
 * - 显式关闭 fastShrinkOnLoad，避免 JPEG 8x 粗降采样引入锐化锯齿与马赛克；
 * - 产物写入 gitignored 的 public/_thumbs/，基于文件 mtime + size 哈希缓存，二次命中 <0.2ms；
 * - 远程图片或本地不存在时平滑回退原 URL，零中断风险。
 */
export async function ensureLocalThumbnail(
	rawUrl: string,
	options: LocalThumbOptions,
	absoluteSourcePath?: string,
): Promise<string> {
	if (!rawUrl) return rawUrl;
	if (
		!absoluteSourcePath &&
		(/^(?:https?:)?\/\//i.test(rawUrl) || rawUrl.startsWith("data:"))
	) {
		return rawUrl;
	}

	let srcPath = absoluteSourcePath || "";
	if (!srcPath) {
		const cleanPath = decodeURIComponent(rawUrl.split(/[?#]/)[0] || "");
		if (!cleanPath.startsWith("/")) return rawUrl;
		if (cleanPath.startsWith("/_thumbs/")) return rawUrl;
		srcPath = path.resolve(process.cwd(), "public", cleanPath.slice(1));
	}

	if (!fs.existsSync(srcPath)) {
		return rawUrl;
	}

	let stat: fs.Stats;
	try {
		stat = fs.statSync(srcPath);
		if (!stat.isFile()) return rawUrl;
	} catch {
		return rawUrl;
	}

	const quality = options.quality ?? 84;
	const hash = crypto
		.createHash("sha1")
		.update(
			`${srcPath}|${stat.mtimeMs}|${stat.size}|${options.width}x${options.height}|q${quality}|outside`,
		)
		.digest("hex")
		.slice(0, 12);

	const fileName = `${options.prefix}-${hash}.webp`;
	const outAbsPath = path.join(THUMBS_PUBLIC_DIR, fileName);
	const publicUrl = `/_thumbs/${fileName}`;

	if (fs.existsSync(outAbsPath)) {
		return publicUrl;
	}

	const inflight = inflightMap.get(outAbsPath);
	if (inflight) return inflight;

	const task = (async () => {
		try {
			fs.mkdirSync(THUMBS_PUBLIC_DIR, { recursive: true });
			const tmpPath = `${outAbsPath}.${process.pid}.${Date.now()}.tmp`;
			// 使用 fit: "outside" 完整保留原图比例（仅缩放到目标最小覆盖尺寸，不预裁切），
			// 将最终居中裁切完全交由 CSS object-fit: cover; object-position: center 精确处理
			await sharp(srcPath)
				.rotate()
				.resize({
					width: options.width,
					height: options.height,
					fit: "outside",
					withoutEnlargement: true,
					kernel: sharp.kernel.lanczos3,
					fastShrinkOnLoad: false,
				})
				.webp({ quality, effort: 4 })
				.toFile(tmpPath);

			try {
				fs.renameSync(tmpPath, outAbsPath);
			} catch {
				// 并发写入已被另一请求完成
				if (fs.existsSync(tmpPath)) {
					try {
						fs.unlinkSync(tmpPath);
					} catch {}
				}
			}
			return publicUrl;
		} catch (err) {
			console.warn(`[thumb-utils] Failed to build thumb for ${rawUrl}:`, err);
			return rawUrl;
		} finally {
			inflightMap.delete(outAbsPath);
		}
	})();

	inflightMap.set(outAbsPath, task);
	return task;
}
