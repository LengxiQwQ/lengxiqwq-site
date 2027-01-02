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

export type ReclaimGateState =
	| "active"
	| "stale"
	| "corrupt"
	| "empty"
	| "unexpected-entries"
	| "invalid-type";

export interface LockConflictDiagnostics {
	lockState?: OperationLockState;
	staleLock?: OperationLockPayload;
	corruptSha256?: string;
	activePid?: number;
	reclaimLockState?: OperationLockState;
	reclaimStaleLock?: OperationLockPayload;
	reclaimCorruptSha256?: string;
	reclaimGateState?: ReclaimGateState;
	reclaimGateOwner?: OperationLockPayload;
	reclaimGateCorruptSha256?: string;
}

export interface SyncConflict extends LockConflictDiagnostics {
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

export interface ResetConflict extends LockConflictDiagnostics {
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
	/** 仅测试注入目标落位 installExclusive 钩子（用于确定性在目标安装阶段注入 EBUSY / 并发错误） */
	destInstallOptions?: InstallExclusiveOptions;
	/** 仅测试注入清单落盘钩子（用于跨平台确定性模拟清单锁/I/O 失败） */
	writeManifestImpl?: (
		manifestPath: string,
		manifest: ContentMaterializationManifest,
	) => void;
	/** 由外层 `withOperationLock` 传入的活跃不可伪造锁句柄（复用同一把锁，无效时直接拒绝） */
	heldLock?: OperationLockGrant;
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
	/** 仅测试注入 hardlink 钩子（用于确定性模拟建锁回退路径） */
	linkSyncImpl?: (existingPath: string, newPath: string) => void;
	/** 仅测试注入进程存活判定（用于确定性模拟活锁/死锁与三方交错） */
	isPidAliveImpl?: (pid: number) => boolean;
	/** 仅测试注入当前调用方模拟 PID（默认 process.pid） */
	ownerPid?: number;
	/** 仅测试注入：在硬链接回退路径 openSync("wx") 建出 0 字节 op.lock 后、writeSync 写入身份前触发 */
	afterFallbackOpenBeforeWriteImpl?: () => void;
	/** 仅测试注入：在硬链接回退路径遇原子目录互斥门冲突或残留恢复锁返回 reclaim-busy 前触发 */
	gateConflictImpl?: () => void;
}

export interface ReturnCapturedPreimageResult {
	returnedToDest: boolean;
	conflictBackupPath: string | null;
	pendingPreimageCleanupPath: string | null;
}

export interface OperationLockPayload {
	pid: number;
	token: string;
	startedAt: string;
}

export type OperationLockState =
	| "active"
	| "stale"
	| "corrupt"
	| "reclaim-busy";

export type OperationLockAcquireResult =
	| {
			ok: true;
			lockPath: string;
			lockRelPath: string;
			token: string;
			release: () => void;
	  }
	| {
			ok: false;
			reason: "operation-locked";
			lockPath: string;
			lockRelPath: string;
			lockState: OperationLockState;
			staleLock?: OperationLockPayload;
			corruptSha256?: string;
			activePid?: number;
			reclaimLockState?: OperationLockState;
			reclaimStaleLock?: OperationLockPayload;
			reclaimCorruptSha256?: string;
			reclaimGateState?: ReclaimGateState;
			reclaimGateOwner?: OperationLockPayload;
			reclaimGateCorruptSha256?: string;
			detail: string;
	  };

export type StaleLockRecoveryTarget =
	| {
			mode: "dead-pid";
			expectedPid: number;
			expectedToken: string;
	  }
	| {
			mode: "corrupt-confirmed";
			expectedCorruptSha256: string;
	  };

export type StaleReclaimGateRecoveryTarget =
	| {
			mode: "dead-pid";
			expectedPid: number;
			expectedToken: string;
	  }
	| {
			mode: "corrupt-confirmed";
			expectedSha256: string;
	  }
	| {
			mode: "empty-gate-confirmed";
	  };

export interface RecoverStaleReclaimGateOptions {
	/** 仅测试注入进程存活判定 */
	isPidAliveImpl?: (pid: number) => boolean;
	/** 仅测试注入：在首次核验 op.lock.reclaim.gate 后、二次复核与移除前触发 */
	beforeUnlinkGateImpl?: () => void;
}

export type RecoverStaleReclaimGateFailureReason =
	| "gate-not-found"
	| "gate-active"
	| "gate-mismatch"
	| "corrupt-hash-mismatch"
	| "gate-unexpected-entries"
	| "gate-invalid-type"
	| "symlink-not-supported"
	| "invalid-target"
	| "io-error";

export type RecoverStaleReclaimGateResult =
	| {
			ok: true;
			gatePath: string;
			gateRelPath: string;
			recoveredMode: "dead-pid" | "corrupt-confirmed" | "empty-gate-confirmed";
	  }
	| {
			ok: false;
			reason: RecoverStaleReclaimGateFailureReason;
			gatePath: string;
			gateRelPath: string;
			gateState?: ReclaimGateState;
			gateOwner?: OperationLockPayload;
			gateCorruptSha256?: string;
			unexpectedEntries?: string[];
			detail: string;
	  };

export interface RecoverStaleLockOptions {
	/** 仅测试注入 hardlink 钩子 */
	linkSyncImpl?: (existingPath: string, newPath: string) => void;
	/** 仅测试注入进程存活判定 */
	isPidAliveImpl?: (pid: number) => boolean;
	/** 仅测试注入当前调用方模拟 PID（默认 process.pid） */
	ownerPid?: number;
	/** 仅测试注入：在持有 op.lock.reclaim 后、读取目标锁前触发（用于三方交错测试） */
	beforeReadTargetLockImpl?: () => void;
	/** 仅测试注入：在读取目标锁后、执行 unlinkSync 前触发（用于三方交错测试） */
	beforeUnlinkTargetLockImpl?: () => void;
	/** 仅测试注入：在 unlinkSync 目标锁后、释放 op.lock.reclaim 前触发（用于三方交错测试） */
	afterUnlinkTargetLockImpl?: () => void;
}

export type RecoverStaleLockFailureReason =
	| "reclaim-locked"
	| "lock-not-found"
	| "lock-active"
	| "lock-mismatch"
	| "corrupt-hash-mismatch"
	| "invalid-target"
	| "io-error";

export type RecoverStaleLockResult =
	| {
			ok: true;
			lockPath: string;
			lockRelPath: string;
			reclaimLockPath: string;
			reclaimLockRelPath: string;
			recoveredMode: "dead-pid" | "corrupt-confirmed";
	  }
	| {
			ok: false;
			reason: RecoverStaleLockFailureReason;
			lockPath: string;
			lockRelPath: string;
			reclaimLockPath: string;
			reclaimLockRelPath: string;
			reclaimLockState?: OperationLockState;
			reclaimStaleLock?: OperationLockPayload;
			reclaimCorruptSha256?: string;
			reclaimGateState?: ReclaimGateState;
			reclaimGateOwner?: OperationLockPayload;
			reclaimGateCorruptSha256?: string;
			currentLockState?: OperationLockState;
			currentLock?: OperationLockPayload;
			currentCorruptSha256?: string;
			detail: string;
	  };

const OPERATION_LOCK_GRANT_BRAND: unique symbol = Symbol("OperationLockGrant");

export interface OperationLockGrant {
	readonly [OPERATION_LOCK_GRANT_BRAND]: true;
	readonly lockPath: string;
	readonly lockRelPath: string;
	isActive(): boolean;
}

export type WithOperationLockResult<T> =
	| {
			ok: true;
			value: T;
			lockPath: string;
			lockRelPath: string;
	  }
	| {
			ok: false;
			reason: "operation-locked";
			lockPath: string;
			lockRelPath: string;
			lockState: OperationLockState;
			staleLock?: OperationLockPayload;
			corruptSha256?: string;
			activePid?: number;
			reclaimLockState?: OperationLockState;
			reclaimStaleLock?: OperationLockPayload;
			reclaimCorruptSha256?: string;
			reclaimGateState?: ReclaimGateState;
			reclaimGateOwner?: OperationLockPayload;
			reclaimGateCorruptSha256?: string;
			detail: string;
	  };

const validLockGrants = new WeakSet<OperationLockGrant>();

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
			parsed.pid <= 0 ||
			typeof parsed.token !== "string" ||
			parsed.token.length === 0
		) {
			return null;
		}
		return {
			pid: parsed.pid,
			token: parsed.token,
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

function isPidDead(
	pid: number,
	isPidAliveImpl?: (pid: number) => boolean,
): boolean {
	if (isPidAliveImpl) {
		return !isPidAliveImpl(pid);
	}
	return isPidDeadEsrch(pid);
}

function resolveLockOwnerPid(ownerPid?: number): number {
	if (
		typeof ownerPid === "number" &&
		Number.isInteger(ownerPid) &&
		ownerPid > 0
	) {
		return ownerPid;
	}
	return process.pid;
}

function createVerifiedLockReleaser(
	lockPath: string,
	expectedPid: number,
	expectedToken: string,
): () => void {
	let released = false;
	return () => {
		if (released) return;
		released = true;
		try {
			if (!fs.existsSync(lockPath)) return;
			const currentRaw = fs.readFileSync(lockPath, "utf8");
			const current = parseOperationLock(currentRaw);
			if (
				current &&
				current.token === expectedToken &&
				current.pid === expectedPid
			) {
				fs.unlinkSync(lockPath);
			}
		} catch {}
	};
}

const RECLAIM_GATE_DIR_NAME = "op.lock.reclaim.gate";
const RECLAIM_GATE_OWNER_FILE = "owner.json";

type ReclaimGateAcquireResult =
	| {
			ok: true;
			gatePath: string;
			release: () => void;
	  }
	| {
			ok: false;
			kind: "gate-busy" | "fatal";
			gatePath: string;
			error: unknown;
	  };

function acquireReclaimGate(
	syncStateDir: string,
	ownerPid: number,
	token: string,
): ReclaimGateAcquireResult {
	const gatePath = path.join(syncStateDir, RECLAIM_GATE_DIR_NAME);
	const ownerJsonPath = path.join(gatePath, RECLAIM_GATE_OWNER_FILE);
	try {
		fs.mkdirSync(gatePath);
	} catch (err) {
		const code = (err as NodeJS.ErrnoException | null | undefined)?.code;
		if (code === "EEXIST") {
			// 绝不自动强删残留 op.lock.reclaim.gate，遇冲突直接 fail-closed
			return { ok: false, kind: "gate-busy", gatePath, error: err };
		}
		return { ok: false, kind: "fatal", gatePath, error: err };
	}

	// 尽力写入 owner.json 仅作诊断；若写入失败立即移除残留 owner.json，防止释放时 rmdirSync 抛 ENOTEMPTY
	const ownerPayload: OperationLockPayload = {
		pid: ownerPid,
		token,
		startedAt: new Date().toISOString(),
	};
	const ownerPayloadText = `${JSON.stringify(ownerPayload)}\n`;
	let ownerFd: number | null = null;
	try {
		ownerFd = fs.openSync(ownerJsonPath, "wx");
		fs.writeSync(ownerFd, ownerPayloadText, 0, "utf8");
		fs.closeSync(ownerFd);
		ownerFd = null;
	} catch {
		if (ownerFd !== null) {
			try {
				fs.closeSync(ownerFd);
			} catch {}
			ownerFd = null;
		}
		safeUnlink(ownerJsonPath);
	}

	let released = false;
	const release = () => {
		if (released) return;
		released = true;
		try {
			const ownerStat = lstatSafe(ownerJsonPath);
			if (ownerStat?.isFile()) {
				const raw = fs.readFileSync(ownerJsonPath, "utf8");
				const parsed = parseOperationLock(raw);
				if (parsed && parsed.pid === ownerPid && parsed.token === token) {
					fs.unlinkSync(ownerJsonPath);
				} else {
					// owner.json 归属不匹配，严禁误删他人目录门
					return;
				}
			}
		} catch {}
		try {
			fs.rmdirSync(gatePath);
		} catch {}
	};

	return { ok: true, gatePath, release };
}

type InspectedReclaimGate =
	| { status: "missing" }
	| { status: "read-error"; error: unknown }
	| { status: "invalid-type"; detail: string; isSymlink: boolean }
	| { status: "unexpected-entries"; entries: string[] }
	| { status: "empty" }
	| { status: "corrupt"; corruptSha256: string }
	| { status: "stale"; payload: OperationLockPayload }
	| { status: "active"; payload: OperationLockPayload };

function inspectReclaimGateReadOnly(
	repoRoot: string,
	gatePath: string,
	isPidAliveImpl?: (pid: number) => boolean,
): InspectedReclaimGate {
	try {
		if (hasSymlinkSegment(repoRoot, gatePath)) {
			return {
				status: "invalid-type",
				detail: "op.lock.reclaim.gate or an ancestor path is a symbolic link",
				isSymlink: true,
			};
		}
		const st = lstatSafe(gatePath);
		if (!st) {
			return { status: "missing" };
		}
		if (st.isSymbolicLink()) {
			return {
				status: "invalid-type",
				detail: "op.lock.reclaim.gate is a symbolic link",
				isSymlink: true,
			};
		}
		if (!st.isDirectory()) {
			return {
				status: "invalid-type",
				detail: "op.lock.reclaim.gate is not a directory",
				isSymlink: false,
			};
		}
	} catch (err) {
		return { status: "read-error", error: err };
	}

	let entries: string[];
	try {
		entries = fs.readdirSync(gatePath);
	} catch (err) {
		if ((err as NodeJS.ErrnoException | null | undefined)?.code === "ENOENT") {
			return { status: "missing" };
		}
		return { status: "read-error", error: err };
	}

	if (entries.length === 0) {
		return { status: "empty" };
	}

	const unexpected = entries.filter((name) => name !== RECLAIM_GATE_OWNER_FILE);
	if (unexpected.length > 0) {
		return { status: "unexpected-entries", entries: unexpected };
	}

	const ownerJsonPath = path.join(gatePath, RECLAIM_GATE_OWNER_FILE);
	try {
		const ownerStat = lstatSafe(ownerJsonPath);
		if (!ownerStat) {
			return lstatSafe(gatePath) === null
				? { status: "missing" }
				: { status: "empty" };
		}
		if (ownerStat.isSymbolicLink()) {
			return {
				status: "invalid-type",
				detail: "op.lock.reclaim.gate/owner.json is a symbolic link",
				isSymlink: true,
			};
		}
		if (!ownerStat.isFile()) {
			return {
				status: "unexpected-entries",
				entries: [RECLAIM_GATE_OWNER_FILE],
			};
		}
	} catch (err) {
		return { status: "read-error", error: err };
	}

	let rawBuf: Buffer;
	try {
		rawBuf = fs.readFileSync(ownerJsonPath);
	} catch (err) {
		if ((err as NodeJS.ErrnoException | null | undefined)?.code === "ENOENT") {
			return lstatSafe(gatePath) === null
				? { status: "missing" }
				: { status: "empty" };
		}
		return { status: "read-error", error: err };
	}

	const payload = parseOperationLock(rawBuf.toString("utf8"));
	if (!payload) {
		const corruptSha256 = crypto
			.createHash("sha256")
			.update(rawBuf)
			.digest("hex");
		return { status: "corrupt", corruptSha256 };
	}

	if (isPidDead(payload.pid, isPidAliveImpl)) {
		return { status: "stale", payload };
	}

	return { status: "active", payload };
}

function extractGateDiagnosticFields(gateInspected?: InspectedReclaimGate): {
	reclaimGateState?: ReclaimGateState;
	reclaimGateOwner?: OperationLockPayload;
	reclaimGateCorruptSha256?: string;
} {
	if (!gateInspected) return {};
	if (gateInspected.status === "active" || gateInspected.status === "stale") {
		return {
			reclaimGateState: gateInspected.status,
			reclaimGateOwner: gateInspected.payload,
		};
	}
	if (gateInspected.status === "corrupt") {
		return {
			reclaimGateState: "corrupt",
			reclaimGateCorruptSha256: gateInspected.corruptSha256,
		};
	}
	if (
		gateInspected.status === "empty" ||
		gateInspected.status === "unexpected-entries" ||
		gateInspected.status === "invalid-type"
	) {
		return {
			reclaimGateState: gateInspected.status,
		};
	}
	return {};
}

function buildGateBlockedDetail(
	gateInspected: InspectedReclaimGate,
	reclaimInspected: InspectedLockFile,
	caller:
		| "acquireOperationLock"
		| "recoverStaleOperationLock"
		| "recoverStaleReclaimLock",
): string {
	const hasResidualReclaim =
		reclaimInspected.status === "stale" ||
		reclaimInspected.status === "corrupt";
	const followUpHint = hasResidualReclaim
		? caller === "recoverStaleReclaimLock"
			? ", then retry recoverStaleReclaimLock"
			: ", then clear op.lock.reclaim via recoverStaleReclaimLock"
		: "";

	if (gateInspected.status === "stale") {
		return `blocked by stale op.lock.reclaim.gate (pid=${gateInspected.payload.pid}, token=${gateInspected.payload.token}); confirm via recoverStaleReclaimGate({ mode: "dead-pid", expectedPid: ${gateInspected.payload.pid}, expectedToken: "${gateInspected.payload.token}" }) first${followUpHint}`;
	}
	if (gateInspected.status === "corrupt") {
		return `blocked by corrupt op.lock.reclaim.gate/owner.json (sha256=${gateInspected.corruptSha256}); confirm via recoverStaleReclaimGate({ mode: "corrupt-confirmed", expectedSha256: "${gateInspected.corruptSha256}" }) first${followUpHint}`;
	}
	if (gateInspected.status === "empty") {
		return `blocked by empty op.lock.reclaim.gate directory; confirm via recoverStaleReclaimGate({ mode: "empty-gate-confirmed" }) first${followUpHint}`;
	}
	if (gateInspected.status === "active") {
		return `blocked by active op.lock.reclaim.gate held by process pid=${gateInspected.payload.pid}; wait for the active recovery/publish operation to complete`;
	}
	if (gateInspected.status === "unexpected-entries") {
		return `blocked by op.lock.reclaim.gate containing unexpected entries (${gateInspected.entries.join(", ")}); inspect manually before using recoverStaleReclaimGate`;
	}
	if (gateInspected.status === "invalid-type") {
		return `blocked by invalid op.lock.reclaim.gate (${gateInspected.detail}); inspect manually`;
	}
	return `blocked by op.lock.reclaim.gate (mutex gate busy); wait or inspect op.lock.reclaim.gate and confirm via recoverStaleReclaimGate if stale${followUpHint}`;
}

interface PublishLockOptions {
	repoRoot?: string;
	linkSyncImpl?: (existingPath: string, newPath: string) => void;
	isPrimaryOpLock?: boolean;
	isPidAliveImpl?: (pid: number) => boolean;
	afterFallbackOpenBeforeWriteImpl?: () => void;
	gateConflictImpl?: () => void;
}

type PublishLockResult =
	| { ok: true }
	| { ok: false; kind: "lock-exists"; error: unknown }
	| {
			ok: false;
			kind: "reclaim-busy";
			error: unknown;
			reclaimLockState?: OperationLockState;
			reclaimStaleLock?: OperationLockPayload;
			reclaimCorruptSha256?: string;
			reclaimGateState?: ReclaimGateState;
			reclaimGateOwner?: OperationLockPayload;
			reclaimGateCorruptSha256?: string;
			detail: string;
	  }
	| {
			ok: false;
			kind: "verification-failed";
			inspected: InspectedLockFile;
			detail: string;
	  }
	| { ok: false; kind: "fatal"; error: unknown };

function buildReclaimBusyDiagnostics(
	reclaimInspected: InspectedLockFile,
	defaultDetail: string,
	gateInspected?: InspectedReclaimGate,
): {
	reclaimLockState?: OperationLockState;
	reclaimStaleLock?: OperationLockPayload;
	reclaimCorruptSha256?: string;
	reclaimGateState?: ReclaimGateState;
	reclaimGateOwner?: OperationLockPayload;
	reclaimGateCorruptSha256?: string;
	detail: string;
} {
	const gateFields = extractGateDiagnosticFields(gateInspected);
	const reclaimFields: {
		reclaimLockState?: OperationLockState;
		reclaimStaleLock?: OperationLockPayload;
		reclaimCorruptSha256?: string;
	} =
		reclaimInspected.status === "corrupt"
			? {
					reclaimLockState: "corrupt",
					reclaimCorruptSha256: reclaimInspected.corruptSha256,
				}
			: reclaimInspected.status === "stale"
				? {
						reclaimLockState: "stale",
						reclaimStaleLock: reclaimInspected.payload,
					}
				: reclaimInspected.status === "active"
					? { reclaimLockState: "active" }
					: {};

	if (gateInspected) {
		return {
			...reclaimFields,
			...gateFields,
			detail: `${buildGateBlockedDetail(gateInspected, reclaimInspected, "acquireOperationLock")}; fallback op.lock publish refused`,
		};
	}

	if (reclaimInspected.status === "corrupt") {
		return {
			...reclaimFields,
			detail: `reclaim lock exists with corrupt payload (sha256=${reclaimInspected.corruptSha256}); fallback op.lock publish refused`,
		};
	}
	if (reclaimInspected.status === "stale") {
		return {
			...reclaimFields,
			detail: `stale reclaim lock left by dead process pid=${reclaimInspected.payload.pid}, token=${reclaimInspected.payload.token}; fallback op.lock publish refused`,
		};
	}
	if (reclaimInspected.status === "active") {
		return {
			...reclaimFields,
			detail: `reclaim lock held by active process pid=${reclaimInspected.payload.pid}; fallback op.lock publish refused`,
		};
	}
	return {
		detail: defaultDetail,
	};
}

function buildReclaimLockedFailure(params: {
	lockPath: string;
	lockRelPath: string;
	reclaimLockPath: string;
	reclaimLockRelPath: string;
	reclaimInspected: InspectedLockFile;
	defaultDetail: string;
	caller: "recoverStaleOperationLock" | "recoverStaleReclaimLock";
	gateBusy?: boolean;
	gateInspected?: InspectedReclaimGate;
}): Extract<RecoverStaleLockResult, { ok: false }> {
	const {
		lockPath,
		lockRelPath,
		reclaimLockPath,
		reclaimLockRelPath,
		reclaimInspected,
		defaultDetail,
		caller,
		gateBusy,
		gateInspected,
	} = params;
	const gateFields = gateBusy ? extractGateDiagnosticFields(gateInspected) : {};
	const reclaimFields: {
		reclaimLockState: OperationLockState;
		reclaimStaleLock?: OperationLockPayload;
		reclaimCorruptSha256?: string;
	} =
		reclaimInspected.status === "corrupt"
			? {
					reclaimLockState: "corrupt",
					reclaimCorruptSha256: reclaimInspected.corruptSha256,
				}
			: reclaimInspected.status === "stale"
				? {
						reclaimLockState: "stale",
						reclaimStaleLock: reclaimInspected.payload,
					}
				: { reclaimLockState: "active" };

	if (gateBusy && gateInspected) {
		return {
			ok: false,
			reason: "reclaim-locked",
			lockPath,
			lockRelPath,
			reclaimLockPath,
			reclaimLockRelPath,
			...reclaimFields,
			...gateFields,
			detail: buildGateBlockedDetail(gateInspected, reclaimInspected, caller),
		};
	}

	if (reclaimInspected.status === "corrupt") {
		return {
			ok: false,
			reason: "reclaim-locked",
			lockPath,
			lockRelPath,
			reclaimLockPath,
			reclaimLockRelPath,
			...reclaimFields,
			detail:
				caller === "recoverStaleReclaimLock"
					? `op.lock.reclaim is corrupt (sha256=${reclaimInspected.corruptSha256}) and blocked by op.lock.reclaim.gate; confirm gate via recoverStaleReclaimGate first`
					: `reclaim lock exists with corrupt payload (sha256=${reclaimInspected.corruptSha256}); use recoverStaleReclaimLock to confirm`,
		};
	}
	if (reclaimInspected.status === "stale") {
		return {
			ok: false,
			reason: "reclaim-locked",
			lockPath,
			lockRelPath,
			reclaimLockPath,
			reclaimLockRelPath,
			...reclaimFields,
			detail:
				caller === "recoverStaleReclaimLock"
					? `op.lock.reclaim (pid=${reclaimInspected.payload.pid}, token=${reclaimInspected.payload.token}) is blocked by op.lock.reclaim.gate; confirm gate via recoverStaleReclaimGate first`
					: `stale reclaim lock left by dead process pid=${reclaimInspected.payload.pid}, token=${reclaimInspected.payload.token}; use recoverStaleReclaimLock to confirm`,
		};
	}
	return {
		ok: false,
		reason: "reclaim-locked",
		lockPath,
		lockRelPath,
		reclaimLockPath,
		reclaimLockRelPath,
		...reclaimFields,
		detail:
			reclaimInspected.status === "active"
				? `reclaim lock held by active process pid=${reclaimInspected.payload.pid}`
				: defaultDetail,
	};
}

function publishLockAtomically(
	syncStateDir: string,
	targetLockPath: string,
	tmpBaseName: string,
	ownerPid: number,
	token: string,
	attempt: number,
	publishOptions?: PublishLockOptions,
): PublishLockResult {
	const payloadObj: OperationLockPayload = {
		pid: ownerPid,
		token,
		startedAt: new Date().toISOString(),
	};
	const payloadText = `${JSON.stringify(payloadObj)}\n`;
	const linkSync = publishOptions?.linkSyncImpl ?? fs.linkSync;
	const tmpLockPath = path.join(
		syncStateDir,
		`${tmpBaseName}.tmp.${ownerPid}.${token}.${attempt}`,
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

		// 正常硬链接路径：零 0 字节窗口直接原子发布，不触碰 op.lock.reclaim.gate
		try {
			linkSync(tmpLockPath, targetLockPath);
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

			// 硬链接不可用回退路径（EXDEV / EPERM / ENOSYS / ENOTSUP）
			if (publishOptions?.isPrimaryOpLock) {
				const reclaimLockPath = path.join(syncStateDir, "op.lock.reclaim");
				const gate = acquireReclaimGate(syncStateDir, ownerPid, token);
				if (!gate.ok) {
					if (gate.kind === "gate-busy") {
						publishOptions.gateConflictImpl?.();
						const reclaimInspected = inspectLockFileReadOnly(
							reclaimLockPath,
							publishOptions.isPidAliveImpl,
						);
						const gateInspected = inspectReclaimGateReadOnly(
							publishOptions.repoRoot ?? syncStateDir,
							gate.gatePath,
							publishOptions.isPidAliveImpl,
						);
						return {
							ok: false,
							kind: "reclaim-busy",
							error: gate.error,
							...buildReclaimBusyDiagnostics(
								reclaimInspected,
								"reclaim mutex gate (op.lock.reclaim.gate) is busy during fallback op.lock publish",
								gateInspected,
							),
						};
					}
					return { ok: false, kind: "fatal", error: gate.error };
				}

				try {
					let reclaimStat: fs.Stats | null;
					try {
						reclaimStat = lstatSafe(reclaimLockPath);
					} catch (statErr) {
						publishOptions.gateConflictImpl?.();
						return {
							ok: false,
							kind: "reclaim-busy",
							error: statErr,
							detail: `cannot verify op.lock.reclaim before fallback op.lock publish: ${statErr instanceof Error ? statErr.message : String(statErr)}`,
						};
					}
					if (reclaimStat !== null) {
						publishOptions.gateConflictImpl?.();
						const reclaimInspected = inspectLockFileReadOnly(
							reclaimLockPath,
							publishOptions.isPidAliveImpl,
						);
						return {
							ok: false,
							kind: "reclaim-busy",
							error: new Error(
								"op.lock.reclaim exists during fallback op.lock publish",
							),
							...buildReclaimBusyDiagnostics(
								reclaimInspected,
								"op.lock.reclaim exists during fallback op.lock publish",
							),
						};
					}

					try {
						fallbackFd = fs.openSync(targetLockPath, "wx");
						publishOptions.afterFallbackOpenBeforeWriteImpl?.();
						fs.writeSync(fallbackFd, payloadText, 0, "utf8");
						fs.closeSync(fallbackFd);
						fallbackFd = null;
					} catch (fbErr) {
						const fbCode = (fbErr as NodeJS.ErrnoException | null | undefined)
							?.code;
						if (fallbackFd !== null) {
							try {
								fs.closeSync(fallbackFd);
							} catch {}
							fallbackFd = null;
							// 仅当目标路径未落入其他有效持有者之手时才清理本方半成品
							const afterErrInspected = inspectLockFileReadOnly(
								targetLockPath,
								publishOptions.isPidAliveImpl,
							);
							if (
								afterErrInspected.status === "corrupt" ||
								((afterErrInspected.status === "active" ||
									afterErrInspected.status === "stale") &&
									afterErrInspected.payload.pid === ownerPid &&
									afterErrInspected.payload.token === token)
							) {
								safeUnlink(targetLockPath);
							}
						}
						if (fbCode === "EEXIST") {
							return { ok: false, kind: "lock-exists", error: fbErr };
						}
						return { ok: false, kind: "fatal", error: fbErr };
					}

					// 二次路径核验（透传 isPidAliveImpl）：确保磁盘路径确实归属本持有者且为 active
					const verified = inspectLockFileReadOnly(
						targetLockPath,
						publishOptions.isPidAliveImpl,
					);
					if (
						verified.status !== "active" ||
						verified.payload.pid !== ownerPid ||
						verified.payload.token !== token
					) {
						return {
							ok: false,
							kind: "verification-failed",
							inspected: verified,
							detail:
								verified.status === "active"
									? `fallback op.lock verification failed: path is now held by pid=${verified.payload.pid}`
									: `fallback op.lock verification failed (status=${verified.status})`,
						};
					}
					return { ok: true };
				} finally {
					gate.release();
				}
			}

			// op.lock.reclaim 自身回退（外层已由 op.lock.reclaim.gate 互斥）
			try {
				fallbackFd = fs.openSync(targetLockPath, "wx");
				fs.writeSync(fallbackFd, payloadText, 0, "utf8");
				fs.closeSync(fallbackFd);
				fallbackFd = null;
				const parsed = parseOperationLock(
					fs.readFileSync(targetLockPath, "utf8"),
				);
				if (!parsed || parsed.pid !== ownerPid || parsed.token !== token) {
					return {
						ok: false,
						kind: "fatal",
						error: new Error(
							`fallback ${tmpBaseName} post-write identity verification failed`,
						),
					};
				}
				return { ok: true };
			} catch (fbErr) {
				const fbCode = (fbErr as NodeJS.ErrnoException | null | undefined)
					?.code;
				if (fallbackFd !== null) {
					try {
						fs.closeSync(fallbackFd);
					} catch {}
					fallbackFd = null;
					const afterErrInspected = inspectLockFileReadOnly(
						targetLockPath,
						publishOptions?.isPidAliveImpl,
					);
					if (
						afterErrInspected.status === "corrupt" ||
						((afterErrInspected.status === "active" ||
							afterErrInspected.status === "stale") &&
							afterErrInspected.payload.pid === ownerPid &&
							afterErrInspected.payload.token === token)
					) {
						safeUnlink(targetLockPath);
					}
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
}

type InspectedLockFile =
	| { status: "missing" }
	| { status: "read-error"; error: unknown }
	| {
			status: "corrupt";
			corruptSha256: string;
	  }
	| {
			status: "stale";
			payload: OperationLockPayload;
	  }
	| {
			status: "active";
			payload: OperationLockPayload;
	  };

function inspectLockFileReadOnly(
	lockPath: string,
	isPidAliveImpl?: (pid: number) => boolean,
): InspectedLockFile {
	let rawBuf: Buffer;
	try {
		rawBuf = fs.readFileSync(lockPath);
	} catch (err) {
		if ((err as NodeJS.ErrnoException | null | undefined)?.code === "ENOENT") {
			return { status: "missing" };
		}
		return { status: "read-error", error: err };
	}

	const payload = parseOperationLock(rawBuf.toString("utf8"));
	if (!payload) {
		const corruptSha256 = crypto
			.createHash("sha256")
			.update(rawBuf)
			.digest("hex");
		return { status: "corrupt", corruptSha256 };
	}

	if (isPidDead(payload.pid, isPidAliveImpl)) {
		return { status: "stale", payload };
	}

	return { status: "active", payload };
}

function validateRecoveryTarget(
	target: StaleLockRecoveryTarget,
): { ok: true } | { ok: false; detail: string } {
	if (!target || typeof target !== "object") {
		return { ok: false, detail: "recovery target is required" };
	}
	if (target.mode === "dead-pid") {
		if (
			typeof target.expectedPid !== "number" ||
			!Number.isInteger(target.expectedPid) ||
			target.expectedPid <= 0
		) {
			return {
				ok: false,
				detail: "dead-pid recovery requires a positive integer expectedPid",
			};
		}
		if (
			typeof target.expectedToken !== "string" ||
			target.expectedToken.length === 0
		) {
			return {
				ok: false,
				detail: "dead-pid recovery requires a non-empty expectedToken",
			};
		}
		return { ok: true };
	}
	if (target.mode === "corrupt-confirmed") {
		if (
			typeof target.expectedCorruptSha256 !== "string" ||
			!/^[0-9a-f]{64}$/i.test(target.expectedCorruptSha256)
		) {
			return {
				ok: false,
				detail:
					"corrupt-confirmed recovery requires a 64-hex expectedCorruptSha256",
			};
		}
		return { ok: true };
	}
	return { ok: false, detail: "unsupported recovery target mode" };
}

function buildOperationLockConflict(
	lock: Extract<OperationLockAcquireResult, { ok: false }>,
): SyncConflict & ResetConflict {
	return {
		relPath: lock.lockRelPath,
		reason: "file-locked",
		detail: lock.detail,
		lockState: lock.lockState,
		...(lock.staleLock ? { staleLock: lock.staleLock } : {}),
		...(lock.corruptSha256 ? { corruptSha256: lock.corruptSha256 } : {}),
		...(lock.activePid !== undefined ? { activePid: lock.activePid } : {}),
		...(lock.reclaimLockState
			? { reclaimLockState: lock.reclaimLockState }
			: {}),
		...(lock.reclaimStaleLock
			? { reclaimStaleLock: lock.reclaimStaleLock }
			: {}),
		...(lock.reclaimCorruptSha256
			? { reclaimCorruptSha256: lock.reclaimCorruptSha256 }
			: {}),
		...(lock.reclaimGateState
			? { reclaimGateState: lock.reclaimGateState }
			: {}),
		...(lock.reclaimGateOwner
			? { reclaimGateOwner: lock.reclaimGateOwner }
			: {}),
		...(lock.reclaimGateCorruptSha256
			? { reclaimGateCorruptSha256: lock.reclaimGateCorruptSha256 }
			: {}),
	};
}

/**
 * 格式化操作锁冲突诊断提示（供 CLI 与日志统一消费，严禁自动强拆锁文件）。
 */
export function formatOperationLockDiagnosticLines(
	conflict: SyncConflict | ResetConflict,
): string[] {
	if (conflict.reason !== "file-locked" || !conflict.lockState) {
		return [];
	}
	if (conflict.lockState === "reclaim-busy") {
		const lines = [
			`  🔒 锁状态: reclaim-busy（显式恢复互斥门或恢复锁占用中） -> ${conflict.relPath}`,
		];
		const appendReclaimStep2 = () => {
			if (conflict.reclaimLockState === "stale" && conflict.reclaimStaleLock) {
				lines.push(
					`     第 2 步（若 op.lock.reclaim 仍残留）：显式调用 recoverStaleReclaimLock({ mode: "dead-pid", expectedPid: ${conflict.reclaimStaleLock.pid}, expectedToken: "${conflict.reclaimStaleLock.token}" }) 解除，切勿盲删互斥门或锁文件。`,
				);
			} else if (
				conflict.reclaimLockState === "corrupt" &&
				conflict.reclaimCorruptSha256
			) {
				lines.push(
					`     第 2 步（若 op.lock.reclaim 仍残留）：显式调用 recoverStaleReclaimLock({ mode: "corrupt-confirmed", expectedCorruptSha256: "${conflict.reclaimCorruptSha256}" }) 解除，切勿自动强拆。`,
				);
			}
		};
		if (conflict.reclaimGateState === "stale" && conflict.reclaimGateOwner) {
			lines.push(
				`     reclaimGateState=stale, pid=${conflict.reclaimGateOwner.pid}, token=${conflict.reclaimGateOwner.token}, startedAt=${conflict.reclaimGateOwner.startedAt || "unknown"}`,
				`     第 1 步（先解除互斥门 op.lock.reclaim.gate）：请先确认无活跃恢复进程，核对上述信息后显式调用 recoverStaleReclaimGate({ mode: "dead-pid", expectedPid: ${conflict.reclaimGateOwner.pid}, expectedToken: "${conflict.reclaimGateOwner.token}" })，切勿盲删互斥门或锁文件。`,
			);
			appendReclaimStep2();
		} else if (
			conflict.reclaimGateState === "corrupt" &&
			conflict.reclaimGateCorruptSha256
		) {
			lines.push(
				`     reclaimGateState=corrupt, reclaimGateCorruptSha256=${conflict.reclaimGateCorruptSha256}`,
				`     第 1 步（先解除互斥门 op.lock.reclaim.gate）：请先只读检查 owner.json 并确认无活跃恢复进程，核对指纹后显式调用 recoverStaleReclaimGate({ mode: "corrupt-confirmed", expectedSha256: "${conflict.reclaimGateCorruptSha256}" })，切勿盲删。`,
			);
			appendReclaimStep2();
		} else if (conflict.reclaimGateState === "empty") {
			lines.push(
				"     reclaimGateState=empty（op.lock.reclaim.gate 为空目录残留）",
				'     第 1 步（先解除互斥门 op.lock.reclaim.gate）：请确认无活跃恢复进程后显式调用 recoverStaleReclaimGate({ mode: "empty-gate-confirmed" })，切勿盲删。',
			);
			appendReclaimStep2();
		} else if (
			conflict.reclaimGateState === "unexpected-entries" ||
			conflict.reclaimGateState === "invalid-type"
		) {
			lines.push(
				`     reclaimGateState=${conflict.reclaimGateState}`,
				"     排查指引：op.lock.reclaim.gate 含未知条目或非预期类型，请先只读人工核查目录内容，切勿自动强拆或递归删除。",
			);
		} else if (
			conflict.reclaimGateState === "active" &&
			conflict.reclaimGateOwner
		) {
			lines.push(
				`     reclaimGateState=active（活跃恢复或回退发布持有中，pid=${conflict.reclaimGateOwner.pid}）`,
				"     排查指引：请等待当前恢复/发布流程完成后重试。",
			);
		} else if (
			conflict.reclaimLockState === "stale" &&
			conflict.reclaimStaleLock
		) {
			lines.push(
				`     reclaimLockState=stale, pid=${conflict.reclaimStaleLock.pid}, token=${conflict.reclaimStaleLock.token}, startedAt=${conflict.reclaimStaleLock.startedAt || "unknown"}`,
				`     排查指引：请先确认无活跃恢复进程，核对上述信息后显式调用 recoverStaleReclaimLock({ mode: "dead-pid", expectedPid: ${conflict.reclaimStaleLock.pid}, expectedToken: "${conflict.reclaimStaleLock.token}" }) 解除，切勿盲删互斥门或锁文件。`,
			);
		} else if (
			conflict.reclaimLockState === "corrupt" &&
			conflict.reclaimCorruptSha256
		) {
			lines.push(
				`     reclaimLockState=corrupt, reclaimCorruptSha256=${conflict.reclaimCorruptSha256}`,
				`     排查指引：请先只读检查恢复锁并确认无活跃恢复进程，核对指纹后显式调用 recoverStaleReclaimLock({ mode: "corrupt-confirmed", expectedCorruptSha256: "${conflict.reclaimCorruptSha256}" }) 解除，切勿自动强拆。`,
			);
		} else {
			lines.push(
				"     排查指引：显式恢复或回退锁发布互斥门正在占用中，请等待恢复完成或只读检查 op.lock.reclaim / op.lock.reclaim.gate 后重试。",
			);
		}
		return lines;
	}
	if (conflict.lockState === "stale" && conflict.staleLock) {
		return [
			`  🔒 锁状态: stale（疑似已退出进程残留） -> ${conflict.relPath}`,
			`     pid=${conflict.staleLock.pid}, token=${conflict.staleLock.token}, startedAt=${conflict.staleLock.startedAt || "unknown"}`,
			`     排查指引：请先确认无其他内容同步/重置进程在运行，核对上述 pid 与 token 后显式调用 recoverStaleOperationLock({ mode: "dead-pid", expectedPid: ${conflict.staleLock.pid}, expectedToken: "${conflict.staleLock.token}" }) 解除，切勿盲删或自动强拆。`,
		];
	}
	if (conflict.lockState === "corrupt" && conflict.corruptSha256) {
		return [
			`  🔒 锁状态: corrupt（空文件或损坏 JSON） -> ${conflict.relPath}`,
			`     corruptSha256=${conflict.corruptSha256}`,
			`     排查指引：请先只读检查该锁文件并确认无活跃写者，核对指纹后显式调用 recoverStaleOperationLock({ mode: "corrupt-confirmed", expectedCorruptSha256: "${conflict.corruptSha256}" }) 解除，切勿自动强拆。`,
		];
	}
	return [
		`  🔒 锁状态: active（活跃进程持有中${conflict.activePid ? `，pid=${conflict.activePid}` : ""}） -> ${conflict.relPath}`,
		"     排查指引：请等待该进程完成后重试。",
	];
}

/**
 * 跨进程串行操作锁（`.temp-content-sync/op.lock`）：
 * - 先将完整 JSON `{ pid, token, startedAt }` 写入同目录临时文件，再经 `fs.linkSync` 原子发布（仅 `EXDEV`/`EPERM`/`ENOSYS`/`ENOTSUP` 回退 `openSync("wx")` 并与显式恢复共享原子目录互斥门 `op.lock.reclaim.gate` + 写后二次路径核验）；
 * - 遇 `EEXIST` 时**永不自动 rename 或 unlink 既有 `op.lock`**，仅只读解析并按 `active` / `stale` / `corrupt` / `reclaim-busy` 结构化 fail-closed 返回（死锁/损坏锁必须走互斥显式恢复 `recoverStaleOperationLock`）；
 * - `release()` 仅当磁盘锁 `token` 与 `pid` 匹配本持有者时才 `unlinkSync`。
 */
export function acquireOperationLock(
	repoRoot: string,
	manifestPath: string,
	options?: OperationLockOptions,
): OperationLockAcquireResult {
	const syncStateDir = getSyncStateDir(repoRoot, manifestPath);
	const lockPath = path.join(syncStateDir, "op.lock");
	const lockRelPath = normalizeRelPath(path.relative(repoRoot, lockPath));
	const ownerPid = resolveLockOwnerPid(options?.ownerPid);
	const token = crypto.randomBytes(16).toString("hex");

	try {
		fs.mkdirSync(syncStateDir, { recursive: true });
	} catch (err) {
		return {
			ok: false,
			reason: "operation-locked",
			lockPath,
			lockRelPath,
			lockState: "active",
			detail: err instanceof Error ? err.message : String(err),
		};
	}

	const maxEnoentRetries = 2;
	for (let attempt = 0; attempt <= maxEnoentRetries; attempt++) {
		const pub = publishLockAtomically(
			syncStateDir,
			lockPath,
			"op.lock",
			ownerPid,
			token,
			attempt,
			{
				repoRoot,
				linkSyncImpl: options?.linkSyncImpl,
				isPrimaryOpLock: true,
				isPidAliveImpl: options?.isPidAliveImpl,
				afterFallbackOpenBeforeWriteImpl:
					options?.afterFallbackOpenBeforeWriteImpl,
				gateConflictImpl: options?.gateConflictImpl,
			},
		);
		if (pub.ok) {
			return {
				ok: true,
				lockPath,
				lockRelPath,
				token,
				release: createVerifiedLockReleaser(lockPath, ownerPid, token),
			};
		}
		if (pub.kind === "reclaim-busy") {
			return {
				ok: false,
				reason: "operation-locked",
				lockPath,
				lockRelPath,
				lockState: "reclaim-busy",
				...(pub.reclaimLockState
					? { reclaimLockState: pub.reclaimLockState }
					: {}),
				...(pub.reclaimStaleLock
					? { reclaimStaleLock: pub.reclaimStaleLock }
					: {}),
				...(pub.reclaimCorruptSha256
					? { reclaimCorruptSha256: pub.reclaimCorruptSha256 }
					: {}),
				...(pub.reclaimGateState
					? { reclaimGateState: pub.reclaimGateState }
					: {}),
				...(pub.reclaimGateOwner
					? { reclaimGateOwner: pub.reclaimGateOwner }
					: {}),
				...(pub.reclaimGateCorruptSha256
					? { reclaimGateCorruptSha256: pub.reclaimGateCorruptSha256 }
					: {}),
				detail: pub.detail,
			};
		}
		if (pub.kind === "verification-failed") {
			const v = pub.inspected;
			if (v.status === "corrupt") {
				return {
					ok: false,
					reason: "operation-locked",
					lockPath,
					lockRelPath,
					lockState: "corrupt",
					corruptSha256: v.corruptSha256,
					detail: pub.detail,
				};
			}
			if (v.status === "stale") {
				return {
					ok: false,
					reason: "operation-locked",
					lockPath,
					lockRelPath,
					lockState: "stale",
					staleLock: v.payload,
					detail: pub.detail,
				};
			}
			if (v.status === "active") {
				return {
					ok: false,
					reason: "operation-locked",
					lockPath,
					lockRelPath,
					lockState: "active",
					activePid: v.payload.pid,
					detail: pub.detail,
				};
			}
			return {
				ok: false,
				reason: "operation-locked",
				lockPath,
				lockRelPath,
				lockState: "active",
				detail: pub.detail,
			};
		}
		if (pub.kind !== "lock-exists") {
			return {
				ok: false,
				reason: "operation-locked",
				lockPath,
				lockRelPath,
				lockState: "active",
				detail:
					pub.error instanceof Error ? pub.error.message : String(pub.error),
			};
		}

		const inspected = inspectLockFileReadOnly(
			lockPath,
			options?.isPidAliveImpl,
		);
		if (inspected.status === "missing") {
			// 上一持有者恰好刚释放 op.lock：零移动、零删除，直接重试原子发布
			if (attempt < maxEnoentRetries) {
				continue;
			}
			return {
				ok: false,
				reason: "operation-locked",
				lockPath,
				lockRelPath,
				lockState: "active",
				detail: "operation lock busy (released concurrently during inspection)",
			};
		}
		if (inspected.status === "read-error") {
			return {
				ok: false,
				reason: "operation-locked",
				lockPath,
				lockRelPath,
				lockState: "active",
				detail: `operation lock busy (${inspected.error instanceof Error ? inspected.error.message : String(inspected.error)})`,
			};
		}
		if (inspected.status === "corrupt") {
			return {
				ok: false,
				reason: "operation-locked",
				lockPath,
				lockRelPath,
				lockState: "corrupt",
				corruptSha256: inspected.corruptSha256,
				detail: `operation lock exists with empty or corrupt payload (sha256=${inspected.corruptSha256}); explicit recovery required`,
			};
		}
		if (inspected.status === "stale") {
			return {
				ok: false,
				reason: "operation-locked",
				lockPath,
				lockRelPath,
				lockState: "stale",
				staleLock: inspected.payload,
				detail: `stale operation lock left by dead process pid=${inspected.payload.pid}, token=${inspected.payload.token}; explicit recovery required`,
			};
		}
		return {
			ok: false,
			reason: "operation-locked",
			lockPath,
			lockRelPath,
			lockState: "active",
			activePid: inspected.payload.pid,
			detail: `operation lock held by active process pid=${inspected.payload.pid}`,
		};
	}

	return {
		ok: false,
		reason: "operation-locked",
		lockPath,
		lockRelPath,
		lockState: "active",
		detail: "operation lock acquisition exhausted retries",
	};
}

/**
 * 互斥显式死锁/损坏锁恢复（绝不由普通 `acquireOperationLock` 自动调用）：
 * - 外层先经单系统调用原子目录互斥门 `op.lock.reclaim.gate`（与回退发布及 `recoverStaleReclaimLock` 严格互斥），再经 `publishLockAtomically` 独占获取 `op.lock.reclaim`（`finally` 按 `releaseReclaim()` → `releaseGate()` 精确嵌套释放）；
 * - 若 `op.lock.reclaim.gate` 或 `op.lock.reclaim` 已存在，仅只读回报其状态并 fail-closed，绝不触碰 `op.lock`；
 * - 仅在持有双门期间核验 `op.lock` 与调用方明确传入的 `dead-pid`（pid+token+进程已死）或 `corrupt-confirmed`（解析失败+字节 SHA-256 严格一致）完全匹配，任一不符立即 fail-closed 绝不动 `op.lock`。
 */
export function recoverStaleOperationLock(
	repoRoot: string,
	manifestPath: string,
	target: StaleLockRecoveryTarget,
	options?: RecoverStaleLockOptions,
): RecoverStaleLockResult {
	const syncStateDir = getSyncStateDir(repoRoot, manifestPath);
	const lockPath = path.join(syncStateDir, "op.lock");
	const lockRelPath = normalizeRelPath(path.relative(repoRoot, lockPath));
	const reclaimLockPath = path.join(syncStateDir, "op.lock.reclaim");
	const reclaimLockRelPath = normalizeRelPath(
		path.relative(repoRoot, reclaimLockPath),
	);

	const targetCheck = validateRecoveryTarget(target);
	if (!targetCheck.ok) {
		return {
			ok: false,
			reason: "invalid-target",
			lockPath,
			lockRelPath,
			reclaimLockPath,
			reclaimLockRelPath,
			detail: targetCheck.detail,
		};
	}

	try {
		fs.mkdirSync(syncStateDir, { recursive: true });
	} catch (err) {
		return {
			ok: false,
			reason: "io-error",
			lockPath,
			lockRelPath,
			reclaimLockPath,
			reclaimLockRelPath,
			detail: err instanceof Error ? err.message : String(err),
		};
	}

	const ownerPid = resolveLockOwnerPid(options?.ownerPid);
	const reclaimToken = crypto.randomBytes(16).toString("hex");
	const gate = acquireReclaimGate(syncStateDir, ownerPid, reclaimToken);
	if (!gate.ok) {
		if (gate.kind !== "gate-busy") {
			return {
				ok: false,
				reason: "io-error",
				lockPath,
				lockRelPath,
				reclaimLockPath,
				reclaimLockRelPath,
				detail:
					gate.error instanceof Error ? gate.error.message : String(gate.error),
			};
		}
		const reclaimInspected = inspectLockFileReadOnly(
			reclaimLockPath,
			options?.isPidAliveImpl,
		);
		const gateInspected = inspectReclaimGateReadOnly(
			repoRoot,
			gate.gatePath,
			options?.isPidAliveImpl,
		);
		return buildReclaimLockedFailure({
			lockPath,
			lockRelPath,
			reclaimLockPath,
			reclaimLockRelPath,
			reclaimInspected,
			defaultDetail: "reclaim mutex gate busy",
			caller: "recoverStaleOperationLock",
			gateBusy: true,
			gateInspected,
		});
	}

	try {
		const pub = publishLockAtomically(
			syncStateDir,
			reclaimLockPath,
			"op.lock.reclaim",
			ownerPid,
			reclaimToken,
			0,
			{
				repoRoot,
				linkSyncImpl: options?.linkSyncImpl,
				isPidAliveImpl: options?.isPidAliveImpl,
			},
		);
		if (!pub.ok) {
			if (pub.kind !== "lock-exists") {
				return {
					ok: false,
					reason: "io-error",
					lockPath,
					lockRelPath,
					reclaimLockPath,
					reclaimLockRelPath,
					detail:
						pub.kind === "fatal"
							? pub.error instanceof Error
								? pub.error.message
								: String(pub.error)
							: pub.detail,
				};
			}
			const reclaimInspected = inspectLockFileReadOnly(
				reclaimLockPath,
				options?.isPidAliveImpl,
			);
			return buildReclaimLockedFailure({
				lockPath,
				lockRelPath,
				reclaimLockPath,
				reclaimLockRelPath,
				reclaimInspected,
				defaultDetail: "reclaim lock busy",
				caller: "recoverStaleOperationLock",
				gateBusy: false,
			});
		}

		const releaseReclaim = createVerifiedLockReleaser(
			reclaimLockPath,
			ownerPid,
			reclaimToken,
		);
		try {
			const verifyTargetLockMatches = ():
				| { ok: true }
				| {
						ok: false;
						failure: Extract<RecoverStaleLockResult, { ok: false }>;
				  } => {
				const inspected = inspectLockFileReadOnly(
					lockPath,
					options?.isPidAliveImpl,
				);
				if (inspected.status === "missing") {
					return {
						ok: false,
						failure: {
							ok: false,
							reason: "lock-not-found",
							lockPath,
							lockRelPath,
							reclaimLockPath,
							reclaimLockRelPath,
							detail: "op.lock does not exist",
						},
					};
				}
				if (inspected.status === "read-error") {
					return {
						ok: false,
						failure: {
							ok: false,
							reason: "io-error",
							lockPath,
							lockRelPath,
							reclaimLockPath,
							reclaimLockRelPath,
							detail:
								inspected.error instanceof Error
									? inspected.error.message
									: String(inspected.error),
						},
					};
				}

				if (target.mode === "dead-pid") {
					if (inspected.status === "corrupt") {
						return {
							ok: false,
							failure: {
								ok: false,
								reason: "lock-mismatch",
								lockPath,
								lockRelPath,
								reclaimLockPath,
								reclaimLockRelPath,
								currentLockState: "corrupt",
								currentCorruptSha256: inspected.corruptSha256,
								detail:
									"op.lock payload is corrupt; refusing dead-pid recovery without corrupt-confirmed hash",
							},
						};
					}
					if (inspected.status === "active") {
						return {
							ok: false,
							failure: {
								ok: false,
								reason: "lock-active",
								lockPath,
								lockRelPath,
								reclaimLockPath,
								reclaimLockRelPath,
								currentLockState: "active",
								currentLock: inspected.payload,
								detail: `op.lock is currently held by active process pid=${inspected.payload.pid}`,
							},
						};
					}
					if (
						inspected.payload.pid !== target.expectedPid ||
						inspected.payload.token === "" ||
						inspected.payload.token !== target.expectedToken
					) {
						return {
							ok: false,
							failure: {
								ok: false,
								reason: "lock-mismatch",
								lockPath,
								lockRelPath,
								reclaimLockPath,
								reclaimLockRelPath,
								currentLockState: "stale",
								currentLock: inspected.payload,
								detail: `op.lock identity mismatch (expected pid=${target.expectedPid}, token=${target.expectedToken}; actual pid=${inspected.payload.pid}, token=${inspected.payload.token})`,
							},
						};
					}
					return { ok: true };
				}

				// mode === "corrupt-confirmed"
				if (inspected.status === "active") {
					return {
						ok: false,
						failure: {
							ok: false,
							reason: "lock-active",
							lockPath,
							lockRelPath,
							reclaimLockPath,
							reclaimLockRelPath,
							currentLockState: "active",
							currentLock: inspected.payload,
							detail: `op.lock is now held by active process pid=${inspected.payload.pid}; refusing corrupt-confirmed recovery`,
						},
					};
				}
				if (inspected.status === "stale") {
					return {
						ok: false,
						failure: {
							ok: false,
							reason: "lock-mismatch",
							lockPath,
							lockRelPath,
							reclaimLockPath,
							reclaimLockRelPath,
							currentLockState: "stale",
							currentLock: inspected.payload,
							detail:
								"op.lock contains a valid stale payload; use dead-pid recovery instead",
						},
					};
				}
				if (
					inspected.corruptSha256.toLowerCase() !==
					target.expectedCorruptSha256.toLowerCase()
				) {
					return {
						ok: false,
						failure: {
							ok: false,
							reason: "corrupt-hash-mismatch",
							lockPath,
							lockRelPath,
							reclaimLockPath,
							reclaimLockRelPath,
							currentLockState: "corrupt",
							currentCorruptSha256: inspected.corruptSha256,
							detail: `op.lock corrupt sha256 mismatch (expected=${target.expectedCorruptSha256}, actual=${inspected.corruptSha256})`,
						},
					};
				}
				return { ok: true };
			};

			options?.beforeReadTargetLockImpl?.();
			const firstCheck = verifyTargetLockMatches();
			if (!firstCheck.ok) {
				return firstCheck.failure;
			}

			options?.beforeUnlinkTargetLockImpl?.();
			// 再次复核（防御暂停期间的任何带外替换）
			const secondCheck = verifyTargetLockMatches();
			if (!secondCheck.ok) {
				return secondCheck.failure;
			}

			try {
				fs.unlinkSync(lockPath);
			} catch (unlinkErr) {
				const code = (unlinkErr as NodeJS.ErrnoException | null | undefined)
					?.code;
				return {
					ok: false,
					reason: code === "ENOENT" ? "lock-not-found" : "io-error",
					lockPath,
					lockRelPath,
					reclaimLockPath,
					reclaimLockRelPath,
					detail:
						unlinkErr instanceof Error ? unlinkErr.message : String(unlinkErr),
				};
			}

			options?.afterUnlinkTargetLockImpl?.();
			return {
				ok: true,
				lockPath,
				lockRelPath,
				reclaimLockPath,
				reclaimLockRelPath,
				recoveredMode: target.mode,
			};
		} finally {
			releaseReclaim();
		}
	} finally {
		gate.release();
	}
}

/**
 * 极端崩溃（如 `SIGKILL` 中断恢复流程）后解除残留 `op.lock.reclaim` 的显式人工确认接口：
 * - 外层由原子目录互斥门 `op.lock.reclaim.gate` 互斥，绝不由普通执行或 `recoverStaleOperationLock` 自动调用，且全程绝不触碰 `op.lock`；
 * - 仅当 `op.lock.reclaim` 在 `beforeUnlinkTargetLockImpl` 前后两次核验均严格匹配 `dead-pid`（pid + token + 进程已死）或 `corrupt-confirmed`（解析失败 + SHA-256 一致）时才执行删除。
 */
export function recoverStaleReclaimLock(
	repoRoot: string,
	manifestPath: string,
	target: StaleLockRecoveryTarget,
	options?: RecoverStaleLockOptions,
): RecoverStaleLockResult {
	const syncStateDir = getSyncStateDir(repoRoot, manifestPath);
	const lockPath = path.join(syncStateDir, "op.lock");
	const lockRelPath = normalizeRelPath(path.relative(repoRoot, lockPath));
	const reclaimLockPath = path.join(syncStateDir, "op.lock.reclaim");
	const reclaimLockRelPath = normalizeRelPath(
		path.relative(repoRoot, reclaimLockPath),
	);

	const targetCheck = validateRecoveryTarget(target);
	if (!targetCheck.ok) {
		return {
			ok: false,
			reason: "invalid-target",
			lockPath,
			lockRelPath,
			reclaimLockPath,
			reclaimLockRelPath,
			detail: targetCheck.detail,
		};
	}

	try {
		fs.mkdirSync(syncStateDir, { recursive: true });
	} catch (err) {
		return {
			ok: false,
			reason: "io-error",
			lockPath,
			lockRelPath,
			reclaimLockPath,
			reclaimLockRelPath,
			detail: err instanceof Error ? err.message : String(err),
		};
	}

	const ownerPid = resolveLockOwnerPid(options?.ownerPid);
	const gateToken = crypto.randomBytes(16).toString("hex");
	const gate = acquireReclaimGate(syncStateDir, ownerPid, gateToken);
	if (!gate.ok) {
		if (gate.kind !== "gate-busy") {
			return {
				ok: false,
				reason: "io-error",
				lockPath,
				lockRelPath,
				reclaimLockPath,
				reclaimLockRelPath,
				detail:
					gate.error instanceof Error ? gate.error.message : String(gate.error),
			};
		}
		const reclaimInspected = inspectLockFileReadOnly(
			reclaimLockPath,
			options?.isPidAliveImpl,
		);
		const gateInspected = inspectReclaimGateReadOnly(
			repoRoot,
			gate.gatePath,
			options?.isPidAliveImpl,
		);
		return buildReclaimLockedFailure({
			lockPath,
			lockRelPath,
			reclaimLockPath,
			reclaimLockRelPath,
			reclaimInspected,
			defaultDetail:
				"another reclaim or fallback lock operation is in progress",
			caller: "recoverStaleReclaimLock",
			gateBusy: true,
			gateInspected,
		});
	}

	try {
		const verifyReclaimLockMatches = ():
			| { ok: true }
			| {
					ok: false;
					failure: Extract<RecoverStaleLockResult, { ok: false }>;
			  } => {
			const inspected = inspectLockFileReadOnly(
				reclaimLockPath,
				options?.isPidAliveImpl,
			);
			if (inspected.status === "missing") {
				return {
					ok: false,
					failure: {
						ok: false,
						reason: "lock-not-found",
						lockPath,
						lockRelPath,
						reclaimLockPath,
						reclaimLockRelPath,
						detail: "op.lock.reclaim does not exist",
					},
				};
			}
			if (inspected.status === "read-error") {
				return {
					ok: false,
					failure: {
						ok: false,
						reason: "io-error",
						lockPath,
						lockRelPath,
						reclaimLockPath,
						reclaimLockRelPath,
						detail:
							inspected.error instanceof Error
								? inspected.error.message
								: String(inspected.error),
					},
				};
			}

			if (target.mode === "dead-pid") {
				if (inspected.status === "corrupt") {
					return {
						ok: false,
						failure: {
							ok: false,
							reason: "lock-mismatch",
							lockPath,
							lockRelPath,
							reclaimLockPath,
							reclaimLockRelPath,
							reclaimLockState: "corrupt",
							reclaimCorruptSha256: inspected.corruptSha256,
							detail: "op.lock.reclaim is corrupt; refusing dead-pid recovery",
						},
					};
				}
				if (inspected.status === "active") {
					return {
						ok: false,
						failure: {
							ok: false,
							reason: "lock-active",
							lockPath,
							lockRelPath,
							reclaimLockPath,
							reclaimLockRelPath,
							reclaimLockState: "active",
							detail: `op.lock.reclaim is held by active process pid=${inspected.payload.pid}`,
						},
					};
				}
				if (
					inspected.payload.pid !== target.expectedPid ||
					inspected.payload.token === "" ||
					inspected.payload.token !== target.expectedToken
				) {
					return {
						ok: false,
						failure: {
							ok: false,
							reason: "lock-mismatch",
							lockPath,
							lockRelPath,
							reclaimLockPath,
							reclaimLockRelPath,
							reclaimLockState: "stale",
							reclaimStaleLock: inspected.payload,
							detail: `op.lock.reclaim identity mismatch (expected pid=${target.expectedPid}, token=${target.expectedToken})`,
						},
					};
				}
				return { ok: true };
			}

			if (inspected.status === "active") {
				return {
					ok: false,
					failure: {
						ok: false,
						reason: "lock-active",
						lockPath,
						lockRelPath,
						reclaimLockPath,
						reclaimLockRelPath,
						reclaimLockState: "active",
						detail: `op.lock.reclaim is held by active process pid=${inspected.payload.pid}`,
					},
				};
			}
			if (inspected.status === "stale") {
				return {
					ok: false,
					failure: {
						ok: false,
						reason: "lock-mismatch",
						lockPath,
						lockRelPath,
						reclaimLockPath,
						reclaimLockRelPath,
						reclaimLockState: "stale",
						reclaimStaleLock: inspected.payload,
						detail:
							"op.lock.reclaim contains a valid stale payload; use dead-pid recovery instead",
					},
				};
			}
			if (
				inspected.corruptSha256.toLowerCase() !==
				target.expectedCorruptSha256.toLowerCase()
			) {
				return {
					ok: false,
					failure: {
						ok: false,
						reason: "corrupt-hash-mismatch",
						lockPath,
						lockRelPath,
						reclaimLockPath,
						reclaimLockRelPath,
						reclaimLockState: "corrupt",
						reclaimCorruptSha256: inspected.corruptSha256,
						detail: `op.lock.reclaim corrupt sha256 mismatch (expected=${target.expectedCorruptSha256}, actual=${inspected.corruptSha256})`,
					},
				};
			}
			return { ok: true };
		};

		options?.beforeReadTargetLockImpl?.();
		const firstCheck = verifyReclaimLockMatches();
		if (!firstCheck.ok) {
			return firstCheck.failure;
		}

		options?.beforeUnlinkTargetLockImpl?.();
		// 二次复核（防御暂停期间对 op.lock.reclaim 的任何带外替换）
		const secondCheck = verifyReclaimLockMatches();
		if (!secondCheck.ok) {
			return secondCheck.failure;
		}

		try {
			fs.unlinkSync(reclaimLockPath);
		} catch (unlinkErr) {
			const code = (unlinkErr as NodeJS.ErrnoException | null | undefined)
				?.code;
			return {
				ok: false,
				reason: code === "ENOENT" ? "lock-not-found" : "io-error",
				lockPath,
				lockRelPath,
				reclaimLockPath,
				reclaimLockRelPath,
				detail:
					unlinkErr instanceof Error ? unlinkErr.message : String(unlinkErr),
			};
		}

		options?.afterUnlinkTargetLockImpl?.();
		return {
			ok: true,
			lockPath,
			lockRelPath,
			reclaimLockPath,
			reclaimLockRelPath,
			recoveredMode: target.mode,
		};
	} finally {
		gate.release();
	}
}

function validateReclaimGateRecoveryTarget(
	target: StaleReclaimGateRecoveryTarget,
): { ok: true } | { ok: false; detail: string } {
	if (!target || typeof target !== "object") {
		return { ok: false, detail: "reclaim gate recovery target is required" };
	}
	if (target.mode === "dead-pid") {
		if (
			typeof target.expectedPid !== "number" ||
			!Number.isInteger(target.expectedPid) ||
			target.expectedPid <= 0
		) {
			return {
				ok: false,
				detail:
					"dead-pid gate recovery requires a positive integer expectedPid",
			};
		}
		if (
			typeof target.expectedToken !== "string" ||
			target.expectedToken.length === 0
		) {
			return {
				ok: false,
				detail: "dead-pid gate recovery requires a non-empty expectedToken",
			};
		}
		return { ok: true };
	}
	if (target.mode === "corrupt-confirmed") {
		if (
			typeof target.expectedSha256 !== "string" ||
			!/^[0-9a-f]{64}$/i.test(target.expectedSha256)
		) {
			return {
				ok: false,
				detail:
					"corrupt-confirmed gate recovery requires a 64-hex expectedSha256",
			};
		}
		return { ok: true };
	}
	if (target.mode === "empty-gate-confirmed") {
		return { ok: true };
	}
	return { ok: false, detail: "unsupported reclaim gate recovery target mode" };
}

/**
 * 极端崩溃（如 `SIGKILL` 中断恢复或回退发布流程）后解除残留 `op.lock.reclaim.gate` 的显式人工确认接口：
 * - 绝不由普通 `acquireOperationLock`、`recoverStaleOperationLock` 或 `recoverStaleReclaimLock` 自动调用，且全程绝不触碰 `op.lock` 与 `op.lock.reclaim`；
 * - 严格拒绝符号链接、未知文件/子目录与活跃持有者，绝不使用 `rmSync(..., { recursive: true })`；
 * - 仅在 `beforeUnlinkGateImpl` 前后两次核验均严格匹配 `dead-pid` / `corrupt-confirmed` / `empty-gate-confirmed` 时，按需 `unlinkSync(owner.json)` 再 `rmdirSync(op.lock.reclaim.gate)`。
 */
export function recoverStaleReclaimGate(
	repoRoot: string,
	manifestPath: string,
	target: StaleReclaimGateRecoveryTarget,
	options?: RecoverStaleReclaimGateOptions,
): RecoverStaleReclaimGateResult {
	const syncStateDir = getSyncStateDir(repoRoot, manifestPath);
	const gatePath = path.join(syncStateDir, RECLAIM_GATE_DIR_NAME);
	const gateRelPath = normalizeRelPath(path.relative(repoRoot, gatePath));
	const ownerJsonPath = path.join(gatePath, RECLAIM_GATE_OWNER_FILE);

	const targetCheck = validateReclaimGateRecoveryTarget(target);
	if (!targetCheck.ok) {
		return {
			ok: false,
			reason: "invalid-target",
			gatePath,
			gateRelPath,
			detail: targetCheck.detail,
		};
	}

	const verifyGateMatches = ():
		| { ok: true }
		| {
				ok: false;
				failure: Extract<RecoverStaleReclaimGateResult, { ok: false }>;
		  } => {
		const inspected = inspectReclaimGateReadOnly(
			repoRoot,
			gatePath,
			options?.isPidAliveImpl,
		);
		if (inspected.status === "missing") {
			return {
				ok: false,
				failure: {
					ok: false,
					reason: "gate-not-found",
					gatePath,
					gateRelPath,
					detail: "op.lock.reclaim.gate does not exist",
				},
			};
		}
		if (inspected.status === "read-error") {
			return {
				ok: false,
				failure: {
					ok: false,
					reason: "io-error",
					gatePath,
					gateRelPath,
					detail:
						inspected.error instanceof Error
							? inspected.error.message
							: String(inspected.error),
				},
			};
		}
		if (inspected.status === "invalid-type") {
			return {
				ok: false,
				failure: {
					ok: false,
					reason: inspected.isSymlink
						? "symlink-not-supported"
						: "gate-invalid-type",
					gatePath,
					gateRelPath,
					gateState: "invalid-type",
					detail: inspected.detail,
				},
			};
		}
		if (inspected.status === "unexpected-entries") {
			return {
				ok: false,
				failure: {
					ok: false,
					reason: "gate-unexpected-entries",
					gatePath,
					gateRelPath,
					gateState: "unexpected-entries",
					unexpectedEntries: inspected.entries,
					detail: `op.lock.reclaim.gate contains unexpected entries: ${inspected.entries.join(", ")}`,
				},
			};
		}

		if (target.mode === "dead-pid") {
			if (inspected.status === "active") {
				return {
					ok: false,
					failure: {
						ok: false,
						reason: "gate-active",
						gatePath,
						gateRelPath,
						gateState: "active",
						gateOwner: inspected.payload,
						detail: `op.lock.reclaim.gate is held by active process pid=${inspected.payload.pid}`,
					},
				};
			}
			if (inspected.status === "empty") {
				return {
					ok: false,
					failure: {
						ok: false,
						reason: "gate-mismatch",
						gatePath,
						gateRelPath,
						gateState: "empty",
						detail:
							"op.lock.reclaim.gate is empty (no owner.json); use empty-gate-confirmed mode instead",
					},
				};
			}
			if (inspected.status === "corrupt") {
				return {
					ok: false,
					failure: {
						ok: false,
						reason: "gate-mismatch",
						gatePath,
						gateRelPath,
						gateState: "corrupt",
						gateCorruptSha256: inspected.corruptSha256,
						detail:
							"op.lock.reclaim.gate/owner.json is corrupt; use corrupt-confirmed mode instead",
					},
				};
			}
			if (
				inspected.payload.pid !== target.expectedPid ||
				inspected.payload.token === "" ||
				inspected.payload.token !== target.expectedToken
			) {
				return {
					ok: false,
					failure: {
						ok: false,
						reason: "gate-mismatch",
						gatePath,
						gateRelPath,
						gateState: "stale",
						gateOwner: inspected.payload,
						detail: `op.lock.reclaim.gate owner identity mismatch (expected pid=${target.expectedPid}, token=${target.expectedToken}; actual pid=${inspected.payload.pid}, token=${inspected.payload.token})`,
					},
				};
			}
			return { ok: true };
		}

		if (target.mode === "corrupt-confirmed") {
			if (inspected.status === "active") {
				return {
					ok: false,
					failure: {
						ok: false,
						reason: "gate-active",
						gatePath,
						gateRelPath,
						gateState: "active",
						gateOwner: inspected.payload,
						detail: `op.lock.reclaim.gate is held by active process pid=${inspected.payload.pid}`,
					},
				};
			}
			if (inspected.status === "empty") {
				return {
					ok: false,
					failure: {
						ok: false,
						reason: "gate-mismatch",
						gatePath,
						gateRelPath,
						gateState: "empty",
						detail:
							"op.lock.reclaim.gate is empty; use empty-gate-confirmed mode instead",
					},
				};
			}
			if (inspected.status === "stale") {
				return {
					ok: false,
					failure: {
						ok: false,
						reason: "gate-mismatch",
						gatePath,
						gateRelPath,
						gateState: "stale",
						gateOwner: inspected.payload,
						detail:
							"op.lock.reclaim.gate/owner.json contains a valid stale owner; use dead-pid mode instead",
					},
				};
			}
			if (
				inspected.corruptSha256.toLowerCase() !==
				target.expectedSha256.toLowerCase()
			) {
				return {
					ok: false,
					failure: {
						ok: false,
						reason: "corrupt-hash-mismatch",
						gatePath,
						gateRelPath,
						gateState: "corrupt",
						gateCorruptSha256: inspected.corruptSha256,
						detail: `op.lock.reclaim.gate/owner.json sha256 mismatch (expected=${target.expectedSha256}, actual=${inspected.corruptSha256})`,
					},
				};
			}
			return { ok: true };
		}

		// mode === "empty-gate-confirmed"
		if (inspected.status === "active") {
			return {
				ok: false,
				failure: {
					ok: false,
					reason: "gate-active",
					gatePath,
					gateRelPath,
					gateState: "active",
					gateOwner: inspected.payload,
					detail: `op.lock.reclaim.gate is held by active process pid=${inspected.payload.pid}`,
				},
			};
		}
		if (inspected.status === "stale") {
			return {
				ok: false,
				failure: {
					ok: false,
					reason: "gate-mismatch",
					gatePath,
					gateRelPath,
					gateState: "stale",
					gateOwner: inspected.payload,
					detail:
						"op.lock.reclaim.gate is not empty (contains valid stale owner.json); use dead-pid mode instead",
				},
			};
		}
		if (inspected.status === "corrupt") {
			return {
				ok: false,
				failure: {
					ok: false,
					reason: "gate-mismatch",
					gatePath,
					gateRelPath,
					gateState: "corrupt",
					gateCorruptSha256: inspected.corruptSha256,
					detail:
						"op.lock.reclaim.gate is not empty (contains corrupt owner.json); use corrupt-confirmed mode instead",
				},
			};
		}
		return { ok: true };
	};

	const firstCheck = verifyGateMatches();
	if (!firstCheck.ok) {
		return firstCheck.failure;
	}

	options?.beforeUnlinkGateImpl?.();
	// 二次复核（防御暂停期间 op.lock.reclaim.gate 被替换、变活或写入未知条目）
	const secondCheck = verifyGateMatches();
	if (!secondCheck.ok) {
		return secondCheck.failure;
	}

	try {
		if (target.mode === "dead-pid" || target.mode === "corrupt-confirmed") {
			fs.unlinkSync(ownerJsonPath);
		}
		fs.rmdirSync(gatePath);
	} catch (rmErr) {
		const code = (rmErr as NodeJS.ErrnoException | null | undefined)?.code;
		return {
			ok: false,
			reason: code === "ENOENT" ? "gate-not-found" : "io-error",
			gatePath,
			gateRelPath,
			detail: rmErr instanceof Error ? rmErr.message : String(rmErr),
		};
	}

	return {
		ok: true,
		gatePath,
		gateRelPath,
		recoveredMode: target.mode,
	};
}

function isValidHeldLockGrant(
	grant: OperationLockGrant | undefined,
	expectedLockPath: string,
): grant is OperationLockGrant {
	return (
		grant !== undefined &&
		grant !== null &&
		typeof grant === "object" &&
		validLockGrants.has(grant) &&
		grant.isActive() &&
		isSameResolvedPath(grant.lockPath, expectedLockPath)
	);
}

/**
 * 严格同步的跨进程锁内执行原语：
 * - 编译期阻断 `PromiseLike` 回调，运行期检测返回值含 `then()` 时立即抛 `TypeError("withOperationLock requires a synchronous callback")`；
 * - 签发仅登记在私有 `WeakSet` 的不可伪造 `OperationLockGrant`，`finally` 中先将 `active = false` 并移除登记，再释放 `op.lock`。
 */
export function withOperationLock<T>(
	repoRoot: string,
	manifestPath: string,
	fn: (grant: OperationLockGrant) => T extends PromiseLike<unknown> ? never : T,
	options?: OperationLockOptions,
): WithOperationLockResult<T> {
	const lock = acquireOperationLock(repoRoot, manifestPath, options);
	if (!lock.ok) {
		return lock;
	}

	let active = true;
	const grant: OperationLockGrant = Object.freeze({
		[OPERATION_LOCK_GRANT_BRAND]: true as const,
		lockPath: lock.lockPath,
		lockRelPath: lock.lockRelPath,
		isActive: () => active,
	});
	validLockGrants.add(grant);
	try {
		const value = fn(grant);
		if (
			value !== null &&
			(typeof value === "object" || typeof value === "function") &&
			typeof (value as { then?: unknown }).then === "function"
		) {
			throw new TypeError("withOperationLock requires a synchronous callback");
		}
		return {
			ok: true,
			value: value as T,
			lockPath: lock.lockPath,
			lockRelPath: lock.lockRelPath,
		};
	} finally {
		active = false;
		validLockGrants.delete(grant);
		lock.release();
	}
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
	const fd = fs.openSync(outFilePath, "wx");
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

function parseGitNulPaths(raw: string): Set<string> {
	return new Set(
		raw
			.split("\0")
			.filter(Boolean)
			.map((p) => normalizeRelPath(p)),
	);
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
			const out = execFileSync(
				"git",
				["-c", "core.quotepath=false", "ls-files", "-z"],
				{
					cwd: resolvedRoot,
					encoding: "utf8",
					maxBuffer: GIT_EXEC_MAX_BUFFER,
				},
			);
			const result = parseGitNulPaths(out);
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
				// 0-commit unborn HEAD 仓：以 Git 空树对象对比暂存区（关闭重命名折叠并按 NUL 边界解析）；Git 命令失败原样上抛 fail-closed
				const unbornStaged = execFileSync(
					"git",
					[
						"-c",
						"core.quotepath=false",
						"-c",
						"diff.renames=false",
						"diff",
						"--cached",
						"--no-renames",
						"--name-only",
						"-z",
						GIT_EMPTY_TREE_SHA,
					],
					{
						cwd: resolvedRoot,
						encoding: "utf8",
						maxBuffer: GIT_EXEC_MAX_BUFFER,
					},
				);
				return parseGitNulPaths(unbornStaged);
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
					"-c",
					"diff.renames=false",
					"diff",
					"--cached",
					"--no-renames",
					"--name-only",
					"-z",
					"HEAD",
				],
				{
					cwd: resolvedRoot,
					encoding: "utf8",
					maxBuffer: GIT_EXEC_MAX_BUFFER,
				},
			);
			const result = parseGitNulPaths(staged);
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
			// 关闭重命名折叠并按 NUL 边界解析；Git 执行失败（含 unborn HEAD 下索引损坏）一律原样上抛 fail-closed
			const args = [
				"-c",
				"core.quotepath=false",
				"-c",
				"diff.renames=false",
				"diff",
				"--no-renames",
				"--name-only",
				"-z",
				...(currentHead === null ? [] : ["HEAD"]),
			];
			const out = execFileSync("git", args, {
				cwd: resolvedRoot,
				encoding: "utf8",
				maxBuffer: GIT_EXEC_MAX_BUFFER,
			});
			return parseGitNulPaths(out);
		},
		getUntrackedNonIgnoredFiles(): Set<string> {
			if (!gitPaths) {
				return new Set();
			}
			// 按 NUL 边界解析；Git 执行失败（含 unborn HEAD 下索引损坏）一律原样上抛 fail-closed
			const out = execFileSync(
				"git",
				[
					"-c",
					"core.quotepath=false",
					"ls-files",
					"--others",
					"--exclude-standard",
					"-z",
				],
				{
					cwd: resolvedRoot,
					encoding: "utf8",
					maxBuffer: GIT_EXEC_MAX_BUFFER,
				},
			);
			const result = new Set<string>();
			for (const rel of parseGitNulPaths(out)) {
				if (!isIgnoredSystemFile(rel)) {
					result.add(rel);
				}
			}
			return result;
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
				`lengxi-head-hash-${process.pid}-${Date.now().toString(36)}-${crypto.randomBytes(6).toString("hex")}.tmp`,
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
			conflicts: [buildOperationLockConflict(lock)],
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
		let st: fs.Stats | null;
		try {
			if (hasSymlinkSegment(repoRoot, fullDir)) {
				remainingDirs.push(relDir);
				continue;
			}
			st = lstatSafe(fullDir);
		} catch {
			remainingDirs.push(relDir);
			continue;
		}
		if (!st) continue;
		if (!st.isDirectory()) {
			// 非真实目录（如符号链接或被替换为普通文件）：严禁跟随或删除
			remainingDirs.push(relDir);
			continue;
		}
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

function cleanupNewlyCreatedDirsForRollback(
	repoRoot: string,
	newlyCreatedDirs: readonly string[],
):
	| { ok: true; remainingDirs: string[] }
	| { ok: false; remainingDirs: string[]; detail: string } {
	if (newlyCreatedDirs.length === 0) {
		return { ok: true, remainingDirs: [] };
	}
	const { remainingDirs } = removeEmptyCreatedDirs(repoRoot, newlyCreatedDirs);
	if (remainingDirs.length === 0) {
		return { ok: true, remainingDirs: [] };
	}
	const remainingSet = new Set(remainingDirs);
	for (const relDir of remainingDirs) {
		const fullDir = path.join(repoRoot, relDir);
		try {
			if (hasSymlinkSegment(repoRoot, fullDir)) {
				return {
					ok: false,
					remainingDirs,
					detail: `newly created directory contains symbolic link: ${relDir}`,
				};
			}
			const st = lstatSafe(fullDir);
			if (!st) {
				continue;
			}
			if (!st.isDirectory()) {
				return {
					ok: false,
					remainingDirs,
					detail: `newly created directory was replaced by non-directory: ${relDir}`,
				};
			}
			const children = fs.readdirSync(fullDir);
			for (const child of children) {
				const childRel = normalizeRelPath(path.join(relDir, child));
				if (!remainingSet.has(childRel)) {
					return {
						ok: false,
						remainingDirs,
						detail: `newly created directory contains unexpected entry: ${childRel}`,
					};
				}
			}
		} catch (err) {
			return {
				ok: false,
				remainingDirs,
				detail: `failed to verify newly created directory ${relDir}: ${err instanceof Error ? err.message : String(err)}`,
			};
		}
	}
	return { ok: true, remainingDirs };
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

function verifyDestUnchangedAfterFailedPreimageMove(
	destFile: string,
	primaryPreimagePath: string,
	fallbackPreimagePath: string | null,
	priorSha256: string | null,
): boolean {
	if (priorSha256 === null) return false;
	try {
		if (lstatSafe(primaryPreimagePath) !== null) return false;
		if (fallbackPreimagePath && lstatSafe(fallbackPreimagePath) !== null) {
			return false;
		}
		const st = lstatSafe(destFile);
		if (!st?.isFile()) return false;
		return sha256File(destFile) === priorSha256;
	} catch {
		return false;
	}
}

type ProtectedExecResult =
	| { ok: true; skippedIdentical?: boolean; materializedSha256?: string | null }
	| {
			ok: false;
			isIo: boolean;
			diskUnchanged: boolean;
			diskRestoredCleanly?: boolean;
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
	destInstallOptions?: InstallExclusiveOptions;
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
		destInstallOptions,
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

	const verifyNewDestUnchangedAfterInstallError = (): boolean => {
		try {
			if (!validateBaselineHead(expectedHead, git.getHeadCommit(), false).ok) {
				return false;
			}
			if (hasSymlinkSegment(repoRoot, destFile)) {
				return false;
			}
			if (lstatSafe(destFile) !== null) {
				return false;
			}
			if (lstatSafe(stagePath) !== null) {
				return false;
			}
			if (git.getStagedFiles().has(relPath)) {
				return false;
			}
			return true;
		} catch {
			return false;
		}
	};

	const verifyExistingDestRestoredCleanly = (
		ret: ReturnCapturedPreimageResult,
		activePreimagePath: string,
		capturedIsolatedHash: string,
	): boolean => {
		if (priorSha256 === null) return false;
		try {
			if (!ret.returnedToDest) return false;
			if (ret.conflictBackupPath) return false;
			if (ret.pendingPreimageCleanupPath) return false;
			if (capturedIsolatedHash !== priorSha256) return false;
			if (!validateBaselineHead(expectedHead, git.getHeadCommit(), false).ok) {
				return false;
			}
			if (hasSymlinkSegment(repoRoot, destFile)) {
				return false;
			}
			const restoredStat = lstatSafe(destFile);
			if (!restoredStat?.isFile()) {
				return false;
			}
			if (sha256File(destFile) !== priorSha256) {
				return false;
			}
			if (lstatSafe(activePreimagePath) !== null) {
				return false;
			}
			if (lstatSafe(stagePath) !== null) {
				return false;
			}
			if (git.getStagedFiles().has(relPath)) {
				return false;
			}
			return true;
		} catch {
			return false;
		}
	};

	let touchedDestOrPreimage = false;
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
				diskUnchanged: true,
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
				diskUnchanged: true,
				syncReason: "staged-index-changed",
				resetReason: "staged-index-changed",
			};
		}

		if (hasSymlinkSegment(repoRoot, destFile)) {
			safeUnlink(stagePath);
			return {
				ok: false,
				isIo: false,
				diskUnchanged: true,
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
					diskUnchanged: true,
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
					diskUnchanged: true,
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
					diskUnchanged: true,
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
					diskUnchanged: true,
					syncReason: "io-error",
					resetReason: "io-error",
					detail: "missing preimage path for existing target overwrite",
				};
			}

			let capturedFallbackPreimagePath: string | null = null;
			let activePreimage: string;
			touchedDestOrPreimage = true;
			try {
				activePreimage = moveDestToPreimage(
					repoRoot,
					destFile,
					preimagePath,
					(fallbackRel) => {
						capturedFallbackPreimagePath = path.join(repoRoot, fallbackRel);
						onFallbackPreimageRelPath?.(fallbackRel);
					},
				);
			} catch (moveErr) {
				safeUnlink(stagePath);
				const locked = isLockError(moveErr);
				const unchanged = verifyDestUnchangedAfterFailedPreimageMove(
					destFile,
					preimagePath,
					capturedFallbackPreimagePath,
					priorSha256,
				);
				return {
					ok: false,
					isIo: true,
					diskUnchanged: unchanged,
					syncReason: locked ? "file-locked" : "io-error",
					resetReason: locked ? "file-locked" : "io-error",
					detail: moveErr instanceof Error ? moveErr.message : String(moveErr),
				};
			}
			let isolatedHash: string;
			try {
				isolatedHash = sha256File(activePreimage);
			} catch (hashErr) {
				safeUnlink(stagePath);
				// 前像隔离后若读哈希抛 EBUSY/I/O 错，必须立即尝试归还前像避免主仓目标消失，且保守不判自动回滚
				const ret = returnCapturedPreimage(
					activePreimage,
					destFile,
					priorSha256,
					conflictsDir,
					relPath,
				);
				const locked = isLockError(hashErr);
				return {
					ok: false,
					isIo: true,
					diskUnchanged: false,
					diskRestoredCleanly: false,
					syncReason: locked ? "file-locked" : "io-error",
					resetReason: locked ? "file-locked" : "io-error",
					detail: hashErr instanceof Error ? hashErr.message : String(hashErr),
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
					diskUnchanged: false,
					diskRestoredCleanly: false,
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
				installExclusive(stagePath, destFile, stagedSha256, destInstallOptions);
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
						diskUnchanged: false,
						diskRestoredCleanly: false,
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
				const diskRestoredCleanly = verifyExistingDestRestoredCleanly(
					ret,
					activePreimage,
					isolatedHash,
				);
				const locked = isLockError(installErr);
				return {
					ok: false,
					isIo: true,
					diskUnchanged: false,
					diskRestoredCleanly,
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
				diskUnchanged: true,
				syncReason: driftSyncReason(),
				resetReason: "modified-since-sync",
				detail: "target file vanished after precheck",
			};
		}

		touchedDestOrPreimage = true;
		try {
			installExclusive(stagePath, destFile, stagedSha256, destInstallOptions);
		} catch (installErr) {
			safeUnlink(stagePath);
			if (isConcurrentInstallError(installErr)) {
				return {
					ok: false,
					isIo: false,
					diskUnchanged: false,
					diskRestoredCleanly: false,
					syncReason: driftSyncReason(),
					resetReason: "modified-since-sync",
					detail: "target file appeared concurrently during exclusive install",
				};
			}
			const locked = isLockError(installErr);
			const diskUnchanged = verifyNewDestUnchangedAfterInstallError();
			return {
				ok: false,
				isIo: true,
				diskUnchanged,
				diskRestoredCleanly: false,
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
			diskUnchanged: !touchedDestOrPreimage,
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

	let touchedDestOrPreimage = false;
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
				diskUnchanged: true,
				syncReason: headCheck.reason,
				resetReason: headCheck.reason,
				detail: headCheck.detail,
			};
		}
		if (git.getStagedFiles().has(relPath)) {
			return {
				ok: false,
				isIo: false,
				diskUnchanged: true,
				syncReason: "staged-index-changed",
				resetReason: "staged-index-changed",
			};
		}

		if (hasSymlinkSegment(repoRoot, destFile)) {
			return {
				ok: false,
				isIo: false,
				diskUnchanged: true,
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
					diskUnchanged: true,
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
				diskUnchanged: true,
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
				diskUnchanged: true,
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
				diskUnchanged: true,
				syncReason: driftSyncReason,
				resetReason: "modified-since-sync",
				detail: "target file modified after precheck",
			};
		}

		if (!preimagePath) {
			return {
				ok: false,
				isIo: true,
				diskUnchanged: true,
				syncReason: "io-error",
				resetReason: "io-error",
				detail: "missing preimage path for protected delete",
			};
		}

		let capturedFallbackPreimagePath: string | null = null;
		let activePreimage: string;
		touchedDestOrPreimage = true;
		try {
			activePreimage = moveDestToPreimage(
				repoRoot,
				destFile,
				preimagePath,
				(fallbackRel) => {
					capturedFallbackPreimagePath = path.join(repoRoot, fallbackRel);
					onFallbackPreimageRelPath?.(fallbackRel);
				},
			);
		} catch (moveErr) {
			const locked = isLockError(moveErr);
			const unchanged = verifyDestUnchangedAfterFailedPreimageMove(
				destFile,
				preimagePath,
				capturedFallbackPreimagePath,
				priorSha256,
			);
			return {
				ok: false,
				isIo: true,
				diskUnchanged: unchanged,
				syncReason: locked ? "file-locked" : "io-error",
				resetReason: locked ? "file-locked" : "io-error",
				detail: moveErr instanceof Error ? moveErr.message : String(moveErr),
			};
		}
		let isolatedHash: string;
		try {
			isolatedHash = sha256File(activePreimage);
		} catch (hashErr) {
			// 前像隔离后若读哈希抛 EBUSY/I/O 错，立即尝试归还前像避免主仓目标暂缺，且保守不判自动回滚
			const ret = returnCapturedPreimage(
				activePreimage,
				destFile,
				priorSha256,
				conflictsDir,
				relPath,
			);
			const locked = isLockError(hashErr);
			return {
				ok: false,
				isIo: true,
				diskUnchanged: false,
				diskRestoredCleanly: false,
				syncReason: locked ? "file-locked" : "io-error",
				resetReason: locked ? "file-locked" : "io-error",
				detail: hashErr instanceof Error ? hashErr.message : String(hashErr),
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
				diskUnchanged: false,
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
			diskUnchanged: !touchedDestOrPreimage,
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
	let touchedDestOrPreimage = false;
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
				diskUnchanged: true,
				syncReason: headCheck.reason,
				resetReason: headCheck.reason,
				detail: headCheck.detail,
			};
		}
		if (git.getStagedFiles().has(relPath)) {
			return {
				ok: false,
				isIo: false,
				diskUnchanged: true,
				syncReason: "staged-index-changed",
				resetReason: "staged-index-changed",
			};
		}

		if (hasSymlinkSegment(repoRoot, destFile)) {
			return {
				ok: false,
				isIo: false,
				diskUnchanged: true,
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
					diskUnchanged: true,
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
					diskUnchanged: true,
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
					diskUnchanged: true,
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
					diskUnchanged: true,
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
					diskUnchanged: true,
					syncReason: "io-error",
					resetReason: "io-error",
					detail: "missing preimage path for tracked restore",
				};
			}
			let capturedFallbackPreimagePath: string | null = null;
			touchedDestOrPreimage = true;
			try {
				activePreimage = moveDestToPreimage(
					repoRoot,
					destFile,
					preimagePath,
					(fallbackRel) => {
						capturedFallbackPreimagePath = path.join(repoRoot, fallbackRel);
						onFallbackPreimageRelPath?.(fallbackRel);
					},
				);
			} catch (moveErr) {
				safeUnlink(stagePath);
				const locked = isLockError(moveErr);
				const unchanged = verifyDestUnchangedAfterFailedPreimageMove(
					destFile,
					preimagePath,
					capturedFallbackPreimagePath,
					priorSha256,
				);
				return {
					ok: false,
					isIo: true,
					diskUnchanged: unchanged,
					syncReason: locked ? "file-locked" : "io-error",
					resetReason: locked ? "file-locked" : "io-error",
					detail: moveErr instanceof Error ? moveErr.message : String(moveErr),
				};
			}
			try {
				isolatedPreHash = sha256File(activePreimage);
			} catch (hashErr) {
				safeUnlink(stagePath);
				// 前像隔离后若读哈希抛 EBUSY/I/O 错，立即尝试归还前像避免主仓目标暂缺，且保守不判自动回滚
				const ret = returnCapturedPreimage(
					activePreimage,
					destFile,
					priorSha256,
					conflictsDir,
					relPath,
				);
				const locked = isLockError(hashErr);
				return {
					ok: false,
					isIo: true,
					diskUnchanged: false,
					diskRestoredCleanly: false,
					syncReason: locked ? "file-locked" : "io-error",
					resetReason: locked ? "file-locked" : "io-error",
					detail: hashErr instanceof Error ? hashErr.message : String(hashErr),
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
					diskUnchanged: false,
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
				diskUnchanged: true,
				syncReason: driftSyncReason,
				resetReason: driftResetReason,
				detail: "target file vanished after precheck",
			};
		}

		touchedDestOrPreimage = true;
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
						diskUnchanged: false,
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
					diskUnchanged: false,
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
					diskUnchanged: false,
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
					diskUnchanged: false,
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
			diskUnchanged: !touchedDestOrPreimage,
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

interface ReconcileInProgressOptions {
	git: GitRepoAdapter;
	expectedHead: string;
}

interface ReconcileInProgressResult {
	headConflict: Extract<BaselineHeadValidationResult, { ok: false }> | null;
	entries: Record<string, MaterializedEntry>;
	stagedConflicts: string[];
	mismatches: string[];
	updatedPendingOps: MaterializationPlannedOp[];
	pendingOpsMutated: boolean;
	deferredPreimageCleanups: string[];
}

/**
 * 抗硬中断（SIGKILL / 半途 EBUSY / 前像隔离中断）两阶段实态对账（K04）：
 * - 阶段 1（纯只读分类，零磁盘变动）：先验 `validateBaselineHead(expectedHead)`，再读 `git.getStagedFiles()`；凡已暂存路径记入 `stagedConflicts` 并原地冻结 `op`（零移动、零安装、零删前像，完整保留于 `updatedPendingOps`）；非暂存项同步检验目标与前像软链逃逸边界；
 * - 阶段 2：仅对无暂存冲突、无软链逃逸项执行前像/磁盘对账，并在每项磁盘操作前再次复核 HEAD 与暂存状态。
 */
function reconcileInProgressManifest(
	repoRoot: string,
	manifest: ContentMaterializationManifest,
	syncStateDir: string,
	options: ReconcileInProgressOptions,
): ReconcileInProgressResult {
	const reconciled: Record<string, MaterializedEntry> = { ...manifest.entries };
	const stagedConflicts: string[] = [];
	const stagedConflictSeen = new Set<string>();
	const mismatches: string[] = [];
	const updatedPendingOps: MaterializationPlannedOp[] = (
		manifest.pendingOps ?? []
	).map((op) => ({ ...op }));
	let pendingOpsMutated = false;
	const deferredPreimageCleanups: string[] = [];

	if (manifest.status !== "in-progress" || updatedPendingOps.length === 0) {
		return {
			headConflict: null,
			entries: reconciled,
			stagedConflicts,
			mismatches,
			updatedPendingOps,
			pendingOpsMutated,
			deferredPreimageCleanups,
		};
	}

	// 阶段 1：纯只读分类（零磁盘变动）
	const headCheck = validateBaselineHead(
		options.expectedHead,
		options.git.getHeadCommit(),
		false,
	);
	if (!headCheck.ok) {
		return {
			headConflict: headCheck,
			entries: reconciled,
			stagedConflicts,
			mismatches,
			updatedPendingOps,
			pendingOpsMutated,
			deferredPreimageCleanups,
		};
	}

	const stagedFiles = options.git.getStagedFiles();
	const eligibleOps: Array<{
		op: MaterializationPlannedOp;
		fullPath: string;
		destStat: fs.Stats | null;
		preimageFull: string | null;
		preimageExists: boolean;
	}> = [];

	for (const op of updatedPendingOps) {
		if (stagedFiles.has(op.relPath)) {
			if (!stagedConflictSeen.has(op.relPath)) {
				stagedConflictSeen.add(op.relPath);
				stagedConflicts.push(op.relPath);
			}
			// 原地冻结 op：零移动、零安装、零删前像，完整保留在 updatedPendingOps
			continue;
		}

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
		if (
			destStat !== null &&
			(destStat.isDirectory() || destStat.isSymbolicLink())
		) {
			mismatches.push(op.relPath);
			continue;
		}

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
			if (escapes || hasSymlinkSegment(repoRoot, candidate)) {
				mismatches.push(op.relPath);
				continue;
			}
			preimageFull = candidate;
			let preStat: fs.Stats | null = null;
			try {
				preStat = lstatSafe(candidate);
			} catch {
				mismatches.push(op.relPath);
				continue;
			}
			if (preStat) {
				if (!preStat.isFile()) {
					mismatches.push(op.relPath);
					continue;
				}
				preimageExists = true;
			}
		}

		eligibleOps.push({
			op,
			fullPath,
			destStat,
			preimageFull,
			preimageExists,
		});
	}

	// 阶段 2：仅对无暂存冲突、无软链逃逸项执行既有对账
	const conflictsDir = path.join(syncStateDir, "conflicts");

	for (const item of eligibleOps) {
		const { op, fullPath, preimageFull } = item;
		let { preimageExists } = item;
		let exists = item.destStat !== null;

		const liveHeadCheck = validateBaselineHead(
			options.expectedHead,
			options.git.getHeadCommit(),
			false,
		);
		if (!liveHeadCheck.ok) {
			return {
				headConflict: liveHeadCheck,
				entries: reconciled,
				stagedConflicts,
				mismatches,
				updatedPendingOps,
				pendingOpsMutated,
				deferredPreimageCleanups,
			};
		}
		if (options.git.getStagedFiles().has(op.relPath)) {
			if (!stagedConflictSeen.has(op.relPath)) {
				stagedConflictSeen.add(op.relPath);
				stagedConflicts.push(op.relPath);
			}
			continue;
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
					materializedSha256:
						op.origin === "deleted-preset"
							? null
							: (manifest.entries[op.relPath]?.materializedSha256 ?? null),
				};
			} else {
				mismatches.push(op.relPath);
			}
		}
	}

	return {
		headConflict: null,
		entries: reconciled,
		stagedConflicts,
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

type TrustedFirstTakeoverBaselineResult =
	| { ok: true; kind: "untracked"; priorSha256: null }
	| { ok: true; kind: "tracked"; priorSha256: string }
	| { ok: false; reason: SyncConflictReason; detail?: string };

/**
 * 首次接管唯一可信基线判定（K01）：
 * - 先固定核验 `HEAD` 与暂存区归属；
 * - 未跟踪路径返回 `{ kind: "untracked", priorSha256: null }`；
 * - 已跟踪路径永远以 `git.getHeadFileSha256(relPath)`（过滤后 HEAD 字节）为可信 `priorSha256`，
 *   返回前二次复核 `HEAD` 未移动后写入 `baselineHead::relPath` 缓存，绝不采信当前磁盘 `diskHash`。
 */
function resolveTrustedFirstTakeoverBaseline(
	relPath: string,
	baselineHead: string,
	git: GitRepoAdapter,
	trackedFiles: ReadonlySet<string>,
	headShaCache: Map<string, string>,
): TrustedFirstTakeoverBaselineResult {
	const headCheck = validateBaselineHead(
		baselineHead,
		git.getHeadCommit(),
		false,
	);
	if (!headCheck.ok) {
		return {
			ok: false,
			reason: headCheck.reason,
			detail: headCheck.detail,
		};
	}

	if (git.getStagedFiles().has(relPath)) {
		return {
			ok: false,
			reason: "staged-index-changed",
		};
	}

	if (!trackedFiles.has(relPath)) {
		return {
			ok: true,
			kind: "untracked",
			priorSha256: null,
		};
	}

	const cacheKey = `${baselineHead}::${relPath}`;
	const cached = headShaCache.get(cacheKey);
	if (cached !== undefined) {
		return {
			ok: true,
			kind: "tracked",
			priorSha256: cached,
		};
	}

	const headSha = git.getHeadFileSha256(relPath);
	const headCheckAfter = validateBaselineHead(
		baselineHead,
		git.getHeadCommit(),
		false,
	);
	if (!headCheckAfter.ok) {
		return {
			ok: false,
			reason: headCheckAfter.reason,
			detail: headCheckAfter.detail,
		};
	}
	if (headSha === null) {
		return {
			ok: false,
			reason: "io-error",
			detail: `failed to read trusted HEAD filtered sha256 for tracked file: ${relPath}`,
		};
	}

	headShaCache.set(cacheKey, headSha);
	return {
		ok: true,
		kind: "tracked",
		priorSha256: headSha,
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
			conflicts: [buildOperationLockConflict(lock)],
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
		let earlyUntouchedPaths: string[] = [];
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
			if (conflicts.length === 0 && headCheck.ok) {
				const rec = reconcileInProgressManifest(
					repoRoot,
					priorManifest,
					syncStateDir,
					{ git, expectedHead: headCheck.baselineHead },
				);
				priorEntries = rec.entries;
				if (rec.headConflict) {
					pushConflict(
						manifestRelPath,
						rec.headConflict.reason,
						rec.headConflict.detail,
					);
				}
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
								new Set([
									manifestRelPath,
									...rec.mismatches,
									...rec.stagedConflicts,
								]),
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
				for (const sPath of rec.stagedConflicts) {
					pushConflict(sPath, "staged-index-changed");
				}
				for (const mPath of rec.mismatches) {
					pushConflict(mPath, "in-progress-mismatch");
				}
				earlyUntouchedPaths = Array.from(
					new Set([...rec.mismatches, ...rec.stagedConflicts]),
				);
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
				untouchedPaths: earlyUntouchedPaths,
				conflicts,
			};
		}

		const trackedFiles = git.getTrackedFiles();
		const stagedFiles = git.getStagedFiles();
		const worktreeModifiedFiles = git.getWorktreeModifiedFiles();

		const baselineHead = headCheck.baselineHead;
		const headShaCache = new Map<string, string>();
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
				let priorSha256: string | null = null;

				if (prior) {
					if (prior.origin === "deleted-preset") {
						if (existsOnDisk) {
							pushConflict(relPath, "unexpected-file-at-deleted-preset");
							continue;
						}
						origin = "overwritten-tracked";
						priorSha256 = null;
					} else {
						if (prior.materializedSha256 === null) {
							pushConflict(
								relPath,
								"modified-shadow",
								"managed manifest entry is missing materializedSha256",
							);
							continue;
						}
						if (existsOnDisk && diskHash !== prior.materializedSha256) {
							pushConflict(relPath, "modified-shadow");
							continue;
						}
						origin = prior.origin;
						priorSha256 = existsOnDisk ? prior.materializedSha256 : null;
					}
				} else {
					const trusted = resolveTrustedFirstTakeoverBaseline(
						relPath,
						baselineHead,
						git,
						trackedFiles,
						headShaCache,
					);
					if (!trusted.ok) {
						pushConflict(relPath, trusted.reason, trusted.detail);
						continue;
					}
					if (trusted.kind === "untracked") {
						if (existsOnDisk) {
							pushConflict(relPath, "unknown-untracked-file");
							continue;
						}
						origin = "created";
						priorSha256 = null;
					} else {
						if (
							!existsOnDisk ||
							worktreeModifiedFiles.has(relPath) ||
							diskHash !== trusted.priorSha256
						) {
							pushConflict(
								relPath,
								"dirty-tracked-file",
								!existsOnDisk
									? "tracked file missing from worktree before first takeover"
									: diskHash !== trusted.priorSha256
										? "tracked worktree bytes differ from trusted HEAD baseline"
										: undefined,
							);
							continue;
						}
						origin = "overwritten-tracked";
						priorSha256 = trusted.priorSha256;
					}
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
						if (prior.materializedSha256 === null) {
							pushConflict(
								relPath,
								"modified-shadow",
								"managed manifest entry is missing materializedSha256",
							);
							continue;
						}
						if (diskHash !== prior.materializedSha256) {
							pushConflict(relPath, "modified-shadow");
							continue;
						}
						const trustedPriorSha = prior.materializedSha256;
						scheduledRemovalPaths.add(relPath);
						const preimageRelPath = allocPreimageRel(relPath);
						if (prior.origin === "created") {
							removeQueue.push({
								relPath,
								destFile,
								op: "remove-created",
								nextEntry: null,
								hadPriorEntry: true,
								priorSha256: trustedPriorSha,
								preimageRelPath,
							});
							plannedOps.push({
								relPath,
								op: "remove-created",
								origin: "created",
								priorSha256: trustedPriorSha,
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
								priorSha256: trustedPriorSha,
								preimageRelPath,
							});
							plannedOps.push({
								relPath,
								op: "delete-preset",
								origin: "deleted-preset",
								priorSha256: trustedPriorSha,
								targetSha256: null,
								preimageRelPath,
							});
						}
					} else {
						const trusted = resolveTrustedFirstTakeoverBaseline(
							relPath,
							baselineHead,
							git,
							trackedFiles,
							headShaCache,
						);
						if (!trusted.ok) {
							pushConflict(relPath, trusted.reason, trusted.detail);
							continue;
						}
						if (trusted.kind === "untracked") {
							pushConflict(relPath, "unknown-untracked-file");
							continue;
						}
						if (
							worktreeModifiedFiles.has(relPath) ||
							diskHash !== trusted.priorSha256
						) {
							pushConflict(
								relPath,
								"dirty-tracked-file",
								diskHash !== trusted.priorSha256
									? "tracked worktree bytes differ from trusted HEAD baseline"
									: undefined,
							);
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
							priorSha256: trusted.priorSha256,
							preimageRelPath,
						});
						plannedOps.push({
							relPath,
							op: "delete-preset",
							origin: "deleted-preset",
							priorSha256: trusted.priorSha256,
							targetSha256: null,
							preimageRelPath,
						});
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

			if (prior.materializedSha256 === null) {
				pushConflict(
					relPath,
					"modified-shadow",
					"managed manifest entry is missing materializedSha256",
				);
				continue;
			}
			const diskHash = exists ? sha256File(full) : null;
			if (exists && diskHash !== prior.materializedSha256) {
				pushConflict(relPath, "modified-shadow");
				continue;
			}
			const trustedPriorSha = prior.materializedSha256;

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
						priorSha256: trustedPriorSha,
						preimageRelPath,
					});
					plannedOps.push({
						relPath,
						op: "remove-created",
						origin: "created",
						priorSha256: trustedPriorSha,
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
						priorSha256: exists ? trustedPriorSha : null,
						...(preimageRelPath ? { preimageRelPath } : {}),
					});
					plannedOps.push({
						relPath,
						op: "delete-preset",
						origin: "deleted-preset",
						priorSha256: exists ? trustedPriorSha : null,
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
						priorSha256: exists ? trustedPriorSha : null,
						targetSha256: targetHeadSha,
						...(preimageRelPath ? { preimageRelPath } : {}),
					});
					plannedOps.push({
						relPath,
						op: "restore-worktree-tracked",
						origin: "overwritten-tracked",
						priorSha256: exists ? trustedPriorSha : null,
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

				if (
					liveDestStat?.isFile() &&
					liveDestHash === item.priorSha256 &&
					liveDestHash === item.srcHash
				) {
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
			conflicts: [buildOperationLockConflict(lock)],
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
			{ git, expectedHead: baselineHead },
		);
		if (reconciled.headConflict) {
			return {
				ok: false,
				reason: reconciled.headConflict.reason,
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
						reason: reconciled.headConflict.reason,
						detail: reconciled.headConflict.detail,
					},
				],
			};
		}
		const entries = reconciled.entries;
		const mismatchedSet = new Set(reconciled.mismatches);
		const stagedConflictSet = new Set(reconciled.stagedConflicts);
		const frozenSet = new Set([...mismatchedSet, ...stagedConflictSet]);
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
						new Set([
							manifestRelPath,
							...reconciled.mismatches,
							...reconciled.stagedConflicts,
						]),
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

		// 若所有 pendingOps 已全部对账达标且零残余条目（含零 stagedConflicts，如上次 reset 删清单前中断），直接清目录删清单自愈
		if (
			Object.keys(entries).length === 0 &&
			mismatchedSet.size === 0 &&
			stagedConflictSet.size === 0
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

		const stagedFiles = git.getStagedFiles();
		const conflicts: ResetConflict[] = [];
		const unresolvedEntries: Record<string, MaterializedEntry> = {};

		for (const rel of mismatchedSet) {
			conflicts.push({ relPath: rel, reason: "in-progress-mismatch" });
			if (entries[rel]) {
				unresolvedEntries[rel] = entries[rel];
			}
		}
		for (const rel of stagedConflictSet) {
			conflicts.push({ relPath: rel, reason: "staged-index-changed" });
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
			if (frozenSet.has(entry.relPath)) continue;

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
				if (entry.materializedSha256 === null) {
					conflicts.push({
						relPath: entry.relPath,
						reason: "modified-since-sync",
						detail: "managed manifest entry is missing materializedSha256",
					});
					unresolvedEntries[entry.relPath] = entry;
					continue;
				}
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
				if (isBadType || diskHash !== entry.materializedSha256) {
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
					priorSha256: entry.materializedSha256,
					preimageRelPath: allocPreimageRel(entry.relPath),
				});
			} else if (entry.origin === "overwritten-tracked") {
				if (entry.materializedSha256 === null) {
					conflicts.push({
						relPath: entry.relPath,
						reason: "modified-since-sync",
						detail: "managed manifest entry is missing materializedSha256",
					});
					unresolvedEntries[entry.relPath] = entry;
					continue;
				}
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
					if (isBadType || diskHash !== entry.materializedSha256) {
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
					priorSha256: exists ? entry.materializedSha256 : null,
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

		// 写盘前原子落盘 reset in-progress WAL（携带全量 targetHeadSha、preimageRelPath、既有冲突备份与冻结暂存项）
		const carriedFrozenOps = reconciled.updatedPendingOps.filter((op) =>
			frozenSet.has(op.relPath),
		);
		const resetPendingMap = new Map<string, MaterializationPlannedOp>();
		for (const op of carriedFrozenOps) {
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
			...frozenSet,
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
				carriedFrozenOps.map((op) => [op.relPath, op]),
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

	const expectedLockPath = path.join(syncStateDir, "op.lock");
	const expectedLockRelPath = normalizeRelPath(
		path.relative(repoRoot, expectedLockPath),
	);
	let acquiredLock: Extract<OperationLockAcquireResult, { ok: true }> | null =
		null;
	if (options.heldLock !== undefined) {
		if (!isValidHeldLockGrant(options.heldLock, expectedLockPath)) {
			return {
				ok: false,
				action: "rejected",
				relPath,
				reason: "file-locked",
				conflicts: [
					{
						relPath: expectedLockRelPath,
						reason: "file-locked",
						detail:
							"invalid, expired, forged, or mismatched OperationLockGrant supplied via heldLock",
					},
				],
			};
		}
	} else {
		const lock = acquireOperationLock(repoRoot, manifestPath);
		if (!lock.ok) {
			return {
				ok: false,
				action: "rejected",
				relPath,
				reason: "file-locked",
				conflicts: [buildOperationLockConflict(lock)],
			};
		}
		acquiredLock = lock;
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
		const persistConflictBackupWal = (
			writeWalFn: () => void,
			origConflict: SyncConflict,
			pendingPreimageCleanupPath?: string,
		): SinglePathWatcherResult | null => {
			try {
				writeWalFn();
			} catch (walErr) {
				const walReason: SyncConflictReason = isLockError(walErr)
					? "file-locked"
					: "io-error";
				return {
					ok: false,
					action: "rejected",
					relPath,
					reason: walReason,
					conflicts: [
						origConflict,
						{
							relPath: manifestRelPath,
							reason: walReason,
							detail: `failed to persist conflictBackupRelPath to WAL; preimage preserved, manifest remains in-progress and requires explicit reconciliation: ${walErr instanceof Error ? walErr.message : String(walErr)}`,
						},
					],
				};
			}
			if (pendingPreimageCleanupPath) {
				safeUnlink(pendingPreimageCleanupPath);
			}
			return null;
		};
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
			const headShaCache = new Map<string, string>();
			const rollbackWatcherWal = (
				createdDirsToRestore: string[],
			): { ok: true } | { ok: false; error: unknown } => {
				try {
					revision += 1;
					writeManifest(manifestPath, {
						...manifestBase,
						version: 2,
						status: "committed",
						revision,
						operation: "sync",
						updatedAt: new Date().toISOString(),
						baselineHead,
						entries: manifest.entries,
						createdDirs: createdDirsToRestore,
					});
					return { ok: true };
				} catch (rollbackErr) {
					return { ok: false, error: rollbackErr };
				}
			};
			const rejectWithRollbackFailure = (
				origConflict: SyncConflict,
				rbError: unknown,
			): SinglePathWatcherResult => ({
				ok: false,
				action: "rejected",
				relPath,
				reason: "io-error",
				conflicts: [
					origConflict,
					{
						relPath: manifestRelPath,
						reason: isLockError(rbError) ? "file-locked" : "io-error",
						detail: `WAL rollback failed; manifest remains in-progress and requires explicit reconciliation: ${rbError instanceof Error ? rbError.message : String(rbError)}`,
					},
				],
			});
			try {
				const staged = stageCopyWithSha256(sourceFull, primaryStagePath);
				const stagedSha256 = staged.stagedSha256;
				const diskHash = destExists ? sha256File(destFile) : null;
				let origin: MaterializedOrigin;
				let trustedPriorSha256: string | null = null;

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
						trustedPriorSha256 = null;
					} else {
						if (prior.materializedSha256 === null) {
							return {
								ok: false,
								action: "rejected",
								relPath,
								reason: "modified-shadow",
								conflicts: [
									{
										relPath,
										reason: "modified-shadow",
										detail:
											"managed manifest entry is missing materializedSha256",
									},
								],
							};
						}
						if (destExists && diskHash !== prior.materializedSha256) {
							return {
								ok: false,
								action: "rejected",
								relPath,
								reason: "modified-shadow",
								conflicts: [{ relPath, reason: "modified-shadow" }],
							};
						}
						origin = prior.origin;
						trustedPriorSha256 = destExists ? prior.materializedSha256 : null;
					}
				} else {
					const trusted = resolveTrustedFirstTakeoverBaseline(
						relPath,
						baselineHead,
						git,
						trackedFiles,
						headShaCache,
					);
					if (!trusted.ok) {
						return {
							ok: false,
							action: "rejected",
							relPath,
							reason: trusted.reason,
							conflicts: [
								{
									relPath,
									reason: trusted.reason,
									...(trusted.detail ? { detail: trusted.detail } : {}),
								},
							],
						};
					}
					if (trusted.kind === "untracked") {
						if (destExists) {
							return {
								ok: false,
								action: "rejected",
								relPath,
								reason: "unknown-untracked-file",
								conflicts: [{ relPath, reason: "unknown-untracked-file" }],
							};
						}
						origin = "created";
						trustedPriorSha256 = null;
					} else {
						if (
							!destExists ||
							worktreeModified.has(relPath) ||
							diskHash !== trusted.priorSha256
						) {
							return {
								ok: false,
								action: "rejected",
								relPath,
								reason: "dirty-tracked-file",
								conflicts: [
									{
										relPath,
										reason: "dirty-tracked-file",
										detail: !destExists
											? "tracked file missing from worktree before first takeover"
											: diskHash !== trusted.priorSha256
												? "tracked worktree bytes differ from trusted HEAD baseline"
												: undefined,
									},
								],
							};
						}
						origin = "overwritten-tracked";
						trustedPriorSha256 = trusted.priorSha256;
					}
				}

				// 同内容 skipped-identical 免写 WAL；复核 HEAD/暂存/目标真实字节均与可信基线一致
				if (
					destExists &&
					trustedPriorSha256 !== null &&
					trustedPriorSha256 === stagedSha256 &&
					diskHash === trustedPriorSha256
				) {
					const skipHeadCheck = validateBaselineHead(
						baselineHead,
						git.getHeadCommit(),
						false,
					);
					if (!skipHeadCheck.ok) {
						return {
							ok: false,
							action: "rejected",
							relPath,
							reason: skipHeadCheck.reason,
							conflicts: [
								{
									relPath: manifestRelPath,
									reason: skipHeadCheck.reason,
									detail: skipHeadCheck.detail,
								},
							],
						};
					}
					if (git.getStagedFiles().has(relPath)) {
						return {
							ok: false,
							action: "rejected",
							relPath,
							reason: "staged-index-changed",
							conflicts: [{ relPath, reason: "staged-index-changed" }],
						};
					}
					const liveSkipStat = lstatSafe(destFile);
					const liveSkipHash = liveSkipStat?.isFile()
						? sha256File(destFile)
						: null;
					if (liveSkipHash !== trustedPriorSha256) {
						const driftReason: SyncConflictReason = prior
							? "modified-shadow"
							: "dirty-tracked-file";
						return {
							ok: false,
							action: "rejected",
							relPath,
							reason: driftReason,
							conflicts: [
								{
									relPath,
									reason: driftReason,
									detail: "target drifted before identical-skip confirmation",
								},
							],
						};
					}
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

				const priorCreatedDirsSet = new Set<string>(manifest.createdDirs);
				const createdDirsSet = new Set<string>(manifest.createdDirs);
				collectMissingAncestors(repoRoot, destFile, createdDirsSet);
				const newlyCreatedDirs = Array.from(createdDirsSet).filter(
					(d) => !priorCreatedDirsSet.has(d),
				);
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
					priorSha256: trustedPriorSha256,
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

				let copyRes: ProtectedExecResult;
				let postWalUnchanged = true;
				try {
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
							const origConflict: SyncConflict = {
								relPath,
								reason: "source-changed-during-sync",
								detail: `expected=${stagedSha256}, staged=${hookStaged.stagedSha256}`,
							};
							const rb = rollbackWatcherWal(manifest.createdDirs);
							if (!rb.ok) {
								return rejectWithRollbackFailure(origConflict, rb.error);
							}
							return {
								ok: false,
								action: "rejected",
								relPath,
								reason: "source-changed-during-sync",
								conflicts: [origConflict],
							};
						}
						safeUnlink(primaryStagePath);
						activeStagePath = hookStagePath;
						effectiveSrcStat = hookStaged.srcStat;
					}

					postWalUnchanged = false;
					copyRes = executeProtectedCopy({
						repoRoot,
						relPath,
						destFile,
						stagePath: activeStagePath,
						stagedSha256,
						srcStat: effectiveSrcStat,
						origin,
						hadPriorEntry: Boolean(prior),
						priorOrigin: prior?.origin,
						priorSha256: trustedPriorSha256,
						preimagePath: preimageRelPath
							? path.join(repoRoot, preimageRelPath)
							: null,
						expectedHead: baselineHead,
						git,
						conflictsDir,
						destInstallOptions: options.destInstallOptions,
						onFallbackPreimageRelPath: (fallbackRel) => {
							plannedOp.preimageRelPath = fallbackRel;
							writeWatcherWal();
						},
					});
					activeStagePath = null;
				} catch (afterWalErr) {
					const origReason: SyncConflictReason = isLockError(afterWalErr)
						? "file-locked"
						: "io-error";
					const origConflict: SyncConflict = {
						relPath,
						reason: origReason,
						detail:
							afterWalErr instanceof Error
								? afterWalErr.message
								: String(afterWalErr),
					};
					if (postWalUnchanged) {
						const rb = rollbackWatcherWal(manifest.createdDirs);
						if (!rb.ok) {
							return rejectWithRollbackFailure(origConflict, rb.error);
						}
					}
					return {
						ok: false,
						action: "rejected",
						relPath,
						reason: origReason,
						conflicts: [origConflict],
					};
				}

				if (!copyRes.ok) {
					const origConflict: SyncConflict = {
						relPath,
						reason: copyRes.syncReason,
						...(copyRes.detail ? { detail: copyRes.detail } : {}),
					};
					if (copyRes.conflictBackupRelPath) {
						plannedOp.conflictBackupRelPath = copyRes.conflictBackupRelPath;
						const walPersistFailure = persistConflictBackupWal(
							writeWatcherWal,
							origConflict,
							copyRes.pendingPreimageCleanupPath,
						);
						if (walPersistFailure) {
							return walPersistFailure;
						}
					} else if (copyRes.diskUnchanged || copyRes.diskRestoredCleanly) {
						const dirCleanup = cleanupNewlyCreatedDirsForRollback(
							repoRoot,
							newlyCreatedDirs,
						);
						if (!dirCleanup.ok) {
							const reconcileConflict: SyncConflict = {
								...origConflict,
								detail: `${origConflict.detail ? `${origConflict.detail}; ` : ""}WAL auto-rollback aborted (${dirCleanup.detail}); manifest remains in-progress and requires explicit reconciliation`,
							};
							return {
								ok: false,
								action: "rejected",
								relPath,
								reason: copyRes.syncReason,
								conflicts: [reconcileConflict],
							};
						}
						const createdDirsToRestore =
							dirCleanup.remainingDirs.length > 0
								? Array.from(
										new Set([
											...manifest.createdDirs,
											...dirCleanup.remainingDirs,
										]),
									).sort((a, b) => b.split("/").length - a.split("/").length)
								: manifest.createdDirs;
						const rb = rollbackWatcherWal(createdDirsToRestore);
						if (!rb.ok) {
							return rejectWithRollbackFailure(origConflict, rb.error);
						}
					} else {
						const reconcileConflict: SyncConflict = {
							...origConflict,
							detail: `${origConflict.detail ? `${origConflict.detail}; ` : ""}unable to prove clean rollback state; manifest remains in-progress and requires explicit reconciliation`,
						};
						return {
							ok: false,
							action: "rejected",
							relPath,
							reason: copyRes.syncReason,
							conflicts: [reconcileConflict],
						};
					}
					return {
						ok: false,
						action: "rejected",
						relPath,
						reason: copyRes.syncReason,
						conflicts: [origConflict],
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

		const rollbackDeleteRestoreWal = ():
			| { ok: true }
			| { ok: false; error: unknown } => {
			try {
				revision += 1;
				writeManifest(manifestPath, {
					...manifestBase,
					version: 2,
					status: "committed",
					revision,
					operation: "sync",
					updatedAt: new Date().toISOString(),
					baselineHead,
					entries: manifest.entries,
				});
				return { ok: true };
			} catch (rollbackErr) {
				return { ok: false, error: rollbackErr };
			}
		};
		const rejectDeleteRestoreRollbackFailure = (
			origConflict: SyncConflict,
			rbError: unknown,
		): SinglePathWatcherResult => ({
			ok: false,
			action: "rejected",
			relPath,
			reason: "io-error",
			conflicts: [
				origConflict,
				{
					relPath: manifestRelPath,
					reason: isLockError(rbError) ? "file-locked" : "io-error",
					detail: `WAL rollback failed; manifest remains in-progress and requires explicit reconciliation: ${rbError instanceof Error ? rbError.message : String(rbError)}`,
				},
			],
		});

		try {
			if (prior.materializedSha256 === null) {
				return {
					ok: false,
					action: "rejected",
					relPath,
					reason: "modified-shadow",
					conflicts: [
						{
							relPath,
							reason: "modified-shadow",
							detail: "managed manifest entry is missing materializedSha256",
						},
					],
				};
			}
			const diskHash = destExists ? sha256File(destFile) : null;
			if (destExists && diskHash !== prior.materializedSha256) {
				return {
					ok: false,
					action: "rejected",
					relPath,
					reason: "modified-shadow",
					conflicts: [{ relPath, reason: "modified-shadow" }],
				};
			}
			const trustedPriorSha256 = destExists ? prior.materializedSha256 : null;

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
					priorSha256: trustedPriorSha256,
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
					let rmRes: ProtectedExecResult;
					try {
						rmRes = executeProtectedRemove({
							repoRoot,
							relPath,
							destFile,
							hadPriorEntry: true,
							priorSha256: trustedPriorSha256,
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
					} catch (afterWalErr) {
						const reason: SyncConflictReason = isLockError(afterWalErr)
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
									detail:
										afterWalErr instanceof Error
											? afterWalErr.message
											: String(afterWalErr),
								},
							],
						};
					}
					if (!rmRes.ok) {
						const origConflict: SyncConflict = {
							relPath,
							reason: rmRes.syncReason,
							...(rmRes.detail ? { detail: rmRes.detail } : {}),
						};
						if (rmRes.conflictBackupRelPath) {
							plannedOp.conflictBackupRelPath = rmRes.conflictBackupRelPath;
							const walPersistFailure = persistConflictBackupWal(
								writeWal,
								origConflict,
								rmRes.pendingPreimageCleanupPath,
							);
							if (walPersistFailure) {
								return walPersistFailure;
							}
						} else if (rmRes.diskUnchanged) {
							const rb = rollbackDeleteRestoreWal();
							if (!rb.ok) {
								return rejectDeleteRestoreRollbackFailure(
									origConflict,
									rb.error,
								);
							}
						}
						return {
							ok: false,
							action: "rejected",
							relPath,
							reason: rmRes.syncReason,
							conflicts: [origConflict],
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
					priorSha256: trustedPriorSha256,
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
					let rmRes: ProtectedExecResult;
					try {
						rmRes = executeProtectedRemove({
							repoRoot,
							relPath,
							destFile,
							hadPriorEntry: true,
							priorSha256: trustedPriorSha256,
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
					} catch (afterWalErr) {
						const reason: SyncConflictReason = isLockError(afterWalErr)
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
									detail:
										afterWalErr instanceof Error
											? afterWalErr.message
											: String(afterWalErr),
								},
							],
						};
					}
					if (!rmRes.ok) {
						const origConflict: SyncConflict = {
							relPath,
							reason: rmRes.syncReason,
							...(rmRes.detail ? { detail: rmRes.detail } : {}),
						};
						if (rmRes.conflictBackupRelPath) {
							plannedOp.conflictBackupRelPath = rmRes.conflictBackupRelPath;
							const walPersistFailure = persistConflictBackupWal(
								writeWal,
								origConflict,
								rmRes.pendingPreimageCleanupPath,
							);
							if (walPersistFailure) {
								return walPersistFailure;
							}
						} else if (rmRes.diskUnchanged) {
							const rb = rollbackDeleteRestoreWal();
							if (!rb.ok) {
								return rejectDeleteRestoreRollbackFailure(
									origConflict,
									rb.error,
								);
							}
						}
						return {
							ok: false,
							action: "rejected",
							relPath,
							reason: rmRes.syncReason,
							conflicts: [origConflict],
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
				priorSha256: trustedPriorSha256,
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
			let restoreRes: ProtectedExecResult;
			try {
				restoreRes = executeProtectedRestore({
					repoRoot,
					relPath,
					destFile,
					stagePath,
					origin: "overwritten-tracked",
					priorSha256: trustedPriorSha256,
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
			} catch (afterWalErr) {
				const reason: SyncConflictReason = isLockError(afterWalErr)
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
							detail:
								afterWalErr instanceof Error
									? afterWalErr.message
									: String(afterWalErr),
						},
					],
				};
			}
			if (!restoreRes.ok) {
				const origConflict: SyncConflict = {
					relPath,
					reason: restoreRes.syncReason,
					...(restoreRes.detail ? { detail: restoreRes.detail } : {}),
				};
				if (restoreRes.conflictBackupRelPath) {
					plannedOp.conflictBackupRelPath = restoreRes.conflictBackupRelPath;
					const walPersistFailure = persistConflictBackupWal(
						writeWal,
						origConflict,
						restoreRes.pendingPreimageCleanupPath,
					);
					if (walPersistFailure) {
						return walPersistFailure;
					}
				} else if (restoreRes.diskUnchanged) {
					const rb = rollbackDeleteRestoreWal();
					if (!rb.ok) {
						return rejectDeleteRestoreRollbackFailure(origConflict, rb.error);
					}
				}
				return {
					ok: false,
					action: "rejected",
					relPath,
					reason: restoreRes.syncReason,
					conflicts: [origConflict],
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
		acquiredLock?.release();
	}
}
