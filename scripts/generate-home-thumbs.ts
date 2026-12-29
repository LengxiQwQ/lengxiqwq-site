/**
 * 构建前预生成首页与手账外壳的高质量 Lanczos3 Retina 缩略图（public/_thumbs/）
 * 确保生产静态构建（astro build）在拷贝 publicDir 前所有缩略图已就位。
 */
import fs from "node:fs";
import path from "node:path";
import { galleryConfig } from "../src/config/galleryConfig";
import { ensureLocalThumbnail } from "../src/utils/thumb-utils";

async function collectFiles(dir: string): Promise<string[]> {
	const results: string[] = [];
	if (!fs.existsSync(dir)) return results;
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			results.push(...(await collectFiles(full)));
		} else if (/\.(webp|avif|png|jpe?g)$/i.test(entry.name)) {
			results.push(full);
		}
	}
	return results;
}

async function main() {
	const jobs: Array<Promise<string>> = [];

	// 1. 旅途相册封面（240x240 拍立得抗锯齿缩略图）
	for (const album of (galleryConfig.albums || []).slice(0, 6)) {
		if (album.cover) {
			jobs.push(
				ensureLocalThumbnail(album.cover, {
					prefix: "album",
					width: 240,
					height: 240,
					quality: 86,
				}),
			);
		}
	}

	// 2. 项目封面（public/assets/images/projects & src/content/projects/images）
	for (const projDir of [
		path.resolve("public/assets/images/projects"),
		path.resolve("src/content/projects/images"),
	]) {
		for (const file of await collectFiles(projDir)) {
			jobs.push(
				ensureLocalThumbnail(
					file,
					{ prefix: "project", width: 880, height: 495, quality: 86 },
					file,
				),
			);
		}
	}

	// 3. 随机文章封面库（public/assets/images/random-covers & public/assets/images/posts）
	for (const postDir of [
		path.resolve("public/assets/images/random-covers"),
		path.resolve("public/assets/images/posts"),
	]) {
		for (const file of await collectFiles(postDir)) {
			jobs.push(
				ensureLocalThumbnail(
					file,
					{ prefix: "post", width: 720, height: 450, quality: 84 },
					file,
				),
			);
		}
	}

	await Promise.all(jobs);
	console.log(`[home-thumbs] Ready (${jobs.length} thumbnails checked/built).`);
}

main().catch((err) => {
	console.error("[home-thumbs] Failed:", err);
	process.exit(1);
});
