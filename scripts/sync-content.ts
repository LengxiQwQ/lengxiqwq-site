import {
	formatOperationLockDiagnosticLines,
	inspectContentWorkspace,
	recordSkippedNoSourceLifecycle,
	resolveConfiguredContentSource,
	syncContentWorkspace,
} from "./content-materialization";
import { isDevServerRunning, safeCleanAstroCaches } from "./dev-process-utils";

async function main() {
	const isInspect = process.argv.includes("--inspect");

	// 纯只读诊断模式：严禁写盘、严禁记 skipped-no-source、严禁清理缓存、严禁自动认领未知文件
	if (isInspect) {
		const source = resolveConfiguredContentSource(
			process.cwd(),
			process.env.CONTENT_DIR,
		);
		const report = inspectContentWorkspace({
			repoRoot: process.cwd(),
			contentDir: source.contentDir,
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

	const source = resolveConfiguredContentSource(
		process.cwd(),
		process.env.CONTENT_DIR,
	);

	if (source.status === "missing-env") {
		console.error(
			`[content:sync] Error: CONTENT_DIR does not exist: ${source.configuredPath}`,
		);
		process.exit(1);
	}

	if (source.status === "none" || !source.contentDir) {
		const skipRes = recordSkippedNoSourceLifecycle({
			repoRoot: process.cwd(),
		});
		if (!skipRes.ok) {
			if (skipRes.reason === "active-manifest-exists") {
				console.error(
					`[content:sync] 🛑 未找到内容源，但检测到既有活跃物化清单 (${skipRes.manifestPath})。为防止旧影子残留，请先执行 reset 或显式设置 CONTENT_DIR。`,
				);
			} else if (skipRes.reason === "missing-baseline-head") {
				console.error(
					"[content:sync] 🛑 未找到内容源，且当前仓库缺少有效 Git HEAD 基准提交（missing-baseline-head），无法确认公开模板边界，已安全中止。",
				);
			} else if (skipRes.reason === "unmanifested-mapping-changes") {
				console.error(
					"[content:sync] 🛑 未找到内容源且缺少物化清单，但检测到映射目录中存在未知差异/残留文件（unmanifested-mapping-changes），已保留现场拒绝误判为公开模板：",
				);
				for (const conflict of skipRes.conflicts ?? []) {
					console.error(
						`  - [${conflict.reason}] ${conflict.relPath}${conflict.detail ? ` (${conflict.detail})` : ""}`,
					);
				}
				console.error(
					"  💡 请先执行 `pnpm exec tsx scripts/sync-content.ts --inspect` 排查残留归属，或显式设置 CONTENT_DIR。",
				);
			} else if (skipRes.reason === "file-locked") {
				console.error(
					"[content:sync] 🛑 检测到内容操作锁处于占用/残留状态（file-locked），本次无源检查已安全中止（严禁自动强拆）：",
				);
				for (const conflict of skipRes.conflicts ?? []) {
					console.error(
						`  - [${conflict.reason}] ${conflict.relPath}${conflict.detail ? ` (${conflict.detail})` : ""}`,
					);
					for (const line of formatOperationLockDiagnosticLines(conflict)) {
						console.error(line);
					}
				}
			} else {
				console.error(
					`[content:sync] 🛑 无法确认无源公开模板状态（reason=${skipRes.reason ?? "unknown"}），已安全中止。`,
				);
			}
			process.exit(1);
		}
		console.log(
			"[content:sync] CONTENT_DIR not set and ../lengxiqwq-site-content not found. Using upstream default content.",
		);
		process.exit(0);
	}

	if (source.status === "sibling") {
		console.log(
			`[content:sync] Automatically detected local content repo at: ${source.contentDir}`,
		);
	}

	const resolvedContentDir = source.contentDir;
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
			for (const line of formatOperationLockDiagnosticLines(conflict)) {
				console.error(line);
			}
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
