import fs from "node:fs";
import path from "node:path";
import {
	inspectContentWorkspace,
	recordSkippedNoSourceLifecycle,
	syncContentWorkspace,
} from "./content-materialization";
import { isDevServerRunning, safeCleanAstroCaches } from "./dev-process-utils";

async function main() {
	const isInspect = process.argv.includes("--inspect");

	// 纯只读诊断模式：严禁写盘、严禁记 skipped-no-source、严禁清理缓存、严禁自动认领未知文件
	if (isInspect) {
		let inspectContentDir = process.env.CONTENT_DIR || null;
		if (!inspectContentDir) {
			const sibling = path.resolve("../lengxiqwq-site-content");
			if (fs.existsSync(sibling)) {
				inspectContentDir = sibling;
			}
		}
		const report = inspectContentWorkspace({
			repoRoot: process.cwd(),
			contentDir: inspectContentDir,
		});
		console.log(JSON.stringify(report, null, 2));
		return;
	}

	const isPreDev =
		process.argv.includes("--for-dev") ||
		process.env.npm_lifecycle_event === "predev" ||
		process.env.npm_lifecycle_event === "prestart";

	// 🛡️ 运行时多实例互斥检测：若执行 pnpm dev / pnpm start 时已存在运行中的服务，拒绝重复启动
	if (isPreDev) {
		const devStatus = await isDevServerRunning();
		if (devStatus.running) {
			console.error("");
			console.error(
				"================================================================================",
			);
			console.error("[dev:guard] 🛑 检测到已有 Astro 开发服务器正在运行！");
			if (devStatus.pid) {
				console.error(`  - 运行进程 PID: ${devStatus.pid}`);
			}
			console.error(`  - 监听端口: ${devStatus.port || 4321}`);
			if (devStatus.startTime) {
				console.error(`  - 启动时间: ${devStatus.startTime}`);
			}
			console.error("");
			console.error(
				"  为防止多实例并发冲突导致 Vite 模块缓存损坏与热重载死锁，本次启动已被阻止。",
			);
			console.error(
				`  💡 提示：您可直接在浏览器中访问 http://localhost:${devStatus.port || 4321}`,
			);
			console.error(
				"      如需重新启动，请先在原终端中按 Ctrl+C 关闭已有服务，再执行 pnpm dev。",
			);
			console.error(
				"================================================================================",
			);
			console.error("");
			process.exit(1);
		}
	}

	let contentDir = process.env.CONTENT_DIR;

	// 本地开发友好支持：如果未指定 CONTENT_DIR，自动检测上级目录是否存在内容仓
	if (!contentDir) {
		const localSiblingContent = path.resolve("../lengxiqwq-site-content");
		if (fs.existsSync(localSiblingContent)) {
			contentDir = localSiblingContent;
			console.log(
				`[content:sync] Automatically detected local content repo at: ${contentDir}`,
			);
		} else {
			const skipRes = recordSkippedNoSourceLifecycle({
				repoRoot: process.cwd(),
			});
			if (!skipRes.ok) {
				console.error(
					`[content:sync] 🛑 未找到内容源，但检测到既有活跃物化清单 (${skipRes.manifestPath})。为防止旧影子残留，请先执行 reset 或显式设置 CONTENT_DIR。`,
				);
				process.exit(1);
			}
			console.log(
				"[content:sync] CONTENT_DIR not set and ../lengxiqwq-site-content not found. Using upstream default content.",
			);
			process.exit(0);
		}
	}

	const resolvedContentDir = path.resolve(contentDir);
	if (!fs.existsSync(resolvedContentDir)) {
		console.error(
			`[content:sync] Error: CONTENT_DIR does not exist: ${resolvedContentDir}`,
		);
		process.exit(1);
	}

	console.log(`[content:sync] Syncing content from: ${resolvedContentDir}`);

	const result = syncContentWorkspace({
		repoRoot: process.cwd(),
		contentDir: resolvedContentDir,
	});

	if (!result.ok) {
		console.error(
			`[content:sync] 🛑 同步已安全中止（reason=${result.reason ?? "conflicts"}，已完成: ${result.completedPaths.length}，未动: ${result.untouchedPaths.length}）：`,
		);
		for (const conflict of result.conflicts) {
			console.error(
				`  - [${conflict.reason}] ${conflict.relPath}${conflict.detail ? ` (${conflict.detail})` : ""}`,
			);
		}
		process.exit(1);
	}

	// 🛡️ 安全清理 Astro 与 Vite 本地内容与模块缓存（清单位于 .temp-content-sync/，不受 .astro 清理影响）
	await safeCleanAstroCaches();

	console.log(
		`[content:sync] Done! Managed ${result.totalManagedEntries} entries (copied: ${result.copiedCount}, unchanged: ${result.skippedIdenticalCount}, replaced-presets: ${result.deletedPresetCount}, removed-stale: ${result.removedStaleShadowCount}, restored-tracked: ${result.restoredStaleTrackedCount}).`,
	);
}

main().catch((err) => {
	console.error("[content:sync] Error:", err);
	process.exit(1);
});
