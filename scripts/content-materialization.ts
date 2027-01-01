import { execFileSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const DEFAULT_MANIFEST_REL_PATH = ".temp-content-sync/manifest.json";
export const SYNC_TEMP_PREFIX = ".lengxi-sync-tmp-";

const STREAM_CHUNK_BYTES = 64 * 1024;
const GIT_EXEC_MAX_BUFFER = 32 * 1024 * 1024;
const GIT_EMPTY_TREE_SHA = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const DEFAULT_IGNORED_BUILD_ARTIFACT_PREFIXES: readonly string[] = [
	"public/_thumbs/",
	"public/vndb-covers/",
];

export type MaterializedOrigin =
	| "created"
	| "overwritten-tracked"
	| "deleted-preset";

export type ManifestStatus = "in-progress" | "committed" | "skipped-no-source";

export type MaterializationOperation = "sync" | "reset";

export type MaterializationOpKind =
	| "copy"
	| "remove-created"
	| "delete-preset"
	| "restore-worktree-tracked";

export interface MaterializedEntry {
	relPath: string;
	origin: MaterializedOrigin;
	materializedSha256: string | null;
}

export interface MaterializationPlannedOp {
	relPath: string;
	op: MaterializationOpKind;
	origin: MaterializedOrigin;
	priorSha256: string | null;
	targetSha256: string | null;
	preimageRelPath?: string;
	conflictBackupRelPath?: string;
}

export interface ContentMaterializationManifest {
	version: 1 | 2;
	status: ManifestStatus;
	revision?: number;
	operation?: MaterializationOperation;
	updatedAt: string;
	baselineHead: string | null;
	contentDir: string;
	mappingTargets: string[];
	entries: Record<string, MaterializedEntry>;
	pendingOps?: MaterializationPlannedOp[];
	createdDirs: string[];
}

export interface MappingSpec {
	srcSubdir: string;
	destSubdir: string;
	cleanableDirs?: readonly string[];
	cleanSubpaths?: readonly string[];
}

export const DEFAULT_CONTENT_MAPPINGS: readonly MappingSpec[] = [
	{
		srcSubdir: "content",
		destSubdir: "src/content",
		cleanableDirs: ["projects", "posts", "dynamic", "spec"],
	},
	{
		srcSubdir: "config",
		destSubdir: "src/config",
	},
	{
		srcSubdir: "public",
		destSubdir: "public",
		cleanableDirs: ["gallery", "wallpapers", "show"],
		cleanSubpaths: ["assets/music"],
	},
] as const;

export interface GitRepoAdapter {
	getTrackedFiles(): Set<string>;
	getHeadCommit(): string | null;
	getStagedFiles(): Set<string>;
	getWorktreeModifiedFiles(): Set<string>;
	getHeadFileSha256(relPath: string): string | null;
	restoreWorktreeFromHead(relPaths: readonly string[]): void;
	exportHeadFileToPath?(relPath: string, outPath: string): void;
	getUntrackedNonIgnoredFiles?(): Set<string>;
	/** @deprecated 兼容旧调用，优先使用 getWorktreeModifiedFiles() + getStagedFiles() */
	getModifiedFiles?(): Set<string>;
}

export interface SyncWorkspaceOptions {
	repoRoot: string;
	contentDir: string;
	manifestRelPath?: string;
	mappings?: readonly MappingSpec[];
	git?: GitRepoAdapter;
	silent?: boolean;
	/** 仅测试注入单文件复制钩子（不用于生产绕过） */
	copyFileImpl?: (srcFile: string, destFile: string, relPath: string) => void;
	/** 仅测试注入清单落盘钩子（用于确定性模拟 WAL/提交清单锁失败） */
	writeManifestImpl?: (
		manifestPath: string,
		manifest: ContentMaterializationManifest,
	) => void;
}

export type SyncConflictReason =
	| "modified-shadow"
	| "dirty-tracked-file"
	| "staged-index-changed"
	| "baseline-head-moved"
	| "missing-baseline-head"
	| "content-source-changed"
	| "mapping-targets-changed"
	| "unknown-untracked-file"
	| "unexpected-file-at-deleted-preset"
	| "directory-collision"
	| "symlink-not-supported"
	| "source-changed-during-sync"
	| "file-locked"
	| "io-error"
	| "in-progress-mismatch";

export interface SyncConflict {
	relPath: string;
	reason: SyncConflictReason;
	detail?: string;
}

export interface SyncWorkspaceResult {
	ok: boolean;
	reason?: "conflicts" | "io-error";
	manifestPath: string;
	copiedCount: number;
	skippedIdenticalCount: number;
	deletedPresetCount: number;
	removedStaleShadowCount: number;
	restoredStaleTrackedCount: number;
	totalManagedEntries: number;
	completedPaths: string[];
	untouchedPaths: string[];
	conflicts: SyncConflict[];
}

export interface ResetWorkspaceOptions {
	repoRoot: string;
	manifestRelPath?: string;
	git?: GitRepoAdapter;
	silent?: boolean;
	/** 仅测试注入清单落盘钩子 */
	writeManifestImpl?: (
		manifestPath: string,
		manifest: ContentMaterializationManifest,
	) => void;
	/** 仅测试注入清单删除钩子（用于确定性模拟删清单前中断/文件锁） */
	unlinkManifestImpl?: (manifestPath: string) => void;
}

export type ResetConflictReason =
	| "modified-since-sync"
	| "unexpected-file-at-deleted-preset"
	| "staged-index-changed"
	| "baseline-head-moved"
	| "missing-baseline-head"
	| "file-locked"
	| "io-error"
	| "in-progress-mismatch";

export interface ResetConflict {
	relPath: string;
	reason: ResetConflictReason;
	detail?: string;
}

export interface ResetWorkspaceResult {
	ok: boolean;
	reason?:
		| "missing-manifest"
		| "conflicts"
		| "baseline-head-moved"
		| "missing-baseline-head"
		| "io-error";
	skippedNoSource?: boolean;
	manifestPath: string;
	deletedCreatedCount: number;
	restoredTrackedCount: number;
	removedEmptyDirsCount: number;
	completedPaths: string[];
	untouchedPaths: string[];
	conflicts: ResetConflict[];
}

export interface InspectWorkspaceOptions {
	repoRoot: string;
	contentDir?: string | null;
	manifestRelPath?: string;
	mappings?: readonly MappingSpec[];
	git?: GitRepoAdapter;
}

export interface InspectedShadowFile {
	relPath: string;
	existsInContentSource: boolean;
	matchesContentSourceSha256: boolean | null;
}

export interface InspectWorkspaceResult {
	hasManifest: boolean;
	manifestStatus: ManifestStatus | "missing";
	manifestPath: string;
	baselineHead: string | null;
	currentHead: string | null;
	baselineDrift: boolean;
	managedEntriesCount: number;
	pendingOpsCount: number;
	stagedConflicts: string[];
	trackedShadowDiffs: InspectedShadowFile[];
	untrackedShadowFiles: InspectedShadowFile[];
}

export type RecordSkippedNoSourceReason =
	| "active-manifest-exists"
	| "missing-baseline-head"
	| "unmanifested-mapping-changes"
	| "file-locked";

export interface RecordSkippedNoSourceResult {
	ok: boolean;
	reason?: RecordSkippedNoSourceReason;
	manifestPath: string;
	conflicts?: SyncConflict[];
}

export interface SinglePathWatcherOptions {
	repoRoot: string;
	contentDir: string;
	eventKind: "add" | "change" | "unlink";
	sourceFilePath: string;
	manifestRelPath?: string;
	mappings?: readonly MappingSpec[];
	git?: GitRepoAdapter;
	silent?: boolean;
	/** 仅测试注入单文件复制钩子（不用于生产绕过） */
	copyFileImpl?: (srcFile: string, destFile: string, relPath: string) => void;
	/** 仅测试注入清单落盘钩子（用于跨平台确定性模拟清单锁/I/O 失败） */
	writeManifestImpl?: (
		manifestPath: string,
		manifest: ContentMaterializationManifest,
	) => void;
}

export interface SinglePathWatcherResult {
	ok: boolean;
	action:
		| "ignored"
		| "copied"
		| "skipped-identical"
		| "removed-created"
		| "deleted-preset"
		| "restored-tracked"
		| "rejected";
	relPath?: string;
	reason?: string;
	conflicts: SyncConflict[];
}

export interface StageCopyResult {
	stagedSha256: string;
	srcStat: fs.Stats;
}

export type BaselineHeadValidationResult =
	| { ok: true; baselineHead: string }
	| {
			ok: false;
			reason: "missing-baseline-head" | "baseline-head-moved";
			detail: string;
	  };

export type ConfiguredContentSourceStatus =
	| "env"
	| "sibling"
	| "missing-env"
	| "none";

export interface ConfiguredContentSourceResult {
	status: ConfiguredContentSourceStatus;
	contentDir: string | null;
	configuredPath: string | null;
	error?: string;
}

export type BoundDevContentSourceFailureReason =
	| "missing-content-source"
	| "no-content-source"
	| "missing-active-manifest"
	| "corrupt-manifest"
	| "manifest-in-progress"
	| "content-source-changed"
	| "mapping-targets-changed"
	| "missing-baseline-head"
	| "baseline-head-moved";

export type BoundDevContentSourceResult =
	| {
			ok: true;
			contentDir: string;
			sourceStatus: "env" | "sibling";
			manifestPath: string;
			manifest: ContentMaterializationManifest;
			baselineHead: string;
	  }
	| {
			ok: false;
			reason: BoundDevContentSourceFailureReason;
			contentDir: string | null;
			manifestPath: string;
			manifest?: ContentMaterializationManifest | null;
			detail: string;
	  };

export interface InstallExclusiveOptions {
	/** 仅测试注入 hardlink 钩子（如模拟 EPERM/EXDEV 触发 openSync("wx") 回退路径） */
	linkSyncImpl?: (existingPath: string, newPath: string) => void;
	/** 仅测试注入：回退写入关闭 outFd 后、复核磁盘哈希前触发（用于确定性模拟并发外部改写） */
	afterFallbackCloseImpl?: (destFile: string) => void;
}

export interface OperationLockOptions {
	/** 仅测试注入 rename 钩子（用于确定性模拟抢占死锁窗口并发换入空锁/活锁） */
	renameSyncImpl?: (oldPath: string, newPath: string) => void;
	/** 仅测试注入 hardlink 钩子（用于确定性模拟建锁回退路径） */
	linkSyncImpl?: (existingPath: string, newPath: string) => void;
}

export interface ReturnCapturedPreimageResult {
	returnedToDest: boolean;
	conflictBackupPath: string | null;
	pendingPreimageCleanupPath: string | null;
}

interface OperationLockPayload {
	pid: number;
	token: string;
	startedAt: string;
}

export type OperationLockAcquireResult =
	| {
			ok: true;
			lockPath: string;
			lockRelPath: string;
			release: () => void;
	  }
	| {
			ok: false;
			reason: "operation-locked";
			lockPath: string;
			lockRelPath: string;
			detail: string;
	  };

function normalizeRelPath(p: string): string {
	return p.replace(/\\/g, "/").replace(/^\/+/, "");
}

function isSameResolvedPath(a: string, b: string): boolean {
	const ra = path.resolve(a);
	const rb = path.resolve(b);
	return process.platform === "win32"
		? ra.toLowerCase() === rb.toLowerCase()
		: ra === rb;
}

function hasSyncTempSegment(norm: string): boolean {
	return norm.split("/").some((seg) => seg.startsWith(SYNC_TEMP_PREFIX));
}

function isDefaultBuildArtifactRelPath(relPath: string): boolean {
	const norm = normalizeRelPath(relPath);
	return DEFAULT_IGNORED_BUILD_ARTIFACT_PREFIXES.some((prefix) =>
		norm.startsWith(prefix),
	);
}

export function isIgnoredSystemFile(relPath: string): boolean {
	const norm = normalizeRelPath(relPath);
	return (
		norm.includes("/.git/") ||
		norm.startsWith(".git/") ||
		norm === ".git" ||
		norm.endsWith("/.DS_Store") ||
		norm === ".DS_Store" ||
		norm.endsWith("/Thumbs.db") ||
		norm === "Thumbs.db" ||
		hasSyncTempSegment(norm)
	);
}

function isLockError(err: unknown): boolean {
	const e = err as NodeJS.ErrnoException | null | undefined;
	if (!e) return false;
	return (
		e.errno === 1224 ||
		e.code === "EBUSY" ||
		e.code === "EPERM" ||
		e.code === "EACCES"
	);
}

function isHardlinkFallbackError(err: unknown): boolean {
	const code = (err as NodeJS.ErrnoException | null | undefined)?.code;
	return (
		code === "EXDEV" ||
		code === "EPERM" ||
		code === "ENOSYS" ||
		code === "ENOTSUP"
	);
}

function getSyncStateDir(repoRoot: string, manifestPath: string): string {
	const manifestDir = path.dirname(manifestPath);
	if (isSameResolvedPath(manifestDir, repoRoot)) {
		return path.join(repoRoot, ".temp-content-sync");
	}
	return manifestDir;
}

function buildRunToken(): string {
	return `${process.pid}-${Date.now().toString(36)}-${crypto.randomBytes(6).toString("hex")}`;
}

function buildPreimageRelPath(
	repoRoot: string,
	preimagesDir: string,
	runToken: string,
	index: number,
	relPath: string,
): string {
	const pathHash = crypto
		.createHash("sha256")
		.update(relPath, "utf8")
		.digest("hex")
		.slice(0, 12);
	const fileName = `${runToken}-${index}-${pathHash}.pre`;
	return normalizeRelPath(
		path.relative(repoRoot, path.join(preimagesDir, fileName)),
	);
}

function buildStagePath(
	stageDir: string,
	runToken: string,
	index: number,
): string {
	return path.join(stageDir, `${runToken}-${index}.stage`);
}

function safeUnlink(filePath: string): void {
	try {
		if (fs.existsSync(filePath)) {
			fs.unlinkSync(filePath);
		}
	} catch {}
}

function isConcurrentInstallError(err: unknown): boolean {
	const code = (err as NodeJS.ErrnoException | null | undefined)?.code;
	return code === "EEXIST" || code === "ECONCURRENT_MODIFIED";
}

function lstatSafe(filePath: string): fs.Stats | null {
	try {
		return fs.lstatSync(filePath);
	} catch (err) {
		const code = (err as NodeJS.ErrnoException | null | undefined)?.code;
		if (code === "ENOENT" || code === "ENOTDIR") {
			return null;
		}
		throw err;
	}
}

function statSafe(filePath: string): fs.Stats | null {
	try {
		return fs.statSync(filePath);
	} catch (err) {
		const code = (err as NodeJS.ErrnoException | null | undefined)?.code;
		if (code === "ENOENT" || code === "ENOTDIR") {
			return null;
		}
		throw err;
	}
}

/**
 * 沿 `rootDir` 到 `targetPath` 逐级以 `lstat` 检查内部所有中间目录段与末端路径段是否存在符号链接或 NTFS Junction：
 * - 不检查 `rootDir` 本身（允许顶层内容仓根目录为 symlink / Junction）；
 * - 任一内部目录段或末端为符号链接/Junction 立即返回 `true` 阻断穿越。
 */
export function hasSymlinkSegment(
	rootDir: string,
	targetPath: string,
): boolean {
	const resolvedRoot = path.resolve(rootDir);
	const resolvedTarget = path.resolve(targetPath);
	const rel = path.relative(resolvedRoot, resolvedTarget);
	if (
		!rel ||
		rel === "." ||
		rel === ".." ||
		rel.startsWith(`..${path.sep}`) ||
		rel.startsWith("../") ||
		path.isAbsolute(rel)
	) {
		return false;
	}
	const segments = rel.split(/[\\/]+/).filter(Boolean);
	let current = resolvedRoot;
	for (const seg of segments) {
		current = path.join(current, seg);
		const st = lstatSafe(current);
		if (!st) {
			break;
		}
		if (st.isSymbolicLink()) {
			return true;
		}
	}
	return false;
}

function buildConflictBackupTargetPath(
	conflictsDir: string,
	relPath: string,
): string {
	const base = path
		.basename(relPath)
		.replace(/[^a-zA-Z0-9._-]+/g, "_")
		.slice(0, 48);
	const pathHash = crypto
		.createHash("sha256")
		.update(relPath, "utf8")
		.digest("hex")
		.slice(0, 8);
	return path.join(
		conflictsDir,
		`${base || "file"}-${pathHash}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString("hex")}.conflict`,
	);
}

/**
 * 写前安全复制冲突备份：将 `sourcePath` 流式复制到 `.temp-content-sync/conflicts/` 并校验哈希，
 * 绝不提前移动或删除 `sourcePath`（需待调用方将 `conflictBackupRelPath` 成功写入清单后再清理 `sourcePath`）。
 */
function copyToConflictsPreserveSource(
	sourcePath: string,
	conflictsDir: string,
	relPath: string,
): string | null {
	let targetPath: string | null = null;
	try {
		fs.mkdirSync(conflictsDir, { recursive: true });
		targetPath = buildConflictBackupTargetPath(conflictsDir, relPath);
		const expectedHash = sha256File(sourcePath);
		const { stagedSha256 } = stageCopyWithSha256(sourcePath, targetPath);
		if (stagedSha256 !== expectedHash) {
			safeUnlink(targetPath);
			return null;
		}
		return targetPath;
	} catch {
		if (targetPath) safeUnlink(targetPath);
		return null;
	}
}

/**
 * 恒定内存（64KB 缓冲）流式计算文件 SHA-256，兼容 Windows 与 POSIX。
 */
export function sha256File(filePath: string): string {
	const hash = crypto.createHash("sha256");
	const buf = Buffer.allocUnsafe(STREAM_CHUNK_BYTES);
	const fd = fs.openSync(filePath, "r");
	try {
		let bytesRead = 0;
		do {
			bytesRead = fs.readSync(fd, buf, 0, STREAM_CHUNK_BYTES, null);
			if (bytesRead > 0) {
				hash.update(
					bytesRead === STREAM_CHUNK_BYTES ? buf : buf.subarray(0, bytesRead),
				);
			}
		} while (bytesRead > 0);
	} finally {
		fs.closeSync(fd);
	}
	return hash.digest("hex");
}

/**
 * 单遍流式 64KB 暂存并计算实写字节的 SHA-256；若注入测试 `copyFileImpl` 则写至 `stagePath` 后复算哈希。
 */
export function stageCopyWithSha256(
	srcFile: string,
	stagePath: string,
	copyFileImpl?: (srcFile: string, destFile: string, relPath: string) => void,
	relPath = "",
): StageCopyResult {
	fs.mkdirSync(path.dirname(stagePath), { recursive: true });
	const srcStat = fs.lstatSync(srcFile);
	if (!srcStat.isFile()) {
		throw new Error(`Source is not a regular file: ${srcFile}`);
	}

	if (copyFileImpl) {
		try {
			copyFileImpl(srcFile, stagePath, relPath);
			const stagedSha256 = sha256File(stagePath);
			return { stagedSha256, srcStat };
		} catch (err) {
			safeUnlink(stagePath);
			throw err;
		}
	}

	const hash = crypto.createHash("sha256");
	const buf = Buffer.allocUnsafe(STREAM_CHUNK_BYTES);
	const inFd = fs.openSync(srcFile, "r");
	let outFd: number | null = null;
	try {
		outFd = fs.openSync(stagePath, "wx");
		let bytesRead = 0;
		do {
			bytesRead = fs.readSync(inFd, buf, 0, STREAM_CHUNK_BYTES, null);
			if (bytesRead > 0) {
				const slice =
					bytesRead === STREAM_CHUNK_BYTES ? buf : buf.subarray(0, bytesRead);
				hash.update(slice);
				let written = 0;
				while (written < bytesRead) {
					written += fs.writeSync(outFd, slice, written, bytesRead - written);
				}
			}
		} while (bytesRead > 0);
		return { stagedSha256: hash.digest("hex"), srcStat };
	} catch (err) {
		if (outFd !== null) {
			try {
				fs.closeSync(outFd);
			} catch {}
			outFd = null;
		}
		safeUnlink(stagePath);
		throw err;
	} finally {
		fs.closeSync(inFd);
		if (outFd !== null) {
			fs.closeSync(outFd);
		}
	}
}

/**
 * 独占落位原语：
 * - 优先 `fs.linkSync(srcPath, destFile)` 后 `unlinkSync(srcPath)`；
 * - 遇 `EEXIST` 绝对禁止回退，直接抛 `EEXIST` 防止覆盖并发新文件；
 * - 仅 `EXDEV`/`EPERM`/`ENOSYS`/`ENOTSUP` 允许回退（`EXDEV` 先尝试同目录 `.lengxi-sync-tmp-*` + `linkSync`，再回落 `openSync("wx")` 流式拷贝+验哈希）；
 * - 回退校验严格区分写入损坏（仅当磁盘哈希仍等于本进程 `writtenHash` 才删除损坏产物）与写后并发漂移（绝不删除外部修改，保留源文件并抛出 `ECONCURRENT_MODIFIED`）。
 */
export function installExclusive(
	srcPath: string,
	destFile: string,
	expectedSha256?: string,
	options?: InstallExclusiveOptions,
): void {
	fs.mkdirSync(path.dirname(destFile), { recursive: true });
	const linkSync = options?.linkSyncImpl ?? fs.linkSync;
	try {
		linkSync(srcPath, destFile);
		safeUnlink(srcPath);
		return;
	} catch (err) {
		const code = (err as NodeJS.ErrnoException | null | undefined)?.code;
		if (code === "EEXIST" || !isHardlinkFallbackError(err)) {
			throw err;
		}

		const targetHash = expectedSha256 ?? sha256File(srcPath);

		if (code === "EXDEV") {
			const sameDirStage = path.join(
				path.dirname(destFile),
				`${SYNC_TEMP_PREFIX}stage-${process.pid}-${Date.now().toString(36)}-${crypto.randomBytes(6).toString("hex")}`,
			);
			try {
				const { stagedSha256 } = stageCopyWithSha256(srcPath, sameDirStage);
				if (stagedSha256 !== targetHash) {
					throw new Error(`EXDEV stage hash mismatch for ${destFile}`);
				}
				try {
					linkSync(sameDirStage, destFile);
					safeUnlink(sameDirStage);
					safeUnlink(srcPath);
					return;
				} catch (innerErr) {
					const innerCode = (
						innerErr as NodeJS.ErrnoException | null | undefined
					)?.code;
					if (innerCode === "EEXIST" || !isHardlinkFallbackError(innerErr)) {
						throw innerErr;
					}
				}
			} finally {
				safeUnlink(sameDirStage);
			}
		}

		const hash = crypto.createHash("sha256");
		const buf = Buffer.allocUnsafe(STREAM_CHUNK_BYTES);
		const inFd = fs.openSync(srcPath, "r");
		let outFd: number | null = null;
		let createdDest = false;
		try {
			outFd = fs.openSync(destFile, "wx");
			createdDest = true;
			let bytesRead = 0;
			do {
				bytesRead = fs.readSync(inFd, buf, 0, STREAM_CHUNK_BYTES, null);
				if (bytesRead > 0) {
					const slice =
						bytesRead === STREAM_CHUNK_BYTES ? buf : buf.subarray(0, bytesRead);
					hash.update(slice);
					let written = 0;
					while (written < bytesRead) {
						written += fs.writeSync(outFd, slice, written, bytesRead - written);
					}
				}
			} while (bytesRead > 0);
			fs.closeSync(outFd);
			outFd = null;
			// 完整字节已落盘并关闭句柄：后续禁止在 catch 中盲目删除 destFile（防误删并发外部修改）
			createdDest = false;

			options?.afterFallbackCloseImpl?.(destFile);

			const writtenHash = hash.digest("hex");
			const verifyDiskHash = sha256File(destFile);
			if (writtenHash !== targetHash) {
				// (a) 写入过程损坏：仅当磁盘哈希仍等于本进程 writtenHash（确认无人覆盖）时才清理损坏产物
				if (verifyDiskHash === writtenHash) {
					try {
						if (
							fs.existsSync(destFile) &&
							sha256File(destFile) === writtenHash
						) {
							fs.unlinkSync(destFile);
						}
					} catch {}
				}
				throw new Error(
					`Exclusive fallback copy write hash mismatch for ${destFile} (expected=${targetHash}, written=${writtenHash})`,
				);
			}

			if (verifyDiskHash !== targetHash) {
				// (b) 写后磁盘漂移：外部进程并发修改了 destFile，严禁删除 destFile 且保留 srcPath
				throw Object.assign(
					new Error(
						`Exclusive fallback copy detected concurrent external modification on ${destFile} (expected=${targetHash}, actual=${verifyDiskHash})`,
					),
					{ code: "ECONCURRENT_MODIFIED" },
				);
			}

			safeUnlink(srcPath);
		} catch (copyErr) {
			if (outFd !== null) {
				try {
					fs.closeSync(outFd);
				} catch {}
				outFd = null;
			}
			if (createdDest) {
				const cCode = (copyErr as NodeJS.ErrnoException | null | undefined)
					?.code;
				if (cCode !== "EEXIST") {
					safeUnlink(destFile);
				}
			}
			throw copyErr;
		} finally {
			fs.closeSync(inFd);
			if (outFd !== null) {
				fs.closeSync(outFd);
			}
		}
	}
}

function parseOperationLock(raw: string): OperationLockPayload | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;
	try {
		const parsed = JSON.parse(trimmed) as Partial<OperationLockPayload>;
		if (
			!parsed ||
			typeof parsed !== "object" ||
			typeof parsed.pid !== "number" ||
			!Number.isInteger(parsed.pid) ||
			parsed.pid <= 0
		) {
			return null;
		}
		return {
			pid: parsed.pid,
			token: typeof parsed.token === "string" ? parsed.token : "",
			startedAt: typeof parsed.startedAt === "string" ? parsed.startedAt : "",
		};
	} catch {
		return null;
	}
}

function isPidDeadEsrch(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return false;
	} catch (err) {
		return (err as NodeJS.ErrnoException | null | undefined)?.code === "ESRCH";
	}
}

/**
 * 跨进程串行操作锁（`.temp-content-sync/op.lock`）：
 * - 先将完整 JSON `{ pid, token, startedAt }` 写入同目录临时文件 `op.lock.tmp.<pid>.<token>`，再经 `fs.linkSync` 原子发布（消除 0 字节窗口；仅 `EXDEV`/`EPERM`/`ENOSYS`/`ENOTSUP` 回退 `openSync("wx")`）；
 * - 遇 `EEXIST` 时仅当 JSON 有效且 `process.kill(pid, 0)` 返回 `ESRCH` 才判为死锁；空/半截损坏 JSON 及 `EPERM` 均按活锁 fail-closed；
 * - 抢占死锁 `renameSync(lockPath, stalePath)` 后执行严格白名单复核：仅当成功解析有效载荷且确为原死锁或 `ESRCH` 死进程才删除；凡空/半截/读失败/存活其他进程一律经 `installExclusive` 归还并 fail-closed；
 * - `release()` 仅当磁盘锁 `token` 与 `pid` 匹配本进程令牌时才 `unlinkSync`。
 */
export function acquireOperationLock(
	repoRoot: string,
	manifestPath: string,
	options?: OperationLockOptions,
): OperationLockAcquireResult {
	const syncStateDir = getSyncStateDir(repoRoot, manifestPath);
	const lockPath = path.join(syncStateDir, "op.lock");
	const lockRelPath = normalizeRelPath(path.relative(repoRoot, lockPath));
	const token = crypto.randomBytes(16).toString("hex");
	const payloadObj: OperationLockPayload = {
		pid: process.pid,
		token,
		startedAt: new Date().toISOString(),
	};
	const payloadText = `${JSON.stringify(payloadObj)}\n`;
	const renameSync = options?.renameSyncImpl ?? fs.renameSync;
	const linkSync = options?.linkSyncImpl ?? fs.linkSync;

	try {
		fs.mkdirSync(syncStateDir, { recursive: true });
	} catch (err) {
		return {
			ok: false,
			reason: "operation-locked",
			lockPath,
			lockRelPath,
			detail: err instanceof Error ? err.message : String(err),
		};
	}

	const makeRelease = (): (() => void) => () => {
		try {
			if (!fs.existsSync(lockPath)) return;
			const currentRaw = fs.readFileSync(lockPath, "utf8");
			const current = parseOperationLock(currentRaw);
			if (current && current.token === token && current.pid === process.pid) {
				fs.unlinkSync(lockPath);
			}
		} catch {}
	};

	const publishLockAtomically = (
		attempt: number,
	):
		| { ok: true }
		| { ok: false; kind: "lock-exists" | "fatal"; error: unknown } => {
		const tmpLockPath = path.join(
			syncStateDir,
			`op.lock.tmp.${process.pid}.${token}.${attempt}`,
		);
		let tmpFd: number | null = null;
		let fallbackFd: number | null = null;
		try {
			try {
				tmpFd = fs.openSync(tmpLockPath, "wx");
				fs.writeSync(tmpFd, payloadText, 0, "utf8");
				fs.closeSync(tmpFd);
				tmpFd = null;
			} catch (tmpErr) {
				return { ok: false, kind: "fatal", error: tmpErr };
			}

			try {
				linkSync(tmpLockPath, lockPath);
				return { ok: true };
			} catch (linkErr) {
				const linkCode = (linkErr as NodeJS.ErrnoException | null | undefined)
					?.code;
				if (linkCode === "EEXIST") {
					return { ok: false, kind: "lock-exists", error: linkErr };
				}
				if (!isHardlinkFallbackError(linkErr)) {
					return { ok: false, kind: "fatal", error: linkErr };
				}
				// 仅 EXDEV / EPERM / ENOSYS / ENOTSUP 回退 openSync("wx")
				try {
					fallbackFd = fs.openSync(lockPath, "wx");
					fs.writeSync(fallbackFd, payloadText, 0, "utf8");
					fs.closeSync(fallbackFd);
					fallbackFd = null;
					return { ok: true };
				} catch (fbErr) {
					const fbCode = (fbErr as NodeJS.ErrnoException | null | undefined)
						?.code;
					if (fallbackFd !== null) {
						try {
							fs.closeSync(fallbackFd);
						} catch {}
						fallbackFd = null;
						safeUnlink(lockPath);
					}
					if (fbCode === "EEXIST") {
						return { ok: false, kind: "lock-exists", error: fbErr };
					}
					return { ok: false, kind: "fatal", error: fbErr };
				}
			}
		} finally {
			if (tmpFd !== null) {
				try {
					fs.closeSync(tmpFd);
				} catch {}
			}
			safeUnlink(tmpLockPath);
		}
	};

	const maxRetries = 2;
	for (let attempt = 0; attempt <= maxRetries; attempt++) {
		const pub = publishLockAtomically(attempt);
		if (pub.ok) {
			return { ok: true, lockPath, lockRelPath, release: makeRelease() };
		}
		if (pub.kind !== "lock-exists") {
			return {
				ok: false,
				reason: "operation-locked",
				lockPath,
				lockRelPath,
				detail:
					pub.error instanceof Error ? pub.error.message : String(pub.error),
			};
		}

		let existingRaw = "";
		try {
			existingRaw = fs.readFileSync(lockPath, "utf8");
		} catch (readErr) {
			if (
				(readErr as NodeJS.ErrnoException | null | undefined)?.code ===
					"ENOENT" &&
				attempt < maxRetries
			) {
				continue;
			}
			return {
				ok: false,
				reason: "operation-locked",
				lockPath,
				lockRelPath,
				detail: `operation lock busy (${readErr instanceof Error ? readErr.message : String(readErr)})`,
			};
		}

		const existing = parseOperationLock(existingRaw);
		if (!existing) {
			return {
				ok: false,
				reason: "operation-locked",
				lockPath,
				lockRelPath,
				detail:
					"operation lock exists with empty or corrupt payload (treated as active lock)",
			};
		}

		if (!isPidDeadEsrch(existing.pid)) {
			return {
				ok: false,
				reason: "operation-locked",
				lockPath,
				lockRelPath,
				detail: `operation lock held by active process pid=${existing.pid}`,
			};
		}

		if (attempt >= maxRetries) {
			return {
				ok: false,
				reason: "operation-locked",
				lockPath,
				lockRelPath,
				detail: `failed to reclaim stale operation lock after ${maxRetries} retries (pid=${existing.pid})`,
			};
		}

		const stalePath = path.join(
			syncStateDir,
			`op.lock.stale.${process.pid}.${Date.now().toString(36)}.${crypto.randomBytes(4).toString("hex")}`,
		);
		try {
			renameSync(lockPath, stalePath);
		} catch (renameErr) {
			const rCode = (renameErr as NodeJS.ErrnoException | null | undefined)
				?.code;
			if (rCode === "ENOENT") {
				continue;
			}
			return {
				ok: false,
				reason: "operation-locked",
				lockPath,
				lockRelPath,
				detail: `unable to reclaim stale lock (${renameErr instanceof Error ? renameErr.message : String(renameErr)})`,
			};
		}

		// 严格白名单复核：仅当成功读取并解析有效载荷且确为方才核定的死锁（token 非空匹配）或已 ESRCH 死亡进程时才允许删除
		let claimed: OperationLockPayload | null = null;
		let readClaimedOk = false;
		try {
			const claimedRaw = fs.readFileSync(stalePath, "utf8");
			claimed = parseOperationLock(claimedRaw);
			readClaimedOk = true;
		} catch {
			readClaimedOk = false;
		}

		const isWhitelistedDeadLock =
			readClaimedOk &&
			claimed !== null &&
			((claimed.pid === existing.pid &&
				claimed.token !== "" &&
				claimed.token === existing.token) ||
				isPidDeadEsrch(claimed.pid));

		if (!isWhitelistedDeadLock) {
			try {
				installExclusive(stalePath, lockPath);
			} catch {}
			return {
				ok: false,
				reason: "operation-locked",
				lockPath,
				lockRelPath,
				detail: claimed
					? `operation lock concurrently acquired by active process pid=${claimed.pid}`
					: "claimed lock file is empty, unreadable, or corrupt (restored fail-closed)",
			};
		}

		safeUnlink(stalePath);
	}

	return {
		ok: false,
		reason: "operation-locked",
		lockPath,
		lockRelPath,
		detail: "operation lock acquisition exhausted retries",
	};
}

/**
 * 统一 Git HEAD 基准校验：
 * - `isNewSession === true`：新建写入会话必须拥有有效非空 `currentHead`，否则返回 `missing-baseline-head`；
 * - `isNewSession === false`：既有活跃清单 `manifestBaseline === null` 显式返回 `missing-baseline-head`（废除静默放行）；非空且不等于 `currentHead` 返回 `baseline-head-moved`。
 */
export function validateBaselineHead(
	manifestBaseline: string | null | undefined,
	currentHead: string | null,
	isNewSession: boolean,
): BaselineHeadValidationResult {
	const normCurrent =
		typeof currentHead === "string" && currentHead.trim()
			? currentHead.trim()
			: null;
	if (isNewSession) {
		if (!normCurrent) {
			return {
				ok: false,
				reason: "missing-baseline-head",
				detail: "current HEAD is null (unborn or non-Git repository)",
			};
		}
		return { ok: true, baselineHead: normCurrent };
	}

	const normBaseline =
		typeof manifestBaseline === "string" && manifestBaseline.trim()
			? manifestBaseline.trim()
			: null;
	if (!normBaseline) {
		return {
			ok: false,
			reason: "missing-baseline-head",
			detail: `manifest=null, current=${normCurrent ?? "null"}`,
		};
	}
	if (normBaseline !== normCurrent) {
		return {
			ok: false,
			reason: "baseline-head-moved",
			detail: `manifest=${normBaseline}, current=${normCurrent ?? "null"}`,
		};
	}
	return { ok: true, baselineHead: normBaseline };
}

function listFilesRecursive(dir: string, base = ""): string[] {
	const results: string[] = [];
	if (!fs.existsSync(dir)) return results;
	const entries = fs.readdirSync(dir, { withFileTypes: true });
	for (const entry of entries) {
		if (entry.name === ".git" || entry.name.startsWith(SYNC_TEMP_PREFIX)) {
			continue;
		}
		if (entry.isSymbolicLink()) {
			continue;
		}
		const rel = base ? `${base}/${entry.name}` : entry.name;
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			if (lstatSafe(full)?.isSymbolicLink()) {
				continue;
			}
			results.push(...listFilesRecursive(full, rel));
		} else if (entry.isFile() && !isIgnoredSystemFile(rel)) {
			results.push(rel);
		}
	}
	return results.sort();
}

function streamGitHeadFilteredToFile(
	repoRoot: string,
	relPath: string,
	outFilePath: string,
): { ok: boolean; stderr: string } {
	const norm = normalizeRelPath(relPath);
	fs.mkdirSync(path.dirname(outFilePath), { recursive: true });
	const fd = fs.openSync(outFilePath, "w");
	try {
		const res = spawnSync("git", ["cat-file", "--filters", `HEAD:${norm}`], {
			cwd: repoRoot,
			stdio: ["ignore", fd, "pipe"],
		});
		if (res.error) {
			return { ok: false, stderr: res.error.message };
		}
		if (res.status !== 0) {
			const errText = res.stderr ? res.stderr.toString("utf8").trim() : "";
			return { ok: false, stderr: errText || `git exited ${res.status}` };
		}
		return { ok: true, stderr: "" };
	} finally {
		fs.closeSync(fd);
	}
}

interface ResolvedGitPaths {
	gitDir: string;
	gitCommonDir: string;
	indexPath: string;
	headPath: string;
	packedRefsPath: string;
}

function resolveGitPaths(resolvedRoot: string): ResolvedGitPaths | null {
	try {
		const out = execFileSync(
			"git",
			[
				"rev-parse",
				"--git-dir",
				"--git-common-dir",
				"--git-path",
				"index",
				"--git-path",
				"HEAD",
				"--git-path",
				"packed-refs",
			],
			{
				cwd: resolvedRoot,
				encoding: "utf8",
				maxBuffer: GIT_EXEC_MAX_BUFFER,
				stdio: ["ignore", "pipe", "pipe"],
			},
		);
		const lines = out
			.split(/\r?\n/)
			.map((l) => l.trim())
			.filter(Boolean);
		if (lines.length < 5) return null;
		return {
			gitDir: path.resolve(resolvedRoot, lines[0]),
			gitCommonDir: path.resolve(resolvedRoot, lines[1]),
			indexPath: path.resolve(resolvedRoot, lines[2]),
			headPath: path.resolve(resolvedRoot, lines[3]),
			packedRefsPath: path.resolve(resolvedRoot, lines[4]),
		};
	} catch {
		return null;
	}
}

function statFingerprint(filePath: string): string | null {
	try {
		const st = fs.statSync(filePath, { bigint: true });
		return `${st.mtimeNs}:${st.size}:${st.ino}:${st.ctimeNs}`;
	} catch (err) {
		if ((err as NodeJS.ErrnoException | null | undefined)?.code === "ENOENT") {
			return "missing";
		}
		return null;
	}
}

function computeHeadFingerprint(paths: ResolvedGitPaths): string | null {
	// Git reftable 后端直接旁路轻缓存，交由真实 git 命令解析
	if (
		fs.existsSync(path.join(paths.gitCommonDir, "reftable")) ||
		fs.existsSync(path.join(paths.gitDir, "reftable"))
	) {
		return null;
	}
	if (
		fs.existsSync(`${paths.headPath}.lock`) ||
		fs.existsSync(`${paths.packedRefsPath}.lock`)
	) {
		return null;
	}
	const headStat = statFingerprint(paths.headPath);
	if (!headStat || headStat === "missing") return null;

	let headContent = "";
	try {
		headContent = fs.readFileSync(paths.headPath, "utf8").trim();
	} catch {
		return null;
	}

	const packedStat = statFingerprint(paths.packedRefsPath);
	if (!packedStat) return null;
	const commonPackedPath = path.join(paths.gitCommonDir, "packed-refs");
	const commonPackedStat = isSameResolvedPath(
		commonPackedPath,
		paths.packedRefsPath,
	)
		? packedStat
		: statFingerprint(commonPackedPath);
	if (!commonPackedStat || fs.existsSync(`${commonPackedPath}.lock`)) {
		return null;
	}

	// 支持循环解包链式 symbolic ref（上限 8 层，超限或成环返回 null 旁路缓存）
	const refParts: string[] = [];
	const visitedRefs = new Set<string>();
	let currentTarget = headContent;
	let hops = 0;

	while (currentTarget.startsWith("ref:")) {
		hops += 1;
		if (hops > 8) {
			return null;
		}
		const refRel = currentTarget.slice(4).trim();
		if (!refRel || visitedRefs.has(refRel)) {
			return null;
		}
		visitedRefs.add(refRel);

		const localRefPath = path.resolve(paths.gitDir, refRel);
		const commonRefPath = path.resolve(paths.gitCommonDir, refRel);
		if (
			fs.existsSync(`${localRefPath}.lock`) ||
			fs.existsSync(`${commonRefPath}.lock`)
		) {
			return null;
		}
		const localRefStat = statFingerprint(localRefPath);
		const commonRefStat = isSameResolvedPath(localRefPath, commonRefPath)
			? localRefStat
			: statFingerprint(commonRefPath);
		if (!localRefStat || !commonRefStat) return null;

		let localRefVal = "";
		if (localRefStat !== "missing") {
			try {
				localRefVal = fs
					.readFileSync(localRefPath, "utf8")
					.trim()
					.slice(0, 128);
			} catch {
				return null;
			}
		}
		let commonRefVal = localRefVal;
		if (
			!isSameResolvedPath(localRefPath, commonRefPath) &&
			commonRefStat !== "missing"
		) {
			try {
				commonRefVal = fs
					.readFileSync(commonRefPath, "utf8")
					.trim()
					.slice(0, 128);
			} catch {
				return null;
			}
		}
		refParts.push(
			`${refRel}|${localRefStat}:${localRefVal}|${commonRefStat}:${commonRefVal}`,
		);
		const resolvedVal = localRefVal || commonRefVal;
		if (resolvedVal.startsWith("ref:")) {
			currentTarget = resolvedVal;
		} else {
			break;
		}
	}

	const refPart = refParts.length > 0 ? refParts.join("=>") : "detached";
	return `${headStat}|${headContent}|${refPart}|${packedStat}|${commonPackedStat}`;
}

function computeIndexFingerprint(paths: ResolvedGitPaths): string | null {
	if (fs.existsSync(`${paths.indexPath}.lock`)) {
		return null;
	}
	const idxStat = statFingerprint(paths.indexPath);
	if (!idxStat || idxStat === "missing") return null;
	return idxStat;
}

/**
 * 供诊断与测试核验 Git HEAD 缓存指纹是否处于激活态（遇 `reftable`、symbolic ref 成环/超 8 层或 `.lock` 时返回 `null` 旁路缓存）。
 */
export function computeGitHeadCacheKeyForRepo(repoRoot: string): string | null {
	const gitPaths = resolveGitPaths(path.resolve(repoRoot));
	if (!gitPaths) return null;
	return computeHeadFingerprint(gitPaths);
}

export function createGitRepoAdapter(repoRoot: string): GitRepoAdapter {
	const resolvedRoot = path.resolve(repoRoot);
	const gitPaths = resolveGitPaths(resolvedRoot);

	let cachedHeadKey: string | null = null;
	let cachedHeadValue: string | null = null;
	let cachedTrackedKey: string | null = null;
	let cachedTrackedSet: Set<string> | null = null;
	let cachedStagedKey: string | null = null;
	let cachedStagedSet: Set<string> | null = null;

	return {
		getTrackedFiles(): Set<string> {
			if (!gitPaths) {
				return new Set();
			}
			const idxFp = computeIndexFingerprint(gitPaths);
			if (idxFp && cachedTrackedKey === idxFp && cachedTrackedSet) {
				return new Set(cachedTrackedSet);
			}
			const currentHead = this.getHeadCommit();
			let out = "";
			if (currentHead === null) {
				try {
					out = execFileSync(
						"git",
						["-c", "core.quotepath=false", "ls-files"],
						{
							cwd: resolvedRoot,
							encoding: "utf8",
							maxBuffer: GIT_EXEC_MAX_BUFFER,
						},
					);
				} catch {
					return new Set();
				}
			} else {
				out = execFileSync("git", ["-c", "core.quotepath=false", "ls-files"], {
					cwd: resolvedRoot,
					encoding: "utf8",
					maxBuffer: GIT_EXEC_MAX_BUFFER,
				});
			}
			const result = new Set(
				out
					.split(/\r?\n/)
					.map((f) => normalizeRelPath(f.trim()))
					.filter(Boolean),
			);
			const idxFpAfter = computeIndexFingerprint(gitPaths);
			if (idxFp && idxFp === idxFpAfter) {
				cachedTrackedKey = idxFp;
				cachedTrackedSet = result;
			} else {
				cachedTrackedKey = null;
				cachedTrackedSet = null;
			}
			return new Set(result);
		},
		getHeadCommit(): string | null {
			const headFp = gitPaths ? computeHeadFingerprint(gitPaths) : null;
			if (headFp && cachedHeadKey === headFp) {
				return cachedHeadValue;
			}
			let value: string | null = null;
			try {
				const out = execFileSync("git", ["rev-parse", "HEAD"], {
					cwd: resolvedRoot,
					encoding: "utf8",
					maxBuffer: GIT_EXEC_MAX_BUFFER,
					stdio: ["ignore", "pipe", "pipe"],
				});
				const trimmed = out.trim();
				value = trimmed || null;
			} catch {
				value = null;
			}
			const headFpAfter = gitPaths ? computeHeadFingerprint(gitPaths) : null;
			if (headFp && headFp === headFpAfter) {
				cachedHeadKey = headFp;
				cachedHeadValue = value;
			} else {
				cachedHeadKey = null;
				cachedHeadValue = null;
			}
			return value;
		},
		getStagedFiles(): Set<string> {
			if (!gitPaths) {
				return new Set();
			}
			const currentHead = this.getHeadCommit();
			if (currentHead === null) {
				// 0-commit unborn HEAD 仓：以 Git 空树对象对比暂存区，绝不因 HEAD 不存在崩溃
				try {
					const unbornStaged = execFileSync(
						"git",
						[
							"-c",
							"core.quotepath=false",
							"diff",
							"--cached",
							"--name-only",
							GIT_EMPTY_TREE_SHA,
						],
						{
							cwd: resolvedRoot,
							encoding: "utf8",
							maxBuffer: GIT_EXEC_MAX_BUFFER,
						},
					);
					return new Set(
						unbornStaged
							.split(/\r?\n/)
							.map((f) => normalizeRelPath(f.trim()))
							.filter(Boolean),
					);
				} catch {
					return new Set();
				}
			}

			const idxFp = computeIndexFingerprint(gitPaths);
			const headFp = computeHeadFingerprint(gitPaths);
			const combinedFp = idxFp && headFp ? `${idxFp}::${headFp}` : null;
			if (combinedFp && cachedStagedKey === combinedFp && cachedStagedSet) {
				return new Set(cachedStagedSet);
			}
			const staged = execFileSync(
				"git",
				[
					"-c",
					"core.quotepath=false",
					"diff",
					"--cached",
					"--name-only",
					"HEAD",
				],
				{
					cwd: resolvedRoot,
					encoding: "utf8",
					maxBuffer: GIT_EXEC_MAX_BUFFER,
				},
			);
			const result = new Set(
				staged
					.split(/\r?\n/)
					.map((f) => normalizeRelPath(f.trim()))
					.filter(Boolean),
			);
			const idxFpAfter = computeIndexFingerprint(gitPaths);
			const headFpAfter = computeHeadFingerprint(gitPaths);
			const combinedAfter =
				idxFpAfter && headFpAfter ? `${idxFpAfter}::${headFpAfter}` : null;
			if (combinedFp && combinedFp === combinedAfter) {
				cachedStagedKey = combinedFp;
				cachedStagedSet = result;
			} else {
				cachedStagedKey = null;
				cachedStagedSet = null;
			}
			return new Set(result);
		},
		getWorktreeModifiedFiles(): Set<string> {
			if (!gitPaths) {
				return new Set();
			}
			const currentHead = this.getHeadCommit();
			if (currentHead === null) {
				try {
					const out = execFileSync(
						"git",
						["-c", "core.quotepath=false", "diff", "--name-only"],
						{
							cwd: resolvedRoot,
							encoding: "utf8",
							maxBuffer: GIT_EXEC_MAX_BUFFER,
						},
					);
					return new Set(
						out
							.split(/\r?\n/)
							.map((f) => normalizeRelPath(f.trim()))
							.filter(Boolean),
					);
				} catch {
					return new Set();
				}
			}
			// 有效 HEAD 仓库：git 执行失败必须原样上抛异常（严格 fail-closed，绝不伪造零修改）
			const out = execFileSync(
				"git",
				["-c", "core.quotepath=false", "diff", "--name-only", "HEAD"],
				{
					cwd: resolvedRoot,
					encoding: "utf8",
					maxBuffer: GIT_EXEC_MAX_BUFFER,
				},
			);
			return new Set(
				out
					.split(/\r?\n/)
					.map((f) => normalizeRelPath(f.trim()))
					.filter(Boolean),
			);
		},
		getUntrackedNonIgnoredFiles(): Set<string> {
			if (!gitPaths) {
				return new Set();
			}
			const currentHead = this.getHeadCommit();
			if (currentHead === null) {
				try {
					const out = execFileSync(
						"git",
						[
							"-c",
							"core.quotepath=false",
							"ls-files",
							"--others",
							"--exclude-standard",
						],
						{
							cwd: resolvedRoot,
							encoding: "utf8",
							maxBuffer: GIT_EXEC_MAX_BUFFER,
						},
					);
					return new Set(
						out
							.split(/\r?\n/)
							.map((f) => normalizeRelPath(f.trim()))
							.filter((f) => Boolean(f) && !isIgnoredSystemFile(f)),
					);
				} catch {
					return new Set();
				}
			}
			// 有效 HEAD 仓库：git 执行失败必须原样上抛异常（严格 fail-closed，绝不伪造零未跟踪）
			const out = execFileSync(
				"git",
				[
					"-c",
					"core.quotepath=false",
					"ls-files",
					"--others",
					"--exclude-standard",
				],
				{
					cwd: resolvedRoot,
					encoding: "utf8",
					maxBuffer: GIT_EXEC_MAX_BUFFER,
				},
			);
			return new Set(
				out
					.split(/\r?\n/)
					.map((f) => normalizeRelPath(f.trim()))
					.filter((f) => Boolean(f) && !isIgnoredSystemFile(f)),
			);
		},
		getModifiedFiles(): Set<string> {
			const combined = new Set<string>(this.getWorktreeModifiedFiles());
			for (const staged of this.getStagedFiles()) {
				combined.add(staged);
			}
			return combined;
		},
		getHeadFileSha256(relPath: string): string | null {
			const tmpPath = path.join(
				os.tmpdir(),
				`lengxi-head-hash-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`,
			);
			try {
				const res = streamGitHeadFilteredToFile(resolvedRoot, relPath, tmpPath);
				if (!res.ok) return null;
				return sha256File(tmpPath);
			} finally {
				safeUnlink(tmpPath);
			}
		},
		exportHeadFileToPath(relPath: string, outPath: string): void {
			const res = streamGitHeadFilteredToFile(resolvedRoot, relPath, outPath);
			if (!res.ok) {
				safeUnlink(outPath);
				throw new Error(
					`Failed to export HEAD blob (${normalizeRelPath(relPath)}): ${res.stderr}`,
				);
			}
		},
		restoreWorktreeFromHead(relPaths: readonly string[]): void {
			for (const rawRel of relPaths) {
				const rel = normalizeRelPath(rawRel);
				const destFile = path.join(resolvedRoot, rel);
				fs.mkdirSync(path.dirname(destFile), { recursive: true });
				const tmpPath = path.join(
					path.dirname(destFile),
					`${SYNC_TEMP_PREFIX}restore-${process.pid}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString("hex")}`,
				);
				try {
					const res = streamGitHeadFilteredToFile(resolvedRoot, rel, tmpPath);
					if (!res.ok) {
						throw new Error(
							`Failed to restore worktree file from HEAD (${rel}): ${res.stderr}`,
						);
					}
					fs.renameSync(tmpPath, destFile);
				} finally {
					safeUnlink(tmpPath);
				}
			}
		},
	};
}

export function isActiveMaterializationManifest(
	manifest: ContentMaterializationManifest | null,
): boolean {
	if (!manifest) return false;
	if (
		manifest.status === "skipped-no-source" &&
		Object.keys(manifest.entries).length === 0 &&
		(manifest.pendingOps?.length ?? 0) === 0
	) {
		return false;
	}
	return (
		Object.keys(manifest.entries).length > 0 ||
		(manifest.pendingOps?.length ?? 0) > 0 ||
		manifest.status === "in-progress"
	);
}

export function readMaterializationManifest(
	manifestPath: string,
): ContentMaterializationManifest | null {
	if (!fs.existsSync(manifestPath)) return null;
	const raw = fs.readFileSync(manifestPath, "utf8");
	const parsed = JSON.parse(raw) as Partial<ContentMaterializationManifest>;
	if (
		(parsed?.version !== 1 && parsed?.version !== 2) ||
		!parsed.entries ||
		typeof parsed.entries !== "object" ||
		Array.isArray(parsed.entries)
	) {
		throw new Error(
			`Invalid content materialization manifest: ${manifestPath}`,
		);
	}
	const status: ManifestStatus =
		parsed.status === "in-progress" ||
		parsed.status === "committed" ||
		parsed.status === "skipped-no-source"
			? parsed.status
			: "committed";
	const pendingOps = Array.isArray(parsed.pendingOps)
		? parsed.pendingOps
		: undefined;
	const revision =
		typeof parsed.revision === "number" &&
		Number.isFinite(parsed.revision) &&
		parsed.revision >= 0
			? parsed.revision
			: undefined;
	const operation: MaterializationOperation | undefined =
		parsed.operation === "sync" || parsed.operation === "reset"
			? parsed.operation
			: undefined;
	return {
		version: parsed.version,
		status,
		...(revision !== undefined ? { revision } : {}),
		...(operation ? { operation } : {}),
		updatedAt: String(parsed.updatedAt || ""),
		baselineHead:
			typeof parsed.baselineHead === "string" && parsed.baselineHead.trim()
				? parsed.baselineHead.trim()
				: null,
		contentDir: String(parsed.contentDir || ""),
		mappingTargets: Array.isArray(parsed.mappingTargets)
			? parsed.mappingTargets.map((item) => normalizeRelPath(String(item)))
			: [],
		entries: parsed.entries as Record<string, MaterializedEntry>,
		...(pendingOps ? { pendingOps } : {}),
		createdDirs: Array.isArray(parsed.createdDirs) ? parsed.createdDirs : [],
	};
}

export function writeManifestAtomic(
	manifestPath: string,
	manifest: ContentMaterializationManifest,
): void {
	const dir = path.dirname(manifestPath);
	fs.mkdirSync(dir, { recursive: true });
	const tmpPath = `${manifestPath}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}`;
	try {
		fs.writeFileSync(tmpPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
		fs.renameSync(tmpPath, manifestPath);
	} catch (err) {
		safeUnlink(tmpPath);
		throw err;
	}
}

/**
 * 统一解析配置/自动发现的内容源目录，供 CLI 与开发桥接共用：
 * 仅对顶层内容仓根目录本身使用 `fs.statSync`（允许 symlink / NTFS Junction 挂载的内容仓），内部路径继续严格用 `lstatSafe`。
 */
export function resolveConfiguredContentSource(
	repoRoot: string,
	envContentDir?: string,
): ConfiguredContentSourceResult {
	const resolvedRoot = path.resolve(repoRoot);
	const rawEnv = typeof envContentDir === "string" ? envContentDir.trim() : "";
	if (rawEnv) {
		const resolvedEnv = path.resolve(resolvedRoot, rawEnv);
		const st = statSafe(resolvedEnv);
		if (st?.isDirectory()) {
			return {
				status: "env",
				contentDir: resolvedEnv,
				configuredPath: resolvedEnv,
			};
		}
		return {
			status: "missing-env",
			contentDir: null,
			configuredPath: resolvedEnv,
			error: `CONTENT_DIR does not exist or is not a directory: ${resolvedEnv}`,
		};
	}

	const sibling = path.resolve(resolvedRoot, "..", "lengxiqwq-site-content");
	const siblingStat = statSafe(sibling);
	if (siblingStat?.isDirectory()) {
		return {
			status: "sibling",
			contentDir: sibling,
			configuredPath: sibling,
		};
	}

	return {
		status: "none",
		contentDir: null,
		configuredPath: null,
	};
}

/**
 * 供开发写入口与实时监听共用的只读绑定源解析器：
 * 严格核验内容源目录、活跃物化清单、绑定 contentDir、mappingTargets 与 Git HEAD 基准。
 */
export function resolveBoundDevContentSource(
	repoRoot: string,
	envContentDir?: string,
	manifestRelPath?: string,
	mappings?: readonly MappingSpec[],
	git?: GitRepoAdapter,
): BoundDevContentSourceResult {
	const resolvedRoot = path.resolve(repoRoot);
	const normManifestRel = normalizeRelPath(
		manifestRelPath ?? DEFAULT_MANIFEST_REL_PATH,
	);
	const manifestPath = path.join(resolvedRoot, normManifestRel);
	const activeMappings = mappings ?? DEFAULT_CONTENT_MAPPINGS;
	const mappingTargets = activeMappings.map((m) =>
		normalizeRelPath(m.destSubdir),
	);

	const configured = resolveConfiguredContentSource(
		resolvedRoot,
		envContentDir,
	);
	if (configured.status === "missing-env") {
		return {
			ok: false,
			reason: "missing-content-source",
			contentDir: null,
			manifestPath,
			detail: configured.error ?? "Configured CONTENT_DIR does not exist",
		};
	}
	if (configured.status === "none" || !configured.contentDir) {
		return {
			ok: false,
			reason: "no-content-source",
			contentDir: null,
			manifestPath,
			detail:
				"CONTENT_DIR not set and sibling ../lengxiqwq-site-content not found",
		};
	}

	let manifest: ContentMaterializationManifest | null = null;
	try {
		manifest = readMaterializationManifest(manifestPath);
	} catch (err) {
		return {
			ok: false,
			reason: "corrupt-manifest",
			contentDir: configured.contentDir,
			manifestPath,
			detail: err instanceof Error ? err.message : String(err),
		};
	}

	if (
		!manifest ||
		manifest.status === "skipped-no-source" ||
		!manifest.contentDir
	) {
		return {
			ok: false,
			reason: "missing-active-manifest",
			contentDir: configured.contentDir,
			manifestPath,
			manifest,
			detail:
				"No active content materialization manifest bound to content source",
		};
	}
	if (manifest.status === "in-progress") {
		return {
			ok: false,
			reason: "manifest-in-progress",
			contentDir: configured.contentDir,
			manifestPath,
			manifest,
			detail:
				"Content materialization manifest is in-progress; resolve sync/reset first",
		};
	}
	if (!isSameResolvedPath(manifest.contentDir, configured.contentDir)) {
		return {
			ok: false,
			reason: "content-source-changed",
			contentDir: configured.contentDir,
			manifestPath,
			manifest,
			detail: `manifest=${manifest.contentDir}, configured=${configured.contentDir}`,
		};
	}
	if (
		manifest.mappingTargets.length > 0 &&
		manifest.mappingTargets.join("|") !== mappingTargets.join("|")
	) {
		return {
			ok: false,
			reason: "mapping-targets-changed",
			contentDir: configured.contentDir,
			manifestPath,
			manifest,
			detail: `manifest=${manifest.mappingTargets.join(",")}, current=${mappingTargets.join(",")}`,
		};
	}

	const gitAdapter = git ?? createGitRepoAdapter(resolvedRoot);
	const headCheck = validateBaselineHead(
		manifest.baselineHead,
		gitAdapter.getHeadCommit(),
		false,
	);
	if (!headCheck.ok) {
		return {
			ok: false,
			reason: headCheck.reason,
			contentDir: configured.contentDir,
			manifestPath,
			manifest,
			detail: headCheck.detail,
		};
	}

	return {
		ok: true,
		contentDir: configured.contentDir,
		sourceStatus: configured.status,
		manifestPath,
		manifest,
		baselineHead: headCheck.baselineHead,
	};
}

/**
 * 显式记录“本次生命周期因无相邻内容仓而使用公开模板”的标记：
 * - 写入前必须持有操作锁并执行无副作用 `inspectContentWorkspace` 门控；
 * - 若存在活跃清单、缺失有效 Git HEAD 基准，或存在未登记的暂存/跟踪/未跟踪映射差异，一律 fail-closed 保留现场拒绝退出。
 */
export function recordSkippedNoSourceLifecycle(options: {
	repoRoot: string;
	manifestRelPath?: string;
	mappings?: readonly MappingSpec[];
	git?: GitRepoAdapter;
}): RecordSkippedNoSourceResult {
	const repoRoot = path.resolve(options.repoRoot);
	const manifestRelPath = normalizeRelPath(
		options.manifestRelPath ?? DEFAULT_MANIFEST_REL_PATH,
	);
	const manifestPath = path.join(repoRoot, manifestRelPath);
	const mappings = options.mappings ?? DEFAULT_CONTENT_MAPPINGS;
	const git = options.git ?? createGitRepoAdapter(repoRoot);

	const lock = acquireOperationLock(repoRoot, manifestPath);
	if (!lock.ok) {
		return {
			ok: false,
			reason: "file-locked",
			manifestPath,
			conflicts: [
				{
					relPath: lock.lockRelPath,
					reason: "file-locked",
					detail: lock.detail,
				},
			],
		};
	}

	try {
		const existing = readMaterializationManifest(manifestPath);
		if (isActiveMaterializationManifest(existing)) {
			return {
				ok: false,
				reason: "active-manifest-exists",
				manifestPath,
			};
		}

		// 先校验有效 Git HEAD 基准（在任何 inspect/git diff 调用之前，免疫 0-commit unborn HEAD 与非 Git 目录崩溃）
		const currentHead = git.getHeadCommit();
		const headCheck = validateBaselineHead(null, currentHead, true);
		if (!headCheck.ok) {
			return {
				ok: false,
				reason: "missing-baseline-head",
				manifestPath,
				conflicts: [
					{
						relPath: manifestRelPath,
						reason: "missing-baseline-head",
						detail: headCheck.detail,
					},
				],
			};
		}

		const report = inspectContentWorkspace({
			repoRoot,
			contentDir: null,
			manifestRelPath,
			mappings,
			git,
		});

		const unmanifestedConflicts: SyncConflict[] = [];
		for (const rel of report.stagedConflicts) {
			unmanifestedConflicts.push({
				relPath: rel,
				reason: "staged-index-changed",
			});
		}
		for (const item of report.trackedShadowDiffs) {
			unmanifestedConflicts.push({
				relPath: item.relPath,
				reason: "dirty-tracked-file",
			});
		}
		for (const item of report.untrackedShadowFiles) {
			unmanifestedConflicts.push({
				relPath: item.relPath,
				reason: "unknown-untracked-file",
			});
		}
		if (unmanifestedConflicts.length > 0) {
			return {
				ok: false,
				reason: "unmanifested-mapping-changes",
				manifestPath,
				conflicts: unmanifestedConflicts,
			};
		}

		writeManifestAtomic(manifestPath, {
			version: 2,
			status: "skipped-no-source",
			revision: (existing?.revision ?? 0) + 1,
			updatedAt: new Date().toISOString(),
			baselineHead: headCheck.baselineHead,
			contentDir: "",
			mappingTargets: mappings.map((m) => normalizeRelPath(m.destSubdir)),
			entries: {},
			createdDirs: [],
		});
		return { ok: true, manifestPath };
	} finally {
		lock.release();
	}
}

function collectMissingAncestors(
	repoRoot: string,
	destFilePath: string,
	createdDirsSet: Set<string>,
): void {
	const relDir = normalizeRelPath(
		path.relative(repoRoot, path.dirname(destFilePath)),
	);
	if (!relDir || relDir === ".") return;
	const segments = relDir.split("/");
	let acc = "";
	for (const seg of segments) {
		acc = acc ? `${acc}/${seg}` : seg;
		if (!fs.existsSync(path.join(repoRoot, acc))) {
			createdDirsSet.add(acc);
		}
	}
}

function isInCleanableScope(
	mapping: MappingSpec,
	srcRoot: string | null,
	relInsideDest: string,
	requireSrcDirPresent = true,
): boolean {
	const norm = normalizeRelPath(relInsideDest);
	if (mapping.cleanableDirs) {
		for (const dirName of mapping.cleanableDirs) {
			if (norm === dirName || norm.startsWith(`${dirName}/`)) {
				if (!requireSrcDirPresent || !srcRoot) return true;
				if (fs.existsSync(path.join(srcRoot, dirName))) {
					return true;
				}
			}
		}
	}
	if (mapping.cleanSubpaths) {
		for (const sub of mapping.cleanSubpaths) {
			const normSub = normalizeRelPath(sub);
			if (norm === normSub || norm.startsWith(`${normSub}/`)) {
				if (!requireSrcDirPresent || !srcRoot) return true;
				if (fs.existsSync(path.join(srcRoot, normSub))) {
					return true;
				}
			}
		}
	}
	return false;
}

function findMappingForDestRelPath(
	relPath: string,
	mappings: readonly MappingSpec[],
): { mapping: MappingSpec; relInsideDest: string } | null {
	const norm = normalizeRelPath(relPath);
	for (const mapping of mappings) {
		const dest = normalizeRelPath(mapping.destSubdir);
		if (norm === dest) continue;
		if (norm.startsWith(`${dest}/`)) {
			return { mapping, relInsideDest: norm.slice(dest.length + 1) };
		}
	}
	return null;
}

function resolveMappingForSourceRelPath(
	srcRelFromContentRoot: string,
	mappings: readonly MappingSpec[],
): { mapping: MappingSpec; relInside: string; destRelPath: string } | null {
	const norm = normalizeRelPath(srcRelFromContentRoot);
	if (
		!norm ||
		norm.startsWith("../") ||
		norm === ".." ||
		norm.includes("/../")
	) {
		return null;
	}
	for (const mapping of mappings) {
		const srcSub = normalizeRelPath(mapping.srcSubdir);
		if (norm.startsWith(`${srcSub}/`)) {
			const relInside = norm.slice(srcSub.length + 1);
			if (!relInside || relInside.split("/").includes("..")) return null;
			return {
				mapping,
				relInside,
				destRelPath: normalizeRelPath(`${mapping.destSubdir}/${relInside}`),
			};
		}
	}
	return null;
}

function removeEmptyCreatedDirs(
	repoRoot: string,
	createdDirs: readonly string[],
): { removedEmptyDirsCount: number; remainingDirs: string[] } {
	let removedEmptyDirsCount = 0;
	const sortedDirs = [...createdDirs].sort(
		(a, b) => b.split("/").length - a.split("/").length,
	);
	const remainingDirs: string[] = [];
	for (const relDir of sortedDirs) {
		const fullDir = path.join(repoRoot, relDir);
		if (!fs.existsSync(fullDir)) continue;
		try {
			const children = fs.readdirSync(fullDir);
			if (children.length === 0) {
				fs.rmdirSync(fullDir);
				removedEmptyDirsCount++;
			} else {
				remainingDirs.push(relDir);
			}
		} catch {
			remainingDirs.push(relDir);
		}
	}
	return { removedEmptyDirsCount, remainingDirs };
}

function moveDestToPreimage(
	repoRoot: string,
	destFile: string,
	primaryPreimagePath: string,
	onFallbackPreimageRelPath?: (fallbackRelPath: string) => void,
): string {
	fs.mkdirSync(path.dirname(primaryPreimagePath), { recursive: true });
	try {
		fs.renameSync(destFile, primaryPreimagePath);
		return primaryPreimagePath;
	} catch (err) {
		if ((err as NodeJS.ErrnoException | null | undefined)?.code !== "EXDEV") {
			throw err;
		}
		const fallbackPath = path.join(
			path.dirname(destFile),
			`${SYNC_TEMP_PREFIX}pre-${process.pid}-${Date.now().toString(36)}-${crypto.randomBytes(6).toString("hex")}`,
		);
		const fallbackRel = normalizeRelPath(path.relative(repoRoot, fallbackPath));
		if (onFallbackPreimageRelPath) {
			onFallbackPreimageRelPath(fallbackRel);
		}
		fs.renameSync(destFile, fallbackPath);
		return fallbackPath;
	}
}

export function returnCapturedPreimage(
	preimagePath: string,
	destFile: string,
	isolatedHash: string,
	conflictsDir: string,
	relPath: string,
	installOptions?: InstallExclusiveOptions,
): ReturnCapturedPreimageResult {
	try {
		installExclusive(preimagePath, destFile, isolatedHash, installOptions);
		return {
			returnedToDest: true,
			conflictBackupPath: null,
			pendingPreimageCleanupPath: null,
		};
	} catch (err) {
		if (isConcurrentInstallError(err)) {
			const backup = copyToConflictsPreserveSource(
				preimagePath,
				conflictsDir,
				relPath,
			);
			return {
				returnedToDest: false,
				conflictBackupPath: backup,
				pendingPreimageCleanupPath: backup ? preimagePath : null,
			};
		}
		return {
			returnedToDest: false,
			conflictBackupPath: null,
			pendingPreimageCleanupPath: null,
		};
	}
}

type ProtectedExecResult =
	| { ok: true; skippedIdentical?: boolean; materializedSha256?: string | null }
	| {
			ok: false;
			isIo: boolean;
			syncReason: SyncConflictReason;
			resetReason: ResetConflictReason;
			detail?: string;
			conflictBackupRelPath?: string;
			pendingPreimageCleanupPath?: string;
	  };

interface ProtectedCopyParams {
	repoRoot: string;
	relPath: string;
	destFile: string;
	stagePath: string;
	stagedSha256: string;
	srcStat: fs.Stats;
	origin: MaterializedOrigin;
	hadPriorEntry: boolean;
	priorOrigin?: MaterializedOrigin;
	priorSha256: string | null;
	preimagePath: string | null;
	expectedHead: string;
	git: GitRepoAdapter;
	conflictsDir: string;
	onFallbackPreimageRelPath?: (fallbackRelPath: string) => void;
}

function executeProtectedCopy(
	params: ProtectedCopyParams,
): ProtectedExecResult {
	const {
		repoRoot,
		relPath,
		destFile,
		stagePath,
		stagedSha256,
		srcStat,
		hadPriorEntry,
		priorOrigin,
		priorSha256,
		preimagePath,
		expectedHead,
		git,
		conflictsDir,
		onFallbackPreimageRelPath,
	} = params;

	const driftSyncReason = (): SyncConflictReason => {
		if (priorOrigin === "deleted-preset") {
			return "unexpected-file-at-deleted-preset";
		}
		if (hadPriorEntry) return "modified-shadow";
		return params.origin === "overwritten-tracked"
			? "dirty-tracked-file"
			: "unknown-untracked-file";
	};

	try {
		const headCheck = validateBaselineHead(
			expectedHead,
			git.getHeadCommit(),
			false,
		);
		if (!headCheck.ok) {
			safeUnlink(stagePath);
			return {
				ok: false,
				isIo: false,
				syncReason: headCheck.reason,
				resetReason: headCheck.reason,
				detail: headCheck.detail,
			};
		}
		if (git.getStagedFiles().has(relPath)) {
			safeUnlink(stagePath);
			return {
				ok: false,
				isIo: false,
				syncReason: "staged-index-changed",
				resetReason: "staged-index-changed",
			};
		}

		if (hasSymlinkSegment(repoRoot, destFile)) {
			safeUnlink(stagePath);
			return {
				ok: false,
				isIo: false,
				syncReason: "symlink-not-supported",
				resetReason: "modified-since-sync",
				detail: "intermediate directory or target is a symbolic link",
			};
		}

		const destStat = lstatSafe(destFile);
		if (destStat) {
			if (destStat.isDirectory() || destStat.isSymbolicLink()) {
				safeUnlink(stagePath);
				return {
					ok: false,
					isIo: false,
					syncReason: destStat.isSymbolicLink()
						? "symlink-not-supported"
						: "directory-collision",
					resetReason: "modified-since-sync",
					detail: destStat.isSymbolicLink()
						? "target replaced by symbolic link"
						: "target replaced by directory",
				};
			}

			if (priorSha256 === null) {
				safeUnlink(stagePath);
				return {
					ok: false,
					isIo: false,
					syncReason: driftSyncReason(),
					resetReason: "modified-since-sync",
					detail: "target file appeared after precheck",
				};
			}

			const liveHash = sha256File(destFile);
			if (liveHash !== priorSha256) {
				safeUnlink(stagePath);
				return {
					ok: false,
					isIo: false,
					syncReason: driftSyncReason(),
					resetReason: "modified-since-sync",
					detail: "target file modified after precheck",
				};
			}

			if (liveHash === stagedSha256) {
				safeUnlink(stagePath);
				return {
					ok: true,
					skippedIdentical: true,
					materializedSha256: stagedSha256,
				};
			}

			if (!preimagePath) {
				safeUnlink(stagePath);
				return {
					ok: false,
					isIo: true,
					syncReason: "io-error",
					resetReason: "io-error",
					detail: "missing preimage path for existing target overwrite",
				};
			}

			const activePreimage = moveDestToPreimage(
				repoRoot,
				destFile,
				preimagePath,
				onFallbackPreimageRelPath,
			);
			const isolatedHash = sha256File(activePreimage);
			if (isolatedHash !== priorSha256) {
				safeUnlink(stagePath);
				const ret = returnCapturedPreimage(
					activePreimage,
					destFile,
					isolatedHash,
					conflictsDir,
					relPath,
				);
				return {
					ok: false,
					isIo: false,
					syncReason: driftSyncReason(),
					resetReason: "modified-since-sync",
					detail: ret.returnedToDest
						? "external modification captured in preimage and restored exclusively"
						: `concurrent target conflict; preimage preserved at ${ret.conflictBackupPath ?? activePreimage}`,
					...(ret.conflictBackupPath
						? {
								conflictBackupRelPath: normalizeRelPath(
									path.relative(repoRoot, ret.conflictBackupPath),
								),
							}
						: {}),
					...(ret.pendingPreimageCleanupPath
						? { pendingPreimageCleanupPath: ret.pendingPreimageCleanupPath }
						: {}),
				};
			}

			try {
				installExclusive(stagePath, destFile, stagedSha256);
			} catch (installErr) {
				safeUnlink(stagePath);
				if (isConcurrentInstallError(installErr)) {
					const backup = copyToConflictsPreserveSource(
						activePreimage,
						conflictsDir,
						relPath,
					);
					return {
						ok: false,
						isIo: false,
						syncReason: driftSyncReason(),
						resetReason: "modified-since-sync",
						detail: `target recreated concurrently during install; preimage preserved at ${backup ?? activePreimage}`,
						...(backup
							? {
									conflictBackupRelPath: normalizeRelPath(
										path.relative(repoRoot, backup),
									),
									pendingPreimageCleanupPath: activePreimage,
								}
							: {}),
					};
				}
				const ret = returnCapturedPreimage(
					activePreimage,
					destFile,
					isolatedHash,
					conflictsDir,
					relPath,
				);
				const locked = isLockError(installErr);
				return {
					ok: false,
					isIo: true,
					syncReason: locked ? "file-locked" : "io-error",
					resetReason: locked ? "file-locked" : "io-error",
					detail:
						installErr instanceof Error
							? installErr.message
							: String(installErr),
					...(ret.conflictBackupPath
						? {
								conflictBackupRelPath: normalizeRelPath(
									path.relative(repoRoot, ret.conflictBackupPath),
								),
							}
						: {}),
					...(ret.pendingPreimageCleanupPath
						? { pendingPreimageCleanupPath: ret.pendingPreimageCleanupPath }
						: {}),
				};
			}

			try {
				fs.utimesSync(destFile, srcStat.atime, srcStat.mtime);
			} catch {}
			safeUnlink(activePreimage);
			return { ok: true, materializedSha256: stagedSha256 };
		}

		// 目标当前不存在
		if (priorSha256 !== null) {
			safeUnlink(stagePath);
			return {
				ok: false,
				isIo: false,
				syncReason: driftSyncReason(),
				resetReason: "modified-since-sync",
				detail: "target file vanished after precheck",
			};
		}

		try {
			installExclusive(stagePath, destFile, stagedSha256);
		} catch (installErr) {
			safeUnlink(stagePath);
			if (isConcurrentInstallError(installErr)) {
				return {
					ok: false,
					isIo: false,
					syncReason: driftSyncReason(),
					resetReason: "modified-since-sync",
					detail: "target file appeared concurrently during exclusive install",
				};
			}
			const locked = isLockError(installErr);
			return {
				ok: false,
				isIo: true,
				syncReason: locked ? "file-locked" : "io-error",
				resetReason: locked ? "file-locked" : "io-error",
				detail:
					installErr instanceof Error ? installErr.message : String(installErr),
			};
		}

		try {
			fs.utimesSync(destFile, srcStat.atime, srcStat.mtime);
		} catch {}
		return { ok: true, materializedSha256: stagedSha256 };
	} catch (err) {
		safeUnlink(stagePath);
		const locked = isLockError(err);
		return {
			ok: false,
			isIo: true,
			syncReason: locked ? "file-locked" : "io-error",
			resetReason: locked ? "file-locked" : "io-error",
			detail: err instanceof Error ? err.message : String(err),
		};
	}
}

interface ProtectedRemoveParams {
	repoRoot: string;
	relPath: string;
	destFile: string;
	hadPriorEntry: boolean;
	priorSha256: string | null;
	preimagePath: string | null;
	expectedHead: string;
	git: GitRepoAdapter;
	conflictsDir: string;
	onFallbackPreimageRelPath?: (fallbackRelPath: string) => void;
}

function executeProtectedRemove(
	params: ProtectedRemoveParams,
): ProtectedExecResult {
	const {
		repoRoot,
		relPath,
		destFile,
		hadPriorEntry,
		priorSha256,
		preimagePath,
		expectedHead,
		git,
		conflictsDir,
		onFallbackPreimageRelPath,
	} = params;

	const driftSyncReason: SyncConflictReason = hadPriorEntry
		? "modified-shadow"
		: "dirty-tracked-file";

	try {
		const headCheck = validateBaselineHead(
			expectedHead,
			git.getHeadCommit(),
			false,
		);
		if (!headCheck.ok) {
			return {
				ok: false,
				isIo: false,
				syncReason: headCheck.reason,
				resetReason: headCheck.reason,
				detail: headCheck.detail,
			};
		}
		if (git.getStagedFiles().has(relPath)) {
			return {
				ok: false,
				isIo: false,
				syncReason: "staged-index-changed",
				resetReason: "staged-index-changed",
			};
		}

		if (hasSymlinkSegment(repoRoot, destFile)) {
			return {
				ok: false,
				isIo: false,
				syncReason: "symlink-not-supported",
				resetReason: "modified-since-sync",
				detail: "intermediate directory or target is a symbolic link",
			};
		}

		const destStat = lstatSafe(destFile);
		if (!destStat) {
			if (priorSha256 !== null) {
				return {
					ok: false,
					isIo: false,
					syncReason: driftSyncReason,
					resetReason: "modified-since-sync",
					detail: "target file vanished after precheck",
				};
			}
			return { ok: true };
		}

		if (destStat.isDirectory() || destStat.isSymbolicLink()) {
			return {
				ok: false,
				isIo: false,
				syncReason: destStat.isSymbolicLink()
					? "symlink-not-supported"
					: "directory-collision",
				resetReason: "modified-since-sync",
				detail: destStat.isSymbolicLink()
					? "target replaced by symbolic link"
					: "target replaced by directory",
			};
		}

		if (priorSha256 === null) {
			return {
				ok: false,
				isIo: false,
				syncReason: driftSyncReason,
				resetReason: "modified-since-sync",
				detail: "target file appeared after precheck",
			};
		}

		const liveHash = sha256File(destFile);
		if (liveHash !== priorSha256) {
			return {
				ok: false,
				isIo: false,
				syncReason: driftSyncReason,
				resetReason: "modified-since-sync",
				detail: "target file modified after precheck",
			};
		}

		if (!preimagePath) {
			return {
				ok: false,
				isIo: true,
				syncReason: "io-error",
				resetReason: "io-error",
				detail: "missing preimage path for protected delete",
			};
		}

		const activePreimage = moveDestToPreimage(
			repoRoot,
			destFile,
			preimagePath,
			onFallbackPreimageRelPath,
		);
		const isolatedHash = sha256File(activePreimage);
		if (isolatedHash !== priorSha256) {
			const ret = returnCapturedPreimage(
				activePreimage,
				destFile,
				isolatedHash,
				conflictsDir,
				relPath,
			);
			return {
				ok: false,
				isIo: false,
				syncReason: driftSyncReason,
				resetReason: "modified-since-sync",
				detail: ret.returnedToDest
					? "external modification captured in preimage and restored exclusively"
					: `concurrent target conflict; preimage preserved at ${ret.conflictBackupPath ?? activePreimage}`,
				...(ret.conflictBackupPath
					? {
							conflictBackupRelPath: normalizeRelPath(
								path.relative(repoRoot, ret.conflictBackupPath),
							),
						}
					: {}),
				...(ret.pendingPreimageCleanupPath
					? { pendingPreimageCleanupPath: ret.pendingPreimageCleanupPath }
					: {}),
			};
		}

		fs.unlinkSync(activePreimage);
		return { ok: true };
	} catch (err) {
		const locked = isLockError(err);
		return {
			ok: false,
			isIo: true,
			syncReason: locked ? "file-locked" : "io-error",
			resetReason: locked ? "file-locked" : "io-error",
			detail: err instanceof Error ? err.message : String(err),
		};
	}
}

interface ProtectedRestoreParams {
	repoRoot: string;
	relPath: string;
	destFile: string;
	stagePath: string;
	origin: MaterializedOrigin;
	priorSha256: string | null;
	targetHeadSha: string;
	preimagePath: string | null;
	expectedHead: string;
	git: GitRepoAdapter;
	conflictsDir: string;
	onFallbackPreimageRelPath?: (fallbackRelPath: string) => void;
}

function executeProtectedRestore(
	params: ProtectedRestoreParams,
): ProtectedExecResult {
	const {
		repoRoot,
		relPath,
		destFile,
		stagePath,
		origin,
		priorSha256,
		targetHeadSha,
		preimagePath,
		expectedHead,
		git,
		conflictsDir,
		onFallbackPreimageRelPath,
	} = params;

	const driftResetReason: ResetConflictReason =
		origin === "deleted-preset"
			? "unexpected-file-at-deleted-preset"
			: "modified-since-sync";
	const driftSyncReason: SyncConflictReason =
		origin === "deleted-preset"
			? "unexpected-file-at-deleted-preset"
			: "modified-shadow";

	let activePreimage: string | null = null;
	let isolatedPreHash: string | null = null;
	try {
		const headCheck = validateBaselineHead(
			expectedHead,
			git.getHeadCommit(),
			false,
		);
		if (!headCheck.ok) {
			return {
				ok: false,
				isIo: false,
				syncReason: headCheck.reason,
				resetReason: headCheck.reason,
				detail: headCheck.detail,
			};
		}
		if (git.getStagedFiles().has(relPath)) {
			return {
				ok: false,
				isIo: false,
				syncReason: "staged-index-changed",
				resetReason: "staged-index-changed",
			};
		}

		if (hasSymlinkSegment(repoRoot, destFile)) {
			return {
				ok: false,
				isIo: false,
				syncReason: "symlink-not-supported",
				resetReason: "modified-since-sync",
				detail: "intermediate directory or target is a symbolic link",
			};
		}

		// 若适配器支持流式导出 HEAD 至暂存文件，先导出并校验 targetHeadSha，再动目标文件
		const useExportStage = typeof git.exportHeadFileToPath === "function";
		if (useExportStage && git.exportHeadFileToPath) {
			fs.mkdirSync(path.dirname(stagePath), { recursive: true });
			git.exportHeadFileToPath(relPath, stagePath);
			const exportedHash = sha256File(stagePath);
			if (exportedHash !== targetHeadSha) {
				safeUnlink(stagePath);
				return {
					ok: false,
					isIo: true,
					syncReason: "io-error",
					resetReason: "io-error",
					detail: `exported HEAD blob sha256 mismatch (expected=${targetHeadSha}, actual=${exportedHash})`,
				};
			}
		}

		const destStat = lstatSafe(destFile);
		if (destStat) {
			if (destStat.isDirectory() || destStat.isSymbolicLink()) {
				safeUnlink(stagePath);
				return {
					ok: false,
					isIo: false,
					syncReason: destStat.isSymbolicLink()
						? "symlink-not-supported"
						: "directory-collision",
					resetReason: "modified-since-sync",
					detail: destStat.isSymbolicLink()
						? "target replaced by symbolic link"
						: "target replaced by directory",
				};
			}
			if (priorSha256 === null) {
				safeUnlink(stagePath);
				return {
					ok: false,
					isIo: false,
					syncReason: driftSyncReason,
					resetReason: driftResetReason,
					detail: "target file appeared after precheck",
				};
			}
			const liveHash = sha256File(destFile);
			if (liveHash !== priorSha256) {
				safeUnlink(stagePath);
				return {
					ok: false,
					isIo: false,
					syncReason: driftSyncReason,
					resetReason: driftResetReason,
					detail: "target file modified after precheck",
				};
			}
			if (!preimagePath) {
				safeUnlink(stagePath);
				return {
					ok: false,
					isIo: true,
					syncReason: "io-error",
					resetReason: "io-error",
					detail: "missing preimage path for tracked restore",
				};
			}
			activePreimage = moveDestToPreimage(
				repoRoot,
				destFile,
				preimagePath,
				onFallbackPreimageRelPath,
			);
			isolatedPreHash = sha256File(activePreimage);
			if (isolatedPreHash !== priorSha256) {
				safeUnlink(stagePath);
				const ret = returnCapturedPreimage(
					activePreimage,
					destFile,
					isolatedPreHash,
					conflictsDir,
					relPath,
				);
				return {
					ok: false,
					isIo: false,
					syncReason: driftSyncReason,
					resetReason: driftResetReason,
					detail: ret.returnedToDest
						? "external modification captured in preimage and restored exclusively"
						: `concurrent target conflict; preimage preserved at ${ret.conflictBackupPath ?? activePreimage}`,
					...(ret.conflictBackupPath
						? {
								conflictBackupRelPath: normalizeRelPath(
									path.relative(repoRoot, ret.conflictBackupPath),
								),
							}
						: {}),
					...(ret.pendingPreimageCleanupPath
						? { pendingPreimageCleanupPath: ret.pendingPreimageCleanupPath }
						: {}),
				};
			}
		} else if (priorSha256 !== null) {
			safeUnlink(stagePath);
			return {
				ok: false,
				isIo: false,
				syncReason: driftSyncReason,
				resetReason: driftResetReason,
				detail: "target file vanished after precheck",
			};
		}

		if (useExportStage) {
			try {
				installExclusive(stagePath, destFile, targetHeadSha);
			} catch (installErr) {
				safeUnlink(stagePath);
				if (isConcurrentInstallError(installErr)) {
					const backup = activePreimage
						? copyToConflictsPreserveSource(
								activePreimage,
								conflictsDir,
								relPath,
							)
						: null;
					return {
						ok: false,
						isIo: false,
						syncReason: driftSyncReason,
						resetReason: driftResetReason,
						detail: backup
							? `target appeared concurrently during restore; preimage preserved at ${backup}`
							: "target appeared concurrently during restore",
						...(backup && activePreimage
							? {
									conflictBackupRelPath: normalizeRelPath(
										path.relative(repoRoot, backup),
									),
									pendingPreimageCleanupPath: activePreimage,
								}
							: {}),
					};
				}
				const ret =
					activePreimage && isolatedPreHash
						? returnCapturedPreimage(
								activePreimage,
								destFile,
								isolatedPreHash,
								conflictsDir,
								relPath,
							)
						: null;
				const locked = isLockError(installErr);
				return {
					ok: false,
					isIo: true,
					syncReason: locked ? "file-locked" : "io-error",
					resetReason: locked ? "file-locked" : "io-error",
					detail:
						installErr instanceof Error
							? installErr.message
							: String(installErr),
					...(ret?.conflictBackupPath
						? {
								conflictBackupRelPath: normalizeRelPath(
									path.relative(repoRoot, ret.conflictBackupPath),
								),
							}
						: {}),
					...(ret?.pendingPreimageCleanupPath
						? { pendingPreimageCleanupPath: ret.pendingPreimageCleanupPath }
						: {}),
				};
			}
		} else {
			try {
				git.restoreWorktreeFromHead([relPath]);
			} catch (restoreErr) {
				const ret =
					activePreimage && isolatedPreHash
						? returnCapturedPreimage(
								activePreimage,
								destFile,
								isolatedPreHash,
								conflictsDir,
								relPath,
							)
						: null;
				const locked = isLockError(restoreErr);
				return {
					ok: false,
					isIo: true,
					syncReason: locked ? "file-locked" : "io-error",
					resetReason: locked ? "file-locked" : "io-error",
					detail:
						restoreErr instanceof Error
							? restoreErr.message
							: String(restoreErr),
					...(ret?.conflictBackupPath
						? {
								conflictBackupRelPath: normalizeRelPath(
									path.relative(repoRoot, ret.conflictBackupPath),
								),
							}
						: {}),
					...(ret?.pendingPreimageCleanupPath
						? { pendingPreimageCleanupPath: ret.pendingPreimageCleanupPath }
						: {}),
				};
			}
			const restoredStat = lstatSafe(destFile);
			if (!restoredStat?.isFile() || sha256File(destFile) !== targetHeadSha) {
				const backup = activePreimage
					? copyToConflictsPreserveSource(activePreimage, conflictsDir, relPath)
					: null;
				return {
					ok: false,
					isIo: true,
					syncReason: "io-error",
					resetReason: "io-error",
					detail: `restored file sha256 mismatch for ${relPath}`,
					...(backup && activePreimage
						? {
								conflictBackupRelPath: normalizeRelPath(
									path.relative(repoRoot, backup),
								),
								pendingPreimageCleanupPath: activePreimage,
							}
						: {}),
				};
			}
		}

		if (activePreimage) {
			safeUnlink(activePreimage);
		}
		return { ok: true };
	} catch (err) {
		safeUnlink(stagePath);
		const ret =
			activePreimage && isolatedPreHash
				? returnCapturedPreimage(
						activePreimage,
						destFile,
						isolatedPreHash,
						conflictsDir,
						relPath,
					)
				: null;
		const locked = isLockError(err);
		return {
			ok: false,
			isIo: true,
			syncReason: locked ? "file-locked" : "io-error",
			resetReason: locked ? "file-locked" : "io-error",
			detail: err instanceof Error ? err.message : String(err),
			...(ret?.conflictBackupPath
				? {
						conflictBackupRelPath: normalizeRelPath(
							path.relative(repoRoot, ret.conflictBackupPath),
						),
					}
				: {}),
			...(ret?.pendingPreimageCleanupPath
				? { pendingPreimageCleanupPath: ret.pendingPreimageCleanupPath }
				: {}),
		};
	}
}

/**
 * 抗硬中断（SIGKILL / 半途 EBUSY / 前像隔离中断）实态对账：
 * - 对 `status === "in-progress"` 的清单，逐条核对 `pendingOps`、磁盘真实 SHA-256 与前像隔离文件；
 * - 合法中断前态自动恢复或收尾，外部并发修改独占归还或双留 `.temp-content-sync/conflicts/` 并报 mismatch；
 * - 修复 `restore-worktree-tracked` 未执行分支保留 `op.origin`（不破坏 `deleted-preset`）。
 */
function reconcileInProgressManifest(
	repoRoot: string,
	manifest: ContentMaterializationManifest,
	syncStateDir: string,
): {
	entries: Record<string, MaterializedEntry>;
	mismatches: string[];
	updatedPendingOps: MaterializationPlannedOp[];
	pendingOpsMutated: boolean;
	deferredPreimageCleanups: string[];
} {
	const reconciled: Record<string, MaterializedEntry> = { ...manifest.entries };
	const mismatches: string[] = [];
	const updatedPendingOps: MaterializationPlannedOp[] = (
		manifest.pendingOps ?? []
	).map((op) => ({ ...op }));
	let pendingOpsMutated = false;
	const deferredPreimageCleanups: string[] = [];

	if (manifest.status !== "in-progress" || updatedPendingOps.length === 0) {
		return {
			entries: reconciled,
			mismatches,
			updatedPendingOps,
			pendingOpsMutated,
			deferredPreimageCleanups,
		};
	}

	const conflictsDir = path.join(syncStateDir, "conflicts");

	for (const op of updatedPendingOps) {
		// 已标记转入 conflicts/ 的未决前像冲突必须持续阻断，禁止二次 reset/sync 滑入情况 C 误判达标
		if (op.conflictBackupRelPath) {
			mismatches.push(op.relPath);
			continue;
		}

		const fullPath = path.join(repoRoot, op.relPath);
		if (hasSymlinkSegment(repoRoot, fullPath)) {
			mismatches.push(op.relPath);
			continue;
		}

		let destStat: fs.Stats | null = null;
		try {
			destStat = lstatSafe(fullPath);
		} catch {
			mismatches.push(op.relPath);
			continue;
		}
		let exists = destStat !== null;
		if (
			destStat !== null &&
			(destStat.isDirectory() || destStat.isSymbolicLink())
		) {
			mismatches.push(op.relPath);
			continue;
		}

		// 检查是否存在未清理的前像隔离文件
		let preimageFull: string | null = null;
		let preimageExists = false;
		if (op.preimageRelPath) {
			const candidate = path.resolve(repoRoot, op.preimageRelPath);
			const relCheck = path.relative(repoRoot, candidate);
			const escapes =
				!relCheck ||
				relCheck === ".." ||
				relCheck.startsWith(`..${path.sep}`) ||
				relCheck.startsWith("../") ||
				path.isAbsolute(relCheck);
			if (escapes) {
				mismatches.push(op.relPath);
				continue;
			}
			preimageFull = candidate;
			const preStat = lstatSafe(candidate);
			if (preStat) {
				if (!preStat.isFile()) {
					mismatches.push(op.relPath);
					continue;
				}
				preimageExists = true;
			}
		}

		let diskHash = exists ? sha256File(fullPath) : null;

		// 情况 A：目标不存在但前像文件存在（移入前像后发生硬中断）
		if (!exists && preimageExists && preimageFull) {
			let preHash: string;
			try {
				preHash = sha256File(preimageFull);
			} catch {
				mismatches.push(op.relPath);
				continue;
			}

			if (op.priorSha256 !== null && preHash === op.priorSha256) {
				if (op.op === "remove-created") {
					try {
						fs.unlinkSync(preimageFull);
						delete reconciled[op.relPath];
					} catch {
						mismatches.push(op.relPath);
					}
					continue;
				}
				// copy / delete-preset / restore-worktree-tracked：先尝试独占恢复前态，失败不删前像并入 mismatches
				try {
					installExclusive(preimageFull, fullPath, preHash);
					exists = true;
					diskHash = preHash;
					preimageExists = false;
				} catch {
					mismatches.push(op.relPath);
					continue;
				}
			} else {
				// 外部修改被前像捕获：独占归还（遇并发冲突先复制到 conflicts/，待清单持久化成功后再清理原前像）
				const ret = returnCapturedPreimage(
					preimageFull,
					fullPath,
					preHash,
					conflictsDir,
					op.relPath,
				);
				if (ret.conflictBackupPath) {
					op.conflictBackupRelPath = normalizeRelPath(
						path.relative(repoRoot, ret.conflictBackupPath),
					);
					pendingOpsMutated = true;
					if (ret.pendingPreimageCleanupPath) {
						deferredPreimageCleanups.push(ret.pendingPreimageCleanupPath);
					}
				}
				mismatches.push(op.relPath);
				continue;
			}
		}

		// 情况 B：目标已存在且残留前像文件（已安装新目标但删前像前崩溃，或并发异常）
		if (exists && preimageExists && preimageFull) {
			const reachedTarget =
				op.targetSha256 !== null && diskHash === op.targetSha256;
			if (reachedTarget) {
				let preHash: string | null = null;
				try {
					preHash = sha256File(preimageFull);
				} catch {
					mismatches.push(op.relPath);
					continue;
				}
				if (op.priorSha256 !== null && preHash === op.priorSha256) {
					try {
						fs.unlinkSync(preimageFull);
					} catch {
						mismatches.push(op.relPath);
						continue;
					}
				} else {
					// 写前安全复制：先复制到 conflicts/ 保留原 preimageFull，待清单落盘成功后再清理 preimageFull
					const backupAbs = copyToConflictsPreserveSource(
						preimageFull,
						conflictsDir,
						op.relPath,
					);
					if (backupAbs) {
						op.conflictBackupRelPath = normalizeRelPath(
							path.relative(repoRoot, backupAbs),
						);
						pendingOpsMutated = true;
						deferredPreimageCleanups.push(preimageFull);
					}
					mismatches.push(op.relPath);
					continue;
				}
			} else {
				mismatches.push(op.relPath);
				continue;
			}
		}

		// 情况 C：常规目标实态对账
		if (op.op === "copy") {
			if (exists && op.targetSha256 !== null && diskHash === op.targetSha256) {
				reconciled[op.relPath] = {
					relPath: op.relPath,
					origin: op.origin,
					materializedSha256: op.targetSha256,
				};
			} else if (
				(op.origin === "created" || op.origin === "overwritten-tracked") &&
				op.priorSha256 === null &&
				!exists
			) {
				// 写前磁盘本就不存在且尚未写入：保持未动
			} else if (
				(op.origin === "overwritten-tracked" || op.origin === "created") &&
				exists &&
				op.priorSha256 !== null &&
				diskHash === op.priorSha256
			) {
				// 尚未覆盖：保持 priorEntries 状态
			} else if (
				op.origin === "overwritten-tracked" &&
				!exists &&
				manifest.entries[op.relPath]?.origin === "deleted-preset"
			) {
				// 之前为 deleted-preset 且本次尚未写回：保持 deleted-preset
			} else {
				mismatches.push(op.relPath);
			}
		} else if (op.op === "remove-created") {
			if (!exists) {
				delete reconciled[op.relPath];
			} else if (op.priorSha256 !== null && diskHash === op.priorSha256) {
				reconciled[op.relPath] = {
					relPath: op.relPath,
					origin: "created",
					materializedSha256: op.priorSha256,
				};
			} else {
				mismatches.push(op.relPath);
			}
		} else if (op.op === "delete-preset") {
			if (!exists) {
				reconciled[op.relPath] = {
					relPath: op.relPath,
					origin: "deleted-preset",
					materializedSha256: null,
				};
			} else if (op.priorSha256 !== null && diskHash === op.priorSha256) {
				// 尚未删除：保持既有状态
			} else {
				mismatches.push(op.relPath);
			}
		} else if (op.op === "restore-worktree-tracked") {
			if (exists && op.targetSha256 !== null && diskHash === op.targetSha256) {
				delete reconciled[op.relPath];
			} else if (
				exists &&
				op.priorSha256 !== null &&
				diskHash === op.priorSha256
			) {
				reconciled[op.relPath] = {
					relPath: op.relPath,
					origin: op.origin,
					materializedSha256: op.priorSha256,
				};
			} else if (!exists && op.priorSha256 === null) {
				reconciled[op.relPath] = {
					relPath: op.relPath,
					origin: op.origin,
					materializedSha256: null,
				};
			} else {
				mismatches.push(op.relPath);
			}
		}
	}

	return {
		entries: reconciled,
		mismatches,
		updatedPendingOps,
		pendingOpsMutated,
		deferredPreimageCleanups,
	};
}

/**
 * 纯只读工作区物化状态分类诊断（零写盘、零认领、零清理）：
 * 供首次迁移排查既有影子文件、暂存区冲突与基准漂移使用。
 */
export function inspectContentWorkspace(
	options: InspectWorkspaceOptions,
): InspectWorkspaceResult {
	const repoRoot = path.resolve(options.repoRoot);
	const resolvedContentDir = options.contentDir
		? path.resolve(options.contentDir)
		: null;
	const manifestRelPath = normalizeRelPath(
		options.manifestRelPath ?? DEFAULT_MANIFEST_REL_PATH,
	);
	const manifestPath = path.join(repoRoot, manifestRelPath);
	const mappings = options.mappings ?? DEFAULT_CONTENT_MAPPINGS;
	const git = options.git ?? createGitRepoAdapter(repoRoot);

	const manifest = readMaterializationManifest(manifestPath);
	const currentHead = git.getHeadCommit();
	const trackedFiles = git.getTrackedFiles();
	const stagedFiles = git.getStagedFiles();
	const worktreeModified = git.getWorktreeModifiedFiles();

	const stagedConflicts: string[] = [];
	const trackedShadowDiffs: InspectedShadowFile[] = [];
	const untrackedShadowFiles: InspectedShadowFile[] = [];

	const inspectAgainstSource = (
		mapping: MappingSpec,
		relInsideDest: string,
		destRelPath: string,
	): InspectedShadowFile => {
		if (!resolvedContentDir || !fs.existsSync(resolvedContentDir)) {
			return {
				relPath: destRelPath,
				existsInContentSource: false,
				matchesContentSourceSha256: null,
			};
		}
		const srcFile = path.join(
			resolvedContentDir,
			mapping.srcSubdir,
			relInsideDest,
		);
		const destFile = path.join(repoRoot, destRelPath);
		const srcStat = lstatSafe(srcFile);
		const destStat = lstatSafe(destFile);
		const existsInSrc = Boolean(srcStat?.isFile());
		let matches: boolean | null = null;
		if (existsInSrc && destStat?.isFile()) {
			matches = sha256File(srcFile) === sha256File(destFile);
		}
		return {
			relPath: destRelPath,
			existsInContentSource: existsInSrc,
			matchesContentSourceSha256: matches,
		};
	};

	const seenTracked = new Set<string>();
	for (const rel of stagedFiles) {
		if (findMappingForDestRelPath(rel, mappings)) {
			stagedConflicts.push(rel);
		}
	}
	for (const rel of worktreeModified) {
		const hit = findMappingForDestRelPath(rel, mappings);
		if (!hit) continue;
		seenTracked.add(rel);
		trackedShadowDiffs.push(
			inspectAgainstSource(hit.mapping, hit.relInsideDest, rel),
		);
	}

	if (typeof git.getUntrackedNonIgnoredFiles === "function") {
		const untrackedNonIgnored = git.getUntrackedNonIgnoredFiles();
		for (const relPath of untrackedNonIgnored) {
			if (
				isIgnoredSystemFile(relPath) ||
				isDefaultBuildArtifactRelPath(relPath)
			) {
				continue;
			}
			const hit = findMappingForDestRelPath(relPath, mappings);
			if (!hit) continue;
			if (trackedFiles.has(relPath) || seenTracked.has(relPath)) continue;
			untrackedShadowFiles.push(
				inspectAgainstSource(hit.mapping, hit.relInsideDest, relPath),
			);
		}
	} else {
		for (const mapping of mappings) {
			const destRoot = path.join(repoRoot, mapping.destSubdir);
			if (!fs.existsSync(destRoot)) continue;
			for (const relInside of listFilesRecursive(destRoot)) {
				const relPath = normalizeRelPath(`${mapping.destSubdir}/${relInside}`);
				if (
					isIgnoredSystemFile(relPath) ||
					isDefaultBuildArtifactRelPath(relPath)
				) {
					continue;
				}
				if (trackedFiles.has(relPath) || seenTracked.has(relPath)) continue;
				untrackedShadowFiles.push(
					inspectAgainstSource(mapping, relInside, relPath),
				);
			}
		}
	}

	stagedConflicts.sort();
	trackedShadowDiffs.sort((a, b) => a.relPath.localeCompare(b.relPath));
	untrackedShadowFiles.sort((a, b) => a.relPath.localeCompare(b.relPath));

	const baselineDrift = manifest
		? !validateBaselineHead(manifest.baselineHead, currentHead, false).ok
		: false;

	return {
		hasManifest: Boolean(manifest),
		manifestStatus: manifest ? manifest.status : "missing",
		manifestPath,
		baselineHead: manifest?.baselineHead ?? null,
		currentHead,
		baselineDrift,
		managedEntriesCount: manifest ? Object.keys(manifest.entries).length : 0,
		pendingOpsCount: manifest?.pendingOps?.length ?? 0,
		stagedConflicts,
		trackedShadowDiffs,
		untrackedShadowFiles,
	};
}

/**
 * 清单化、跨进程串行、抗中断、前像隔离与独占落位的内容同步：
 * - 持 `.temp-content-sync/op.lock` 串行化全部写入；
 * - 写盘前原子落盘 `status: "in-progress", operation: "sync"` 与全量 `pendingOps`（含 `preimageRelPath`）；
 * - 执行阶段绝不跳过源字节复核：未变动文件走只读流式 64KB 零写盘复核（验证源/目标/HEAD/暂存无漂移后直接跳过 `.stage` 落盘），有变动文件走单遍流式 `stageCopyWithSha256` 校验 `stagedSha256 === item.srcHash`（源漂移即 fail-closed `source-changed-during-sync`），再逐项复核目标前态与软链边界，走前像隔离 + `installExclusive`。
 */
export function syncContentWorkspace(
	options: SyncWorkspaceOptions,
): SyncWorkspaceResult {
	const repoRoot = path.resolve(options.repoRoot);
	const contentDir = path.resolve(options.contentDir);
	const manifestRelPath = normalizeRelPath(
		options.manifestRelPath ?? DEFAULT_MANIFEST_REL_PATH,
	);
	const manifestPath = path.join(repoRoot, manifestRelPath);
	const syncStateDir = getSyncStateDir(repoRoot, manifestPath);
	const stageDir = path.join(syncStateDir, "stage");
	const preimagesDir = path.join(syncStateDir, "preimages");
	const conflictsDir = path.join(syncStateDir, "conflicts");
	const mappings = options.mappings ?? DEFAULT_CONTENT_MAPPINGS;
	const mappingTargets = mappings.map((m) => normalizeRelPath(m.destSubdir));
	const git = options.git ?? createGitRepoAdapter(repoRoot);

	const lock = acquireOperationLock(repoRoot, manifestPath);
	if (!lock.ok) {
		return {
			ok: false,
			reason: "io-error",
			manifestPath,
			copiedCount: 0,
			skippedIdenticalCount: 0,
			deletedPresetCount: 0,
			removedStaleShadowCount: 0,
			restoredStaleTrackedCount: 0,
			totalManagedEntries: 0,
			completedPaths: [],
			untouchedPaths: [],
			conflicts: [
				{
					relPath: lock.lockRelPath,
					reason: "file-locked",
					detail: lock.detail,
				},
			],
		};
	}

	try {
		const writeManifest = options.writeManifestImpl ?? writeManifestAtomic;
		const rawPriorManifest = readMaterializationManifest(manifestPath);
		const priorManifest =
			rawPriorManifest && !isActiveMaterializationManifest(rawPriorManifest)
				? null
				: rawPriorManifest;

		const conflicts: SyncConflict[] = [];
		const conflictedPaths = new Set<string>();
		const pushConflict = (
			relPath: string,
			reason: SyncConflictReason,
			detail?: string,
		) => {
			const key = `${relPath}::${reason}`;
			if (!conflictedPaths.has(key)) {
				conflictedPaths.add(key);
				conflicts.push(
					detail ? { relPath, reason, detail } : { relPath, reason },
				);
			}
		};

		// 先校验有效 Git HEAD 基准（在任何 git diff / ls-files 调用之前，免疫 0-commit unborn HEAD 与非 Git 目录崩溃）
		const currentHead = git.getHeadCommit();
		const headCheck = validateBaselineHead(
			priorManifest?.baselineHead,
			currentHead,
			priorManifest === null,
		);
		if (!headCheck.ok) {
			pushConflict(manifestRelPath, headCheck.reason, headCheck.detail);
		}

		let priorEntries: Record<string, MaterializedEntry> = {};
		if (priorManifest) {
			if (
				priorManifest.contentDir &&
				!isSameResolvedPath(priorManifest.contentDir, contentDir)
			) {
				pushConflict(
					manifestRelPath,
					"content-source-changed",
					`manifest=${priorManifest.contentDir}, current=${contentDir}`,
				);
			}
			if (
				priorManifest.mappingTargets.length > 0 &&
				priorManifest.mappingTargets.join("|") !== mappingTargets.join("|")
			) {
				pushConflict(manifestRelPath, "mapping-targets-changed");
			}
			if (conflicts.length === 0) {
				const rec = reconcileInProgressManifest(
					repoRoot,
					priorManifest,
					syncStateDir,
				);
				priorEntries = rec.entries;
				if (rec.pendingOpsMutated) {
					try {
						writeManifest(manifestPath, {
							...priorManifest,
							version: 2,
							status: "in-progress",
							revision: (priorManifest.revision ?? 0) + 1,
							updatedAt: new Date().toISOString(),
							entries: rec.entries,
							pendingOps: rec.updatedPendingOps,
						});
					} catch (err) {
						const reason: SyncConflictReason = isLockError(err)
							? "file-locked"
							: "io-error";
						return {
							ok: false,
							reason: "io-error",
							manifestPath,
							copiedCount: 0,
							skippedIdenticalCount: 0,
							deletedPresetCount: 0,
							removedStaleShadowCount: 0,
							restoredStaleTrackedCount: 0,
							totalManagedEntries: Object.keys(rec.entries).length,
							completedPaths: [],
							untouchedPaths: Array.from(
								new Set([manifestRelPath, ...rec.mismatches]),
							),
							conflicts: [
								{
									relPath: manifestRelPath,
									reason,
									detail: err instanceof Error ? err.message : String(err),
								},
							],
						};
					}
					// 仅清单落盘成功后，才清理已安全复制到 conflicts/ 的原 preimageFull
					for (const prePath of rec.deferredPreimageCleanups) {
						try {
							if (fs.existsSync(prePath)) fs.unlinkSync(prePath);
						} catch {}
					}
				}
				for (const mPath of rec.mismatches) {
					pushConflict(mPath, "in-progress-mismatch");
				}
			} else {
				priorEntries = { ...priorManifest.entries };
			}
		}

		if (conflicts.length > 0 || !headCheck.ok) {
			return {
				ok: false,
				reason: "conflicts",
				manifestPath,
				copiedCount: 0,
				skippedIdenticalCount: 0,
				deletedPresetCount: 0,
				removedStaleShadowCount: 0,
				restoredStaleTrackedCount: 0,
				totalManagedEntries: Object.keys(priorEntries).length,
				completedPaths: [],
				untouchedPaths: [],
				conflicts,
			};
		}

		const trackedFiles = git.getTrackedFiles();
		const stagedFiles = git.getStagedFiles();
		const worktreeModifiedFiles = git.getWorktreeModifiedFiles();

		const baselineHead = headCheck.baselineHead;
		const runToken = buildRunToken();
		let opSeq = 0;
		const allocPreimageRel = (relPath: string): string =>
			buildPreimageRelPath(repoRoot, preimagesDir, runToken, ++opSeq, relPath);

		const plannedOps: MaterializationPlannedOp[] = [];
		const copyQueue: Array<{
			relPath: string;
			srcFile: string;
			destFile: string;
			srcHash: string;
			origin: MaterializedOrigin;
			hadPriorEntry: boolean;
			priorOrigin?: MaterializedOrigin;
			priorSha256: string | null;
			preimageRelPath?: string;
		}> = [];
		const removeQueue: Array<{
			relPath: string;
			destFile: string;
			op: "remove-created" | "delete-preset";
			nextEntry: MaterializedEntry | null;
			hadPriorEntry: boolean;
			priorSha256: string | null;
			preimageRelPath?: string;
		}> = [];
		const restoreTrackedQueue: Array<{
			relPath: string;
			destFile: string;
			origin: MaterializedOrigin;
			priorSha256: string | null;
			targetSha256: string;
			preimageRelPath?: string;
		}> = [];
		const retainedDeletedPresets: Record<string, MaterializedEntry> = {};

		const seenSourcePaths = new Set<string>();
		const scheduledRemovalPaths = new Set<string>();
		const droppedMissingCreatedPaths = new Set<string>();

		// 1. 预检全部源树映射
		for (const mapping of mappings) {
			const srcRoot = path.join(contentDir, mapping.srcSubdir);
			const destRoot = path.join(repoRoot, mapping.destSubdir);
			if (hasSymlinkSegment(contentDir, srcRoot)) {
				pushConflict(
					normalizeRelPath(mapping.destSubdir),
					"symlink-not-supported",
					"source mapping root contains symbolic link segment",
				);
				continue;
			}
			if (hasSymlinkSegment(repoRoot, destRoot)) {
				pushConflict(
					normalizeRelPath(mapping.destSubdir),
					"symlink-not-supported",
					"destination mapping root contains symbolic link segment",
				);
				continue;
			}
			if (!fs.existsSync(srcRoot)) continue;

			const sourceRelFiles = listFilesRecursive(srcRoot);
			for (const relInside of sourceRelFiles) {
				const relPath = normalizeRelPath(`${mapping.destSubdir}/${relInside}`);
				const srcFile = path.join(srcRoot, relInside);
				const destFile = path.join(destRoot, relInside);
				seenSourcePaths.add(relPath);

				if (
					hasSymlinkSegment(contentDir, srcFile) ||
					hasSymlinkSegment(repoRoot, destFile)
				) {
					pushConflict(
						relPath,
						"symlink-not-supported",
						"path contains internal symbolic link or junction segment",
					);
					continue;
				}

				if (stagedFiles.has(relPath)) {
					pushConflict(relPath, "staged-index-changed");
					continue;
				}

				const srcHash = sha256File(srcFile);
				const prior = priorEntries[relPath];
				const destStat = lstatSafe(destFile);
				const existsOnDisk = destStat !== null;

				if (
					destStat !== null &&
					(destStat.isDirectory() || destStat.isSymbolicLink())
				) {
					pushConflict(
						relPath,
						destStat.isSymbolicLink()
							? "symlink-not-supported"
							: "directory-collision",
					);
					continue;
				}

				const diskHash = existsOnDisk ? sha256File(destFile) : null;
				let origin: MaterializedOrigin;
				let priorSha256: string | null = diskHash;

				if (prior) {
					if (prior.origin === "deleted-preset") {
						if (existsOnDisk) {
							pushConflict(relPath, "unexpected-file-at-deleted-preset");
							continue;
						}
						origin = "overwritten-tracked";
						priorSha256 = null;
					} else {
						if (
							existsOnDisk &&
							prior.materializedSha256 !== null &&
							diskHash !== prior.materializedSha256
						) {
							pushConflict(relPath, "modified-shadow");
							continue;
						}
						origin = prior.origin;
						priorSha256 = existsOnDisk
							? (prior.materializedSha256 ?? diskHash)
							: null;
					}
				} else if (existsOnDisk) {
					if (!trackedFiles.has(relPath)) {
						pushConflict(relPath, "unknown-untracked-file");
						continue;
					}
					if (worktreeModifiedFiles.has(relPath)) {
						pushConflict(relPath, "dirty-tracked-file");
						continue;
					}
					origin = "overwritten-tracked";
				} else if (worktreeModifiedFiles.has(relPath)) {
					pushConflict(relPath, "dirty-tracked-file");
					continue;
				} else {
					origin = trackedFiles.has(relPath)
						? "overwritten-tracked"
						: "created";
					priorSha256 = null;
				}

				const preimageRelPath =
					priorSha256 !== null ? allocPreimageRel(relPath) : undefined;
				copyQueue.push({
					relPath,
					srcFile,
					destFile,
					srcHash,
					origin,
					hadPriorEntry: Boolean(prior),
					priorOrigin: prior?.origin,
					priorSha256,
					...(preimageRelPath ? { preimageRelPath } : {}),
				});
				plannedOps.push({
					relPath,
					op: "copy",
					origin,
					priorSha256,
					targetSha256: srcHash,
					...(preimageRelPath ? { preimageRelPath } : {}),
				});
			}

			// 2. 预检 cleanable 范围内源树不存在的目标文件
			if (fs.existsSync(destRoot)) {
				const destRelFiles = listFilesRecursive(destRoot);
				for (const relInside of destRelFiles) {
					const relPath = normalizeRelPath(
						`${mapping.destSubdir}/${relInside}`,
					);
					if (seenSourcePaths.has(relPath)) continue;
					if (!isInCleanableScope(mapping, srcRoot, relInside, true)) continue;

					const destFile = path.join(destRoot, relInside);
					if (hasSymlinkSegment(repoRoot, destFile)) {
						pushConflict(
							relPath,
							"symlink-not-supported",
							"cleanable target path contains internal symbolic link segment",
						);
						continue;
					}

					if (stagedFiles.has(relPath)) {
						pushConflict(relPath, "staged-index-changed");
						continue;
					}

					const diskHash = sha256File(destFile);
					const prior = priorEntries[relPath];
					if (prior) {
						if (prior.origin === "deleted-preset") {
							pushConflict(relPath, "unexpected-file-at-deleted-preset");
							continue;
						}
						if (
							prior.materializedSha256 !== null &&
							diskHash !== prior.materializedSha256
						) {
							pushConflict(relPath, "modified-shadow");
							continue;
						}
						scheduledRemovalPaths.add(relPath);
						const preimageRelPath = allocPreimageRel(relPath);
						if (prior.origin === "created") {
							removeQueue.push({
								relPath,
								destFile,
								op: "remove-created",
								nextEntry: null,
								hadPriorEntry: true,
								priorSha256: prior.materializedSha256 ?? diskHash,
								preimageRelPath,
							});
							plannedOps.push({
								relPath,
								op: "remove-created",
								origin: "created",
								priorSha256: prior.materializedSha256 ?? diskHash,
								targetSha256: null,
								preimageRelPath,
							});
						} else {
							const deletedEntry: MaterializedEntry = {
								relPath,
								origin: "deleted-preset",
								materializedSha256: null,
							};
							removeQueue.push({
								relPath,
								destFile,
								op: "delete-preset",
								nextEntry: deletedEntry,
								hadPriorEntry: true,
								priorSha256: prior.materializedSha256 ?? diskHash,
								preimageRelPath,
							});
							plannedOps.push({
								relPath,
								op: "delete-preset",
								origin: "deleted-preset",
								priorSha256: prior.materializedSha256 ?? diskHash,
								targetSha256: null,
								preimageRelPath,
							});
						}
					} else if (trackedFiles.has(relPath)) {
						if (worktreeModifiedFiles.has(relPath)) {
							pushConflict(relPath, "dirty-tracked-file");
							continue;
						}
						scheduledRemovalPaths.add(relPath);
						const preimageRelPath = allocPreimageRel(relPath);
						const deletedEntry: MaterializedEntry = {
							relPath,
							origin: "deleted-preset",
							materializedSha256: null,
						};
						removeQueue.push({
							relPath,
							destFile,
							op: "delete-preset",
							nextEntry: deletedEntry,
							hadPriorEntry: false,
							priorSha256: diskHash,
							preimageRelPath,
						});
						plannedOps.push({
							relPath,
							op: "delete-preset",
							origin: "deleted-preset",
							priorSha256: diskHash,
							targetSha256: null,
							preimageRelPath,
						});
					} else {
						pushConflict(relPath, "unknown-untracked-file");
					}
				}
			}
		}

		// 3. 预检不再存在于源树的既有受管条目（严格区分 cleanable 与非 cleanable，如 src/config/*）
		for (const [relPath, prior] of Object.entries(priorEntries)) {
			if (seenSourcePaths.has(relPath) || scheduledRemovalPaths.has(relPath)) {
				continue;
			}
			if (stagedFiles.has(relPath)) {
				pushConflict(relPath, "staged-index-changed");
				continue;
			}

			const full = path.join(repoRoot, relPath);
			if (hasSymlinkSegment(repoRoot, full)) {
				pushConflict(
					relPath,
					"symlink-not-supported",
					"managed path contains internal symbolic link segment",
				);
				continue;
			}
			const destStat = lstatSafe(full);
			const exists = destStat !== null;

			if (prior.origin === "deleted-preset") {
				if (exists) {
					pushConflict(relPath, "unexpected-file-at-deleted-preset");
				} else {
					retainedDeletedPresets[relPath] = prior;
				}
				continue;
			}

			if (
				destStat !== null &&
				(destStat.isDirectory() || destStat.isSymbolicLink())
			) {
				pushConflict(
					relPath,
					destStat.isSymbolicLink()
						? "symlink-not-supported"
						: "directory-collision",
				);
				continue;
			}

			const diskHash = exists ? sha256File(full) : null;
			if (
				exists &&
				prior.materializedSha256 !== null &&
				diskHash !== prior.materializedSha256
			) {
				pushConflict(relPath, "modified-shadow");
				continue;
			}

			const hit = findMappingForDestRelPath(relPath, mappings);
			const inCleanable = hit
				? isInCleanableScope(
						hit.mapping,
						path.join(contentDir, hit.mapping.srcSubdir),
						hit.relInsideDest,
						false,
					)
				: false;

			if (prior.origin === "created") {
				if (exists) {
					scheduledRemovalPaths.add(relPath);
					const preimageRelPath = allocPreimageRel(relPath);
					removeQueue.push({
						relPath,
						destFile: full,
						op: "remove-created",
						nextEntry: null,
						hadPriorEntry: true,
						priorSha256: prior.materializedSha256 ?? diskHash,
						preimageRelPath,
					});
					plannedOps.push({
						relPath,
						op: "remove-created",
						origin: "created",
						priorSha256: prior.materializedSha256 ?? diskHash,
						targetSha256: null,
						preimageRelPath,
					});
				} else {
					droppedMissingCreatedPaths.add(relPath);
				}
			} else if (prior.origin === "overwritten-tracked") {
				if (inCleanable) {
					scheduledRemovalPaths.add(relPath);
					const preimageRelPath = exists
						? allocPreimageRel(relPath)
						: undefined;
					const deletedEntry: MaterializedEntry = {
						relPath,
						origin: "deleted-preset",
						materializedSha256: null,
					};
					removeQueue.push({
						relPath,
						destFile: full,
						op: "delete-preset",
						nextEntry: deletedEntry,
						hadPriorEntry: true,
						priorSha256: exists ? (prior.materializedSha256 ?? diskHash) : null,
						...(preimageRelPath ? { preimageRelPath } : {}),
					});
					plannedOps.push({
						relPath,
						op: "delete-preset",
						origin: "deleted-preset",
						priorSha256: exists ? (prior.materializedSha256 ?? diskHash) : null,
						targetSha256: null,
						...(preimageRelPath ? { preimageRelPath } : {}),
					});
				} else {
					const targetHeadSha = git.getHeadFileSha256(relPath);
					if (targetHeadSha === null) {
						pushConflict(
							relPath,
							"io-error",
							"failed to read HEAD blob hash for tracked config restore",
						);
						continue;
					}
					const preimageRelPath = exists
						? allocPreimageRel(relPath)
						: undefined;
					restoreTrackedQueue.push({
						relPath,
						destFile: full,
						origin: "overwritten-tracked",
						priorSha256: exists ? (prior.materializedSha256 ?? diskHash) : null,
						targetSha256: targetHeadSha,
						...(preimageRelPath ? { preimageRelPath } : {}),
					});
					plannedOps.push({
						relPath,
						op: "restore-worktree-tracked",
						origin: "overwritten-tracked",
						priorSha256: exists ? (prior.materializedSha256 ?? diskHash) : null,
						targetSha256: targetHeadSha,
						...(preimageRelPath ? { preimageRelPath } : {}),
					});
				}
			}
		}

		if (conflicts.length > 0) {
			return {
				ok: false,
				reason: "conflicts",
				manifestPath,
				copiedCount: 0,
				skippedIdenticalCount: 0,
				deletedPresetCount: 0,
				removedStaleShadowCount: 0,
				restoredStaleTrackedCount: 0,
				totalManagedEntries: Object.keys(priorEntries).length,
				completedPaths: [],
				untouchedPaths: plannedOps.map((op) => op.relPath),
				conflicts,
			};
		}

		// 4. 写盘前先原子持久化 status: "in-progress", operation: "sync" 预操作日志
		const createdDirsSet = new Set<string>(priorManifest?.createdDirs ?? []);
		for (const item of copyQueue) {
			collectMissingAncestors(repoRoot, item.destFile, createdDirsSet);
		}
		const sortedCreatedDirs = () =>
			Array.from(createdDirsSet).sort(
				(a, b) => b.split("/").length - a.split("/").length,
			);

		const liveEntries: Record<string, MaterializedEntry> = {
			...priorEntries,
			...retainedDeletedPresets,
		};
		for (const dropped of droppedMissingCreatedPaths) {
			delete liveEntries[dropped];
		}
		const remainingOpsMap = new Map<string, MaterializationPlannedOp>(
			plannedOps.map((op) => [op.relPath, op]),
		);

		let revision = rawPriorManifest?.revision ?? 0;
		const persistInProgress = () => {
			revision += 1;
			writeManifest(manifestPath, {
				version: 2,
				status: "in-progress",
				revision,
				operation: "sync",
				updatedAt: new Date().toISOString(),
				baselineHead,
				contentDir,
				mappingTargets,
				entries: liveEntries,
				pendingOps: Array.from(remainingOpsMap.values()),
				createdDirs: sortedCreatedDirs(),
			});
		};

		const updateOpPreimageRel = (relPath: string, fallbackRelPath: string) => {
			const op = remainingOpsMap.get(relPath);
			if (op) {
				op.preimageRelPath = fallbackRelPath;
				persistInProgress();
			}
		};

		try {
			persistInProgress();
		} catch (err) {
			const reason: SyncConflictReason = isLockError(err)
				? "file-locked"
				: "io-error";
			return {
				ok: false,
				reason: "io-error",
				manifestPath,
				copiedCount: 0,
				skippedIdenticalCount: 0,
				deletedPresetCount: 0,
				removedStaleShadowCount: 0,
				restoredStaleTrackedCount: 0,
				totalManagedEntries: Object.keys(priorEntries).length,
				completedPaths: [],
				untouchedPaths: plannedOps.map((op) => op.relPath),
				conflicts: [
					{
						relPath: manifestRelPath,
						reason,
						detail: err instanceof Error ? err.message : String(err),
					},
				],
			};
		}

		let copiedCount = 0;
		let skippedIdenticalCount = 0;
		let deletedPresetCount = 0;
		let removedStaleShadowCount = 0;
		let restoredStaleTrackedCount = 0;
		const completedPaths: string[] = [];
		let aborted = false;
		let abortedByIo = false;

		const recordFailure = (
			relPath: string,
			reason: SyncConflictReason,
			isIo: boolean,
			detail?: string,
			conflictBackupRelPath?: string,
			pendingPreimageCleanupPath?: string,
		) => {
			aborted = true;
			if (isIo) abortedByIo = true;
			pushConflict(relPath, reason, detail);
			if (conflictBackupRelPath) {
				const op = remainingOpsMap.get(relPath);
				if (op) {
					op.conflictBackupRelPath = conflictBackupRelPath;
				}
			}
			try {
				persistInProgress();
				if (pendingPreimageCleanupPath) {
					try {
						if (fs.existsSync(pendingPreimageCleanupPath)) {
							fs.unlinkSync(pendingPreimageCleanupPath);
						}
					} catch {}
				}
			} catch (persistErr) {
				abortedByIo = true;
				pushConflict(
					manifestRelPath,
					isLockError(persistErr) ? "file-locked" : "io-error",
					persistErr instanceof Error ? persistErr.message : String(persistErr),
				);
			}
			if (!options.silent) {
				console.error(
					`[content:sync] Error [${reason}] on ${relPath}${detail ? `: ${detail}` : ""}`,
				);
			}
		};

		let stageSeq = 0;

		// 5. 执行删除队列（前像隔离 + 逐项复核）
		for (const item of removeQueue) {
			if (aborted) break;
			const res = executeProtectedRemove({
				repoRoot,
				relPath: item.relPath,
				destFile: item.destFile,
				hadPriorEntry: item.hadPriorEntry,
				priorSha256: item.priorSha256,
				preimagePath: item.preimageRelPath
					? path.join(repoRoot, item.preimageRelPath)
					: null,
				expectedHead: baselineHead,
				git,
				conflictsDir,
				onFallbackPreimageRelPath: (fallbackRel) =>
					updateOpPreimageRel(item.relPath, fallbackRel),
			});
			if (!res.ok) {
				recordFailure(
					item.relPath,
					res.syncReason,
					res.isIo,
					res.detail,
					res.conflictBackupRelPath,
					res.pendingPreimageCleanupPath,
				);
				break;
			}
			if (item.nextEntry) {
				liveEntries[item.relPath] = item.nextEntry;
				deletedPresetCount++;
			} else {
				delete liveEntries[item.relPath];
				removedStaleShadowCount++;
			}
			remainingOpsMap.delete(item.relPath);
			completedPaths.push(item.relPath);
		}

		// 6. 执行非 cleanable 删源配置的工作树恢复队列（流式暂存 + 前像隔离 + 独占落位）
		for (const item of restoreTrackedQueue) {
			if (aborted) break;
			const stagePath = buildStagePath(stageDir, runToken, ++stageSeq);
			const res = executeProtectedRestore({
				repoRoot,
				relPath: item.relPath,
				destFile: item.destFile,
				stagePath,
				origin: item.origin,
				priorSha256: item.priorSha256,
				targetHeadSha: item.targetSha256,
				preimagePath: item.preimageRelPath
					? path.join(repoRoot, item.preimageRelPath)
					: null,
				expectedHead: baselineHead,
				git,
				conflictsDir,
				onFallbackPreimageRelPath: (fallbackRel) =>
					updateOpPreimageRel(item.relPath, fallbackRel),
			});
			if (!res.ok) {
				recordFailure(
					item.relPath,
					res.syncReason,
					res.isIo,
					res.detail,
					res.conflictBackupRelPath,
					res.pendingPreimageCleanupPath,
				);
				break;
			}
			delete liveEntries[item.relPath];
			restoredStaleTrackedCount++;
			remainingOpsMap.delete(item.relPath);
			completedPaths.push(item.relPath);
		}

		// 7. 执行复制队列（强制复核源字节，未变动文件走只读流式零写盘复核，有变动走单遍暂存 + 前像隔离 + 独占落位）
		for (const item of copyQueue) {
			if (aborted) break;

			if (hasSymlinkSegment(contentDir, item.srcFile)) {
				recordFailure(
					item.relPath,
					"symlink-not-supported",
					false,
					"source path contains internal symbolic link segment",
				);
				break;
			}
			if (hasSymlinkSegment(repoRoot, item.destFile)) {
				recordFailure(
					item.relPath,
					"symlink-not-supported",
					false,
					"destination path contains internal symbolic link segment",
				);
				break;
			}

			if (
				!options.copyFileImpl &&
				item.priorSha256 !== null &&
				item.priorSha256 === item.srcHash
			) {
				let liveSrcStat: fs.Stats | null = null;
				let liveSrcHash: string | null = null;
				try {
					liveSrcStat = lstatSafe(item.srcFile);
					if (liveSrcStat?.isFile()) {
						liveSrcHash = sha256File(item.srcFile);
					}
				} catch (err) {
					const locked = isLockError(err);
					recordFailure(
						item.relPath,
						locked ? "file-locked" : "io-error",
						true,
						err instanceof Error ? err.message : String(err),
					);
					break;
				}

				if (!liveSrcStat?.isFile() || liveSrcHash !== item.srcHash) {
					recordFailure(
						item.relPath,
						"source-changed-during-sync",
						false,
						!liveSrcStat
							? "source vanished during sync"
							: !liveSrcStat.isFile()
								? "source is no longer a regular file"
								: `expected=${item.srcHash}, live=${liveSrcHash}`,
					);
					break;
				}

				const liveHeadCheck = validateBaselineHead(
					baselineHead,
					git.getHeadCommit(),
					false,
				);
				if (!liveHeadCheck.ok) {
					recordFailure(
						item.relPath,
						liveHeadCheck.reason,
						false,
						liveHeadCheck.detail,
					);
					break;
				}
				if (git.getStagedFiles().has(item.relPath)) {
					recordFailure(item.relPath, "staged-index-changed", false);
					break;
				}

				let liveDestStat: fs.Stats | null = null;
				let liveDestHash: string | null = null;
				try {
					liveDestStat = lstatSafe(item.destFile);
					if (liveDestStat?.isFile()) {
						liveDestHash = sha256File(item.destFile);
					}
				} catch (err) {
					const locked = isLockError(err);
					recordFailure(
						item.relPath,
						locked ? "file-locked" : "io-error",
						true,
						err instanceof Error ? err.message : String(err),
					);
					break;
				}

				if (liveDestStat?.isFile() && liveDestHash === item.srcHash) {
					liveEntries[item.relPath] = {
						relPath: item.relPath,
						origin: item.origin,
						materializedSha256: liveSrcHash,
					};
					skippedIdenticalCount++;
					remainingOpsMap.delete(item.relPath);
					completedPaths.push(item.relPath);
					continue;
				}

				const driftReason: SyncConflictReason = liveDestStat?.isSymbolicLink()
					? "symlink-not-supported"
					: liveDestStat?.isDirectory()
						? "directory-collision"
						: item.priorOrigin === "deleted-preset"
							? "unexpected-file-at-deleted-preset"
							: item.hadPriorEntry
								? "modified-shadow"
								: item.origin === "overwritten-tracked"
									? "dirty-tracked-file"
									: "unknown-untracked-file";
				recordFailure(
					item.relPath,
					driftReason,
					false,
					!liveDestStat
						? "target file vanished after precheck"
						: "target file modified after precheck",
				);
				break;
			}

			const stagePath = buildStagePath(stageDir, runToken, ++stageSeq);
			let staged: StageCopyResult;
			try {
				staged = stageCopyWithSha256(
					item.srcFile,
					stagePath,
					options.copyFileImpl,
					item.relPath,
				);
			} catch (err) {
				safeUnlink(stagePath);
				const locked = isLockError(err);
				recordFailure(
					item.relPath,
					locked ? "file-locked" : "io-error",
					true,
					err instanceof Error ? err.message : String(err),
				);
				break;
			}

			if (staged.stagedSha256 !== item.srcHash) {
				safeUnlink(stagePath);
				recordFailure(
					item.relPath,
					"source-changed-during-sync",
					false,
					`expected=${item.srcHash}, staged=${staged.stagedSha256}`,
				);
				break;
			}

			const res = executeProtectedCopy({
				repoRoot,
				relPath: item.relPath,
				destFile: item.destFile,
				stagePath,
				stagedSha256: staged.stagedSha256,
				srcStat: staged.srcStat,
				origin: item.origin,
				hadPriorEntry: item.hadPriorEntry,
				priorOrigin: item.priorOrigin,
				priorSha256: item.priorSha256,
				preimagePath: item.preimageRelPath
					? path.join(repoRoot, item.preimageRelPath)
					: null,
				expectedHead: baselineHead,
				git,
				conflictsDir,
				onFallbackPreimageRelPath: (fallbackRel) =>
					updateOpPreimageRel(item.relPath, fallbackRel),
			});
			if (!res.ok) {
				recordFailure(
					item.relPath,
					res.syncReason,
					res.isIo,
					res.detail,
					res.conflictBackupRelPath,
					res.pendingPreimageCleanupPath,
				);
				break;
			}

			liveEntries[item.relPath] = {
				relPath: item.relPath,
				origin: item.origin,
				materializedSha256: staged.stagedSha256,
			};
			if (res.skippedIdentical) {
				skippedIdenticalCount++;
			} else {
				copiedCount++;
			}
			remainingOpsMap.delete(item.relPath);
			completedPaths.push(item.relPath);
		}

		if (aborted || conflicts.length > 0) {
			return {
				ok: false,
				reason: abortedByIo ? "io-error" : "conflicts",
				manifestPath,
				copiedCount,
				skippedIdenticalCount,
				deletedPresetCount,
				removedStaleShadowCount,
				restoredStaleTrackedCount,
				totalManagedEntries: Object.keys(liveEntries).length,
				completedPaths,
				untouchedPaths: Array.from(remainingOpsMap.keys()),
				conflicts,
			};
		}

		// 8. 全部成功：原子写入 committed 清单并清空 pendingOps（锁错/I/O 失败结构化返回）
		try {
			revision += 1;
			writeManifest(manifestPath, {
				version: 2,
				status: "committed",
				revision,
				operation: "sync",
				updatedAt: new Date().toISOString(),
				baselineHead,
				contentDir,
				mappingTargets,
				entries: liveEntries,
				createdDirs: sortedCreatedDirs(),
			});
		} catch (err) {
			const reason: SyncConflictReason = isLockError(err)
				? "file-locked"
				: "io-error";
			return {
				ok: false,
				reason: "io-error",
				manifestPath,
				copiedCount,
				skippedIdenticalCount,
				deletedPresetCount,
				removedStaleShadowCount,
				restoredStaleTrackedCount,
				totalManagedEntries: Object.keys(liveEntries).length,
				completedPaths,
				untouchedPaths: [manifestRelPath],
				conflicts: [
					{
						relPath: manifestRelPath,
						reason,
						detail: err instanceof Error ? err.message : String(err),
					},
				],
			};
		}

		return {
			ok: true,
			manifestPath,
			copiedCount,
			skippedIdenticalCount,
			deletedPresetCount,
			removedStaleShadowCount,
			restoredStaleTrackedCount,
			totalManagedEntries: Object.keys(liveEntries).length,
			completedPaths,
			untouchedPaths: [],
			conflicts: [],
		};
	} finally {
		lock.release();
	}
}

/**
 * 严格按物化清单恢复主仓模板状态（可重入 Reset WAL + 前像隔离 + 独占落位 + 删清单锁容错）：
 * - 持 `.temp-content-sync/op.lock` 串行执行；
 * - 写盘前预取全部待恢复项 `targetHeadSha` 并原子落盘 `status: "in-progress", operation: "reset"` WAL；
 * - 若全部还原完毕后在删除清单前中断或遇锁，二次重试经 `reconcileInProgressManifest` 自动对账达标项并安全移除清单自愈。
 */
export function resetContentWorkspace(
	options: ResetWorkspaceOptions,
): ResetWorkspaceResult {
	const repoRoot = path.resolve(options.repoRoot);
	const manifestRelPath = normalizeRelPath(
		options.manifestRelPath ?? DEFAULT_MANIFEST_REL_PATH,
	);
	const manifestPath = path.join(repoRoot, manifestRelPath);
	const syncStateDir = getSyncStateDir(repoRoot, manifestPath);
	const stageDir = path.join(syncStateDir, "stage");
	const preimagesDir = path.join(syncStateDir, "preimages");
	const conflictsDir = path.join(syncStateDir, "conflicts");
	const git = options.git ?? createGitRepoAdapter(repoRoot);
	const writeManifest = options.writeManifestImpl ?? writeManifestAtomic;
	const unlinkManifest = options.unlinkManifestImpl ?? fs.unlinkSync;

	const lock = acquireOperationLock(repoRoot, manifestPath);
	if (!lock.ok) {
		return {
			ok: false,
			reason: "io-error",
			manifestPath,
			deletedCreatedCount: 0,
			restoredTrackedCount: 0,
			removedEmptyDirsCount: 0,
			completedPaths: [],
			untouchedPaths: [],
			conflicts: [
				{
					relPath: lock.lockRelPath,
					reason: "file-locked",
					detail: lock.detail,
				},
			],
		};
	}

	try {
		const manifest = readMaterializationManifest(manifestPath);
		if (!manifest) {
			return {
				ok: false,
				reason: "missing-manifest",
				manifestPath,
				deletedCreatedCount: 0,
				restoredTrackedCount: 0,
				removedEmptyDirsCount: 0,
				completedPaths: [],
				untouchedPaths: [],
				conflicts: [],
			};
		}

		const tryUnlinkManifest = ():
			| {
					ok: true;
			  }
			| {
					ok: false;
					conflict: ResetConflict;
			  } => {
			try {
				if (fs.existsSync(manifestPath)) {
					unlinkManifest(manifestPath);
				}
				return { ok: true };
			} catch (err) {
				const reason: ResetConflictReason = isLockError(err)
					? "file-locked"
					: "io-error";
				return {
					ok: false,
					conflict: {
						relPath: manifestRelPath,
						reason,
						detail: err instanceof Error ? err.message : String(err),
					},
				};
			}
		};

		if (
			manifest.status === "skipped-no-source" &&
			Object.keys(manifest.entries).length === 0 &&
			(manifest.pendingOps?.length ?? 0) === 0
		) {
			const unlinkRes = tryUnlinkManifest();
			if (!unlinkRes.ok) {
				return {
					ok: false,
					reason: "io-error",
					manifestPath,
					deletedCreatedCount: 0,
					restoredTrackedCount: 0,
					removedEmptyDirsCount: 0,
					completedPaths: [],
					untouchedPaths: [manifestRelPath],
					conflicts: [unlinkRes.conflict],
				};
			}
			return {
				ok: true,
				skippedNoSource: true,
				manifestPath,
				deletedCreatedCount: 0,
				restoredTrackedCount: 0,
				removedEmptyDirsCount: 0,
				completedPaths: [],
				untouchedPaths: [],
				conflicts: [],
			};
		}

		if (
			manifest.status === "committed" &&
			Object.keys(manifest.entries).length === 0 &&
			(manifest.pendingOps?.length ?? 0) === 0
		) {
			const { removedEmptyDirsCount } = removeEmptyCreatedDirs(
				repoRoot,
				manifest.createdDirs,
			);
			const unlinkRes = tryUnlinkManifest();
			if (!unlinkRes.ok) {
				return {
					ok: false,
					reason: "io-error",
					manifestPath,
					deletedCreatedCount: 0,
					restoredTrackedCount: 0,
					removedEmptyDirsCount,
					completedPaths: [],
					untouchedPaths: [manifestRelPath],
					conflicts: [unlinkRes.conflict],
				};
			}
			return {
				ok: true,
				manifestPath,
				deletedCreatedCount: 0,
				restoredTrackedCount: 0,
				removedEmptyDirsCount,
				completedPaths: [],
				untouchedPaths: [],
				conflicts: [],
			};
		}

		const currentHead = git.getHeadCommit();
		const headCheck = validateBaselineHead(
			manifest.baselineHead,
			currentHead,
			false,
		);
		if (!headCheck.ok) {
			return {
				ok: false,
				reason: headCheck.reason,
				manifestPath,
				deletedCreatedCount: 0,
				restoredTrackedCount: 0,
				removedEmptyDirsCount: 0,
				completedPaths: [],
				untouchedPaths: Array.from(
					new Set([
						...Object.keys(manifest.entries),
						...(manifest.pendingOps?.map((op) => op.relPath) ?? []),
					]),
				),
				conflicts: [
					{
						relPath: manifestRelPath,
						reason: headCheck.reason,
						detail: headCheck.detail,
					},
				],
			};
		}
		const baselineHead = headCheck.baselineHead;

		const reconciled = reconcileInProgressManifest(
			repoRoot,
			manifest,
			syncStateDir,
		);
		const entries = reconciled.entries;
		const mismatchedSet = new Set(reconciled.mismatches);
		let revision = manifest.revision ?? 0;

		// 写前持久化：若对账阶段产生冲突备份标记，先将 conflictBackupRelPath 原子落盘，成功后才清理原 preimageFull
		if (reconciled.pendingOpsMutated) {
			try {
				revision += 1;
				writeManifest(manifestPath, {
					...manifest,
					version: 2,
					status: "in-progress",
					revision,
					updatedAt: new Date().toISOString(),
					entries,
					pendingOps: reconciled.updatedPendingOps,
				});
			} catch (err) {
				const reason: ResetConflictReason = isLockError(err)
					? "file-locked"
					: "io-error";
				return {
					ok: false,
					reason: "io-error",
					manifestPath,
					deletedCreatedCount: 0,
					restoredTrackedCount: 0,
					removedEmptyDirsCount: 0,
					completedPaths: [],
					untouchedPaths: Array.from(
						new Set([manifestRelPath, ...reconciled.mismatches]),
					),
					conflicts: [
						{
							relPath: manifestRelPath,
							reason,
							detail: err instanceof Error ? err.message : String(err),
						},
					],
				};
			}
			for (const prePath of reconciled.deferredPreimageCleanups) {
				try {
					if (fs.existsSync(prePath)) fs.unlinkSync(prePath);
				} catch {}
			}
		}

		// 若所有 pendingOps 已全部对账达标且零残余条目（如上次 reset 删清单前中断），直接清目录删清单自愈
		if (Object.keys(entries).length === 0 && mismatchedSet.size === 0) {
			const { removedEmptyDirsCount } = removeEmptyCreatedDirs(
				repoRoot,
				manifest.createdDirs,
			);
			const unlinkRes = tryUnlinkManifest();
			if (!unlinkRes.ok) {
				return {
					ok: false,
					reason: "io-error",
					manifestPath,
					deletedCreatedCount: 0,
					restoredTrackedCount: 0,
					removedEmptyDirsCount,
					completedPaths: [],
					untouchedPaths: [manifestRelPath],
					conflicts: [unlinkRes.conflict],
				};
			}
			return {
				ok: true,
				manifestPath,
				deletedCreatedCount: 0,
				restoredTrackedCount: 0,
				removedEmptyDirsCount,
				completedPaths: [],
				untouchedPaths: [],
				conflicts: [],
			};
		}

		const stagedFiles = git.getStagedFiles();
		const conflicts: ResetConflict[] = [];
		const unresolvedEntries: Record<string, MaterializedEntry> = {};

		for (const rel of mismatchedSet) {
			conflicts.push({ relPath: rel, reason: "in-progress-mismatch" });
			if (entries[rel]) {
				unresolvedEntries[rel] = entries[rel];
			}
		}

		const runToken = buildRunToken();
		let opSeq = 0;
		const allocPreimageRel = (relPath: string): string =>
			buildPreimageRelPath(repoRoot, preimagesDir, runToken, ++opSeq, relPath);

		const toUnlink: Array<{
			entry: MaterializedEntry;
			priorSha256: string;
			preimageRelPath: string;
		}> = [];
		const toRestoreWorktree: Array<{
			entry: MaterializedEntry;
			priorSha256: string | null;
			targetSha256: string;
			preimageRelPath?: string;
		}> = [];
		let hadIoFailure = false;

		for (const entry of Object.values(entries)) {
			if (mismatchedSet.has(entry.relPath)) continue;

			if (stagedFiles.has(entry.relPath)) {
				conflicts.push({
					relPath: entry.relPath,
					reason: "staged-index-changed",
				});
				unresolvedEntries[entry.relPath] = entry;
				continue;
			}

			const fullPath = path.join(repoRoot, entry.relPath);
			if (hasSymlinkSegment(repoRoot, fullPath)) {
				conflicts.push({
					relPath: entry.relPath,
					reason: "modified-since-sync",
					detail: "intermediate directory or target is a symbolic link",
				});
				unresolvedEntries[entry.relPath] = entry;
				continue;
			}
			let destStat: fs.Stats | null = null;
			try {
				destStat = lstatSafe(fullPath);
			} catch (err) {
				hadIoFailure = true;
				conflicts.push({
					relPath: entry.relPath,
					reason: isLockError(err) ? "file-locked" : "io-error",
					detail: err instanceof Error ? err.message : String(err),
				});
				unresolvedEntries[entry.relPath] = entry;
				continue;
			}
			const exists = destStat !== null;

			if (entry.origin === "created") {
				if (!exists) continue;
				const isBadType =
					destStat !== null &&
					(destStat.isDirectory() || destStat.isSymbolicLink());
				let diskHash: string | null = null;
				if (!isBadType) {
					try {
						diskHash = sha256File(fullPath);
					} catch (err) {
						hadIoFailure = true;
						conflicts.push({
							relPath: entry.relPath,
							reason: isLockError(err) ? "file-locked" : "io-error",
							detail: err instanceof Error ? err.message : String(err),
						});
						unresolvedEntries[entry.relPath] = entry;
						continue;
					}
				}
				if (
					isBadType ||
					(entry.materializedSha256 !== null &&
						diskHash !== entry.materializedSha256)
				) {
					conflicts.push({
						relPath: entry.relPath,
						reason: "modified-since-sync",
						...(isBadType
							? {
									detail: destStat?.isSymbolicLink()
										? "path replaced by symbolic link"
										: "path replaced by directory",
								}
							: {}),
					});
					unresolvedEntries[entry.relPath] = entry;
					continue;
				}
				toUnlink.push({
					entry,
					priorSha256: entry.materializedSha256 ?? diskHash ?? "",
					preimageRelPath: allocPreimageRel(entry.relPath),
				});
			} else if (entry.origin === "overwritten-tracked") {
				let diskHash: string | null = null;
				if (exists) {
					const isBadType =
						destStat !== null &&
						(destStat.isDirectory() || destStat.isSymbolicLink());
					if (!isBadType) {
						try {
							diskHash = sha256File(fullPath);
						} catch (err) {
							hadIoFailure = true;
							conflicts.push({
								relPath: entry.relPath,
								reason: isLockError(err) ? "file-locked" : "io-error",
								detail: err instanceof Error ? err.message : String(err),
							});
							unresolvedEntries[entry.relPath] = entry;
							continue;
						}
					}
					if (
						isBadType ||
						(entry.materializedSha256 !== null &&
							diskHash !== entry.materializedSha256)
					) {
						conflicts.push({
							relPath: entry.relPath,
							reason: "modified-since-sync",
							...(isBadType
								? {
										detail: destStat?.isSymbolicLink()
											? "path replaced by symbolic link"
											: "path replaced by directory",
									}
								: {}),
						});
						unresolvedEntries[entry.relPath] = entry;
						continue;
					}
				}
				const targetHeadSha = git.getHeadFileSha256(entry.relPath);
				if (targetHeadSha === null) {
					hadIoFailure = true;
					conflicts.push({
						relPath: entry.relPath,
						reason: "io-error",
						detail: "failed to read HEAD blob hash for worktree restore",
					});
					unresolvedEntries[entry.relPath] = entry;
					continue;
				}
				const preimageRelPath = exists
					? allocPreimageRel(entry.relPath)
					: undefined;
				toRestoreWorktree.push({
					entry,
					priorSha256: exists ? (entry.materializedSha256 ?? diskHash) : null,
					targetSha256: targetHeadSha,
					...(preimageRelPath ? { preimageRelPath } : {}),
				});
			} else if (entry.origin === "deleted-preset") {
				if (exists) {
					conflicts.push({
						relPath: entry.relPath,
						reason: "unexpected-file-at-deleted-preset",
					});
					unresolvedEntries[entry.relPath] = entry;
					continue;
				}
				const targetHeadSha = git.getHeadFileSha256(entry.relPath);
				if (targetHeadSha === null) {
					hadIoFailure = true;
					conflicts.push({
						relPath: entry.relPath,
						reason: "io-error",
						detail: "failed to read HEAD blob hash for deleted-preset restore",
					});
					unresolvedEntries[entry.relPath] = entry;
					continue;
				}
				toRestoreWorktree.push({
					entry,
					priorSha256: null,
					targetSha256: targetHeadSha,
				});
			}
		}

		// 写盘前原子落盘 reset in-progress WAL（携带全量 targetHeadSha、preimageRelPath 与既有冲突备份标记）
		const carriedMismatchOps = reconciled.updatedPendingOps.filter((op) =>
			mismatchedSet.has(op.relPath),
		);
		const resetPendingMap = new Map<string, MaterializationPlannedOp>();
		for (const op of carriedMismatchOps) {
			resetPendingMap.set(op.relPath, op);
		}
		for (const item of toUnlink) {
			resetPendingMap.set(item.entry.relPath, {
				relPath: item.entry.relPath,
				op: "remove-created",
				origin: "created",
				priorSha256: item.priorSha256,
				targetSha256: null,
				preimageRelPath: item.preimageRelPath,
			});
		}
		for (const item of toRestoreWorktree) {
			resetPendingMap.set(item.entry.relPath, {
				relPath: item.entry.relPath,
				op: "restore-worktree-tracked",
				origin: item.entry.origin,
				priorSha256: item.priorSha256,
				targetSha256: item.targetSha256,
				...(item.preimageRelPath
					? { preimageRelPath: item.preimageRelPath }
					: {}),
			});
		}

		const persistResetWal = (
			walEntries: Record<string, MaterializedEntry>,
			walOps: MaterializationPlannedOp[],
			walCreatedDirs: string[],
		) => {
			revision += 1;
			writeManifest(manifestPath, {
				version: 2,
				status: walOps.length > 0 ? "in-progress" : "committed",
				revision,
				operation: "reset",
				updatedAt: new Date().toISOString(),
				baselineHead,
				contentDir: manifest.contentDir,
				mappingTargets: manifest.mappingTargets,
				entries: walEntries,
				...(walOps.length > 0 ? { pendingOps: walOps } : {}),
				createdDirs: walCreatedDirs,
			});
		};

		if (toUnlink.length > 0 || toRestoreWorktree.length > 0) {
			try {
				persistResetWal(
					entries,
					Array.from(resetPendingMap.values()),
					manifest.createdDirs,
				);
			} catch (err) {
				const reason: ResetConflictReason = isLockError(err)
					? "file-locked"
					: "io-error";
				return {
					ok: false,
					reason: "io-error",
					manifestPath,
					deletedCreatedCount: 0,
					restoredTrackedCount: 0,
					removedEmptyDirsCount: 0,
					completedPaths: [],
					untouchedPaths: Object.keys(entries),
					conflicts: [
						...conflicts,
						{
							relPath: manifestRelPath,
							reason,
							detail: err instanceof Error ? err.message : String(err),
						},
					],
				};
			}
		}

		const updateResetOpPreimage = (relPath: string, fallbackRel: string) => {
			const op = resetPendingMap.get(relPath);
			if (op) {
				op.preimageRelPath = fallbackRel;
				persistResetWal(
					entries,
					Array.from(resetPendingMap.values()),
					manifest.createdDirs,
				);
			}
		};

		const completedPaths: string[] = [];
		const untouchedPaths: string[] = [
			...Object.keys(unresolvedEntries),
			...mismatchedSet,
		];
		const runtimeDeferredPreimageCleanups: string[] = [];
		let deletedCreatedCount = 0;
		let restoredTrackedCount = 0;
		let stageSeq = 0;

		for (const item of toUnlink) {
			const fullPath = path.join(repoRoot, item.entry.relPath);
			const res = executeProtectedRemove({
				repoRoot,
				relPath: item.entry.relPath,
				destFile: fullPath,
				hadPriorEntry: true,
				priorSha256: item.priorSha256,
				preimagePath: path.join(repoRoot, item.preimageRelPath),
				expectedHead: baselineHead,
				git,
				conflictsDir,
				onFallbackPreimageRelPath: (fallbackRel) =>
					updateResetOpPreimage(item.entry.relPath, fallbackRel),
			});
			if (!res.ok) {
				if (res.isIo) hadIoFailure = true;
				if (res.conflictBackupRelPath) {
					const op = resetPendingMap.get(item.entry.relPath);
					if (op) op.conflictBackupRelPath = res.conflictBackupRelPath;
				}
				if (res.pendingPreimageCleanupPath) {
					runtimeDeferredPreimageCleanups.push(res.pendingPreimageCleanupPath);
				}
				conflicts.push({
					relPath: item.entry.relPath,
					reason: res.resetReason,
					...(res.detail ? { detail: res.detail } : {}),
				});
				unresolvedEntries[item.entry.relPath] = item.entry;
				untouchedPaths.push(item.entry.relPath);
				continue;
			}
			deletedCreatedCount++;
			completedPaths.push(item.entry.relPath);
		}

		for (const item of toRestoreWorktree) {
			const fullPath = path.join(repoRoot, item.entry.relPath);
			const stagePath = buildStagePath(stageDir, runToken, ++stageSeq);
			const res = executeProtectedRestore({
				repoRoot,
				relPath: item.entry.relPath,
				destFile: fullPath,
				stagePath,
				origin: item.entry.origin,
				priorSha256: item.priorSha256,
				targetHeadSha: item.targetSha256,
				preimagePath: item.preimageRelPath
					? path.join(repoRoot, item.preimageRelPath)
					: null,
				expectedHead: baselineHead,
				git,
				conflictsDir,
				onFallbackPreimageRelPath: (fallbackRel) =>
					updateResetOpPreimage(item.entry.relPath, fallbackRel),
			});
			if (!res.ok) {
				if (res.isIo) hadIoFailure = true;
				if (res.conflictBackupRelPath) {
					const op = resetPendingMap.get(item.entry.relPath);
					if (op) op.conflictBackupRelPath = res.conflictBackupRelPath;
				}
				if (res.pendingPreimageCleanupPath) {
					runtimeDeferredPreimageCleanups.push(res.pendingPreimageCleanupPath);
				}
				conflicts.push({
					relPath: item.entry.relPath,
					reason: res.resetReason,
					...(res.detail ? { detail: res.detail } : {}),
				});
				unresolvedEntries[item.entry.relPath] = item.entry;
				untouchedPaths.push(item.entry.relPath);
				continue;
			}
			restoredTrackedCount++;
			completedPaths.push(item.entry.relPath);
		}

		// 倒序仅删空目录
		const { removedEmptyDirsCount, remainingDirs } = removeEmptyCreatedDirs(
			repoRoot,
			manifest.createdDirs,
		);

		if (conflicts.length > 0) {
			const remainingPendingOpsMap = new Map<string, MaterializationPlannedOp>(
				carriedMismatchOps.map((op) => [op.relPath, op]),
			);
			for (const [rel, op] of resetPendingMap) {
				if (
					!remainingPendingOpsMap.has(rel) &&
					(Boolean(op.conflictBackupRelPath) ||
						(Boolean(op.preimageRelPath) &&
							fs.existsSync(path.join(repoRoot, op.preimageRelPath ?? ""))))
				) {
					remainingPendingOpsMap.set(rel, op);
				}
			}
			const remainingPendingOps = Array.from(remainingPendingOpsMap.values());
			try {
				persistResetWal(unresolvedEntries, remainingPendingOps, remainingDirs);
				// 仅在清单落盘成功后，才清理运行期冲突备份对应的原 preimageFull
				for (const prePath of runtimeDeferredPreimageCleanups) {
					try {
						if (fs.existsSync(prePath)) fs.unlinkSync(prePath);
					} catch {}
				}
			} catch (err) {
				hadIoFailure = true;
				conflicts.push({
					relPath: manifestRelPath,
					reason: isLockError(err) ? "file-locked" : "io-error",
					detail: err instanceof Error ? err.message : String(err),
				});
			}
			return {
				ok: false,
				reason: hadIoFailure ? "io-error" : "conflicts",
				manifestPath,
				deletedCreatedCount,
				restoredTrackedCount,
				removedEmptyDirsCount,
				completedPaths,
				untouchedPaths: Array.from(new Set(untouchedPaths)),
				conflicts,
			};
		}

		const unlinkRes = tryUnlinkManifest();
		if (!unlinkRes.ok) {
			// 清单保持 in-progress(operation="reset") 与全量 pendingOps 留在磁盘，二次重试自动对账达标项并自愈
			return {
				ok: false,
				reason: "io-error",
				manifestPath,
				deletedCreatedCount,
				restoredTrackedCount,
				removedEmptyDirsCount,
				completedPaths,
				untouchedPaths: [manifestRelPath],
				conflicts: [unlinkRes.conflict],
			};
		}

		return {
			ok: true,
			manifestPath,
			deletedCreatedCount,
			restoredTrackedCount,
			removedEmptyDirsCount,
			completedPaths,
			untouchedPaths: [],
			conflicts: [],
		};
	} finally {
		lock.release();
	}
}

/**
 * 供开发监听器与开发桥接消费的单路径受管同步入口：
 * - 持 `.temp-content-sync/op.lock` 串行化；
 * - 入口先以 `lstat(sourceFull)` 复核真实源状态（普通文件即使收到滞后 `unlink` 也走更新流程、同内容 `skipped-identical` 免写 WAL；符号链接拒绝；目录忽略或对既有目标报碰撞；仅 `ENOENT` 走删除/恢复）；
 * - 写盘全程走单条 `in-progress` WAL + 前像隔离 + `installExclusive`。
 */
export function applySinglePathWatcherEvent(
	options: SinglePathWatcherOptions,
): SinglePathWatcherResult {
	const repoRoot = path.resolve(options.repoRoot);
	const contentDir = path.resolve(options.contentDir);
	const sourceFull = path.resolve(options.sourceFilePath);
	const relFromContent = path.relative(contentDir, sourceFull);

	const escapesContentRoot =
		!relFromContent ||
		relFromContent === ".." ||
		relFromContent.startsWith(`..${path.sep}`) ||
		relFromContent.startsWith("../") ||
		path.isAbsolute(relFromContent);

	if (escapesContentRoot) {
		return {
			ok: false,
			action: "rejected",
			reason: "outside-content-root-or-ignored",
			conflicts: [],
		};
	}

	if (isIgnoredSystemFile(relFromContent)) {
		return {
			ok: true,
			action: "ignored",
			conflicts: [],
		};
	}

	const mappings = options.mappings ?? DEFAULT_CONTENT_MAPPINGS;
	const mapped = resolveMappingForSourceRelPath(relFromContent, mappings);
	if (!mapped) {
		return { ok: true, action: "ignored", conflicts: [] };
	}

	const relPath = mapped.destRelPath;
	const destFile = path.join(repoRoot, relPath);
	const manifestRelPath = normalizeRelPath(
		options.manifestRelPath ?? DEFAULT_MANIFEST_REL_PATH,
	);
	const manifestPath = path.join(repoRoot, manifestRelPath);
	const syncStateDir = getSyncStateDir(repoRoot, manifestPath);
	const stageDir = path.join(syncStateDir, "stage");
	const preimagesDir = path.join(syncStateDir, "preimages");
	const conflictsDir = path.join(syncStateDir, "conflicts");
	const git = options.git ?? createGitRepoAdapter(repoRoot);

	const lock = acquireOperationLock(repoRoot, manifestPath);
	if (!lock.ok) {
		return {
			ok: false,
			action: "rejected",
			relPath,
			reason: "file-locked",
			conflicts: [
				{
					relPath: lock.lockRelPath,
					reason: "file-locked",
					detail: lock.detail,
				},
			],
		};
	}

	try {
		const mappingTargets = mappings.map((m) => normalizeRelPath(m.destSubdir));
		const manifest = readMaterializationManifest(manifestPath);
		if (
			!manifest ||
			manifest.status === "skipped-no-source" ||
			!manifest.contentDir
		) {
			return {
				ok: false,
				action: "rejected",
				relPath,
				reason: "missing-active-manifest",
				conflicts: [],
			};
		}

		const currentHead = git.getHeadCommit();
		const headCheck = validateBaselineHead(
			manifest.baselineHead,
			currentHead,
			false,
		);
		if (!headCheck.ok) {
			return {
				ok: false,
				action: "rejected",
				relPath,
				reason: headCheck.reason,
				conflicts: [
					{
						relPath: manifestRelPath,
						reason: headCheck.reason,
						detail: headCheck.detail,
					},
				],
			};
		}
		const baselineHead = headCheck.baselineHead;

		if (!isSameResolvedPath(manifest.contentDir, contentDir)) {
			return {
				ok: false,
				action: "rejected",
				relPath,
				reason: "content-source-changed",
				conflicts: [
					{ relPath: manifestRelPath, reason: "content-source-changed" },
				],
			};
		}
		if (
			manifest.mappingTargets.length > 0 &&
			manifest.mappingTargets.join("|") !== mappingTargets.join("|")
		) {
			return {
				ok: false,
				action: "rejected",
				relPath,
				reason: "mapping-targets-changed",
				conflicts: [
					{ relPath: manifestRelPath, reason: "mapping-targets-changed" },
				],
			};
		}
		if (manifest.status === "in-progress") {
			return {
				ok: false,
				action: "rejected",
				relPath,
				reason: "manifest-in-progress",
				conflicts: [
					{ relPath: manifestRelPath, reason: "in-progress-mismatch" },
				],
			};
		}

		const stagedFiles = git.getStagedFiles();
		if (stagedFiles.has(relPath)) {
			return {
				ok: false,
				action: "rejected",
				relPath,
				reason: "staged-index-changed",
				conflicts: [{ relPath, reason: "staged-index-changed" }],
			};
		}

		const trackedFiles = git.getTrackedFiles();
		const worktreeModified = git.getWorktreeModifiedFiles();
		const writeManifest = options.writeManifestImpl ?? writeManifestAtomic;
		const { pendingOps: _oldPending, ...manifestBase } = manifest;
		let revision = manifest.revision ?? 0;
		const nextEntries: Record<string, MaterializedEntry> = {
			...manifest.entries,
		};
		const prior = nextEntries[relPath];

		if (hasSymlinkSegment(contentDir, sourceFull)) {
			return {
				ok: false,
				action: "rejected",
				relPath,
				reason: "symlink-not-supported",
				conflicts: [
					{
						relPath,
						reason: "symlink-not-supported",
						detail: "source path contains internal symbolic link segment",
					},
				],
			};
		}
		if (hasSymlinkSegment(repoRoot, destFile)) {
			return {
				ok: false,
				action: "rejected",
				relPath,
				reason: "symlink-not-supported",
				conflicts: [
					{
						relPath,
						reason: "symlink-not-supported",
						detail: "destination path contains internal symbolic link segment",
					},
				],
			};
		}

		let destStat: fs.Stats | null = null;
		try {
			destStat = lstatSafe(destFile);
		} catch (err) {
			const reason: SyncConflictReason = isLockError(err)
				? "file-locked"
				: "io-error";
			return {
				ok: false,
				action: "rejected",
				relPath,
				reason,
				conflicts: [
					{
						relPath,
						reason,
						detail: err instanceof Error ? err.message : String(err),
					},
				],
			};
		}
		const destExists = destStat !== null;
		if (
			destStat !== null &&
			(destStat.isDirectory() || destStat.isSymbolicLink())
		) {
			const reason: SyncConflictReason = destStat.isSymbolicLink()
				? "symlink-not-supported"
				: "directory-collision";
			return {
				ok: false,
				action: "rejected",
				relPath,
				reason,
				conflicts: [{ relPath, reason }],
			};
		}

		// 入口先复核真实源状态（禁止盲信可能滞后/乱序的 eventKind）
		let sourceStat: fs.Stats | null = null;
		try {
			sourceStat = lstatSafe(sourceFull);
		} catch (err) {
			const reason: SyncConflictReason = isLockError(err)
				? "file-locked"
				: "io-error";
			return {
				ok: false,
				action: "rejected",
				relPath,
				reason,
				conflicts: [
					{
						relPath,
						reason,
						detail: err instanceof Error ? err.message : String(err),
					},
				],
			};
		}

		if (sourceStat !== null) {
			if (sourceStat.isSymbolicLink()) {
				return {
					ok: false,
					action: "rejected",
					relPath,
					reason: "symlink-not-supported",
					conflicts: [
						{
							relPath,
							reason: "symlink-not-supported",
							detail: "source symbolic link rejected",
						},
					],
				};
			}
			if (sourceStat.isDirectory()) {
				if (destExists) {
					return {
						ok: false,
						action: "rejected",
						relPath,
						reason: "directory-collision",
						conflicts: [
							{
								relPath,
								reason: "directory-collision",
								detail: "source is directory while destination file exists",
							},
						],
					};
				}
				return { ok: true, action: "ignored", relPath, conflicts: [] };
			}
			if (!sourceStat.isFile()) {
				return { ok: true, action: "ignored", relPath, conflicts: [] };
			}

			// 普通文件（含收到滞后 unlink 但源实际存在的情形）：先流式暂存算 stagedSha256 再走受管更新
			const runToken = buildRunToken();
			const primaryStagePath = buildStagePath(stageDir, runToken, 1);
			let activeStagePath: string | null = primaryStagePath;
			try {
				const staged = stageCopyWithSha256(sourceFull, primaryStagePath);
				const stagedSha256 = staged.stagedSha256;
				const diskHash = destExists ? sha256File(destFile) : null;
				let origin: MaterializedOrigin;

				if (prior) {
					if (prior.origin === "deleted-preset") {
						if (destExists) {
							return {
								ok: false,
								action: "rejected",
								relPath,
								reason: "unexpected-file-at-deleted-preset",
								conflicts: [
									{ relPath, reason: "unexpected-file-at-deleted-preset" },
								],
							};
						}
						origin = "overwritten-tracked";
					} else {
						if (
							destExists &&
							prior.materializedSha256 !== null &&
							diskHash !== prior.materializedSha256
						) {
							return {
								ok: false,
								action: "rejected",
								relPath,
								reason: "modified-shadow",
								conflicts: [{ relPath, reason: "modified-shadow" }],
							};
						}
						origin = prior.origin;
					}
				} else if (destExists) {
					if (!trackedFiles.has(relPath)) {
						return {
							ok: false,
							action: "rejected",
							relPath,
							reason: "unknown-untracked-file",
							conflicts: [{ relPath, reason: "unknown-untracked-file" }],
						};
					}
					if (worktreeModified.has(relPath)) {
						return {
							ok: false,
							action: "rejected",
							relPath,
							reason: "dirty-tracked-file",
							conflicts: [{ relPath, reason: "dirty-tracked-file" }],
						};
					}
					origin = "overwritten-tracked";
				} else if (worktreeModified.has(relPath)) {
					return {
						ok: false,
						action: "rejected",
						relPath,
						reason: "dirty-tracked-file",
						conflicts: [{ relPath, reason: "dirty-tracked-file" }],
					};
				} else {
					origin = trackedFiles.has(relPath)
						? "overwritten-tracked"
						: "created";
				}

				// 同内容 skipped-identical 免写 WAL；若已在清单登记匹配则零写盘返回
				if (destExists && diskHash === stagedSha256) {
					if (
						prior &&
						prior.origin === origin &&
						prior.materializedSha256 === stagedSha256
					) {
						return {
							ok: true,
							action: "skipped-identical",
							relPath,
							conflicts: [],
						};
					}
					nextEntries[relPath] = {
						relPath,
						origin,
						materializedSha256: stagedSha256,
					};
					revision += 1;
					writeManifest(manifestPath, {
						...manifestBase,
						version: 2,
						status: "committed",
						revision,
						operation: "sync",
						updatedAt: new Date().toISOString(),
						baselineHead,
						entries: nextEntries,
					});
					return {
						ok: true,
						action: "skipped-identical",
						relPath,
						conflicts: [],
					};
				}

				const createdDirsSet = new Set<string>(manifest.createdDirs);
				collectMissingAncestors(repoRoot, destFile, createdDirsSet);
				const nextCreatedDirs = Array.from(createdDirsSet).sort(
					(a, b) => b.split("/").length - a.split("/").length,
				);
				const preimageRelPath = destExists
					? buildPreimageRelPath(repoRoot, preimagesDir, runToken, 1, relPath)
					: undefined;
				const plannedOp: MaterializationPlannedOp = {
					relPath,
					op: "copy",
					origin,
					priorSha256: diskHash,
					targetSha256: stagedSha256,
					...(preimageRelPath ? { preimageRelPath } : {}),
				};

				const writeWatcherWal = () => {
					revision += 1;
					writeManifest(manifestPath, {
						...manifestBase,
						version: 2,
						status: "in-progress",
						revision,
						operation: "sync",
						updatedAt: new Date().toISOString(),
						baselineHead,
						pendingOps: [plannedOp],
						createdDirs: nextCreatedDirs,
					});
				};
				writeWatcherWal();

				let effectiveSrcStat = staged.srcStat;
				if (options.copyFileImpl) {
					const hookStagePath = buildStagePath(stageDir, runToken, 2);
					const hookStaged = stageCopyWithSha256(
						sourceFull,
						hookStagePath,
						options.copyFileImpl,
						relPath,
					);
					if (hookStaged.stagedSha256 !== stagedSha256) {
						safeUnlink(hookStagePath);
						return {
							ok: false,
							action: "rejected",
							relPath,
							reason: "source-changed-during-sync",
							conflicts: [
								{
									relPath,
									reason: "source-changed-during-sync",
									detail: `expected=${stagedSha256}, staged=${hookStaged.stagedSha256}`,
								},
							],
						};
					}
					safeUnlink(primaryStagePath);
					activeStagePath = hookStagePath;
					effectiveSrcStat = hookStaged.srcStat;
				}

				const copyRes = executeProtectedCopy({
					repoRoot,
					relPath,
					destFile,
					stagePath: activeStagePath,
					stagedSha256,
					srcStat: effectiveSrcStat,
					origin,
					hadPriorEntry: Boolean(prior),
					priorOrigin: prior?.origin,
					priorSha256: diskHash,
					preimagePath: preimageRelPath
						? path.join(repoRoot, preimageRelPath)
						: null,
					expectedHead: baselineHead,
					git,
					conflictsDir,
					onFallbackPreimageRelPath: (fallbackRel) => {
						plannedOp.preimageRelPath = fallbackRel;
						writeWatcherWal();
					},
				});
				activeStagePath = null;

				if (!copyRes.ok) {
					if (copyRes.conflictBackupRelPath) {
						plannedOp.conflictBackupRelPath = copyRes.conflictBackupRelPath;
						writeWatcherWal();
						if (copyRes.pendingPreimageCleanupPath) {
							safeUnlink(copyRes.pendingPreimageCleanupPath);
						}
					}
					return {
						ok: false,
						action: "rejected",
						relPath,
						reason: copyRes.syncReason,
						conflicts: [
							{
								relPath,
								reason: copyRes.syncReason,
								...(copyRes.detail ? { detail: copyRes.detail } : {}),
							},
						],
					};
				}

				nextEntries[relPath] = {
					relPath,
					origin,
					materializedSha256: stagedSha256,
				};
				revision += 1;
				writeManifest(manifestPath, {
					...manifestBase,
					version: 2,
					status: "committed",
					revision,
					operation: "sync",
					updatedAt: new Date().toISOString(),
					baselineHead,
					entries: nextEntries,
					createdDirs: nextCreatedDirs,
				});
				return { ok: true, action: "copied", relPath, conflicts: [] };
			} catch (err) {
				const reason: SyncConflictReason = isLockError(err)
					? "file-locked"
					: "io-error";
				return {
					ok: false,
					action: "rejected",
					relPath,
					reason,
					conflicts: [
						{
							relPath,
							reason,
							detail: err instanceof Error ? err.message : String(err),
						},
					],
				};
			} finally {
				if (activeStagePath) safeUnlink(activeStagePath);
				safeUnlink(primaryStagePath);
			}
		}

		// 仅当源真实 ENOENT 时走受管删除 / 恢复流程
		if (!prior || prior.origin === "deleted-preset") {
			return { ok: true, action: "ignored", relPath, conflicts: [] };
		}

		try {
			const diskHash = destExists ? sha256File(destFile) : null;
			if (
				destExists &&
				prior.materializedSha256 !== null &&
				diskHash !== prior.materializedSha256
			) {
				return {
					ok: false,
					action: "rejected",
					relPath,
					reason: "modified-shadow",
					conflicts: [{ relPath, reason: "modified-shadow" }],
				};
			}

			const inCleanable = isInCleanableScope(
				mapped.mapping,
				path.join(contentDir, mapped.mapping.srcSubdir),
				mapped.relInside,
				false,
			);
			const runToken = buildRunToken();
			const preimageRelPath = destExists
				? buildPreimageRelPath(repoRoot, preimagesDir, runToken, 1, relPath)
				: undefined;

			if (prior.origin === "created") {
				const plannedOp: MaterializationPlannedOp = {
					relPath,
					op: "remove-created",
					origin: "created",
					priorSha256: diskHash,
					targetSha256: null,
					...(preimageRelPath ? { preimageRelPath } : {}),
				};
				const writeWal = () => {
					revision += 1;
					writeManifest(manifestPath, {
						...manifestBase,
						version: 2,
						status: "in-progress",
						revision,
						operation: "sync",
						updatedAt: new Date().toISOString(),
						baselineHead,
						pendingOps: [plannedOp],
					});
				};
				writeWal();

				if (destExists) {
					const rmRes = executeProtectedRemove({
						repoRoot,
						relPath,
						destFile,
						hadPriorEntry: true,
						priorSha256: diskHash,
						preimagePath: preimageRelPath
							? path.join(repoRoot, preimageRelPath)
							: null,
						expectedHead: baselineHead,
						git,
						conflictsDir,
						onFallbackPreimageRelPath: (fallbackRel) => {
							plannedOp.preimageRelPath = fallbackRel;
							writeWal();
						},
					});
					if (!rmRes.ok) {
						if (rmRes.conflictBackupRelPath) {
							plannedOp.conflictBackupRelPath = rmRes.conflictBackupRelPath;
							writeWal();
							if (rmRes.pendingPreimageCleanupPath) {
								safeUnlink(rmRes.pendingPreimageCleanupPath);
							}
						}
						return {
							ok: false,
							action: "rejected",
							relPath,
							reason: rmRes.syncReason,
							conflicts: [
								{
									relPath,
									reason: rmRes.syncReason,
									...(rmRes.detail ? { detail: rmRes.detail } : {}),
								},
							],
						};
					}
				}

				delete nextEntries[relPath];
				revision += 1;
				writeManifest(manifestPath, {
					...manifestBase,
					version: 2,
					status: "committed",
					revision,
					operation: "sync",
					updatedAt: new Date().toISOString(),
					baselineHead,
					entries: nextEntries,
				});
				return { ok: true, action: "removed-created", relPath, conflicts: [] };
			}

			if (inCleanable) {
				const plannedOp: MaterializationPlannedOp = {
					relPath,
					op: "delete-preset",
					origin: "deleted-preset",
					priorSha256: diskHash,
					targetSha256: null,
					...(preimageRelPath ? { preimageRelPath } : {}),
				};
				const writeWal = () => {
					revision += 1;
					writeManifest(manifestPath, {
						...manifestBase,
						version: 2,
						status: "in-progress",
						revision,
						operation: "sync",
						updatedAt: new Date().toISOString(),
						baselineHead,
						pendingOps: [plannedOp],
					});
				};
				writeWal();

				if (destExists) {
					const rmRes = executeProtectedRemove({
						repoRoot,
						relPath,
						destFile,
						hadPriorEntry: true,
						priorSha256: diskHash,
						preimagePath: preimageRelPath
							? path.join(repoRoot, preimageRelPath)
							: null,
						expectedHead: baselineHead,
						git,
						conflictsDir,
						onFallbackPreimageRelPath: (fallbackRel) => {
							plannedOp.preimageRelPath = fallbackRel;
							writeWal();
						},
					});
					if (!rmRes.ok) {
						if (rmRes.conflictBackupRelPath) {
							plannedOp.conflictBackupRelPath = rmRes.conflictBackupRelPath;
							writeWal();
							if (rmRes.pendingPreimageCleanupPath) {
								safeUnlink(rmRes.pendingPreimageCleanupPath);
							}
						}
						return {
							ok: false,
							action: "rejected",
							relPath,
							reason: rmRes.syncReason,
							conflicts: [
								{
									relPath,
									reason: rmRes.syncReason,
									...(rmRes.detail ? { detail: rmRes.detail } : {}),
								},
							],
						};
					}
				}

				nextEntries[relPath] = {
					relPath,
					origin: "deleted-preset",
					materializedSha256: null,
				};
				revision += 1;
				writeManifest(manifestPath, {
					...manifestBase,
					version: 2,
					status: "committed",
					revision,
					operation: "sync",
					updatedAt: new Date().toISOString(),
					baselineHead,
					entries: nextEntries,
				});
				return { ok: true, action: "deleted-preset", relPath, conflicts: [] };
			}

			// 非 cleanable（如 src/config/*）删源：校验 HEAD 哈希 -> WAL -> 前像隔离 + 独占恢复
			const targetHeadSha = git.getHeadFileSha256(relPath);
			if (targetHeadSha === null) {
				return {
					ok: false,
					action: "rejected",
					relPath,
					reason: "io-error",
					conflicts: [
						{
							relPath,
							reason: "io-error",
							detail: "HEAD object unavailable for worktree restore",
						},
					],
				};
			}
			const plannedOp: MaterializationPlannedOp = {
				relPath,
				op: "restore-worktree-tracked",
				origin: "overwritten-tracked",
				priorSha256: diskHash,
				targetSha256: targetHeadSha,
				...(preimageRelPath ? { preimageRelPath } : {}),
			};
			const writeWal = () => {
				revision += 1;
				writeManifest(manifestPath, {
					...manifestBase,
					version: 2,
					status: "in-progress",
					revision,
					operation: "sync",
					updatedAt: new Date().toISOString(),
					baselineHead,
					pendingOps: [plannedOp],
				});
			};
			writeWal();

			const stagePath = buildStagePath(stageDir, runToken, 1);
			const restoreRes = executeProtectedRestore({
				repoRoot,
				relPath,
				destFile,
				stagePath,
				origin: "overwritten-tracked",
				priorSha256: diskHash,
				targetHeadSha,
				preimagePath: preimageRelPath
					? path.join(repoRoot, preimageRelPath)
					: null,
				expectedHead: baselineHead,
				git,
				conflictsDir,
				onFallbackPreimageRelPath: (fallbackRel) => {
					plannedOp.preimageRelPath = fallbackRel;
					writeWal();
				},
			});
			if (!restoreRes.ok) {
				if (restoreRes.conflictBackupRelPath) {
					plannedOp.conflictBackupRelPath = restoreRes.conflictBackupRelPath;
					writeWal();
					if (restoreRes.pendingPreimageCleanupPath) {
						safeUnlink(restoreRes.pendingPreimageCleanupPath);
					}
				}
				return {
					ok: false,
					action: "rejected",
					relPath,
					reason: restoreRes.syncReason,
					conflicts: [
						{
							relPath,
							reason: restoreRes.syncReason,
							...(restoreRes.detail ? { detail: restoreRes.detail } : {}),
						},
					],
				};
			}

			delete nextEntries[relPath];
			revision += 1;
			writeManifest(manifestPath, {
				...manifestBase,
				version: 2,
				status: "committed",
				revision,
				operation: "sync",
				updatedAt: new Date().toISOString(),
				baselineHead,
				entries: nextEntries,
			});
			return { ok: true, action: "restored-tracked", relPath, conflicts: [] };
		} catch (err) {
			const reason: SyncConflictReason = isLockError(err)
				? "file-locked"
				: "io-error";
			return {
				ok: false,
				action: "rejected",
				relPath,
				reason,
				conflicts: [
					{
						relPath,
						reason,
						detail: err instanceof Error ? err.message : String(err),
					},
				],
			};
		}
	} finally {
		lock.release();
	}
}
