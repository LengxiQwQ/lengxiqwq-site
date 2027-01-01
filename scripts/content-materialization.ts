import { execFileSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const DEFAULT_MANIFEST_REL_PATH = ".temp-content-sync/manifest.json";

export type MaterializedOrigin =
	| "created"
	| "overwritten-tracked"
	| "deleted-preset";

export type ManifestStatus = "in-progress" | "committed" | "skipped-no-source";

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
}

export interface ContentMaterializationManifest {
	version: 1 | 2;
	status: ManifestStatus;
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
}

export type SyncConflictReason =
	| "modified-shadow"
	| "dirty-tracked-file"
	| "staged-index-changed"
	| "baseline-head-moved"
	| "content-source-changed"
	| "mapping-targets-changed"
	| "unknown-untracked-file"
	| "unexpected-file-at-deleted-preset"
	| "directory-collision"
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
}

export type ResetConflictReason =
	| "modified-since-sync"
	| "unexpected-file-at-deleted-preset"
	| "staged-index-changed"
	| "baseline-head-moved"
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

function isIgnoredSystemFile(relPath: string): boolean {
	const norm = normalizeRelPath(relPath);
	return (
		norm.includes("/.git/") ||
		norm.startsWith(".git/") ||
		norm.endsWith("/.DS_Store") ||
		norm === ".DS_Store" ||
		norm.endsWith("/Thumbs.db") ||
		norm === "Thumbs.db"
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

export function sha256File(filePath: string): string {
	const buf = fs.readFileSync(filePath);
	return crypto.createHash("sha256").update(buf).digest("hex");
}

function listFilesRecursive(dir: string, base = ""): string[] {
	const results: string[] = [];
	if (!fs.existsSync(dir)) return results;
	const entries = fs.readdirSync(dir, { withFileTypes: true });
	for (const entry of entries) {
		const rel = base ? `${base}/${entry.name}` : entry.name;
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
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

export function createGitRepoAdapter(repoRoot: string): GitRepoAdapter {
	const resolvedRoot = path.resolve(repoRoot);
	return {
		getTrackedFiles(): Set<string> {
			const out = execFileSync(
				"git",
				["-c", "core.quotepath=false", "ls-files"],
				{ cwd: resolvedRoot, encoding: "utf8" },
			);
			return new Set(
				out
					.split(/\r?\n/)
					.map((f) => normalizeRelPath(f.trim()))
					.filter(Boolean),
			);
		},
		getHeadCommit(): string | null {
			try {
				const out = execFileSync("git", ["rev-parse", "HEAD"], {
					cwd: resolvedRoot,
					encoding: "utf8",
				});
				const trimmed = out.trim();
				return trimmed || null;
			} catch {
				return null;
			}
		},
		getStagedFiles(): Set<string> {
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
				{ cwd: resolvedRoot, encoding: "utf8" },
			);
			return new Set(
				staged
					.split(/\r?\n/)
					.map((f) => normalizeRelPath(f.trim()))
					.filter(Boolean),
			);
		},
		getWorktreeModifiedFiles(): Set<string> {
			const out = execFileSync(
				"git",
				["-c", "core.quotepath=false", "diff", "--name-only", "HEAD"],
				{ cwd: resolvedRoot, encoding: "utf8" },
			);
			return new Set(
				out
					.split(/\r?\n/)
					.map((f) => normalizeRelPath(f.trim()))
					.filter(Boolean),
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
				try {
					if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
				} catch {}
			}
		},
		restoreWorktreeFromHead(relPaths: readonly string[]): void {
			for (const rawRel of relPaths) {
				const rel = normalizeRelPath(rawRel);
				const destFile = path.join(resolvedRoot, rel);
				fs.mkdirSync(path.dirname(destFile), { recursive: true });
				const tmpPath = `${destFile}.restore-tmp.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}`;
				try {
					const res = streamGitHeadFilteredToFile(resolvedRoot, rel, tmpPath);
					if (!res.ok) {
						throw new Error(
							`Failed to restore worktree file from HEAD (${rel}): ${res.stderr}`,
						);
					}
					fs.renameSync(tmpPath, destFile);
				} finally {
					try {
						if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
					} catch {}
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
	return {
		version: parsed.version,
		status,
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
		try {
			if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
		} catch {}
		throw err;
	}
}

/**
 * 显式记录“本次生命周期因无相邻内容仓而使用公开模板”的标记：
 * - 若已存在非空活跃物化清单（committed/in-progress），fail-closed 拒绝覆写并返回 ok: false，防止静默残留旧私密影子。
 */
export function recordSkippedNoSourceLifecycle(options: {
	repoRoot: string;
	manifestRelPath?: string;
	mappings?: readonly MappingSpec[];
	git?: GitRepoAdapter;
}): { ok: boolean; reason?: "active-manifest-exists"; manifestPath: string } {
	const repoRoot = path.resolve(options.repoRoot);
	const manifestRelPath = normalizeRelPath(
		options.manifestRelPath ?? DEFAULT_MANIFEST_REL_PATH,
	);
	const manifestPath = path.join(repoRoot, manifestRelPath);
	const mappings = options.mappings ?? DEFAULT_CONTENT_MAPPINGS;
	const git = options.git ?? createGitRepoAdapter(repoRoot);

	const existing = readMaterializationManifest(manifestPath);
	if (isActiveMaterializationManifest(existing)) {
		return {
			ok: false,
			reason: "active-manifest-exists",
			manifestPath,
		};
	}

	writeManifestAtomic(manifestPath, {
		version: 2,
		status: "skipped-no-source",
		updatedAt: new Date().toISOString(),
		baselineHead: git.getHeadCommit(),
		contentDir: "",
		mappingTargets: mappings.map((m) => normalizeRelPath(m.destSubdir)),
		entries: {},
		createdDirs: [],
	});
	return { ok: true, manifestPath };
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

/**
 * 抗硬中断（SIGKILL / 半途 EBUSY）实态对账：
 * 对 `status === "in-progress"` 的清单，不盲信完成列表，逐条对照 `pendingOps` 与磁盘真实 SHA-256 还原受管清单实态。
 */
function isBaselineHeadDrifted(
	baselineHead: string | null | undefined,
	currentHead: string | null,
): boolean {
	return Boolean(baselineHead && baselineHead !== currentHead);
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

function reconcileInProgressManifest(
	repoRoot: string,
	manifest: ContentMaterializationManifest,
): {
	entries: Record<string, MaterializedEntry>;
	mismatches: string[];
} {
	const reconciled: Record<string, MaterializedEntry> = { ...manifest.entries };
	const mismatches: string[] = [];
	if (manifest.status !== "in-progress" || !manifest.pendingOps?.length) {
		return { entries: reconciled, mismatches };
	}

	for (const op of manifest.pendingOps) {
		const fullPath = path.join(repoRoot, op.relPath);
		const exists = fs.existsSync(fullPath);
		const isDir = exists && fs.lstatSync(fullPath).isDirectory();
		if (isDir) {
			mismatches.push(op.relPath);
			continue;
		}
		const diskHash = exists ? sha256File(fullPath) : null;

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
				// 写前磁盘本就不存在（首轮新建或已删空影子复跑）且尚未写入：未动
			} else if (
				(op.origin === "overwritten-tracked" || op.origin === "created") &&
				exists &&
				op.priorSha256 !== null &&
				diskHash === op.priorSha256
			) {
				// 尚未覆盖：保持 priorEntries 状态（首轮不在 entries，增量复跑保留既有 created/overwritten-tracked 条目）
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
					origin: "overwritten-tracked",
					materializedSha256: op.priorSha256,
				};
			} else if (!exists && op.priorSha256 === null) {
				// 恢复前工作树文件本已缺失且尚未恢复：保持 overwritten-tracked 以便后续恢复 HEAD
				reconciled[op.relPath] = {
					relPath: op.relPath,
					origin: "overwritten-tracked",
					materializedSha256: null,
				};
			} else {
				mismatches.push(op.relPath);
			}
		}
	}

	return { entries: reconciled, mismatches };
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
		const existsInSrc =
			fs.existsSync(srcFile) && fs.lstatSync(srcFile).isFile();
		let matches: boolean | null = null;
		if (
			existsInSrc &&
			fs.existsSync(destFile) &&
			fs.lstatSync(destFile).isFile()
		) {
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

	for (const mapping of mappings) {
		const destRoot = path.join(repoRoot, mapping.destSubdir);
		if (!fs.existsSync(destRoot)) continue;
		for (const relInside of listFilesRecursive(destRoot)) {
			const relPath = normalizeRelPath(`${mapping.destSubdir}/${relInside}`);
			if (trackedFiles.has(relPath) || seenTracked.has(relPath)) continue;
			untrackedShadowFiles.push(
				inspectAgainstSource(mapping, relInside, relPath),
			);
		}
	}

	stagedConflicts.sort();
	trackedShadowDiffs.sort((a, b) => a.relPath.localeCompare(b.relPath));
	untrackedShadowFiles.sort((a, b) => a.relPath.localeCompare(b.relPath));

	return {
		hasManifest: Boolean(manifest),
		manifestStatus: manifest ? manifest.status : "missing",
		manifestPath,
		baselineHead: manifest?.baselineHead ?? null,
		currentHead,
		baselineDrift: isBaselineHeadDrifted(manifest?.baselineHead, currentHead),
		managedEntriesCount: manifest ? Object.keys(manifest.entries).length : 0,
		pendingOpsCount: manifest?.pendingOps?.length ?? 0,
		stagedConflicts,
		trackedShadowDiffs,
		untrackedShadowFiles,
	};
}

/**
 * 清单化、抗中断、文件级幂等内容同步：
 * - 写盘前原子落盘 `status: "in-progress"` 与全量 `pendingOps`（含 `priorSha256` / `targetSha256`）；
 * - 严格区分 `cleanable`（`overwritten-tracked` 删源转 `deleted-preset`）与非 `cleanable`（`src/config/*` 删源仅工作树恢复并移出清单）；
 * - 校验 `stagedFiles` / `baselineHead` / `contentDir` / `mappingTargets`，遇冲突或锁失败 fail-closed 且精准报告已完成与未动范围。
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
	const mappings = options.mappings ?? DEFAULT_CONTENT_MAPPINGS;
	const mappingTargets = mappings.map((m) => normalizeRelPath(m.destSubdir));
	const git = options.git ?? createGitRepoAdapter(repoRoot);

	const rawPriorManifest = readMaterializationManifest(manifestPath);
	const priorManifest =
		rawPriorManifest && !isActiveMaterializationManifest(rawPriorManifest)
			? null
			: rawPriorManifest;

	const currentHead = git.getHeadCommit();
	const trackedFiles = git.getTrackedFiles();
	const stagedFiles = git.getStagedFiles();
	const worktreeModifiedFiles = git.getWorktreeModifiedFiles();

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

	let priorEntries: Record<string, MaterializedEntry> = {};
	if (priorManifest) {
		if (isBaselineHeadDrifted(priorManifest.baselineHead, currentHead)) {
			pushConflict(
				manifestRelPath,
				"baseline-head-moved",
				`manifest=${priorManifest.baselineHead}, current=${currentHead ?? "null"}`,
			);
		}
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
		const rec = reconcileInProgressManifest(repoRoot, priorManifest);
		priorEntries = rec.entries;
		for (const mPath of rec.mismatches) {
			pushConflict(mPath, "in-progress-mismatch");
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
			untouchedPaths: [],
			conflicts,
		};
	}

	const plannedOps: MaterializationPlannedOp[] = [];
	const copyQueue: Array<{
		relPath: string;
		srcFile: string;
		destFile: string;
		srcHash: string;
		origin: MaterializedOrigin;
		priorSha256: string | null;
	}> = [];
	const removeQueue: Array<{
		relPath: string;
		destFile: string;
		op: "remove-created" | "delete-preset";
		nextEntry: MaterializedEntry | null;
		priorSha256: string | null;
	}> = [];
	const restoreTrackedQueue: Array<{
		relPath: string;
		destFile: string;
		priorSha256: string | null;
		targetSha256: string | null;
	}> = [];
	const retainedDeletedPresets: Record<string, MaterializedEntry> = {};

	const seenSourcePaths = new Set<string>();
	const scheduledRemovalPaths = new Set<string>();
	const droppedMissingCreatedPaths = new Set<string>();

	// 1. 预检全部源树映射
	for (const mapping of mappings) {
		const srcRoot = path.join(contentDir, mapping.srcSubdir);
		const destRoot = path.join(repoRoot, mapping.destSubdir);
		if (!fs.existsSync(srcRoot)) continue;

		const sourceRelFiles = listFilesRecursive(srcRoot);
		for (const relInside of sourceRelFiles) {
			const relPath = normalizeRelPath(`${mapping.destSubdir}/${relInside}`);
			const srcFile = path.join(srcRoot, relInside);
			const destFile = path.join(destRoot, relInside);
			seenSourcePaths.add(relPath);

			if (stagedFiles.has(relPath)) {
				pushConflict(relPath, "staged-index-changed");
				continue;
			}

			const srcHash = sha256File(srcFile);
			const prior = priorEntries[relPath];
			const existsOnDisk = fs.existsSync(destFile);

			if (existsOnDisk && fs.lstatSync(destFile).isDirectory()) {
				pushConflict(relPath, "directory-collision");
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
				origin = trackedFiles.has(relPath) ? "overwritten-tracked" : "created";
				priorSha256 = null;
			}

			copyQueue.push({
				relPath,
				srcFile,
				destFile,
				srcHash,
				origin,
				priorSha256,
			});
			plannedOps.push({
				relPath,
				op: "copy",
				origin,
				priorSha256,
				targetSha256: srcHash,
			});
		}

		// 2. 预检 cleanable 范围内源树不存在的目标文件
		if (fs.existsSync(destRoot)) {
			const destRelFiles = listFilesRecursive(destRoot);
			for (const relInside of destRelFiles) {
				const relPath = normalizeRelPath(`${mapping.destSubdir}/${relInside}`);
				if (seenSourcePaths.has(relPath)) continue;
				if (!isInCleanableScope(mapping, srcRoot, relInside, true)) continue;

				if (stagedFiles.has(relPath)) {
					pushConflict(relPath, "staged-index-changed");
					continue;
				}

				const destFile = path.join(destRoot, relInside);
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
					if (prior.origin === "created") {
						removeQueue.push({
							relPath,
							destFile,
							op: "remove-created",
							nextEntry: null,
							priorSha256: prior.materializedSha256 ?? diskHash,
						});
						plannedOps.push({
							relPath,
							op: "remove-created",
							origin: "created",
							priorSha256: prior.materializedSha256 ?? diskHash,
							targetSha256: null,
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
							priorSha256: prior.materializedSha256 ?? diskHash,
						});
						plannedOps.push({
							relPath,
							op: "delete-preset",
							origin: "deleted-preset",
							priorSha256: prior.materializedSha256 ?? diskHash,
							targetSha256: null,
						});
					}
				} else if (trackedFiles.has(relPath)) {
					if (worktreeModifiedFiles.has(relPath)) {
						pushConflict(relPath, "dirty-tracked-file");
						continue;
					}
					scheduledRemovalPaths.add(relPath);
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
						priorSha256: diskHash,
					});
					plannedOps.push({
						relPath,
						op: "delete-preset",
						origin: "deleted-preset",
						priorSha256: diskHash,
						targetSha256: null,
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
		const exists = fs.existsSync(full);

		if (prior.origin === "deleted-preset") {
			if (exists) {
				pushConflict(relPath, "unexpected-file-at-deleted-preset");
			} else {
				retainedDeletedPresets[relPath] = prior;
			}
			continue;
		}

		const diskHash =
			exists && !fs.lstatSync(full).isDirectory() ? sha256File(full) : null;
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
				removeQueue.push({
					relPath,
					destFile: full,
					op: "remove-created",
					nextEntry: null,
					priorSha256: prior.materializedSha256 ?? diskHash,
				});
				plannedOps.push({
					relPath,
					op: "remove-created",
					origin: "created",
					priorSha256: prior.materializedSha256 ?? diskHash,
					targetSha256: null,
				});
			} else {
				// 源树已删除且磁盘文件也不存在：移出清单不留幽灵条目
				droppedMissingCreatedPaths.add(relPath);
			}
		} else if (prior.origin === "overwritten-tracked") {
			if (inCleanable) {
				// cleanable 内被内容仓删源的 tracked 预设 → 删盘并转 deleted-preset，绝不把模板示例文反向放回博客
				scheduledRemovalPaths.add(relPath);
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
					priorSha256: prior.materializedSha256 ?? diskHash,
				});
				plannedOps.push({
					relPath,
					op: "delete-preset",
					origin: "deleted-preset",
					priorSha256: prior.materializedSha256 ?? diskHash,
					targetSha256: null,
				});
			} else {
				// 非 cleanable（如 src/config/*）被内容仓删源的 tracked 预设 → 预检 HEAD 哈希，仅恢复工作树 HEAD 并移出清单
				const targetHeadSha = git.getHeadFileSha256(relPath);
				if (targetHeadSha === null) {
					pushConflict(
						relPath,
						"io-error",
						"failed to read HEAD blob hash for tracked config restore",
					);
					continue;
				}
				restoreTrackedQueue.push({
					relPath,
					destFile: full,
					priorSha256: prior.materializedSha256 ?? diskHash,
					targetSha256: targetHeadSha,
				});
				plannedOps.push({
					relPath,
					op: "restore-worktree-tracked",
					origin: "overwritten-tracked",
					priorSha256: prior.materializedSha256 ?? diskHash,
					targetSha256: targetHeadSha,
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

	// 4. 写盘前先原子持久化 status: "in-progress" 预操作日志（免疫半途失败与 SIGKILL）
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

	writeManifestAtomic(manifestPath, {
		version: 2,
		status: "in-progress",
		updatedAt: new Date().toISOString(),
		baselineHead: priorManifest?.baselineHead ?? currentHead,
		contentDir,
		mappingTargets,
		entries: liveEntries,
		pendingOps: Array.from(remainingOpsMap.values()),
		createdDirs: sortedCreatedDirs(),
	});

	let copiedCount = 0;
	let skippedIdenticalCount = 0;
	let deletedPresetCount = 0;
	let removedStaleShadowCount = 0;
	let restoredStaleTrackedCount = 0;
	const completedPaths: string[] = [];
	let abortedByIo = false;

	const persistInterrupted = () => {
		writeManifestAtomic(manifestPath, {
			version: 2,
			status: "in-progress",
			updatedAt: new Date().toISOString(),
			baselineHead: priorManifest?.baselineHead ?? currentHead,
			contentDir,
			mappingTargets,
			entries: liveEntries,
			pendingOps: Array.from(remainingOpsMap.values()),
			createdDirs: sortedCreatedDirs(),
		});
	};

	const recordIoFailure = (relPath: string, err: unknown) => {
		abortedByIo = true;
		const reason: SyncConflictReason = isLockError(err)
			? "file-locked"
			: "io-error";
		const detail = err instanceof Error ? err.message : String(err);
		pushConflict(relPath, reason, detail);
		persistInterrupted();
		if (!options.silent) {
			console.error(
				`[content:sync] Error [${reason}] on ${relPath}: ${detail}`,
			);
		}
	};

	// 5. 执行删除队列
	for (const item of removeQueue) {
		if (abortedByIo) break;
		try {
			if (fs.existsSync(item.destFile)) {
				fs.unlinkSync(item.destFile);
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
		} catch (err) {
			recordIoFailure(item.relPath, err);
		}
	}

	// 6. 执行非 cleanable 删源配置的工作树恢复队列（不碰 Git 索引）
	for (const item of restoreTrackedQueue) {
		if (abortedByIo) break;
		try {
			git.restoreWorktreeFromHead([item.relPath]);
			delete liveEntries[item.relPath];
			restoredStaleTrackedCount++;
			remainingOpsMap.delete(item.relPath);
			completedPaths.push(item.relPath);
		} catch (err) {
			recordIoFailure(item.relPath, err);
		}
	}

	// 7. 执行复制队列
	for (const item of copyQueue) {
		if (abortedByIo) break;
		try {
			let identical = false;
			if (fs.existsSync(item.destFile)) {
				const srcStat = fs.statSync(item.srcFile);
				const destStat = fs.statSync(item.destFile);
				if (
					srcStat.size === destStat.size &&
					sha256File(item.destFile) === item.srcHash
				) {
					identical = true;
				}
			}
			if (identical) {
				liveEntries[item.relPath] = {
					relPath: item.relPath,
					origin: item.origin,
					materializedSha256: item.srcHash,
				};
				skippedIdenticalCount++;
				remainingOpsMap.delete(item.relPath);
				completedPaths.push(item.relPath);
				continue;
			}

			fs.mkdirSync(path.dirname(item.destFile), { recursive: true });
			const srcStat = fs.statSync(item.srcFile);
			if (options.copyFileImpl) {
				options.copyFileImpl(item.srcFile, item.destFile, item.relPath);
			} else {
				fs.copyFileSync(item.srcFile, item.destFile);
			}
			try {
				fs.utimesSync(item.destFile, srcStat.atime, srcStat.mtime);
			} catch {
				// 时间戳同步为尽力操作
			}
			liveEntries[item.relPath] = {
				relPath: item.relPath,
				origin: item.origin,
				materializedSha256: item.srcHash,
			};
			copiedCount++;
			remainingOpsMap.delete(item.relPath);
			completedPaths.push(item.relPath);
		} catch (err) {
			recordIoFailure(item.relPath, err);
		}
	}

	if (abortedByIo || conflicts.length > 0) {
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
			untouchedPaths: Array.from(remainingOpsMap.keys()),
			conflicts,
		};
	}

	// 8. 全部成功：原子写入 committed 清单并清空 pendingOps
	writeManifestAtomic(manifestPath, {
		version: 2,
		status: "committed",
		updatedAt: new Date().toISOString(),
		baselineHead: priorManifest?.baselineHead ?? currentHead,
		contentDir,
		mappingTargets,
		entries: liveEntries,
		createdDirs: sortedCreatedDirs(),
	});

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
}

/**
 * 严格按物化清单恢复主仓模板状态（仅动已证明归属的工作树路径，绝不碰 Git 索引、绝不向内容仓回写、严禁 git clean）：
 * - 区分 `skipped-no-source`（安全移除标记返回 ok）与真缺失清单（fail-closed `missing-manifest`）；
 * - 支持对 `status === "in-progress"` 崩溃现场按 `pendingOps` + 磁盘 SHA-256 实态安全恢复；
 * - 校验 `baselineHead` 与每条路径的 `stagedFiles`，遇暂存区变更或 `HEAD` 移动 fail-closed 停下。
 */
export function resetContentWorkspace(
	options: ResetWorkspaceOptions,
): ResetWorkspaceResult {
	const repoRoot = path.resolve(options.repoRoot);
	const manifestRelPath = normalizeRelPath(
		options.manifestRelPath ?? DEFAULT_MANIFEST_REL_PATH,
	);
	const manifestPath = path.join(repoRoot, manifestRelPath);
	const git = options.git ?? createGitRepoAdapter(repoRoot);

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

	if (
		manifest.status === "skipped-no-source" &&
		Object.keys(manifest.entries).length === 0 &&
		(manifest.pendingOps?.length ?? 0) === 0
	) {
		if (fs.existsSync(manifestPath)) {
			fs.unlinkSync(manifestPath);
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
		if (fs.existsSync(manifestPath)) {
			fs.unlinkSync(manifestPath);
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
	if (isBaselineHeadDrifted(manifest.baselineHead, currentHead)) {
		return {
			ok: false,
			reason: "baseline-head-moved",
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
					reason: "baseline-head-moved",
					detail: `manifest=${manifest.baselineHead}, current=${currentHead ?? "null"}`,
				},
			],
		};
	}

	const reconciled = reconcileInProgressManifest(repoRoot, manifest);
	const entries = reconciled.entries;
	const stagedFiles = git.getStagedFiles();

	const conflicts: ResetConflict[] = [];
	const unresolvedEntries: Record<string, MaterializedEntry> = {};
	const mismatchedSet = new Set(reconciled.mismatches);

	for (const rel of mismatchedSet) {
		conflicts.push({ relPath: rel, reason: "in-progress-mismatch" });
		if (entries[rel]) {
			unresolvedEntries[rel] = entries[rel];
		}
	}

	const toUnlink: MaterializedEntry[] = [];
	const toRestoreWorktree: MaterializedEntry[] = [];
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
		const exists = fs.existsSync(fullPath);

		if (entry.origin === "created") {
			if (!exists) continue;
			let isDir = false;
			let diskHash: string | null = null;
			try {
				isDir = fs.lstatSync(fullPath).isDirectory();
				if (!isDir) {
					diskHash = sha256File(fullPath);
				}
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
			if (
				isDir ||
				(entry.materializedSha256 !== null &&
					diskHash !== entry.materializedSha256)
			) {
				conflicts.push({
					relPath: entry.relPath,
					reason: "modified-since-sync",
					...(isDir ? { detail: "path replaced by directory" } : {}),
				});
				unresolvedEntries[entry.relPath] = entry;
				continue;
			}
			toUnlink.push(entry);
		} else if (entry.origin === "overwritten-tracked") {
			if (exists) {
				let isDir = false;
				let diskHash: string | null = null;
				try {
					isDir = fs.lstatSync(fullPath).isDirectory();
					if (!isDir) {
						diskHash = sha256File(fullPath);
					}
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
				if (
					isDir ||
					(entry.materializedSha256 !== null &&
						diskHash !== entry.materializedSha256)
				) {
					conflicts.push({
						relPath: entry.relPath,
						reason: "modified-since-sync",
						...(isDir ? { detail: "path replaced by directory" } : {}),
					});
					unresolvedEntries[entry.relPath] = entry;
					continue;
				}
			}
			toRestoreWorktree.push(entry);
		} else if (entry.origin === "deleted-preset") {
			if (exists) {
				conflicts.push({
					relPath: entry.relPath,
					reason: "unexpected-file-at-deleted-preset",
				});
				unresolvedEntries[entry.relPath] = entry;
				continue;
			}
			toRestoreWorktree.push(entry);
		}
	}

	const completedPaths: string[] = [];
	const untouchedPaths: string[] = [
		...Object.keys(unresolvedEntries),
		...mismatchedSet,
	];
	let deletedCreatedCount = 0;
	let restoredTrackedCount = 0;

	for (const entry of toUnlink) {
		const fullPath = path.join(repoRoot, entry.relPath);
		try {
			if (fs.existsSync(fullPath)) {
				fs.unlinkSync(fullPath);
			}
			deletedCreatedCount++;
			completedPaths.push(entry.relPath);
		} catch (err) {
			hadIoFailure = true;
			conflicts.push({
				relPath: entry.relPath,
				reason: isLockError(err) ? "file-locked" : "io-error",
				detail: err instanceof Error ? err.message : String(err),
			});
			unresolvedEntries[entry.relPath] = entry;
			untouchedPaths.push(entry.relPath);
		}
	}

	for (const entry of toRestoreWorktree) {
		try {
			git.restoreWorktreeFromHead([entry.relPath]);
			restoredTrackedCount++;
			completedPaths.push(entry.relPath);
		} catch (err) {
			hadIoFailure = true;
			conflicts.push({
				relPath: entry.relPath,
				reason: isLockError(err) ? "file-locked" : "io-error",
				detail: err instanceof Error ? err.message : String(err),
			});
			unresolvedEntries[entry.relPath] = entry;
			untouchedPaths.push(entry.relPath);
		}
	}

	// 倒序仅删空目录
	const { removedEmptyDirsCount, remainingDirs } = removeEmptyCreatedDirs(
		repoRoot,
		manifest.createdDirs,
	);

	if (conflicts.length > 0) {
		const remainingPendingOps = (manifest.pendingOps ?? []).filter((op) =>
			mismatchedSet.has(op.relPath),
		);
		const nextStatus: ManifestStatus =
			remainingPendingOps.length > 0 ? "in-progress" : "committed";
		writeManifestAtomic(manifestPath, {
			version: 2,
			status: nextStatus,
			updatedAt: new Date().toISOString(),
			baselineHead: manifest.baselineHead,
			contentDir: manifest.contentDir,
			mappingTargets: manifest.mappingTargets,
			entries: unresolvedEntries,
			...(remainingPendingOps.length > 0
				? { pendingOps: remainingPendingOps }
				: {}),
			createdDirs: remainingDirs,
		});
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

	if (fs.existsSync(manifestPath)) {
		fs.unlinkSync(manifestPath);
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
}

/**
 * 供开发监听器消费的单路径受管同步入口（严禁路径穿越、严禁目录递归删、全程维护清单与索引门控）：
 * - `astro.config.mjs` 接线待专项授权后接入；本函数独立可测并满足完整物化契约。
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
	const git = options.git ?? createGitRepoAdapter(repoRoot);

	const mappingTargets = mappings.map((m) => normalizeRelPath(m.destSubdir));
	const manifest = readMaterializationManifest(manifestPath);
	// 对开发监听会话而言，只要不是缺失清单或 skipped-no-source（且已绑定 contentDir），即使所有受管条目刚被 unlink 删空也仍属于同一活跃同步周期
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
	if (isBaselineHeadDrifted(manifest.baselineHead, currentHead)) {
		return {
			ok: false,
			action: "rejected",
			relPath,
			reason: "baseline-head-moved",
			conflicts: [{ relPath: manifestRelPath, reason: "baseline-head-moved" }],
		};
	}
	if (
		manifest.contentDir &&
		!isSameResolvedPath(manifest.contentDir, contentDir)
	) {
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
			conflicts: [{ relPath: manifestRelPath, reason: "in-progress-mismatch" }],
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
	const copyFile =
		options.copyFileImpl ??
		((src: string, dest: string) => fs.copyFileSync(src, dest));
	const { pendingOps: _oldPending, ...manifestBase } = manifest;
	const nextEntries: Record<string, MaterializedEntry> = {
		...manifest.entries,
	};
	const prior = nextEntries[relPath];
	let destExists = false;
	try {
		destExists = fs.existsSync(destFile);
		if (destExists && fs.lstatSync(destFile).isDirectory()) {
			return {
				ok: false,
				action: "rejected",
				relPath,
				reason: "directory-collision",
				conflicts: [{ relPath, reason: "directory-collision" }],
			};
		}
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

	if (options.eventKind === "unlink") {
		if (!prior) {
			return { ok: true, action: "ignored", relPath, conflicts: [] };
		}
		if (prior.origin === "deleted-preset") {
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

			if (prior.origin === "created") {
				const plannedOp: MaterializationPlannedOp = {
					relPath,
					op: "remove-created",
					origin: "created",
					priorSha256: diskHash,
					targetSha256: null,
				};
				// 先原子落盘 in-progress 单条 WAL，再动磁盘，避免清单写失败导致未登记状态分裂
				writeManifest(manifestPath, {
					...manifestBase,
					version: 2,
					status: "in-progress",
					updatedAt: new Date().toISOString(),
					pendingOps: [plannedOp],
				});
				if (destExists) fs.unlinkSync(destFile);
				delete nextEntries[relPath];
				writeManifest(manifestPath, {
					...manifestBase,
					version: 2,
					status: "committed",
					updatedAt: new Date().toISOString(),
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
				};
				writeManifest(manifestPath, {
					...manifestBase,
					version: 2,
					status: "in-progress",
					updatedAt: new Date().toISOString(),
					pendingOps: [plannedOp],
				});
				if (destExists) fs.unlinkSync(destFile);
				nextEntries[relPath] = {
					relPath,
					origin: "deleted-preset",
					materializedSha256: null,
				};
				writeManifest(manifestPath, {
					...manifestBase,
					version: 2,
					status: "committed",
					updatedAt: new Date().toISOString(),
					entries: nextEntries,
				});
				return { ok: true, action: "deleted-preset", relPath, conflicts: [] };
			}

			// 非 cleanable（如 src/config/*）删除事件：先校验 HEAD 目标对象哈希存在，再落盘 in-progress WAL 并恢复 HEAD 模板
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
			};
			writeManifest(manifestPath, {
				...manifestBase,
				version: 2,
				status: "in-progress",
				updatedAt: new Date().toISOString(),
				pendingOps: [plannedOp],
			});
			git.restoreWorktreeFromHead([relPath]);
			delete nextEntries[relPath];
			writeManifest(manifestPath, {
				...manifestBase,
				version: 2,
				status: "committed",
				updatedAt: new Date().toISOString(),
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
	}

	// add / change（先落盘 in-progress 单条 WAL 再动磁盘，全链路受锁与 I/O 结构化保护）
	try {
		if (!fs.existsSync(sourceFull) || !fs.lstatSync(sourceFull).isFile()) {
			return { ok: true, action: "ignored", relPath, conflicts: [] };
		}

		const srcHash = sha256File(sourceFull);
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
			origin = trackedFiles.has(relPath) ? "overwritten-tracked" : "created";
		}

		if (destExists && diskHash === srcHash) {
			nextEntries[relPath] = {
				relPath,
				origin,
				materializedSha256: srcHash,
			};
			writeManifest(manifestPath, {
				...manifestBase,
				version: 2,
				status: "committed",
				updatedAt: new Date().toISOString(),
				entries: nextEntries,
			});
			return { ok: true, action: "skipped-identical", relPath, conflicts: [] };
		}

		const createdDirsSet = new Set<string>(manifest.createdDirs);
		collectMissingAncestors(repoRoot, destFile, createdDirsSet);
		const nextCreatedDirs = Array.from(createdDirsSet).sort(
			(a, b) => b.split("/").length - a.split("/").length,
		);
		const plannedOp: MaterializationPlannedOp = {
			relPath,
			op: "copy",
			origin,
			priorSha256: diskHash,
			targetSha256: srcHash,
		};
		// 写盘前先原子写入 in-progress 单条 WAL；若清单不可写则零磁盘泄漏即刻 fail-closed
		writeManifest(manifestPath, {
			...manifestBase,
			version: 2,
			status: "in-progress",
			updatedAt: new Date().toISOString(),
			pendingOps: [plannedOp],
			createdDirs: nextCreatedDirs,
		});

		fs.mkdirSync(path.dirname(destFile), { recursive: true });
		const srcStat = fs.statSync(sourceFull);
		copyFile(sourceFull, destFile, relPath);
		try {
			fs.utimesSync(destFile, srcStat.atime, srcStat.mtime);
		} catch {}

		nextEntries[relPath] = {
			relPath,
			origin,
			materializedSha256: srcHash,
		};
		writeManifest(manifestPath, {
			...manifestBase,
			version: 2,
			status: "committed",
			updatedAt: new Date().toISOString(),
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
	}
}
