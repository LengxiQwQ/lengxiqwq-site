import {
	formatOperationLockDiagnosticLines,
	resetContentWorkspace,
} from "./content-materialization";
import { isDevServerRunning, safeCleanAstroCaches } from "./dev-process-utils";

/**
 * 严格按物化清单（.temp-content-sync/manifest.json）将本地主仓恢复为 Git HEAD 纯净预设状态：
 * 1. 默认对内容仓 100% 只读，绝不自动向 ../lengxiqwq-site-content 回写未知或构建生成的临时文件；
 * 2. 严禁执行宽泛 `git clean`，且仅恢复工作树文件（绝不触碰 Git 暂存区索引）；
 * 3. 无清单、基准 HEAD 移动、暂存索引变更或遇用户修改/未知冲突文件时 fail-closed 停止并明确报告；
 * 4. 开发服务器运行期间默认跳过重置，保护本地 Vite 缓存与热重载。
 */
export async function resetContent(silent = false): Promise<void> {
	// CI 环境中容器为一次性环境，无需重置，避免影响 CI 产物上传
	if (process.env.CI) {
		return;
	}

	const isForced =
		process.argv.includes("--force") || process.env.FORCE_RESET === "true";

	// 🛡️ 开发服务器运行态保护
	const devStatus = await isDevServerRunning();
	if (devStatus.running && !isForced) {
		if (!silent) {
			console.warn("");
			console.warn(
				`[content:reset] ⚠️ 检测到 Astro 开发服务器正在运行 (PID: ${devStatus.pid || "未知"}，端口: ${devStatus.port || 4321})。`,
			);
			console.warn(
				"[content:reset] 🛡️ 为保护正在运行的本地开发环境不被破坏，已自动跳过内容重置。",
			);
			console.warn(
				"[content:reset] 💡 提示：如确需强制重置，请先停止开发服务器，或执行: pnpm content:reset --force",
			);
			console.warn("");
		}
		return;
	}

	const result = resetContentWorkspace({
		repoRoot: process.cwd(),
		silent,
	});

	if (!result.ok) {
		if (!silent) {
			if (result.reason === "missing-manifest") {
				console.error(
					`[content:reset] 🛑 未找到物化清单 (${result.manifestPath})，已安全中止重置（fail-closed，拒绝宽泛清理或回写内容仓）。`,
				);
			} else if (result.reason === "missing-baseline-head") {
				console.error(
					"[content:reset] 🛑 物化清单缺少有效 Git HEAD 基准提交（missing-baseline-head），已安全中止重置：",
				);
				for (const conflict of result.conflicts) {
					console.error(
						`  - [${conflict.reason}] ${conflict.relPath}${conflict.detail ? ` (${conflict.detail})` : ""}`,
					);
					for (const line of formatOperationLockDiagnosticLines(conflict)) {
						console.error(line);
					}
				}
			} else if (result.reason === "baseline-head-moved") {
				console.error(
					"[content:reset] 🛑 检测到 Git HEAD 相对物化基准已移动，已安全中止重置以免覆盖新提交：",
				);
				for (const conflict of result.conflicts) {
					console.error(
						`  - [${conflict.reason}] ${conflict.relPath}${conflict.detail ? ` (${conflict.detail})` : ""}`,
					);
					for (const line of formatOperationLockDiagnosticLines(conflict)) {
						console.error(line);
					}
				}
			} else {
				console.error(
					`[content:reset] 🛑 重置未完全完成（已完成: ${result.completedPaths.length}，保留未动: ${result.untouchedPaths.length}），检测到以下冲突：`,
				);
				for (const conflict of result.conflicts) {
					console.error(
						`  - [${conflict.reason}] ${conflict.relPath}${conflict.detail ? ` (${conflict.detail})` : ""}`,
					);
					for (const line of formatOperationLockDiagnosticLines(conflict)) {
						console.error(line);
					}
				}
			}
		}
		process.exitCode = 1;
		return;
	}

	if (result.skippedNoSource) {
		if (!silent) {
			console.log(
				"[content:reset] ℹ️ 本次生命周期使用公开模板（未物化外部内容），已移除空源标记并跳过重置。",
			);
		}
		return;
	}

	// 安全清理 Astro 与 Vite 本地缓存
	await safeCleanAstroCaches({ silent, force: isForced });

	if (!silent) {
		console.log(
			`[content:reset] ✅ 已按物化清单安全还原主仓预设（删除影子: ${result.deletedCreatedCount}，恢复模板: ${result.restoredTrackedCount}，清理空目录: ${result.removedEmptyDirsCount}）。`,
		);
	}
}

const isDirectRun =
	typeof process !== "undefined" &&
	process.argv[1] &&
	/reset-content(\.(ts|js|mjs|cjs))?$/.test(process.argv[1]);

if (isDirectRun) {
	resetContent().catch((err) => {
		console.error("[content:reset] Error:", err);
		process.exit(1);
	});
}
