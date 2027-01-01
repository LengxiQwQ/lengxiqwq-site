import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import {
	applySinglePathWatcherEvent,
	type BoundDevContentSourceResult,
	createGitRepoAdapter,
	DEFAULT_CONTENT_MAPPINGS,
	DEFAULT_MANIFEST_REL_PATH,
	type GitRepoAdapter,
	hasSymlinkSegment,
	isIgnoredSystemFile,
	type MappingSpec,
	resolveBoundDevContentSource,
	resolveConfiguredContentSource,
	type SinglePathWatcherOptions,
	type SinglePathWatcherResult,
	SYNC_TEMP_PREFIX,
	sha256File,
} from "./content-materialization";

export type DevWatcherEventKind = SinglePathWatcherOptions["eventKind"];

export interface DevContentBridgeOptions {
	repoRoot?: string;
	envContentDir?: string;
	manifestRelPath?: string;
	mappings?: readonly MappingSpec[];
	git?: GitRepoAdapter;
	recentSyncTtlMs?: number;
	onConfigReload?: (destFilePath: string) => void;
	now?: () => number;
}

export interface DevApiErrorResult {
	ok: false;
	status: number;
	reason: string;
	error: string;
}

export interface AddFriendInput {
	title: string;
	desc?: string;
	siteurl: string;
	imgurl?: string;
	tags?: string[];
	friendPageUrl?: string;
	addedAt?: string;
	auditFilePath?: string;
}

export interface AddFriendSuccessResult {
	ok: true;
	status: 200;
	message: string;
	data: { siteurl: string; title: string; addedAt?: string };
	destRelPath: string;
	syncResult: SinglePathWatcherResult | null;
}

export type AddFriendResult = AddFriendSuccessResult | DevApiErrorResult;

export interface ReadWallpaperHuePresetsResult {
	ok: true;
	status: 200;
	presets: Record<string, number>;
	source: "content-repo" | "main-template-readonly";
}

export interface SaveWallpaperHuePresetsSuccessResult {
	ok: true;
	status: 200;
	count: number;
	updatedFiles: number;
	destRelPath: string;
	syncResult: SinglePathWatcherResult;
}

export type SaveWallpaperHuePresetsResult =
	| SaveWallpaperHuePresetsSuccessResult
	| DevApiErrorResult;

export interface ChatWallpaperItemPayload {
	id: string;
	slot: "left" | "center" | "right" | "input";
	name: string;
	src: string;
	thumbSrc?: string;
	mode: "sticker" | "wallpaper";
	fit: "contain" | "cover";
	opacity: number;
	scale: number;
	offsetX: number;
	offsetY: number;
	blurEnabled: boolean;
	blur: number;
}

export interface ChatWallpapersConfigPayload {
	defaultOpacity?: number;
	defaults?: Partial<Record<"left" | "center" | "right" | "input", string>>;
	items: ChatWallpaperItemPayload[];
}

export interface ChatWallpaperImageEncoder {
	encodeMain: (
		inputBuf: Buffer,
		slot: "left" | "center" | "right" | "input",
		outTempPath: string,
	) => Promise<void>;
	encodeThumb: (inputBuf: Buffer, outTempPath: string) => Promise<void>;
}

export interface UploadChatWallpaperInput {
	slot: string;
	name?: string;
	filename?: string;
	dataUrl: string;
	transform?: {
		mode?: string;
		fit?: string;
		opacity?: number;
		scale?: number;
		offsetX?: number;
		offsetY?: number;
		blurEnabled?: boolean;
		blur?: number;
	};
	encoder?: ChatWallpaperImageEncoder;
	/** 仅测试注入 renameSync 钩子（用于确定性模拟第二次改名失败回滚验证） */
	renameSyncImpl?: (oldPath: string, newPath: string) => void;
}

export interface UploadChatWallpaperSuccessResult {
	ok: true;
	status: 200;
	item: ChatWallpaperItemPayload;
	mainSyncResult: SinglePathWatcherResult;
	thumbSyncResult: SinglePathWatcherResult;
}

export type UploadChatWallpaperResult =
	| UploadChatWallpaperSuccessResult
	| DevApiErrorResult;

export interface SaveChatWallpapersConfigSuccessResult {
	ok: true;
	status: 200;
	wallpapers: ChatWallpapersConfigPayload;
	destRelPath: string;
	syncResult: SinglePathWatcherResult;
}

export type SaveChatWallpapersConfigResult =
	| SaveChatWallpapersConfigSuccessResult
	| DevApiErrorResult;

export interface ManagedContentWatcherOptions {
	contentDir?: string;
	debounceMs?: number;
	onConfigReload?: (destFilePath: string) => void;
	onLog?: (level: "info" | "warn" | "error", message: string) => void;
}

export interface ManagedContentWatcherHandle {
	contentDir: string | null;
	handleEvent: (eventType: DevWatcherEventKind, filePath: string) => void;
	processEventNow: (
		eventType: DevWatcherEventKind,
		filePath: string,
	) => Promise<SinglePathWatcherResult | null>;
	dispose: () => void;
}

export interface DevContentBridge {
	enqueueDevContentOp: <T>(task: () => Promise<T> | T) => Promise<T>;
	addFriendToContentSource: (input: AddFriendInput) => Promise<AddFriendResult>;
	readWallpaperHuePresetsFromContentSource: () =>
		| ReadWallpaperHuePresetsResult
		| DevApiErrorResult;
	saveWallpaperHuePresetsToContentSource: (
		presets: Record<string, number>,
	) => Promise<SaveWallpaperHuePresetsResult>;
	uploadChatWallpaperToContentSource: (
		input: UploadChatWallpaperInput,
	) => Promise<UploadChatWallpaperResult>;
	saveChatWallpapersConfigToContentSource: (
		wallpapers: ChatWallpapersConfigPayload,
	) => Promise<SaveChatWallpapersConfigResult>;
	createManagedContentWatcherHandler: (
		opts?: ManagedContentWatcherOptions,
	) => ManagedContentWatcherHandle;
}

export interface RunFriendsReciprocalOptions {
	repoRoot?: string;
	siteurl?: string;
	targetUrl?: string;
}

export interface RunFriendsReciprocalResult {
	ok: boolean;
	error?: string;
}

interface RecentSyncRecord {
	sha256: string;
	ts: number;
}

const DEFAULT_RECENT_SYNC_TTL_MS = 2000;
const VALID_CHAT_SLOTS = new Set<string>(["left", "center", "right", "input"]);

function formatFriendAddedAt(tsMs: number): string {
	const d = new Date(tsMs + 8 * 60 * 60 * 1000);
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

function normalizeRelPath(relPath: string): string {
	return relPath
		.replace(/\\/g, "/")
		.replace(/^\/+/, "")
		.replace(/\/+/g, "/")
		.replace(/\/$/, "");
}

function lstatOrNull(filePath: string): fs.Stats | null {
	try {
		return fs.lstatSync(filePath);
	} catch (err) {
		const code = (err as NodeJS.ErrnoException | null)?.code;
		if (code === "ENOENT" || code === "ENOTDIR") {
			return null;
		}
		throw err;
	}
}

function classifyFsError(
	err: unknown,
	fallbackMessage: string,
): DevApiErrorResult {
	const code = (err as NodeJS.ErrnoException | null)?.code;
	if (code === "EBUSY" || code === "EPERM" || code === "EACCES") {
		return {
			ok: false,
			status: 409,
			reason: "file-locked",
			error: `${fallbackMessage}（${code}）：${err instanceof Error ? err.message : String(err)}`,
		};
	}
	return {
		ok: false,
		status: 500,
		reason: "io-error",
		error: `${fallbackMessage}：${err instanceof Error ? err.message : String(err)}`,
	};
}

function safeUnlink(filePath: string): void {
	try {
		fs.unlinkSync(filePath);
	} catch {
		// ignore cleanup failure
	}
}

function makeTempPathInDir(dir: string, tag: string, ext = ""): string {
	const rand = crypto.randomBytes(6).toString("hex");
	return path.join(
		dir,
		`${SYNC_TEMP_PREFIX}${tag}-${process.pid}-${Date.now().toString(36)}-${rand}${ext}`,
	);
}

function formatBoundSourceError(bound: BoundDevContentSourceResult): string {
	if (bound.ok) return "";
	switch (bound.reason) {
		case "no-content-source":
		case "missing-content-source":
			return "未绑定私有内容仓（CONTENT_DIR 或相邻 ../lengxiqwq-site-content 不存在），拒绝回落改写开源主仓模板。";
		case "missing-active-manifest":
			return "当前工作区尚未建立受管内容物化清单，请先执行同步（pnpm content:sync）后再进行开发期写入。";
		case "manifest-in-progress":
			return "检测到未完成的内容物化事务（manifest status=in-progress），请先运行 pnpm content:sync 或 pnpm content:reset 完成对账恢复后再写入。";
		case "content-source-changed":
			return "当前内容仓路径与活跃物化清单绑定不一致，请先运行 pnpm content:reset 再重新同步。";
		case "baseline-head-moved":
		case "missing-baseline-head":
			return "主仓 Git HEAD 基准已变化或缺失，请先恢复或重新建立受管内容同步基线。";
		case "corrupt-manifest":
			return "内容物化清单损坏，拒绝写入以保护工作区。";
		default:
			return `受管内容源校验失败（${bound.reason}）：${bound.detail ?? "请检查双仓同步状态"}`;
	}
}

function parseWallpaperHuePresetsFromContent(
	content: string,
): Record<string, number> {
	const match = content.match(/wallpaperHuePresets:\s*\{([\s\S]*?)\},?/);
	const presets: Record<string, number> = {};
	if (match?.[1]) {
		const lines = match[1].split("\n");
		for (const line of lines) {
			const lineMatch = line.match(/["']([^"']+)["']\s*:\s*(-?\d+(?:\.\d+)?)/);
			if (lineMatch) {
				const num = Number(lineMatch[2]);
				if (Number.isFinite(num)) {
					presets[lineMatch[1]] = num;
				}
			}
		}
	}
	return presets;
}

export function formatWallpapersTsBlock(
	cfg: ChatWallpapersConfigPayload,
): string {
	const slots: Array<"left" | "center" | "right" | "input"> = [
		"left",
		"center",
		"right",
		"input",
	];
	const normalizedItems = (cfg.items || []).map((item) => {
		const itemSlot: "left" | "center" | "right" | "input" =
			VALID_CHAT_SLOTS.has(item.slot) ? item.slot : "center";
		return { ...item, slot: itemSlot };
	});
	const defaultLines = slots
		.map((s) => {
			const cand = cfg.defaults?.[s] ?? "";
			const valid = normalizedItems.some((i) => i.id === cand && i.slot === s);
			return `\t\t\t${s}: ${JSON.stringify(valid ? cand : "")},`;
		})
		.join("\n");
	const itemBlocks = normalizedItems
		.map((item) => {
			return [
				"\t\t\t{",
				`\t\t\t\tid: ${JSON.stringify(String(item.id || ""))},`,
				`\t\t\t\tslot: ${JSON.stringify(item.slot)},`,
				`\t\t\t\tname: ${JSON.stringify(String(item.name || "未命名壁纸"))},`,
				`\t\t\t\tsrc: ${JSON.stringify(String(item.src || ""))},`,
				`\t\t\t\tmode: ${JSON.stringify(item.mode === "sticker" ? "sticker" : "wallpaper")},`,
				`\t\t\t\tfit: ${JSON.stringify(item.fit === "contain" ? "contain" : "cover")},`,
				`\t\t\t\topacity: ${Number(item.opacity ?? 0.2)},`,
				`\t\t\t\tscale: ${Number(item.scale ?? 1)},`,
				`\t\t\t\toffsetX: ${Math.round(Number(item.offsetX ?? 0))},`,
				`\t\t\t\toffsetY: ${Math.round(Number(item.offsetY ?? 0))},`,
				`\t\t\t\tblurEnabled: ${Boolean(item.blurEnabled)},`,
				`\t\t\t\tblur: ${Number(item.blur ?? 8)},`,
				"\t\t\t},",
			].join("\n");
		})
		.join("\n");
	return [
		"\twallpapers: {",
		`\t\tdefaultOpacity: ${Number(cfg.defaultOpacity ?? 0.2)},`,
		"\t\tdefaults: {",
		defaultLines,
		"\t\t},",
		"\t\titems: [",
		itemBlocks,
		"\t\t],",
		"\t},",
	].join("\n");
}

function writeTextFileAtomicallyToContentSource(
	contentDir: string,
	sourceFilePath: string,
	nextContent: string,
): { ok: true; sha256: string } | DevApiErrorResult {
	if (hasSymlinkSegment(contentDir, sourceFilePath)) {
		return {
			ok: false,
			status: 409,
			reason: "symlink-not-supported",
			error: "目标内容源文件或其上级目录包含符号链接，已拒绝写入。",
		};
	}
	const parentDir = path.dirname(sourceFilePath);
	fs.mkdirSync(parentDir, { recursive: true });
	const tmpPath = makeTempPathInDir(parentDir, "dev");
	try {
		fs.writeFileSync(tmpPath, nextContent, "utf-8");
		const hash = sha256File(tmpPath);
		fs.renameSync(tmpPath, sourceFilePath);
		return { ok: true, sha256: hash };
	} catch (err) {
		safeUnlink(tmpPath);
		return {
			ok: false,
			status: 500,
			reason: "source-write-failed",
			error: `写入内容源文件失败：${err instanceof Error ? err.message : String(err)}`,
		};
	}
}

function checkDestShadowCleanForApiWrite(
	repoRoot: string,
	destRelPath: string,
	bound: Extract<BoundDevContentSourceResult, { ok: true }>,
	git: GitRepoAdapter,
): DevApiErrorResult | null {
	const normDestRel = normalizeRelPath(destRelPath);
	const destFull = path.join(repoRoot, normDestRel);
	if (hasSymlinkSegment(repoRoot, destFull)) {
		return {
			ok: false,
			status: 409,
			reason: "symlink-not-supported",
			error: `主仓影子路径 ${normDestRel} 包含符号链接，拒绝写入。`,
		};
	}
	const stagedFiles = git.getStagedFiles();
	if (stagedFiles.has(normDestRel)) {
		return {
			ok: false,
			status: 409,
			reason: "staged-index-changed",
			error: `主仓 ${normDestRel} 存在已暂存改动，已拒绝覆盖写入。`,
		};
	}
	const manifestEntry = bound.manifest.entries[normDestRel];
	let destStat: fs.Stats | null;
	try {
		destStat = lstatOrNull(destFull);
	} catch (err) {
		return classifyFsError(err, `读取主仓目标 ${normDestRel} 状态失败`);
	}
	if (manifestEntry) {
		if (manifestEntry.origin === "deleted-preset") {
			if (destStat !== null) {
				return {
					ok: false,
					status: 409,
					reason: "unexpected-file-at-deleted-preset",
					error: `主仓已移除预设位 ${normDestRel} 出现未预期文件，已拒绝覆盖。`,
				};
			}
			return null;
		}
		if (!destStat?.isFile()) {
			return {
				ok: false,
				status: 409,
				reason: "modified-since-sync",
				error: `主仓受管影子 ${normDestRel} 状态已偏离清单，请先核对工作区后再写入。`,
			};
		}
		if (
			manifestEntry.materializedSha256 &&
			sha256File(destFull) !== manifestEntry.materializedSha256
		) {
			return {
				ok: false,
				status: 409,
				reason: "modified-since-sync",
				error: `主仓受管影子 ${normDestRel} 存在未同步的本地修改，已拒绝覆盖。`,
			};
		}
	} else if (destStat !== null) {
		return {
			ok: false,
			status: 409,
			reason: "unmanaged-dest-exists",
			error: `主仓目标路径 ${normDestRel} 已被未登记文件占用，已拒绝覆盖。`,
		};
	}
	return null;
}

const defaultSharpEncoder: ChatWallpaperImageEncoder = {
	async encodeMain(inputBuf, slot, outTempPath) {
		const { default: sharp } = await import("sharp");
		const maxW = slot === "center" ? 1920 : 1440;
		const maxH = 1440;
		await sharp(inputBuf)
			.rotate()
			.resize({
				width: maxW,
				height: maxH,
				fit: "inside",
				withoutEnlargement: true,
			})
			.webp({ quality: 86, effort: 5 })
			.toFile(outTempPath);
	},
	async encodeThumb(inputBuf, outTempPath) {
		const { default: sharp } = await import("sharp");
		await sharp(inputBuf)
			.rotate()
			.resize({
				width: 320,
				withoutEnlargement: true,
			})
			.webp({ quality: 75, effort: 5 })
			.toFile(outTempPath);
	},
};

export function resolveTsxCliPath(): string {
	const require = createRequire(import.meta.url);
	return require.resolve("tsx/cli");
}

/**
 * 跨平台无 shell 调用友链巡检脚本（闭合 C-4：避免 Windows `exec("npx ...")` 触发 ENOENT 与命令注入风险）。
 */
export function runFriendsReciprocalScript(
	options: RunFriendsReciprocalOptions = {},
): Promise<RunFriendsReciprocalResult> {
	const repoRoot = path.resolve(options.repoRoot ?? process.cwd());
	const scriptPath = path.join(
		repoRoot,
		"scripts",
		"check-friends-reciprocal.ts",
	);
	let tsxCliPath: string;
	try {
		tsxCliPath = resolveTsxCliPath();
	} catch (err) {
		return Promise.resolve({
			ok: false,
			error: err instanceof Error ? err.message : String(err),
		});
	}

	const args: string[] = [tsxCliPath, scriptPath];
	const siteurl = options.siteurl?.trim();
	if (siteurl) {
		args.push("--site", siteurl);
		const targetUrl = options.targetUrl?.trim();
		if (targetUrl) {
			args.push("--target", targetUrl);
		}
	}

	return new Promise<RunFriendsReciprocalResult>((resolve) => {
		execFile(
			process.execPath,
			args,
			{ cwd: repoRoot, maxBuffer: 16 * 1024 * 1024 },
			(err) => {
				if (err) {
					resolve({ ok: false, error: String(err) });
					return;
				}
				resolve({ ok: true });
			},
		);
	});
}

/**
 * 创建开发期双仓内容桥接实例（单一进程内异步串行队列 + 最近同步指纹防抖）：
 * - 统一收口 `add-friend`、`wallpaper-hue-presets`、`chat-wallpapers`、`chat-wallpapers/upload` 与 `contentRepoWatcher`；
 * - 写操作严格校验 `resolveBoundDevContentSource`（未绑定或无源直接返回 409，绝不回落改写开源主仓模板）；
 * - 所有写入先落内容仓（临时文件统一带 `SYNC_TEMP_PREFIX`），再同步走 `applySinglePathWatcherEvent` 写入主仓并登记清单。
 */
export function createDevContentBridge(
	options: DevContentBridgeOptions = {},
): DevContentBridge {
	const repoRoot = path.resolve(options.repoRoot ?? process.cwd());
	const manifestRelPath = options.manifestRelPath ?? DEFAULT_MANIFEST_REL_PATH;
	const mappings = options.mappings ?? DEFAULT_CONTENT_MAPPINGS;
	const recentSyncTtlMs = options.recentSyncTtlMs ?? DEFAULT_RECENT_SYNC_TTL_MS;
	const now = options.now ?? (() => Date.now());
	const recentSyncMap = new Map<string, RecentSyncRecord>();
	let queueTail: Promise<unknown> = Promise.resolve();

	const getEnvContentDir = (): string | undefined =>
		options.envContentDir !== undefined
			? options.envContentDir
			: process.env.CONTENT_DIR;

	const getGit = (): GitRepoAdapter =>
		options.git ?? createGitRepoAdapter(repoRoot);

	const enqueueDevContentOp = <T>(task: () => Promise<T> | T): Promise<T> => {
		const next = queueTail.then(
			() => task(),
			() => task(),
		);
		queueTail = next.then(
			() => undefined,
			() => undefined,
		);
		return next;
	};

	const recordRecentSync = (destRelPath: string, sha256: string): void => {
		recentSyncMap.set(normalizeRelPath(destRelPath), {
			sha256,
			ts: now(),
		});
	};

	const isRecentlySyncedIdentical = (
		destRelPath: string,
		sourceFilePath: string,
	): boolean => {
		const norm = normalizeRelPath(destRelPath);
		const rec = recentSyncMap.get(norm);
		if (!rec) return false;
		if (now() - rec.ts > recentSyncTtlMs) {
			recentSyncMap.delete(norm);
			return false;
		}
		try {
			const srcStat = lstatOrNull(sourceFilePath);
			const destFull = path.join(repoRoot, norm);
			const destStat = lstatOrNull(destFull);
			if (!srcStat?.isFile() || !destStat?.isFile()) return false;
			return (
				sha256File(sourceFilePath) === rec.sha256 &&
				sha256File(destFull) === rec.sha256
			);
		} catch {
			return false;
		}
	};

	const requireBoundSource = ():
		| { ok: true; bound: Extract<BoundDevContentSourceResult, { ok: true }> }
		| { ok: false; response: DevApiErrorResult } => {
		const bound = resolveBoundDevContentSource(
			repoRoot,
			getEnvContentDir(),
			manifestRelPath,
			mappings,
			getGit(),
		);
		if (!bound.ok) {
			return {
				ok: false,
				response: {
					ok: false,
					status: 409,
					reason: bound.reason,
					error: formatBoundSourceError(bound),
				},
			};
		}
		return { ok: true, bound };
	};

	const syncSingleManagedSource = (
		contentDir: string,
		sourceFilePath: string,
		eventKind: DevWatcherEventKind,
	): SinglePathWatcherResult => {
		return applySinglePathWatcherEvent({
			repoRoot,
			contentDir,
			sourceFilePath,
			eventKind,
			manifestRelPath,
			mappings,
			git: getGit(),
		});
	};

	const addFriendToContentSource = (
		input: AddFriendInput,
	): Promise<AddFriendResult> =>
		enqueueDevContentOp(async () => {
			const fTitle = input.title?.trim();
			const siteurl = input.siteurl?.trim();
			if (!fTitle || !siteurl) {
				return {
					ok: false,
					status: 400,
					reason: "invalid-params",
					error: "Missing title or siteurl",
				};
			}

			const boundCheck = requireBoundSource();
			if (!boundCheck.ok) return boundCheck.response;
			const { bound } = boundCheck;

			const destRelPath = "src/config/friendsConfig.ts";
			const sourcePath = path.join(
				bound.contentDir,
				"config",
				"friendsConfig.ts",
			);
			if (hasSymlinkSegment(bound.contentDir, sourcePath)) {
				return {
					ok: false,
					status: 409,
					reason: "symlink-not-supported",
					error: "内容仓 config/friendsConfig.ts 包含符号链接，拒绝写入。",
				};
			}
			let sourceStat: fs.Stats | null;
			try {
				sourceStat = lstatOrNull(sourcePath);
			} catch (err) {
				return classifyFsError(
					err,
					"读取内容仓 config/friendsConfig.ts 状态失败",
				);
			}
			if (!sourceStat?.isFile()) {
				return {
					ok: false,
					status: 409,
					reason: "missing-source-file",
					error:
						"内容仓缺少 config/friendsConfig.ts，拒绝回落改写开源主仓模板。",
				};
			}

			const destCleanErr = checkDestShadowCleanForApiWrite(
				repoRoot,
				destRelPath,
				bound,
				getGit(),
			);
			if (destCleanErr) return destCleanErr;

			const original = fs.readFileSync(sourcePath, "utf-8");
			const pattern =
				/export const friendsConfig: FriendLink\[\] = \[([\s\S]*?)\];/;
			if (!pattern.test(original)) {
				return {
					ok: false,
					status: 409,
					reason: "invalid-friends-config-format",
					error: "内容仓 config/friendsConfig.ts 格式不匹配，无法安全写入。",
				};
			}

			let syncResult: SinglePathWatcherResult | null = null;
			const addedAt = input.addedAt?.trim() || formatFriendAddedAt(now());
			if (!original.includes(siteurl)) {
				const tagsArr =
					Array.isArray(input.tags) && input.tags.length > 0
						? input.tags
						: ["博客"];
				const newEntry = `\t{\n\t\ttitle: ${JSON.stringify(fTitle)},\n\t\tdesc: ${JSON.stringify(input.desc || "")},\n\t\tsiteurl: ${JSON.stringify(siteurl)},\n\t\tfriendPageUrl: ${JSON.stringify(input.friendPageUrl || "")},\n\t\tfeedUrl: "",\n\t\timgurl: ${JSON.stringify(input.imgurl || "")},\n\t\tscreenshot: "",\n\t\temail: "",\n\t\ttags: [${tagsArr.map((t) => JSON.stringify(t)).join(", ")}],\n\t\taddedAt: ${JSON.stringify(addedAt)},\n\t\tweight: 1,\n\t\tenabled: true,\n\t},`;
				const updated = original.replace(pattern, (_m, inner: string) => {
					const trimmed = inner.trim();
					if (!trimmed) {
						return `export const friendsConfig: FriendLink[] = [\n${newEntry}\n];`;
					}
					return `export const friendsConfig: FriendLink[] = [\n\t${trimmed}\n${newEntry}\n];`;
				});

				const writeRes = writeTextFileAtomicallyToContentSource(
					bound.contentDir,
					sourcePath,
					updated,
				);
				if (!writeRes.ok) return writeRes;

				syncResult = syncSingleManagedSource(
					bound.contentDir,
					sourcePath,
					"change",
				);
				if (!syncResult.ok) {
					return {
						ok: false,
						status: 409,
						reason: syncResult.reason ?? "sync-failed",
						error: `受管同步主仓 friendsConfig.ts 失败（${syncResult.reason ?? "conflict"}）`,
					};
				}
				recordRecentSync(destRelPath, writeRes.sha256);
				options.onConfigReload?.(path.join(repoRoot, destRelPath));
			}

			// 仅在受管写入与同步成功后更新主仓非影子审计文件 src/constants/friends-audit.json
			const auditFile = path.resolve(
				repoRoot,
				input.auditFilePath ?? "src/constants/friends-audit.json",
			);
			let auditData: Record<string, unknown> = {};
			if (fs.existsSync(auditFile)) {
				try {
					auditData = JSON.parse(fs.readFileSync(auditFile, "utf-8")) as Record<
						string,
						unknown
					>;
				} catch {
					auditData = {};
				}
			}
			auditData[siteurl] = {
				missingCount: 0,
				failCount: 0,
				protectedCount: 0,
				lastChecked: new Date().toISOString(),
				lastStatus: "found",
				lastMessage: "站长在控制台添加",
				targetUrl: input.friendPageUrl || siteurl,
				decision: "normal",
			};
			fs.mkdirSync(path.dirname(auditFile), { recursive: true });
			fs.writeFileSync(
				auditFile,
				JSON.stringify(auditData, null, "\t"),
				"utf-8",
			);

			return {
				ok: true,
				status: 200,
				message: `🎉 友链《${fTitle}》添加成功！`,
				data: { siteurl, title: fTitle, addedAt },
				destRelPath,
				syncResult,
			};
		});

	const readWallpaperHuePresetsFromContentSource = ():
		| ReadWallpaperHuePresetsResult
		| DevApiErrorResult => {
		try {
			const configured = resolveConfiguredContentSource(
				repoRoot,
				getEnvContentDir(),
			);
			const contentCandidate = configured.contentDir
				? path.join(configured.contentDir, "config", "backgroundWallpaper.ts")
				: null;
			const useContentSource = Boolean(
				configured.contentDir &&
					contentCandidate &&
					!hasSymlinkSegment(configured.contentDir, contentCandidate) &&
					lstatOrNull(contentCandidate)?.isFile(),
			);
			const targetPath = useContentSource
				? (contentCandidate as string)
				: path.join(repoRoot, "src", "config", "backgroundWallpaper.ts");
			const content = fs.readFileSync(targetPath, "utf-8");
			const presets = parseWallpaperHuePresetsFromContent(content);
			return {
				ok: true,
				status: 200,
				presets,
				source: useContentSource ? "content-repo" : "main-template-readonly",
			};
		} catch (err) {
			return classifyFsError(err, "读取壁纸色相预设失败");
		}
	};

	const saveWallpaperHuePresetsToContentSource = (
		presets: Record<string, number>,
	): Promise<SaveWallpaperHuePresetsResult> =>
		enqueueDevContentOp(async () => {
			if (!presets || typeof presets !== "object" || Array.isArray(presets)) {
				return {
					ok: false,
					status: 400,
					reason: "invalid-params",
					error: "Invalid presets data",
				};
			}

			const boundCheck = requireBoundSource();
			if (!boundCheck.ok) return boundCheck.response;
			const { bound } = boundCheck;

			const destRelPath = "src/config/backgroundWallpaper.ts";
			const sourcePath = path.join(
				bound.contentDir,
				"config",
				"backgroundWallpaper.ts",
			);
			if (hasSymlinkSegment(bound.contentDir, sourcePath)) {
				return {
					ok: false,
					status: 409,
					reason: "symlink-not-supported",
					error:
						"内容仓 config/backgroundWallpaper.ts 包含符号链接，拒绝写入。",
				};
			}
			let wpSourceStat: fs.Stats | null;
			try {
				wpSourceStat = lstatOrNull(sourcePath);
			} catch (err) {
				return classifyFsError(
					err,
					"读取内容仓 config/backgroundWallpaper.ts 状态失败",
				);
			}
			if (!wpSourceStat?.isFile()) {
				return {
					ok: false,
					status: 409,
					reason: "missing-source-file",
					error:
						"内容仓缺少 config/backgroundWallpaper.ts，拒绝回落改写开源主仓模板。",
				};
			}

			const destCleanErr = checkDestShadowCleanForApiWrite(
				repoRoot,
				destRelPath,
				bound,
				getGit(),
			);
			if (destCleanErr) return destCleanErr;

			let content = fs.readFileSync(sourcePath, "utf-8");
			const existingPresets = parseWallpaperHuePresetsFromContent(content);
			const mergedPresets: Record<string, number> = { ...existingPresets };
			for (const [k, v] of Object.entries(presets)) {
				if (typeof v !== "number" || !Number.isFinite(v)) {
					return {
						ok: false,
						status: 400,
						reason: "invalid-params",
						error: `Invalid preset hue value for ${k}`,
					};
				}
				mergedPresets[k] = v;
			}
			const formattedPresets = Object.entries(mergedPresets)
				.map(([k, v]) => `\t\t${JSON.stringify(k)}: ${Number(v)},`)
				.join("\n");
			const presetBlock = `\twallpaperHuePresets: {\n${formattedPresets}\n\t},`;

			// P1-2：一律使用函数回调替换，杜绝路径含 $& / $' / $$ 被 String.prototype.replace 特殊展开破坏 .ts 语法
			const hueBlockPattern = /wallpaperHuePresets:\s*\{[\s\S]*?\},?/;
			const exportStartPattern = /export const backgroundWallpaper[^{]*\{/;
			if (hueBlockPattern.test(content)) {
				content = content.replace(hueBlockPattern, () => presetBlock);
			} else if (content.includes("src: {")) {
				const srcMatch = content.match(/src:\s*\{[\s\S]*?\n\t\},/);
				if (srcMatch) {
					content = content.replace(
						srcMatch[0],
						() => `${srcMatch[0]}\n${presetBlock}`,
					);
				} else if (exportStartPattern.test(content)) {
					content = content.replace(
						exportStartPattern,
						(matched) => `${matched}\n${presetBlock}`,
					);
				} else {
					return {
						ok: false,
						status: 409,
						reason: "invalid-wallpaper-config-format",
						error:
							"内容仓 config/backgroundWallpaper.ts 格式不匹配，无法安全写入。",
					};
				}
			} else if (exportStartPattern.test(content)) {
				content = content.replace(
					exportStartPattern,
					(matched) => `${matched}\n${presetBlock}`,
				);
			} else {
				return {
					ok: false,
					status: 409,
					reason: "invalid-wallpaper-config-format",
					error:
						"内容仓 config/backgroundWallpaper.ts 格式不匹配，无法安全写入。",
				};
			}

			const writeRes = writeTextFileAtomicallyToContentSource(
				bound.contentDir,
				sourcePath,
				content,
			);
			if (!writeRes.ok) return writeRes;

			const syncResult = syncSingleManagedSource(
				bound.contentDir,
				sourcePath,
				"change",
			);
			if (!syncResult.ok) {
				return {
					ok: false,
					status: 409,
					reason: syncResult.reason ?? "sync-failed",
					error: `受管同步主仓 backgroundWallpaper.ts 失败（${syncResult.reason ?? "conflict"}）`,
				};
			}

			recordRecentSync(destRelPath, writeRes.sha256);
			if (syncResult.action !== "skipped-identical") {
				options.onConfigReload?.(path.join(repoRoot, destRelPath));
			}

			return {
				ok: true,
				status: 200,
				count: Object.keys(presets).length,
				updatedFiles: 1,
				destRelPath,
				syncResult,
			};
		});

	const uploadChatWallpaperToContentSource = (
		input: UploadChatWallpaperInput,
	): Promise<UploadChatWallpaperResult> =>
		enqueueDevContentOp(async () => {
			const rawSlot = String(input.slot || "");
			if (!VALID_CHAT_SLOTS.has(rawSlot)) {
				return {
					ok: false,
					status: 400,
					reason: "invalid-slot",
					error: "Invalid wallpaper slot",
				};
			}
			const slot = rawSlot as "left" | "center" | "right" | "input";
			const rawName = String(input.name || input.filename || slot).trim();
			const displayName =
				rawName.replace(/\.[^.]+$/, "").slice(0, 32) || `${slot}-bg`;
			const dataUrl = String(input.dataUrl || "");
			const match = dataUrl.match(
				/^data:image\/[^;]+;base64,([A-Za-z0-9+/=]+)$/,
			);
			if (!match) {
				return {
					ok: false,
					status: 400,
					reason: "invalid-image",
					error: "Invalid image data",
				};
			}

			const boundCheck = requireBoundSource();
			if (!boundCheck.ok) return boundCheck.response;
			const { bound } = boundCheck;

			const slugBase =
				displayName
					.toLowerCase()
					.replace(/[^a-z0-9_-]+/g, "-")
					.replace(/^-+|-+$/g, "") || `chat-${slot}`;
			const id = `${slot}-${slugBase}-${now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`;
			const filename = `${id}.webp`;
			const destRelPath = normalizeRelPath(
				path.posix.join("public", "wallpapers", "chat", slot, filename),
			);
			const thumbRelPath = normalizeRelPath(
				path.posix.join(
					"public",
					"wallpapers",
					"chat",
					slot,
					"thumbs",
					filename,
				),
			);
			const primaryOut = path.join(bound.contentDir, destRelPath);
			const primaryThumbOut = path.join(bound.contentDir, thumbRelPath);

			if (
				hasSymlinkSegment(bound.contentDir, primaryOut) ||
				hasSymlinkSegment(bound.contentDir, primaryThumbOut)
			) {
				return {
					ok: false,
					status: 409,
					reason: "symlink-not-supported",
					error: "内容仓聊天壁纸输出目录包含符号链接，拒绝写入。",
				};
			}

			const git = getGit();
			const mainCleanErr = checkDestShadowCleanForApiWrite(
				repoRoot,
				destRelPath,
				bound,
				git,
			);
			if (mainCleanErr) return mainCleanErr;
			const thumbCleanErr = checkDestShadowCleanForApiWrite(
				repoRoot,
				thumbRelPath,
				bound,
				git,
			);
			if (thumbCleanErr) return thumbCleanErr;

			const mainDir = path.dirname(primaryOut);
			const thumbDir = path.dirname(primaryThumbOut);
			fs.mkdirSync(mainDir, { recursive: true });
			fs.mkdirSync(thumbDir, { recursive: true });

			// C-4：所有写入内容仓的临时文件（含 sharp 编码中间文件）必须以 SYNC_TEMP_PREFIX 命名，
			// 确保 contentRepoWatcher 与 isIgnoredSystemFile 双重忽略
			const mainTempPath = makeTempPathInDir(mainDir, "upload-main", ".webp");
			const thumbTempPath = makeTempPathInDir(
				thumbDir,
				"upload-thumb",
				".webp",
			);
			const encoder = input.encoder ?? defaultSharpEncoder;
			const renameFn = input.renameSyncImpl ?? fs.renameSync;
			const inputBuf = Buffer.from(match[1], "base64");

			let mainHash = "";
			let thumbHash = "";
			let mainRenamed = false;
			try {
				await encoder.encodeMain(inputBuf, slot, mainTempPath);
				await encoder.encodeThumb(inputBuf, thumbTempPath);
				mainHash = sha256File(mainTempPath);
				thumbHash = sha256File(thumbTempPath);
				renameFn(mainTempPath, primaryOut);
				mainRenamed = true;
				renameFn(thumbTempPath, primaryThumbOut);
			} catch (err) {
				safeUnlink(mainTempPath);
				safeUnlink(thumbTempPath);
				if (mainRenamed) {
					safeUnlink(primaryOut);
				}
				return {
					ok: false,
					status: 500,
					reason: "image-encode-failed",
					error: `壁纸转码或落盘内容仓失败：${err instanceof Error ? err.message : String(err)}`,
				};
			}

			const mainSyncResult = syncSingleManagedSource(
				bound.contentDir,
				primaryOut,
				"add",
			);
			if (!mainSyncResult.ok) {
				return {
					ok: false,
					status: 409,
					reason: mainSyncResult.reason ?? "sync-failed",
					error: `受管同步主图失败（${mainSyncResult.reason ?? "conflict"}）`,
				};
			}
			recordRecentSync(destRelPath, mainHash);

			const thumbSyncResult = syncSingleManagedSource(
				bound.contentDir,
				primaryThumbOut,
				"add",
			);
			if (!thumbSyncResult.ok) {
				return {
					ok: false,
					status: 409,
					reason: thumbSyncResult.reason ?? "sync-failed",
					error: `受管同步缩略图失败（${thumbSyncResult.reason ?? "conflict"}）`,
				};
			}
			recordRecentSync(thumbRelPath, thumbHash);

			const t = input.transform ?? {};
			const item: ChatWallpaperItemPayload = {
				id,
				slot,
				name: displayName,
				src: `/wallpapers/chat/${slot}/${filename}`,
				thumbSrc: `/wallpapers/chat/${slot}/thumbs/${filename}`,
				mode: t.mode === "sticker" ? "sticker" : "wallpaper",
				fit: t.fit === "contain" ? "contain" : "cover",
				opacity: Number(t.opacity ?? 0.2),
				scale: Number(t.scale ?? 1),
				offsetX: Math.round(Number(t.offsetX ?? 0)),
				offsetY: Math.round(Number(t.offsetY ?? 0)),
				blurEnabled: Boolean(t.blurEnabled),
				blur: Number(t.blur ?? 8),
			};

			return {
				ok: true,
				status: 200,
				item,
				mainSyncResult,
				thumbSyncResult,
			};
		});

	const saveChatWallpapersConfigToContentSource = (
		wallpapers: ChatWallpapersConfigPayload,
	): Promise<SaveChatWallpapersConfigResult> =>
		enqueueDevContentOp(async () => {
			if (!wallpapers || !Array.isArray(wallpapers.items)) {
				return {
					ok: false,
					status: 400,
					reason: "invalid-params",
					error: "Invalid wallpapers config",
				};
			}

			const boundCheck = requireBoundSource();
			if (!boundCheck.ok) return boundCheck.response;
			const { bound } = boundCheck;

			const destRelPath = "src/config/chatConfig.ts";
			const sourcePath = path.join(bound.contentDir, "config", "chatConfig.ts");
			if (hasSymlinkSegment(bound.contentDir, sourcePath)) {
				return {
					ok: false,
					status: 409,
					reason: "symlink-not-supported",
					error: "内容仓 config/chatConfig.ts 包含符号链接，拒绝写入。",
				};
			}
			let chatSourceStat: fs.Stats | null;
			try {
				chatSourceStat = lstatOrNull(sourcePath);
			} catch (err) {
				return classifyFsError(err, "读取内容仓 config/chatConfig.ts 状态失败");
			}
			if (!chatSourceStat?.isFile()) {
				return {
					ok: false,
					status: 409,
					reason: "missing-source-file",
					error: "内容仓缺少 config/chatConfig.ts，拒绝回落改写开源主仓模板。",
				};
			}

			const destCleanErr = checkDestShadowCleanForApiWrite(
				repoRoot,
				destRelPath,
				bound,
				getGit(),
			);
			if (destCleanErr) return destCleanErr;

			let content = fs.readFileSync(sourcePath, "utf-8");
			const block = formatWallpapersTsBlock(wallpapers);
			// P1-2：回调函数替换，防壁纸名含 $& / $' / $$ 破坏双仓 .ts 语法
			if (/\twallpapers:\s*\{[\s\S]*?\n\t\},/.test(content)) {
				content = content.replace(
					/\twallpapers:\s*\{[\s\S]*?\n\t\},/,
					() => block,
				);
			} else if (/\n\};/.test(content)) {
				content = content.replace(/\n\};/, () => `\n${block}\n};`);
			} else {
				return {
					ok: false,
					status: 409,
					reason: "invalid-chat-config-format",
					error: "内容仓 config/chatConfig.ts 格式不匹配，无法安全写入。",
				};
			}

			const writeRes = writeTextFileAtomicallyToContentSource(
				bound.contentDir,
				sourcePath,
				content,
			);
			if (!writeRes.ok) return writeRes;

			const syncResult = syncSingleManagedSource(
				bound.contentDir,
				sourcePath,
				"change",
			);
			if (!syncResult.ok) {
				return {
					ok: false,
					status: 409,
					reason: syncResult.reason ?? "sync-failed",
					error: `受管同步主仓 chatConfig.ts 失败（${syncResult.reason ?? "conflict"}）`,
				};
			}

			recordRecentSync(destRelPath, writeRes.sha256);
			if (syncResult.action !== "skipped-identical") {
				options.onConfigReload?.(path.join(repoRoot, destRelPath));
			}

			return {
				ok: true,
				status: 200,
				wallpapers,
				destRelPath,
				syncResult,
			};
		});

	const createManagedContentWatcherHandler = (
		watcherOpts: ManagedContentWatcherOptions = {},
	): ManagedContentWatcherHandle => {
		const configured = watcherOpts.contentDir
			? { contentDir: path.resolve(watcherOpts.contentDir) }
			: resolveConfiguredContentSource(repoRoot, getEnvContentDir());
		const resolvedDir = configured.contentDir;
		const debounceMs = watcherOpts.debounceMs ?? 100;
		const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
		const log =
			watcherOpts.onLog ??
			((level: "info" | "warn" | "error", msg: string) => {
				if (level === "error") console.error(msg);
				else if (level === "warn") console.warn(msg);
				else console.log(msg);
			});

		const resolveMappedDestRel = (filePath: string): string | null => {
			if (!resolvedDir) return null;
			const abs = path.resolve(filePath);
			const rel = path.relative(resolvedDir, abs);
			if (
				!rel ||
				rel === ".." ||
				rel.startsWith(`..${path.sep}`) ||
				rel.startsWith("../") ||
				path.isAbsolute(rel)
			) {
				return null;
			}
			const normRel = normalizeRelPath(rel);
			if (isIgnoredSystemFile(normRel)) return null;
			// 严禁映射 bare 根目录（content / config / public），彻底阻断整树递归删除风险
			for (const m of mappings) {
				const srcPrefix = normalizeRelPath(m.srcSubdir);
				if (normRel === srcPrefix) return null;
				if (normRel.startsWith(`${srcPrefix}/`)) {
					const suffix = normRel.slice(srcPrefix.length + 1);
					if (!suffix) return null;
					return normalizeRelPath(`${m.destSubdir}/${suffix}`);
				}
			}
			return null;
		};

		const processEventNow = (
			eventType: DevWatcherEventKind,
			filePath: string,
		): Promise<SinglePathWatcherResult | null> => {
			if (!resolvedDir) return Promise.resolve(null);
			const absPath = path.resolve(filePath);
			const destRel = resolveMappedDestRel(absPath);
			if (!destRel) return Promise.resolve(null);

			return enqueueDevContentOp(() => {
				try {
					const bound = resolveBoundDevContentSource(
						repoRoot,
						watcherOpts.contentDir ?? getEnvContentDir(),
						manifestRelPath,
						mappings,
						getGit(),
					);
					if (!bound.ok) {
						log(
							"warn",
							`[content-watcher] 跳过受管同步（${bound.reason}）：${formatBoundSourceError(bound)}`,
						);
						return null;
					}
					if (isRecentlySyncedIdentical(destRel, absPath)) {
						return {
							ok: true,
							action: "skipped-identical",
							relPath: destRel,
							conflicts: [],
						};
					}
					const liveStat = lstatOrNull(absPath);
					const effectiveEvent: DevWatcherEventKind =
						liveStat === null ? "unlink" : eventType;
					const res = syncSingleManagedSource(
						bound.contentDir,
						absPath,
						effectiveEvent,
					);
					if (!res.ok) {
						log(
							"warn",
							`[content-watcher] 受管同步已拒绝 ${destRel}（${res.reason ?? "conflict"}）`,
						);
						return res;
					}
					if (res.action !== "skipped-identical" && res.action !== "ignored") {
						log("info", `[content-watcher] ${res.action}: ${destRel}`);
						if (destRel.startsWith("src/config/")) {
							const destFull = path.join(repoRoot, destRel);
							(watcherOpts.onConfigReload ?? options.onConfigReload)?.(
								destFull,
							);
						}
					}
					return res;
				} catch (err) {
					// P1-1：严禁将瞬时 Git/FS 异常以未捕获 rejection 抛至 Node 22 打崩 astro dev
					log(
						"error",
						`[content-watcher] 受管同步异常 ${destRel}：${err instanceof Error ? err.message : String(err)}`,
					);
					return {
						ok: false,
						action: "rejected",
						relPath: destRel,
						reason: "io-error",
						conflicts: [],
					};
				}
			});
		};

		const handleEvent = (
			eventType: DevWatcherEventKind,
			filePath: string,
		): void => {
			if (!resolvedDir) return;
			const absPath = path.resolve(filePath);
			if (!resolveMappedDestRel(absPath)) return;
			const existing = debounceTimers.get(absPath);
			if (existing) clearTimeout(existing);
			const timer = setTimeout(() => {
				debounceTimers.delete(absPath);
				processEventNow(eventType, absPath).catch((err) => {
					log(
						"error",
						`[content-watcher] 异步处理失败：${err instanceof Error ? err.message : String(err)}`,
					);
				});
			}, debounceMs);
			debounceTimers.set(absPath, timer);
		};

		const dispose = (): void => {
			for (const timer of debounceTimers.values()) {
				clearTimeout(timer);
			}
			debounceTimers.clear();
		};

		return {
			contentDir: resolvedDir,
			handleEvent,
			processEventNow,
			dispose,
		};
	};

	return {
		enqueueDevContentOp,
		addFriendToContentSource,
		readWallpaperHuePresetsFromContentSource,
		saveWallpaperHuePresetsToContentSource,
		uploadChatWallpaperToContentSource,
		saveChatWallpapersConfigToContentSource,
		createManagedContentWatcherHandler,
	};
}
