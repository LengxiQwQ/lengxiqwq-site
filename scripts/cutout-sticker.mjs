#!/usr/bin/env node
/**
 * 透明贴纸与看板娘抠底优化脚本（基于 sharp）
 * 用法：
 *   node scripts/cutout-sticker.mjs <inputPath> <outputPath> [--max=320] [--tolerance=54] [--padding=4]
 *
 * 原理：
 * 1. 自动采样图片四角边缘主色作为背景色（若原图四角已是透明则直接保留 Alpha）；
 * 2. 仅从图片外缘向内做 BFS 漫水填充（Border Flood-Fill），被白色模切描边隔绝的内部同色像素绝不会被误抠；
 * 3. 对交界过渡像素做柔和抗锯齿羽化 + 绿幕/洋红溢色消除（Despill）；
 * 4. 自动裁去多余透明边、留白边距并等比缩放到目标尺寸，输出高画质透明 WebP。
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

function parseArgs(argv) {
	const positional = [];
	const opts = {
		max: 320,
		tolerance: 54,
		feather: 26,
		padding: 4,
	};
	for (const arg of argv) {
		if (arg.startsWith("--max=")) {
			opts.max = Math.max(48, Number.parseInt(arg.slice(6), 10) || 320);
		} else if (arg.startsWith("--tolerance=")) {
			opts.tolerance = Math.max(10, Number.parseInt(arg.slice(12), 10) || 54);
		} else if (arg.startsWith("--feather=")) {
			opts.feather = Math.max(4, Number.parseInt(arg.slice(10), 10) || 26);
		} else if (arg.startsWith("--padding=")) {
			opts.padding = Math.max(0, Number.parseInt(arg.slice(10), 10) || 4);
		} else {
			positional.push(arg);
		}
	}
	return { input: positional[0], output: positional[1], opts };
}

function colorDist(r1, g1, b1, r2, g2, b2) {
	const dr = r1 - r2;
	const dg = g1 - g2;
	const db = b1 - b2;
	return Math.sqrt(dr * dr + dg * dg + db * db);
}

function median(values) {
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

async function main() {
	const { input, output, opts } = parseArgs(process.argv.slice(2));
	if (!input || !output) {
		console.error(
			"Usage: node scripts/cutout-sticker.mjs <input> <output> [--max=320] [--tolerance=54]",
		);
		process.exit(1);
	}

	const { data, info } = await sharp(input)
		.ensureAlpha()
		.raw()
		.toBuffer({ resolveWithObject: true });

	const { width, height } = info;
	const buf = Buffer.from(data);

	// 1. 采样四边外框像素判断背景是否已透明或为纯色背景
	const borderSamples = [];
	let transparentBorderCount = 0;
	let totalBorderCount = 0;

	const samplePixel = (x, y) => {
		const idx = (y * width + x) * 4;
		totalBorderCount += 1;
		if (buf[idx + 3] < 20) {
			transparentBorderCount += 1;
		} else {
			borderSamples.push([buf[idx], buf[idx + 1], buf[idx + 2]]);
		}
	};

	const stepX = Math.max(1, Math.floor(width / 40));
	const stepY = Math.max(1, Math.floor(height / 40));
	for (let x = 0; x < width; x += stepX) {
		samplePixel(x, 0);
		samplePixel(x, height - 1);
	}
	for (let y = 0; y < height; y += stepY) {
		samplePixel(0, y);
		samplePixel(width - 1, y);
	}

	const alreadyTransparent =
		transparentBorderCount > totalBorderCount * 0.7 ||
		borderSamples.length === 0;

	if (!alreadyTransparent) {
		const bgR = median(borderSamples.map((s) => s[0]));
		const bgG = median(borderSamples.map((s) => s[1]));
		const bgB = median(borderSamples.map((s) => s[2]));
		const isGreenBg = bgG > bgR + 35 && bgG > bgB + 35;
		const isMagentaBg = bgR > bgG + 35 && bgB > bgG + 35;

		const totalPixels = width * height;
		const visited = new Uint8Array(totalPixels);
		const isBg = new Uint8Array(totalPixels);
		const queue = new Int32Array(totalPixels);
		let qHead = 0;
		let qTail = 0;

		const hardTol = opts.tolerance;
		const softTol = opts.tolerance + opts.feather;

		const tryEnqueue = (x, y) => {
			const pos = y * width + x;
			if (visited[pos]) return;
			const idx = pos * 4;
			if (buf[idx + 3] < 16) {
				visited[pos] = 1;
				isBg[pos] = 1;
				queue[qTail++] = pos;
				return;
			}
			const d = colorDist(buf[idx], buf[idx + 1], buf[idx + 2], bgR, bgG, bgB);
			if (d <= hardTol) {
				visited[pos] = 1;
				isBg[pos] = 1;
				queue[qTail++] = pos;
			}
		};

		// 从四条边界启动 BFS
		for (let x = 0; x < width; x++) {
			tryEnqueue(x, 0);
			tryEnqueue(x, height - 1);
		}
		for (let y = 0; y < height; y++) {
			tryEnqueue(0, y);
			tryEnqueue(width - 1, y);
		}

		while (qHead < qTail) {
			const pos = queue[qHead++];
			const x = pos % width;
			const y = (pos - x) / width;
			if (x > 0) tryEnqueue(x - 1, y);
			if (x + 1 < width) tryEnqueue(x + 1, y);
			if (y > 0) tryEnqueue(x, y - 1);
			if (y + 1 < height) tryEnqueue(x, y + 1);
		}

		// 将外部背景置为完全透明
		for (let pos = 0; pos < totalPixels; pos++) {
			if (isBg[pos]) {
				buf[pos * 4 + 3] = 0;
			}
		}

		// 2. 对紧邻透明区的边缘 2px 环带做抗锯齿羽化 + 绿幕/洋红溢色清理
		for (let pass = 0; pass < 2; pass++) {
			const edgePixels = [];
			for (let y = 1; y < height - 1; y++) {
				for (let x = 1; x < width - 1; x++) {
					const pos = y * width + x;
					const idx = pos * 4;
					if (buf[idx + 3] === 0) continue;
					const touchesTrans =
						buf[(pos - 1) * 4 + 3] < 24 ||
						buf[(pos + 1) * 4 + 3] < 24 ||
						buf[(pos - width) * 4 + 3] < 24 ||
						buf[(pos + width) * 4 + 3] < 24;
					if (!touchesTrans) continue;
					edgePixels.push(pos);
				}
			}

			for (const pos of edgePixels) {
				const idx = pos * 4;
				const r = buf[idx];
				const g = buf[idx + 1];
				const b = buf[idx + 2];
				const d = colorDist(r, g, b, bgR, bgG, bgB);
				if (d < softTol) {
					const factor = Math.max(
						0,
						Math.min(1, (d - hardTol * 0.72) / (softTol - hardTol * 0.72)),
					);
					buf[idx + 3] = Math.round(buf[idx + 3] * factor);
				}
				if (isGreenBg && g > Math.max(r, b)) {
					buf[idx + 1] = Math.round(Math.max(r, b));
				} else if (isMagentaBg && r > g && b > g && Math.abs(r - b) < 40) {
					const neutral = Math.round((r + g + b) / 3);
					buf[idx] = Math.min(r, neutral + 18);
					buf[idx + 2] = Math.min(b, neutral + 18);
				}
			}
		}
	}

	// 3. 计算有效不透明内容的包围盒
	let minX = width;
	let minY = height;
	let maxX = -1;
	let maxY = -1;
	let opaqueCount = 0;

	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const a = buf[(y * width + x) * 4 + 3];
			if (a > 16) {
				opaqueCount += 1;
				if (x < minX) minX = x;
				if (x > maxX) maxX = x;
				if (y < minY) minY = y;
				if (y > maxY) maxY = y;
			}
		}
	}

	fs.mkdirSync(path.dirname(output), { recursive: true });

	let pipeline = sharp(buf, { raw: { width, height, channels: 4 } });
	if (maxX >= minX && maxY >= minY) {
		const cropLeft = Math.max(0, minX - opts.padding);
		const cropTop = Math.max(0, minY - opts.padding);
		const cropWidth = Math.min(
			width - cropLeft,
			maxX - minX + 1 + opts.padding * 2,
		);
		const cropHeight = Math.min(
			height - cropTop,
			maxY - minY + 1 + opts.padding * 2,
		);
		pipeline = pipeline.extract({
			left: cropLeft,
			top: cropTop,
			width: cropWidth,
			height: cropHeight,
		});
	}

	const outInfo = await pipeline
		.resize({
			width: opts.max,
			height: opts.max,
			fit: "inside",
			withoutEnlargement: true,
		})
		.webp({ quality: 92, alphaQuality: 100, effort: 5 })
		.toFile(output);

	const opaqueRatio = ((opaqueCount / (width * height)) * 100).toFixed(1);
	console.log(
		`[cutout] OK: ${output} (${outInfo.width}x${outInfo.height}, ${outInfo.size}B, opaque=${opaqueRatio}%, preTransparent=${alreadyTransparent})`,
	);
}

main().catch((err) => {
	console.error("[cutout] FAILED:", err);
	process.exit(1);
});
