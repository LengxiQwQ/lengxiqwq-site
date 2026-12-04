import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

// 清单决定哪些原图参与随机，避免把已排除的图片重新加入网站。
const contentDir = path.resolve("../lengxiqwq-site-content");
const sourceDir = path.join(contentDir, "assets/cover-library");
const publicDir = path.join(contentDir, "public");
const manifestPath = path.join(contentDir, "config/covers-manifest.json");
const mainManifestPath = path.resolve("src/constants/covers-manifest.json");
const prefix = "/assets/images/random-covers/";

async function main() {
	const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
		all: string[];
		categories: Record<string, string[]>;
	};
	for (const url of manifest.all) {
		if (!url.startsWith(prefix)) throw new Error(`无效的封面路径: ${url}`);
		const relative = decodeURIComponent(url.slice(prefix.length));
		const parts = relative.split("/");
		if (
			parts.some(
				(part) => !part || part === "." || part === ".." || part.includes("\\"),
			)
		) {
			throw new Error(`无效的封面路径: ${url}`);
		}
		const filename = parts.pop();
		if (!filename) throw new Error(`无效的封面路径: ${url}`);
		const directory = path.join(sourceDir, ...parts);
		const base = path.parse(filename).name;
		const matches = fs
			.readdirSync(directory)
			.filter(
				(name) => path.parse(name).name.trim().replace(/\s+/g, "-") === base,
			);
		if (matches.length !== 1) {
			throw new Error(`找不到唯一的原图: ${url}`);
		}
		const target = path.join(publicDir, prefix.slice(1), ...parts, filename);
		fs.mkdirSync(path.dirname(target), { recursive: true });
		await sharp(path.join(directory, matches[0]))
			.resize({ width: 1200, withoutEnlargement: true })
			.webp({ quality: 80 })
			.toFile(target);
	}
	fs.copyFileSync(manifestPath, mainManifestPath);
	console.log(`已生成 ${manifest.all.length} 张随机封面，并同步清单。`);
}

main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
