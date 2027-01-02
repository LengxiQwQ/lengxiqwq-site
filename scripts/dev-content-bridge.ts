import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import ts from "typescript";
import {
	applySinglePathWatcherEvent,
	type BoundDevContentSourceResult,
	createGitRepoAdapter,
	DEFAULT_CONTENT_MAPPINGS,
	DEFAULT_MANIFEST_REL_PATH,
	type GitRepoAdapter,
	hasSymlinkSegment,
	type InstallExclusiveOptions,
	installExclusive,
	isIgnoredSystemFile,
	type MappingSpec,
	type OperationLockGrant,
	resolveBoundDevContentSource,
	resolveConfiguredContentSource,
	returnCapturedPreimage,
	type SinglePathWatcherOptions,
	type SinglePathWatcherResult,
	SYNC_TEMP_PREFIX,
	sha256File,
	stageCopyWithSha256,
	withOperationLock,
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
	/** 仅测试注入：在读完源配置之后、源 CAS 提交之前触发，用于确定性模拟外部并发编辑器保存 */
	beforeSourceCommit?: (sourceFilePath: string) => void;
	/** 仅测试注入：透传至源 CAS 落位的 installExclusive 选项（如模拟非 EEXIST 的 EBUSY 或 EEXIST 并发重创） */
	sourceInstallOptions?: InstallExclusiveOptions;
	/** 仅测试注入：覆写前像隔离后哈希读取函数（用于确定性模拟 renameSync 后 sha256File(preimagePath) 遇 EBUSY 归还前像） */
	hashPreimageImpl?: (preimagePath: string) => string;
	/** 仅测试注入：透传至主仓目标落位 installExclusive 选项（用于模拟目标同步安装期 EBUSY 后的连续重试收敛） */
	destInstallOptions?: InstallExclusiveOptions;
}

export interface DevApiErrorResult {
	ok: false;
	status: number;
	reason: string;
	error: string;
	conflictBackupPath?: string;
	currentVersion?: string;
	currentPresets?: Record<string, number>;
	conflictingKeys?: string[];
	currentWallpapers?: ChatWallpapersConfigPayload;
	conflicts?: string[];
	retryUploadId?: string;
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
	version: string;
	source: "content-repo" | "main-template-readonly";
}

export interface SaveWallpaperHuePresetsOptions {
	baseVersion?: string;
	basePresets?: Record<string, number | null>;
}

export interface SaveWallpaperHuePresetsSuccessResult {
	ok: true;
	status: 200;
	count: number;
	updatedFiles: number;
	version: string;
	presets: Record<string, number>;
	merged: boolean;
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
	/** 同步中断后的同图重试 ID（仅复用字节哈希完全吻合的已落盘图片，零孤儿图） */
	retryUploadId?: string;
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

export interface ReadChatWallpapersResult {
	ok: true;
	status: 200;
	wallpapers: ChatWallpapersConfigPayload;
	version: string;
	source: "content-repo" | "main-template-readonly";
}

export interface SaveChatWallpapersConfigOptions {
	baseVersion?: string;
	baseWallpapers?: ChatWallpapersConfigPayload;
}

export interface SaveChatWallpapersConfigSuccessResult {
	ok: true;
	status: 200;
	version: string;
	merged: boolean;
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
		saveOptions?: SaveWallpaperHuePresetsOptions,
	) => Promise<SaveWallpaperHuePresetsResult>;
	uploadChatWallpaperToContentSource: (
		input: UploadChatWallpaperInput,
	) => Promise<UploadChatWallpaperResult>;
	readChatWallpapersFromContentSource: () =>
		| ReadChatWallpapersResult
		| DevApiErrorResult;
	saveChatWallpapersConfigToContentSource: (
		wallpapers: ChatWallpapersConfigPayload,
		saveOptions?: SaveChatWallpapersConfigOptions,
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
const CHAT_SLOTS_ORDERED: readonly ("left" | "center" | "right" | "input")[] = [
	"left",
	"center",
	"right",
	"input",
];
const VALID_CHAT_SLOTS = new Set<string>(CHAT_SLOTS_ORDERED);
const RESERVED_OBJECT_KEYS = new Set<string>([
	"__proto__",
	"constructor",
	"prototype",
]);
const RETRY_UPLOAD_ID_PATTERN = /^[a-z0-9_-]{1,128}$/;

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

function isSameResolvedPath(a: string, b: string): boolean {
	const na = path.resolve(a);
	const nb = path.resolve(b);
	return process.platform === "win32"
		? na.toLowerCase() === nb.toLowerCase()
		: na === nb;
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

function isConcurrentInstallErr(err: unknown): boolean {
	const code = (err as NodeJS.ErrnoException | null | undefined)?.code;
	return code === "EEXIST" || code === "ECONCURRENT_MODIFIED";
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

function copyFileToRepoConflictsDir(
	srcPath: string,
	repoConflictsDir: string,
	relPath: string,
): string | null {
	try {
		fs.mkdirSync(repoConflictsDir, { recursive: true });
		const safeName = normalizeRelPath(relPath).replace(/[\\/]/g, "__");
		const backupPath = path.join(
			repoConflictsDir,
			`${Date.now().toString(36)}-${crypto.randomBytes(4).toString("hex")}-${safeName}`,
		);
		const stagePath = makeTempPathInDir(repoConflictsDir, "conflict-stage");
		try {
			const { stagedSha256 } = stageCopyWithSha256(srcPath, stagePath);
			installExclusive(stagePath, backupPath, stagedSha256);
			return backupPath;
		} finally {
			safeUnlink(stagePath);
		}
	} catch {
		return null;
	}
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

// ---------------------------------------------------------------------------
// TypeScript AST 精准范围编辑器（闭合 K03 + P0-2 + D-6：零正则覆盖、保注释与格式）
// ---------------------------------------------------------------------------

function detectEol(text: string): "\r\n" | "\n" {
	return text.includes("\r\n") ? "\r\n" : "\n";
}

function getLineIndentAt(text: string, pos: number): string {
	const lineStart = text.lastIndexOf("\n", Math.max(0, pos - 1)) + 1;
	const prefix = text.slice(lineStart, pos);
	const match = prefix.match(/^[ \t]*/);
	return match ? match[0] : "";
}

function detectIndentUnit(text: string, existingIndent?: string): string {
	if (existingIndent?.includes("\t")) return "\t";
	if (existingIndent && existingIndent.length > 0) {
		return existingIndent.length >= 4 && existingIndent.length % 4 === 0
			? "    "
			: "  ";
	}
	if (/^\t+\S/m.test(text)) return "\t";
	if (/^ {4}\S/m.test(text)) return "    ";
	if (/^ {2}\S/m.test(text)) return "  ";
	return "\t";
}

function parseTsSourceFileChecked(
	filePath: string,
	content: string,
): { ok: true; sf: ts.SourceFile } | { ok: false; error: string } {
	const sf = ts.createSourceFile(
		filePath,
		content,
		ts.ScriptTarget.Latest,
		true,
		ts.ScriptKind.TS,
	);
	const parseDiagnostics = (
		sf as ts.SourceFile & { parseDiagnostics?: readonly ts.Diagnostic[] }
	).parseDiagnostics;
	if (parseDiagnostics && parseDiagnostics.length > 0) {
		const msg = ts.flattenDiagnosticMessageText(
			parseDiagnostics[0].messageText,
			" ",
		);
		return { ok: false, error: `TypeScript 语法解析失败：${msg}` };
	}
	return { ok: true, sf };
}

function unwrapSafeExpression(expr: ts.Expression): ts.Expression {
	let cur = expr;
	while (
		ts.isParenthesizedExpression(cur) ||
		ts.isSatisfiesExpression(cur) ||
		ts.isAsExpression(cur)
	) {
		cur = cur.expression;
	}
	return cur;
}

function findUniqueExportedConstInitializer(
	sf: ts.SourceFile,
	exportName: string,
):
	| { ok: true; initializer: ts.Expression }
	| { ok: false; reason: string; error: string } {
	const hits: ts.Expression[] = [];
	for (const stmt of sf.statements) {
		if (!ts.isVariableStatement(stmt)) continue;
		const firstDecl = stmt.declarationList.declarations[0];
		const hasExport = Boolean(
			(firstDecl &&
				ts.getCombinedModifierFlags(firstDecl) & ts.ModifierFlags.Export) ||
				stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
		);
		if (!hasExport) continue;
		const isConst = Boolean(stmt.declarationList.flags & ts.NodeFlags.Const);
		if (!isConst) continue;
		for (const decl of stmt.declarationList.declarations) {
			if (
				ts.isIdentifier(decl.name) &&
				decl.name.text === exportName &&
				decl.initializer
			) {
				hits.push(unwrapSafeExpression(decl.initializer));
			}
		}
	}
	if (hits.length === 0) {
		return {
			ok: false,
			reason: "missing-target-export",
			error: `未找到 export const ${exportName} 声明，无法安全写入。`,
		};
	}
	if (hits.length > 1) {
		return {
			ok: false,
			reason: "duplicate-target-export",
			error: `检测到多个 export const ${exportName} 声明，已拒绝写入。`,
		};
	}
	return { ok: true, initializer: hits[0] };
}

function getStaticPropertyKey(name: ts.PropertyName): string | null {
	if (ts.isIdentifier(name)) return name.text;
	if (ts.isStringLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name)) {
		return name.text;
	}
	if (ts.isNumericLiteral(name)) return name.text;
	return null;
}

function getStaticStringLiteral(expr: ts.Expression): string | null {
	const inner = unwrapSafeExpression(expr);
	if (ts.isStringLiteral(inner) || ts.isNoSubstitutionTemplateLiteral(inner)) {
		return inner.text;
	}
	return null;
}

function getStaticFiniteNumber(expr: ts.Expression): number | null {
	const inner = unwrapSafeExpression(expr);
	if (ts.isNumericLiteral(inner)) {
		const n = Number(inner.text);
		return Number.isFinite(n) ? n : null;
	}
	if (ts.isPrefixUnaryExpression(inner)) {
		const operand = unwrapSafeExpression(inner.operand);
		if (!ts.isNumericLiteral(operand)) return null;
		const base = Number(operand.text);
		if (!Number.isFinite(base)) return null;
		if (inner.operator === ts.SyntaxKind.MinusToken) return -base;
		if (inner.operator === ts.SyntaxKind.PlusToken) return base;
	}
	return null;
}

function findDirectPropertiesByName(
	obj: ts.ObjectLiteralExpression,
	targetName: string,
): {
	matches: ts.PropertyAssignment[];
	invalidReason?: string;
} {
	const matches: ts.PropertyAssignment[] = [];
	for (const prop of obj.properties) {
		// P1-3：拒绝无法无损支持的展开属性（...override），防止静默覆盖或误判缺失
		if (ts.isSpreadAssignment(prop)) {
			return {
				matches: [],
				invalidReason:
					"目标对象包含展开属性（...spread），无法安全无损定位与合并，已拒绝写入。",
			};
		}
		if (ts.isPropertyAssignment(prop)) {
			if (ts.isComputedPropertyName(prop.name)) {
				return {
					matches: [],
					invalidReason:
						"目标对象包含计算属性键（[expr]），无法安全无损合并，已拒绝写入。",
				};
			}
			const key = getStaticPropertyKey(prop.name);
			if (key === targetName) {
				matches.push(prop);
			}
			continue;
		}
		if (ts.isShorthandPropertyAssignment(prop)) {
			if (prop.name.text === targetName) {
				return {
					matches: [],
					invalidReason: `属性 ${targetName} 使用了简写形式，无法安全无损替换。`,
				};
			}
			continue;
		}
		if (
			ts.isGetAccessorDeclaration(prop) ||
			ts.isSetAccessorDeclaration(prop) ||
			ts.isMethodDeclaration(prop)
		) {
			if (ts.isComputedPropertyName(prop.name)) {
				return {
					matches: [],
					invalidReason:
						"目标对象包含计算键访问器或方法，无法安全无损写入，已拒绝写入。",
				};
			}
			const key = getStaticPropertyKey(prop.name);
			if (key === targetName) {
				return {
					matches: [],
					invalidReason: `属性 ${targetName} 已以访问器或方法声明，拒绝生成同名冲突属性。`,
				};
			}
		}
	}
	return { matches };
}

/**
 * 向既有数组或对象字面量末尾安全插入一项（闭合 P0-2）：
 * - 原末项无尾逗号时，在 `lastItem.getEnd()` 处（行尾注释之前）精准补 `,`；
 * - 完整支持空字面量、单行字面量与多行带注释字面量，并沿用文件原有 EOL 与缩进风格。
 */
function insertElementAtLiteralEnd(
	content: string,
	sf: ts.SourceFile,
	literal: ts.ArrayLiteralExpression | ts.ObjectLiteralExpression,
	formattedEntryWithoutLeadingIndent: string,
	eol: "\r\n" | "\n",
	itemIndent: string,
): string {
	const items = ts.isArrayLiteralExpression(literal)
		? literal.elements
		: literal.properties;
	const openChar = ts.isArrayLiteralExpression(literal) ? "[" : "{";
	const closeChar = ts.isArrayLiteralExpression(literal) ? "]" : "}";
	const litStart = literal.getStart(sf);
	const litEnd = literal.getEnd();
	const closeBracketPos = litEnd - 1;
	const closingIndent = getLineIndentAt(content, closeBracketPos);
	const indentedEntry = `${itemIndent}${formattedEntryWithoutLeadingIndent},`;

	if (items.length === 0) {
		const fallbackClosingIndent = getLineIndentAt(content, litStart);
		const innerRaw = content.slice(litStart + 1, closeBracketPos);
		if (innerRaw.trim().length > 0) {
			if (!content.slice(litStart, litEnd).includes("\n")) {
				return (
					content.slice(0, litStart) +
					`${openChar}${eol}${itemIndent}${innerRaw.trim()}${eol}${indentedEntry}${eol}${fallbackClosingIndent}${closeChar}` +
					content.slice(litEnd)
				);
			}
			const lineStartBeforeClose =
				content.lastIndexOf("\n", closeBracketPos - 1) + 1;
			const beforeCloseOnLine = content.slice(
				lineStartBeforeClose,
				closeBracketPos,
			);
			if (/^[ \t]*$/.test(beforeCloseOnLine)) {
				return (
					content.slice(0, lineStartBeforeClose) +
					`${indentedEntry}${eol}` +
					content.slice(lineStartBeforeClose)
				);
			}
			return (
				content.slice(0, closeBracketPos) +
				`${eol}${indentedEntry}${eol}${closingIndent}` +
				content.slice(closeBracketPos)
			);
		}
		return (
			content.slice(0, litStart) +
			`${openChar}${eol}${indentedEntry}${eol}${fallbackClosingIndent}${closeChar}` +
			content.slice(litEnd)
		);
	}

	const lastItem = items[items.length - 1];
	if (!lastItem) return content;
	const isSingleLine = !content.slice(litStart, litEnd).includes("\n");

	if (isSingleLine) {
		const fallbackClosingIndent = getLineIndentAt(content, litStart);
		const innerRaw = content.slice(litStart + 1, closeBracketPos).trim();
		const innerWithComma = items.hasTrailingComma ? innerRaw : `${innerRaw},`;
		return (
			content.slice(0, litStart) +
			`${openChar}${eol}${itemIndent}${innerWithComma}${eol}${indentedEntry}${eol}${fallbackClosingIndent}${closeChar}` +
			content.slice(litEnd)
		);
	}

	// 多行字面量：先在 lastItem.getEnd()（注释之前）按需补逗号，再在闭合括号行前插入新条目
	const lastEnd = lastItem.getEnd();
	let updated = content;
	let shift = 0;
	if (!items.hasTrailingComma) {
		updated = `${updated.slice(0, lastEnd)},${updated.slice(lastEnd)}`;
		shift = 1;
	}

	const adjClosePos = closeBracketPos + shift;
	const lineStartBeforeClose = updated.lastIndexOf("\n", adjClosePos - 1) + 1;
	const beforeCloseOnLine = updated.slice(lineStartBeforeClose, adjClosePos);
	if (/^[ \t]*$/.test(beforeCloseOnLine)) {
		// 闭合括号独占一行：直接插在该行之前
		return (
			updated.slice(0, lineStartBeforeClose) +
			`${indentedEntry}${eol}` +
			updated.slice(lineStartBeforeClose)
		);
	}
	// 闭合括号与末项同行：换行插入
	return (
		updated.slice(0, adjClosePos) +
		`${eol}${indentedEntry}${eol}${closingIndent}` +
		updated.slice(adjClosePos)
	);
}

function parseWallpaperHuePresetsAst(
	content: string,
	filePath = "backgroundWallpaper.ts",
):
	| {
			ok: true;
			sf: ts.SourceFile;
			rootObj: ts.ObjectLiteralExpression;
			prop: ts.PropertyAssignment | null;
			presets: Record<string, number>;
	  }
	| { ok: false; reason: string; error: string } {
	const parsed = parseTsSourceFileChecked(filePath, content);
	if (!parsed.ok) {
		return {
			ok: false,
			reason: "invalid-wallpaper-config-format",
			error: parsed.error,
		};
	}
	const exportHit = findUniqueExportedConstInitializer(
		parsed.sf,
		"backgroundWallpaper",
	);
	if (!exportHit.ok) {
		return {
			ok: false,
			reason: "invalid-wallpaper-config-format",
			error: exportHit.error,
		};
	}
	if (!ts.isObjectLiteralExpression(exportHit.initializer)) {
		return {
			ok: false,
			reason: "invalid-wallpaper-config-format",
			error: "backgroundWallpaper 导出值不是对象字面量，无法安全编辑。",
		};
	}
	const rootObj = exportHit.initializer;
	const found = findDirectPropertiesByName(rootObj, "wallpaperHuePresets");
	if (found.invalidReason) {
		return {
			ok: false,
			reason: "invalid-wallpaper-config-format",
			error: found.invalidReason,
		};
	}
	if (found.matches.length > 1) {
		return {
			ok: false,
			reason: "duplicate-wallpaper-hue-presets",
			error: "检测到重复的 wallpaperHuePresets 属性，已拒绝写入。",
		};
	}
	if (found.matches.length === 0) {
		return { ok: true, sf: parsed.sf, rootObj, prop: null, presets: {} };
	}

	const prop = found.matches[0];
	if (!prop) {
		return { ok: true, sf: parsed.sf, rootObj, prop: null, presets: {} };
	}
	const hueExpr = unwrapSafeExpression(prop.initializer);
	if (!ts.isObjectLiteralExpression(hueExpr)) {
		return {
			ok: false,
			reason: "invalid-wallpaper-config-format",
			error: "wallpaperHuePresets 不是对象字面量，拒绝有损改写。",
		};
	}

	const presets: Record<string, number> = {};
	const seenKeys = new Set<string>();
	for (const entry of hueExpr.properties) {
		if (!ts.isPropertyAssignment(entry)) {
			return {
				ok: false,
				reason: "invalid-wallpaper-config-format",
				error: "wallpaperHuePresets 含不支持的展开/简写属性，拒绝有损改写。",
			};
		}
		const key = getStaticPropertyKey(entry.name);
		if (key === null) {
			return {
				ok: false,
				reason: "invalid-wallpaper-config-format",
				error: "wallpaperHuePresets 含计算属性键，拒绝有损改写。",
			};
		}
		if (key === "__proto__" || key === "constructor" || key === "prototype") {
			return {
				ok: false,
				reason: "invalid-wallpaper-config-format",
				error: `wallpaperHuePresets 含非法保留键名 ${JSON.stringify(key)}，已拒绝写入。`,
			};
		}
		if (seenKeys.has(key)) {
			return {
				ok: false,
				reason: "duplicate-wallpaper-hue-key",
				error: `wallpaperHuePresets 存在重复键 ${JSON.stringify(key)}，已拒绝写入。`,
			};
		}
		const num = getStaticFiniteNumber(entry.initializer);
		if (num === null) {
			return {
				ok: false,
				reason: "invalid-wallpaper-config-format",
				error: `wallpaperHuePresets 键 ${JSON.stringify(key)} 对应值不是静态有限数值，拒绝有损改写。`,
			};
		}
		seenKeys.add(key);
		presets[key] = num;
	}

	return { ok: true, sf: parsed.sf, rootObj, prop, presets };
}

function updateWallpaperHuePresetsAst(
	content: string,
	filePath: string,
	incomingPresets: Record<string, number>,
):
	| { ok: true; nextContent: string; mergedCount: number }
	| { ok: false; reason: string; error: string } {
	const parsed = parseWallpaperHuePresetsAst(content, filePath);
	if (!parsed.ok) return parsed;

	const mergedPresets: Record<string, number> = {};
	for (const [k, v] of Object.entries(parsed.presets)) {
		mergedPresets[k] = Number(v);
	}
	for (const [k, v] of Object.entries(incomingPresets)) {
		if (k === "__proto__" || k === "constructor" || k === "prototype") {
			return {
				ok: false,
				reason: "invalid-params",
				error: `Invalid reserved preset key: ${k}`,
			};
		}
		mergedPresets[k] = Number(v);
	}

	const eol = detectEol(content);
	const firstProp = parsed.rootObj.properties[0];
	const existingPropIndent = parsed.prop
		? getLineIndentAt(content, parsed.prop.getStart(parsed.sf))
		: firstProp
			? getLineIndentAt(content, firstProp.getStart(parsed.sf))
			: undefined;
	const indentUnit = detectIndentUnit(content, existingPropIndent);
	const propIndent =
		existingPropIndent && existingPropIndent.length > 0
			? existingPropIndent
			: `${getLineIndentAt(content, parsed.rootObj.getStart(parsed.sf))}${indentUnit}`;
	const entryIndent = `${propIndent}${indentUnit}`;

	const formattedEntries = Object.entries(mergedPresets)
		.map(([k, v]) => `${entryIndent}${JSON.stringify(k)}: ${Number(v)},`)
		.join(eol);
	// P0-2：首行零前导缩进、末尾无尾逗号，确保与 AST [prop.getStart, prop.getEnd] 精确无缝衔接
	const propBodyWithoutLeadOrComma =
		formattedEntries.length > 0
			? `wallpaperHuePresets: {${eol}${formattedEntries}${eol}${propIndent}}`
			: "wallpaperHuePresets: {}";

	let nextContent: string;
	if (parsed.prop) {
		const start = parsed.prop.getStart(parsed.sf);
		const end = parsed.prop.getEnd();
		nextContent =
			content.slice(0, start) + propBodyWithoutLeadOrComma + content.slice(end);
	} else {
		nextContent = insertElementAtLiteralEnd(
			content,
			parsed.sf,
			parsed.rootObj,
			propBodyWithoutLeadOrComma,
			eol,
			propIndent,
		);
	}

	// 二次 AST 复核：确认产出 0 语法诊断且所有合并键完整保留
	const recheck = parseWallpaperHuePresetsAst(nextContent, filePath);
	if (!recheck.ok) {
		return {
			ok: false,
			reason: "ast-verification-failed",
			error: `壁纸色相预设写入复核失败：${recheck.error}`,
		};
	}
	for (const [k, v] of Object.entries(mergedPresets)) {
		if (recheck.presets[k] !== v) {
			return {
				ok: false,
				reason: "ast-verification-failed",
				error: `壁纸色相预设写入复核失配：键 ${JSON.stringify(k)} 未完整保留。`,
			};
		}
	}

	return {
		ok: true,
		nextContent,
		mergedCount: Object.keys(mergedPresets).length,
	};
}

function updateFriendsConfigAst(
	content: string,
	filePath: string,
	entry: {
		title: string;
		desc: string;
		siteurl: string;
		friendPageUrl: string;
		imgurl: string;
		tags: string[];
		addedAt: string;
	},
):
	| { ok: true; alreadyExists: boolean; nextContent: string }
	| { ok: false; reason: string; error: string } {
	const parsed = parseTsSourceFileChecked(filePath, content);
	if (!parsed.ok) {
		return {
			ok: false,
			reason: "invalid-friends-config-format",
			error: parsed.error,
		};
	}
	const exportHit = findUniqueExportedConstInitializer(
		parsed.sf,
		"friendsConfig",
	);
	if (!exportHit.ok) {
		return {
			ok: false,
			reason: "invalid-friends-config-format",
			error: exportHit.error,
		};
	}
	if (!ts.isArrayLiteralExpression(exportHit.initializer)) {
		return {
			ok: false,
			reason: "invalid-friends-config-format",
			error: "friendsConfig 导出值不是数组字面量，无法安全写入。",
		};
	}
	const arr = exportHit.initializer;

	const existingUrls = new Set<string>();
	for (const elem of arr.elements) {
		const obj = unwrapSafeExpression(elem);
		if (!ts.isObjectLiteralExpression(obj)) {
			return {
				ok: false,
				reason: "invalid-friends-config-format",
				error: "friendsConfig 含非对象字面量或展开元素，拒绝无损判重写入。",
			};
		}
		const siteUrlProps = findDirectPropertiesByName(obj, "siteurl");
		if (siteUrlProps.invalidReason || siteUrlProps.matches.length !== 1) {
			return {
				ok: false,
				reason: "invalid-friends-config-format",
				error: "friendsConfig 存在缺失或重复 siteurl 的条目，拒绝写入。",
			};
		}
		const siteUrlProp = siteUrlProps.matches[0];
		if (!siteUrlProp) {
			return {
				ok: false,
				reason: "invalid-friends-config-format",
				error: "friendsConfig 存在缺失或重复 siteurl 的条目，拒绝写入。",
			};
		}
		const urlVal = getStaticStringLiteral(siteUrlProp.initializer);
		if (urlVal === null) {
			return {
				ok: false,
				reason: "invalid-friends-config-format",
				error: "friendsConfig 存在非静态字符串字面量的 siteurl，拒绝写入。",
			};
		}
		existingUrls.add(urlVal.trim());
	}

	// 精确匹配判重（彻底消除 URL 前缀子串误判）
	if (existingUrls.has(entry.siteurl)) {
		return { ok: true, alreadyExists: true, nextContent: content };
	}

	const eol = detectEol(content);
	const firstElem = arr.elements[0];
	const existingItemIndent = firstElem
		? getLineIndentAt(content, firstElem.getStart(parsed.sf))
		: undefined;
	const indentUnit = detectIndentUnit(content, existingItemIndent);
	const itemIndent =
		existingItemIndent && existingItemIndent.length > 0
			? existingItemIndent
			: `${getLineIndentAt(content, arr.getStart(parsed.sf))}${indentUnit}`;
	const fieldIndent = `${itemIndent}${indentUnit}`;

	// 首行零前导缩进、末尾无尾逗号（由 insertElementAtLiteralEnd 负责对齐与补逗号）
	const formattedItem = [
		"{",
		`${fieldIndent}title: ${JSON.stringify(entry.title)},`,
		`${fieldIndent}desc: ${JSON.stringify(entry.desc)},`,
		`${fieldIndent}siteurl: ${JSON.stringify(entry.siteurl)},`,
		`${fieldIndent}friendPageUrl: ${JSON.stringify(entry.friendPageUrl)},`,
		`${fieldIndent}feedUrl: "",`,
		`${fieldIndent}imgurl: ${JSON.stringify(entry.imgurl)},`,
		`${fieldIndent}screenshot: "",`,
		`${fieldIndent}email: "",`,
		`${fieldIndent}tags: [${entry.tags.map((t) => JSON.stringify(t)).join(", ")}],`,
		`${fieldIndent}addedAt: ${JSON.stringify(entry.addedAt)},`,
		`${fieldIndent}weight: 1,`,
		`${fieldIndent}enabled: true,`,
		`${itemIndent}}`,
	].join(eol);

	const nextContent = insertElementAtLiteralEnd(
		content,
		parsed.sf,
		arr,
		formattedItem,
		eol,
		itemIndent,
	);

	// 二次 AST 复核
	const recheck = parseTsSourceFileChecked(filePath, nextContent);
	if (!recheck.ok) {
		return {
			ok: false,
			reason: "ast-verification-failed",
			error: `友链配置写入复核失败：${recheck.error}`,
		};
	}
	const reExport = findUniqueExportedConstInitializer(
		recheck.sf,
		"friendsConfig",
	);
	if (
		!reExport.ok ||
		!ts.isArrayLiteralExpression(reExport.initializer) ||
		reExport.initializer.elements.length !== arr.elements.length + 1
	) {
		return {
			ok: false,
			reason: "ast-verification-failed",
			error: "友链配置写入后数组长度复核失败。",
		};
	}

	return { ok: true, alreadyExists: false, nextContent };
}

function safeFiniteNumber(value: unknown, fallback: number): number {
	const n = Number(value);
	return Number.isFinite(n) ? n : fallback;
}

function formatWallpapersPropertyBody(
	cfg: ChatWallpapersConfigPayload,
	propIndent: string,
	indentUnit: string,
	eol: "\r\n" | "\n",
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
	const level1 = `${propIndent}${indentUnit}`;
	const level2 = `${level1}${indentUnit}`;
	const level3 = `${level2}${indentUnit}`;

	const defaultLines = slots
		.map((s) => {
			const cand = cfg.defaults?.[s] ?? "";
			const valid = normalizedItems.some((i) => i.id === cand && i.slot === s);
			return `${level2}${s}: ${JSON.stringify(valid ? cand : "")},`;
		})
		.join(eol);

	const itemBlocks = normalizedItems
		.map((item) => {
			const thumbSrc =
				typeof item.thumbSrc === "string" ? item.thumbSrc.trim() : "";
			const lines = [
				`${level2}{`,
				`${level3}id: ${JSON.stringify(String(item.id || ""))},`,
				`${level3}slot: ${JSON.stringify(item.slot)},`,
				`${level3}name: ${JSON.stringify(String(item.name || "未命名壁纸"))},`,
				`${level3}src: ${JSON.stringify(String(item.src || ""))},`,
			];
			if (thumbSrc.length > 0) {
				lines.push(`${level3}thumbSrc: ${JSON.stringify(thumbSrc)},`);
			}
			lines.push(
				`${level3}mode: ${JSON.stringify(item.mode === "sticker" ? "sticker" : "wallpaper")},`,
				`${level3}fit: ${JSON.stringify(item.fit === "contain" ? "contain" : "cover")},`,
				`${level3}opacity: ${safeFiniteNumber(item.opacity, 0.2)},`,
				`${level3}scale: ${safeFiniteNumber(item.scale, 1)},`,
				`${level3}offsetX: ${Math.round(safeFiniteNumber(item.offsetX, 0))},`,
				`${level3}offsetY: ${Math.round(safeFiniteNumber(item.offsetY, 0))},`,
				`${level3}blurEnabled: ${Boolean(item.blurEnabled)},`,
				`${level3}blur: ${safeFiniteNumber(item.blur, 8)},`,
				`${level2}},`,
			);
			return lines.join(eol);
		})
		.join(eol);

	return [
		"wallpapers: {",
		`${level1}defaultOpacity: ${safeFiniteNumber(cfg.defaultOpacity, 0.2)},`,
		`${level1}defaults: {`,
		defaultLines,
		`${level1}},`,
		`${level1}items: [`,
		itemBlocks,
		`${level1}],`,
		`${propIndent}}`,
	].join(eol);
}

/** 保留既有导出签名与输出格式兼容性（闭合 D-6） */
export function formatWallpapersTsBlock(
	cfg: ChatWallpapersConfigPayload,
): string {
	return `\t${formatWallpapersPropertyBody(cfg, "\t", "\t", "\n")},`;
}

const ALLOWED_CHAT_WALLPAPERS_KEYS = new Set<string>([
	"defaultOpacity",
	"defaults",
	"items",
]);

const ALLOWED_CHAT_WALLPAPER_ITEM_KEYS = new Set<string>([
	"id",
	"slot",
	"name",
	"src",
	"thumbSrc",
	"mode",
	"fit",
	"opacity",
	"scale",
	"offsetX",
	"offsetY",
	"blurEnabled",
	"blur",
]);

function isStaticPrimitiveExpr(expr: ts.Expression): boolean {
	const inner = unwrapSafeExpression(expr);
	return (
		ts.isStringLiteral(inner) ||
		ts.isNoSubstitutionTemplateLiteral(inner) ||
		inner.kind === ts.SyntaxKind.TrueKeyword ||
		inner.kind === ts.SyntaxKind.FalseKeyword ||
		inner.kind === ts.SyntaxKind.NullKeyword ||
		(ts.isIdentifier(inner) && inner.text === "undefined") ||
		getStaticFiniteNumber(inner) !== null
	);
}

/**
 * 校验既有 `chatConfig.wallpapers` 属性值是否为可无损重写的纯静态对象字面量（闭合 R-C04-B1B-R2 P1-1）：
 * 拒绝变量引用、函数调用、内部 spread、计算键、访问器/方法、重复键与未知额外自定义属性，避免 200 静默销毁用户逻辑。
 */
function validateExistingChatWallpapersInitializer(
	expr: ts.Expression,
): { ok: true } | { ok: false; error: string } {
	const wpExpr = unwrapSafeExpression(expr);
	if (!ts.isObjectLiteralExpression(wpExpr)) {
		return {
			ok: false,
			error:
				"chatConfig.wallpapers 不是纯静态对象字面量（如变量引用或函数调用），拒绝有损覆写。",
		};
	}

	const seenTopKeys = new Set<string>();
	for (const prop of wpExpr.properties) {
		if (!ts.isPropertyAssignment(prop)) {
			return {
				ok: false,
				error:
					"chatConfig.wallpapers 含展开属性、简写属性、访问器或方法，拒绝有损覆写。",
			};
		}
		if (ts.isComputedPropertyName(prop.name)) {
			return {
				ok: false,
				error: "chatConfig.wallpapers 含计算属性键，拒绝有损覆写。",
			};
		}
		const key = getStaticPropertyKey(prop.name);
		if (key === null || !ALLOWED_CHAT_WALLPAPERS_KEYS.has(key)) {
			return {
				ok: false,
				error: `chatConfig.wallpapers 含未受支持的自定义属性 ${JSON.stringify(key)}，拒绝有损覆写。`,
			};
		}
		if (seenTopKeys.has(key)) {
			return {
				ok: false,
				error: `chatConfig.wallpapers 存在重复属性 ${JSON.stringify(key)}，拒绝写入。`,
			};
		}
		seenTopKeys.add(key);

		if (key === "defaultOpacity") {
			if (getStaticFiniteNumber(prop.initializer) === null) {
				return {
					ok: false,
					error:
						"chatConfig.wallpapers.defaultOpacity 不是静态有限数值，拒绝有损覆写。",
				};
			}
		} else if (key === "defaults") {
			const defaultsObj = unwrapSafeExpression(prop.initializer);
			if (!ts.isObjectLiteralExpression(defaultsObj)) {
				return {
					ok: false,
					error:
						"chatConfig.wallpapers.defaults 不是静态对象字面量，拒绝有损覆写。",
				};
			}
			const seenSlots = new Set<string>();
			for (const defProp of defaultsObj.properties) {
				if (
					!ts.isPropertyAssignment(defProp) ||
					ts.isComputedPropertyName(defProp.name)
				) {
					return {
						ok: false,
						error:
							"chatConfig.wallpapers.defaults 含展开/计算键/访问器，拒绝有损覆写。",
					};
				}
				const slotKey = getStaticPropertyKey(defProp.name);
				if (
					slotKey === null ||
					!VALID_CHAT_SLOTS.has(slotKey) ||
					seenSlots.has(slotKey)
				) {
					return {
						ok: false,
						error: `chatConfig.wallpapers.defaults 含非法或重复槽位键 ${JSON.stringify(slotKey)}，拒绝有损覆写。`,
					};
				}
				if (getStaticStringLiteral(defProp.initializer) === null) {
					return {
						ok: false,
						error: `chatConfig.wallpapers.defaults.${slotKey} 不是静态字符串字面量，拒绝有损覆写。`,
					};
				}
				seenSlots.add(slotKey);
			}
		} else if (key === "items") {
			const itemsArr = unwrapSafeExpression(prop.initializer);
			if (!ts.isArrayLiteralExpression(itemsArr)) {
				return {
					ok: false,
					error:
						"chatConfig.wallpapers.items 不是静态数组字面量，拒绝有损覆写。",
				};
			}
			for (const elem of itemsArr.elements) {
				const itemObj = unwrapSafeExpression(elem);
				if (!ts.isObjectLiteralExpression(itemObj)) {
					return {
						ok: false,
						error:
							"chatConfig.wallpapers.items 含非对象字面量或展开元素（...spread），拒绝有损覆写。",
					};
				}
				const seenItemKeys = new Set<string>();
				for (const itemProp of itemObj.properties) {
					if (
						!ts.isPropertyAssignment(itemProp) ||
						ts.isComputedPropertyName(itemProp.name)
					) {
						return {
							ok: false,
							error:
								"chatConfig.wallpapers.items 条目含展开/计算键/访问器，拒绝有损覆写。",
						};
					}
					const itemKey = getStaticPropertyKey(itemProp.name);
					if (
						itemKey === null ||
						!ALLOWED_CHAT_WALLPAPER_ITEM_KEYS.has(itemKey) ||
						seenItemKeys.has(itemKey)
					) {
						return {
							ok: false,
							error: `chatConfig.wallpapers.items 条目含未受支持或重复属性 ${JSON.stringify(itemKey)}，拒绝有损覆写。`,
						};
					}
					if (!isStaticPrimitiveExpr(itemProp.initializer)) {
						return {
							ok: false,
							error: `chatConfig.wallpapers.items 条目属性 ${JSON.stringify(itemKey)} 含动态表达式，拒绝有损覆写。`,
						};
					}
					seenItemKeys.add(itemKey);
				}
			}
		}
	}

	return { ok: true };
}

interface NormalizedChatWallpaperItem extends ChatWallpaperItemPayload {
	thumbSrc: string;
}

interface NormalizedChatWallpapersConfig {
	defaultOpacity: number;
	defaults: Record<"left" | "center" | "right" | "input", string>;
	items: NormalizedChatWallpaperItem[];
}

function getStaticBooleanLiteral(expr: ts.Expression): boolean | null {
	const inner = unwrapSafeExpression(expr);
	if (inner.kind === ts.SyntaxKind.TrueKeyword) return true;
	if (inner.kind === ts.SyntaxKind.FalseKeyword) return false;
	return null;
}

function toPublicChatWallpapersPayload(
	cfg: NormalizedChatWallpapersConfig,
): ChatWallpapersConfigPayload {
	return {
		defaultOpacity: cfg.defaultOpacity,
		defaults: { ...cfg.defaults },
		items: cfg.items.map((item) => {
			const out: ChatWallpaperItemPayload = {
				id: item.id,
				slot: item.slot,
				name: item.name,
				src: item.src,
				mode: item.mode,
				fit: item.fit,
				opacity: item.opacity,
				scale: item.scale,
				offsetX: item.offsetX,
				offsetY: item.offsetY,
				blurEnabled: item.blurEnabled,
				blur: item.blur,
			};
			if (item.thumbSrc.length > 0) {
				out.thumbSrc = item.thumbSrc;
			}
			return out;
		}),
	};
}

function chatWallpaperItemsEqual(
	a: NormalizedChatWallpaperItem,
	b: NormalizedChatWallpaperItem,
): boolean {
	return (
		a.id === b.id &&
		a.slot === b.slot &&
		a.name === b.name &&
		a.src === b.src &&
		a.thumbSrc === b.thumbSrc &&
		a.mode === b.mode &&
		a.fit === b.fit &&
		a.opacity === b.opacity &&
		a.scale === b.scale &&
		a.offsetX === b.offsetX &&
		a.offsetY === b.offsetY &&
		a.blurEnabled === b.blurEnabled &&
		a.blur === b.blur
	);
}

/**
 * 严格校验并规范化聊天壁纸配置载荷（闭合 R05-01 + P1-5）：
 * - 拒绝非对象、非法 slot（绝不静默改写为 "center"）、空或重复 item.id、非法枚举/非有限数；
 * - 拒绝悬空或跨槽位的 defaults[slot]（绝不静默清空为 ""）。
 */
function validateAndNormalizeChatWallpapersPayload(
	raw: unknown,
	label: string,
):
	| { ok: true; normalized: NormalizedChatWallpapersConfig }
	| { ok: false; error: string } {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		return { ok: false, error: `Invalid ${label}` };
	}
	const rec = raw as Record<string, unknown>;
	if (!Array.isArray(rec.items)) {
		return { ok: false, error: `Invalid ${label}.items` };
	}
	let defaultOpacity = 0.2;
	if (rec.defaultOpacity !== undefined) {
		if (
			typeof rec.defaultOpacity !== "number" ||
			!Number.isFinite(rec.defaultOpacity)
		) {
			return { ok: false, error: `Invalid ${label}.defaultOpacity` };
		}
		defaultOpacity = rec.defaultOpacity;
	}

	const defaults: Record<"left" | "center" | "right" | "input", string> = {
		left: "",
		center: "",
		right: "",
		input: "",
	};
	if (rec.defaults !== undefined) {
		if (
			rec.defaults === null ||
			typeof rec.defaults !== "object" ||
			Array.isArray(rec.defaults)
		) {
			return { ok: false, error: `Invalid ${label}.defaults` };
		}
		for (const [k, v] of Object.entries(
			rec.defaults as Record<string, unknown>,
		)) {
			if (RESERVED_OBJECT_KEYS.has(k) || !VALID_CHAT_SLOTS.has(k)) {
				return {
					ok: false,
					error: `Invalid ${label}.defaults slot key: ${JSON.stringify(k)}`,
				};
			}
			if (typeof v !== "string") {
				return {
					ok: false,
					error: `Invalid ${label}.defaults.${k}: expected string`,
				};
			}
			defaults[k as "left" | "center" | "right" | "input"] = v.trim();
		}
	}

	const seenIds = new Set<string>();
	const items: NormalizedChatWallpaperItem[] = [];
	for (let idx = 0; idx < rec.items.length; idx++) {
		const rawItem = rec.items[idx];
		if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) {
			return { ok: false, error: `Invalid ${label}.items[${idx}]` };
		}
		const it = rawItem as Record<string, unknown>;
		if (typeof it.id !== "string" || it.id.trim().length === 0) {
			return {
				ok: false,
				error: `Invalid ${label}.items[${idx}].id: expected non-empty string`,
			};
		}
		const id = it.id.trim();
		if (seenIds.has(id)) {
			return {
				ok: false,
				error: `Duplicate ${label}.items id: ${JSON.stringify(id)}`,
			};
		}
		seenIds.add(id);

		if (typeof it.slot !== "string" || !VALID_CHAT_SLOTS.has(it.slot)) {
			return {
				ok: false,
				error: `Invalid ${label}.items[${idx}].slot: ${JSON.stringify(it.slot)}`,
			};
		}
		const slot = it.slot as "left" | "center" | "right" | "input";

		if (it.name !== undefined && typeof it.name !== "string") {
			return { ok: false, error: `Invalid ${label}.items[${idx}].name` };
		}
		const name =
			typeof it.name === "string" && it.name.length > 0
				? it.name
				: "未命名壁纸";

		if (it.src !== undefined && typeof it.src !== "string") {
			return { ok: false, error: `Invalid ${label}.items[${idx}].src` };
		}
		const src = typeof it.src === "string" ? it.src : "";

		if (it.thumbSrc !== undefined && typeof it.thumbSrc !== "string") {
			return { ok: false, error: `Invalid ${label}.items[${idx}].thumbSrc` };
		}
		const thumbSrc = typeof it.thumbSrc === "string" ? it.thumbSrc.trim() : "";

		let mode: "sticker" | "wallpaper" = "wallpaper";
		if (it.mode !== undefined) {
			if (it.mode !== "sticker" && it.mode !== "wallpaper") {
				return { ok: false, error: `Invalid ${label}.items[${idx}].mode` };
			}
			mode = it.mode;
		}

		let fit: "contain" | "cover" = "cover";
		if (it.fit !== undefined) {
			if (it.fit !== "contain" && it.fit !== "cover") {
				return { ok: false, error: `Invalid ${label}.items[${idx}].fit` };
			}
			fit = it.fit;
		}

		const parseOptFinite = (field: string, fallback: number): number | null => {
			const val = it[field];
			if (val === undefined) return fallback;
			if (typeof val !== "number" || !Number.isFinite(val)) return null;
			return val;
		};
		const opacity = parseOptFinite("opacity", 0.2);
		const scale = parseOptFinite("scale", 1);
		const offsetXRaw = parseOptFinite("offsetX", 0);
		const offsetYRaw = parseOptFinite("offsetY", 0);
		const blur = parseOptFinite("blur", 8);
		if (
			opacity === null ||
			scale === null ||
			offsetXRaw === null ||
			offsetYRaw === null ||
			blur === null
		) {
			return {
				ok: false,
				error: `Invalid numeric transform field in ${label}.items[${idx}]`,
			};
		}
		if (it.blurEnabled !== undefined && typeof it.blurEnabled !== "boolean") {
			return {
				ok: false,
				error: `Invalid ${label}.items[${idx}].blurEnabled`,
			};
		}
		const blurEnabled = Boolean(it.blurEnabled);

		items.push({
			id,
			slot,
			name,
			src,
			thumbSrc,
			mode,
			fit,
			opacity,
			scale,
			offsetX: Math.round(offsetXRaw) || 0,
			offsetY: Math.round(offsetYRaw) || 0,
			blurEnabled,
			blur,
		});
	}

	const itemById = new Map(items.map((item) => [item.id, item]));
	for (const slot of CHAT_SLOTS_ORDERED) {
		const defId = defaults[slot];
		if (!defId) continue;
		const target = itemById.get(defId);
		if (!target || target.slot !== slot) {
			return {
				ok: false,
				error: `Dangling or slot-mismatched ${label}.defaults.${slot}: ${JSON.stringify(defId)}`,
			};
		}
	}

	return {
		ok: true,
		normalized: { defaultOpacity, defaults, items },
	};
}

function parseChatWallpapersConfigAst(
	content: string,
	filePath = "chatConfig.ts",
):
	| {
			ok: true;
			sf: ts.SourceFile;
			rootObj: ts.ObjectLiteralExpression;
			prop: ts.PropertyAssignment | null;
			wallpapers: NormalizedChatWallpapersConfig;
	  }
	| { ok: false; reason: string; error: string } {
	const parsed = parseTsSourceFileChecked(filePath, content);
	if (!parsed.ok) {
		return {
			ok: false,
			reason: "invalid-chat-config-format",
			error: parsed.error,
		};
	}
	const exportHit = findUniqueExportedConstInitializer(parsed.sf, "chatConfig");
	if (!exportHit.ok) {
		return {
			ok: false,
			reason: "invalid-chat-config-format",
			error: exportHit.error,
		};
	}
	if (!ts.isObjectLiteralExpression(exportHit.initializer)) {
		return {
			ok: false,
			reason: "invalid-chat-config-format",
			error: "chatConfig 导出值不是对象字面量，无法安全读取或写入。",
		};
	}
	const rootObj = exportHit.initializer;
	const found = findDirectPropertiesByName(rootObj, "wallpapers");
	if (found.invalidReason) {
		return {
			ok: false,
			reason: "invalid-chat-config-format",
			error: found.invalidReason,
		};
	}
	if (found.matches.length > 1) {
		return {
			ok: false,
			reason: "duplicate-wallpapers-property",
			error: "chatConfig 中检测到重复的 wallpapers 属性，已拒绝读取或写入。",
		};
	}
	const existingProp = found.matches[0] ?? null;
	if (!existingProp) {
		return {
			ok: true,
			sf: parsed.sf,
			rootObj,
			prop: null,
			wallpapers: {
				defaultOpacity: 0.2,
				defaults: { left: "", center: "", right: "", input: "" },
				items: [],
			},
		};
	}

	const initCheck = validateExistingChatWallpapersInitializer(
		existingProp.initializer,
	);
	if (!initCheck.ok) {
		return {
			ok: false,
			reason: "invalid-chat-config-format",
			error: initCheck.error,
		};
	}

	const wpObj = unwrapSafeExpression(
		existingProp.initializer,
	) as ts.ObjectLiteralExpression;
	let defaultOpacity = 0.2;
	const defaults: Record<"left" | "center" | "right" | "input", string> = {
		left: "",
		center: "",
		right: "",
		input: "",
	};
	const items: NormalizedChatWallpaperItem[] = [];
	const seenIds = new Set<string>();

	for (const prop of wpObj.properties) {
		if (!ts.isPropertyAssignment(prop)) continue;
		const key = getStaticPropertyKey(prop.name);
		if (key === "defaultOpacity") {
			const n = getStaticFiniteNumber(prop.initializer);
			if (n === null) {
				return {
					ok: false,
					reason: "invalid-chat-config-format",
					error: "chatConfig.wallpapers.defaultOpacity 不是静态有限数值。",
				};
			}
			defaultOpacity = n;
		} else if (key === "defaults") {
			const defObj = unwrapSafeExpression(
				prop.initializer,
			) as ts.ObjectLiteralExpression;
			for (const defProp of defObj.properties) {
				if (!ts.isPropertyAssignment(defProp)) continue;
				const slotKey = getStaticPropertyKey(defProp.name);
				const val = getStaticStringLiteral(defProp.initializer);
				if (slotKey && VALID_CHAT_SLOTS.has(slotKey) && val !== null) {
					defaults[slotKey as "left" | "center" | "right" | "input"] =
						val.trim();
				}
			}
		} else if (key === "items") {
			const itemsArr = unwrapSafeExpression(
				prop.initializer,
			) as ts.ArrayLiteralExpression;
			for (const elem of itemsArr.elements) {
				const itemObj = unwrapSafeExpression(
					elem,
				) as ts.ObjectLiteralExpression;
				let id: string | null = null;
				let slot: "left" | "center" | "right" | "input" | null = null;
				let name = "未命名壁纸";
				let src = "";
				let thumbSrc = "";
				let mode: "sticker" | "wallpaper" = "wallpaper";
				let fit: "contain" | "cover" = "cover";
				let opacity = 0.2;
				let scale = 1;
				let offsetX = 0;
				let offsetY = 0;
				let blurEnabled = false;
				let blur = 8;

				for (const itemProp of itemObj.properties) {
					if (!ts.isPropertyAssignment(itemProp)) continue;
					const k = getStaticPropertyKey(itemProp.name);
					if (k === "id") {
						const v = getStaticStringLiteral(itemProp.initializer);
						if (v === null || !v.trim()) {
							return {
								ok: false,
								reason: "invalid-chat-config-format",
								error: "chatConfig.wallpapers.items 条目 id 缺失或非空字符串。",
							};
						}
						id = v.trim();
					} else if (k === "slot") {
						const v = getStaticStringLiteral(itemProp.initializer);
						if (v === null || !VALID_CHAT_SLOTS.has(v)) {
							return {
								ok: false,
								reason: "invalid-chat-config-format",
								error: `chatConfig.wallpapers.items 条目含非法 slot ${JSON.stringify(v)}。`,
							};
						}
						slot = v as "left" | "center" | "right" | "input";
					} else if (k === "name") {
						const v = getStaticStringLiteral(itemProp.initializer);
						if (v === null) {
							return {
								ok: false,
								reason: "invalid-chat-config-format",
								error: "chatConfig.wallpapers.items 条目 name 不是静态字符串。",
							};
						}
						name = v.length > 0 ? v : "未命名壁纸";
					} else if (k === "src") {
						const v = getStaticStringLiteral(itemProp.initializer);
						if (v === null) {
							return {
								ok: false,
								reason: "invalid-chat-config-format",
								error: "chatConfig.wallpapers.items 条目 src 不是静态字符串。",
							};
						}
						src = v;
					} else if (k === "thumbSrc") {
						const inner = unwrapSafeExpression(itemProp.initializer);
						if (
							inner.kind === ts.SyntaxKind.NullKeyword ||
							(ts.isIdentifier(inner) && inner.text === "undefined")
						) {
							thumbSrc = "";
						} else {
							const v = getStaticStringLiteral(inner);
							if (v === null) {
								return {
									ok: false,
									reason: "invalid-chat-config-format",
									error:
										"chatConfig.wallpapers.items 条目 thumbSrc 不是静态字符串。",
								};
							}
							thumbSrc = v.trim();
						}
					} else if (k === "mode") {
						const v = getStaticStringLiteral(itemProp.initializer);
						if (v !== "sticker" && v !== "wallpaper") {
							return {
								ok: false,
								reason: "invalid-chat-config-format",
								error: `chatConfig.wallpapers.items 条目含非法 mode ${JSON.stringify(v)}。`,
							};
						}
						mode = v;
					} else if (k === "fit") {
						const v = getStaticStringLiteral(itemProp.initializer);
						if (v !== "contain" && v !== "cover") {
							return {
								ok: false,
								reason: "invalid-chat-config-format",
								error: `chatConfig.wallpapers.items 条目含非法 fit ${JSON.stringify(v)}。`,
							};
						}
						fit = v;
					} else if (k === "opacity") {
						const n = getStaticFiniteNumber(itemProp.initializer);
						if (n === null) {
							return {
								ok: false,
								reason: "invalid-chat-config-format",
								error: "chatConfig.wallpapers.items 条目 opacity 不是有限数。",
							};
						}
						opacity = n;
					} else if (k === "scale") {
						const n = getStaticFiniteNumber(itemProp.initializer);
						if (n === null) {
							return {
								ok: false,
								reason: "invalid-chat-config-format",
								error: "chatConfig.wallpapers.items 条目 scale 不是有限数。",
							};
						}
						scale = n;
					} else if (k === "offsetX") {
						const n = getStaticFiniteNumber(itemProp.initializer);
						if (n === null) {
							return {
								ok: false,
								reason: "invalid-chat-config-format",
								error: "chatConfig.wallpapers.items 条目 offsetX 不是有限数。",
							};
						}
						offsetX = Math.round(n) || 0;
					} else if (k === "offsetY") {
						const n = getStaticFiniteNumber(itemProp.initializer);
						if (n === null) {
							return {
								ok: false,
								reason: "invalid-chat-config-format",
								error: "chatConfig.wallpapers.items 条目 offsetY 不是有限数。",
							};
						}
						offsetY = Math.round(n) || 0;
					} else if (k === "blurEnabled") {
						const b = getStaticBooleanLiteral(itemProp.initializer);
						if (b === null) {
							return {
								ok: false,
								reason: "invalid-chat-config-format",
								error:
									"chatConfig.wallpapers.items 条目 blurEnabled 不是静态布尔值。",
							};
						}
						blurEnabled = b;
					} else if (k === "blur") {
						const n = getStaticFiniteNumber(itemProp.initializer);
						if (n === null) {
							return {
								ok: false,
								reason: "invalid-chat-config-format",
								error: "chatConfig.wallpapers.items 条目 blur 不是有限数。",
							};
						}
						blur = n;
					}
				}

				if (!id || !slot) {
					return {
						ok: false,
						reason: "invalid-chat-config-format",
						error: "chatConfig.wallpapers.items 条目缺少必填的 id 或 slot。",
					};
				}
				if (seenIds.has(id)) {
					return {
						ok: false,
						reason: "invalid-chat-config-format",
						error: `chatConfig.wallpapers.items 存在重复 id ${JSON.stringify(id)}。`,
					};
				}
				seenIds.add(id);
				items.push({
					id,
					slot,
					name,
					src,
					thumbSrc,
					mode,
					fit,
					opacity,
					scale,
					offsetX,
					offsetY,
					blurEnabled,
					blur,
				});
			}
		}
	}

	return {
		ok: true,
		sf: parsed.sf,
		rootObj,
		prop: existingProp,
		wallpapers: { defaultOpacity, defaults, items },
	};
}

function mergeChatWallpapersThreeWay(
	base: NormalizedChatWallpapersConfig,
	curr: NormalizedChatWallpapersConfig,
	next: NormalizedChatWallpapersConfig,
):
	| { ok: true; merged: NormalizedChatWallpapersConfig }
	| { ok: false; conflicts: string[] } {
	const conflicts: string[] = [];

	const currOpacityChanged = curr.defaultOpacity !== base.defaultOpacity;
	const nextOpacityChanged = next.defaultOpacity !== base.defaultOpacity;
	let mergedDefaultOpacity = curr.defaultOpacity;
	if (
		currOpacityChanged &&
		nextOpacityChanged &&
		curr.defaultOpacity !== next.defaultOpacity
	) {
		conflicts.push("defaultOpacity");
	} else if (nextOpacityChanged) {
		mergedDefaultOpacity = next.defaultOpacity;
	}

	const mergedDefaults: Record<"left" | "center" | "right" | "input", string> =
		{
			left: curr.defaults.left,
			center: curr.defaults.center,
			right: curr.defaults.right,
			input: curr.defaults.input,
		};
	for (const slot of CHAT_SLOTS_ORDERED) {
		const bVal = base.defaults[slot];
		const cVal = curr.defaults[slot];
		const nVal = next.defaults[slot];
		const cCh = cVal !== bVal;
		const nCh = nVal !== bVal;
		if (cCh && nCh && cVal !== nVal) {
			conflicts.push(`defaults.${slot}`);
		} else if (nCh) {
			mergedDefaults[slot] = nVal;
		}
	}

	const baseMap = new Map(base.items.map((it) => [it.id, it]));
	const currMap = new Map(curr.items.map((it) => [it.id, it]));
	const nextMap = new Map(next.items.map((it) => [it.id, it]));
	const mergedItems: NormalizedChatWallpaperItem[] = [];

	// 保留当前磁盘顺序，逐 id 归并
	for (const cItem of curr.items) {
		const id = cItem.id;
		const bItem = baseMap.get(id);
		const nItem = nextMap.get(id);

		if (!bItem) {
			if (!nItem) {
				mergedItems.push(cItem);
			} else if (chatWallpaperItemsEqual(cItem, nItem)) {
				mergedItems.push(cItem);
			} else {
				conflicts.push(`item:${id}:both-added-diverged`);
			}
		} else if (!nItem) {
			if (chatWallpaperItemsEqual(cItem, bItem)) {
				// 仅本方删除，采用删除
			} else {
				conflicts.push(`item:${id}:modify-delete`);
			}
		} else {
			const cCh = !chatWallpaperItemsEqual(cItem, bItem);
			const nCh = !chatWallpaperItemsEqual(nItem, bItem);
			if (cCh && nCh && !chatWallpaperItemsEqual(cItem, nItem)) {
				conflicts.push(`item:${id}:both-modified`);
			} else {
				mergedItems.push(nCh ? nItem : cItem);
			}
		}
	}

	// 检查对方删除但本方修改的冲突
	for (const bItem of base.items) {
		if (currMap.has(bItem.id)) continue;
		const nItem = nextMap.get(bItem.id);
		if (nItem && !chatWallpaperItemsEqual(nItem, bItem)) {
			conflicts.push(`item:${bItem.id}:delete-modify`);
		}
	}

	// 追加仅本方新增的条目
	for (const nItem of next.items) {
		if (!baseMap.has(nItem.id) && !currMap.has(nItem.id)) {
			mergedItems.push(nItem);
		}
	}

	// 合并后严格校验 defaults[slot] 不得指向已删除或错槽条目（绝不静默清空）
	const mergedById = new Map(mergedItems.map((it) => [it.id, it]));
	for (const slot of CHAT_SLOTS_ORDERED) {
		const defId = mergedDefaults[slot];
		if (!defId) continue;
		const target = mergedById.get(defId);
		if (!target || target.slot !== slot) {
			conflicts.push(`defaults.${slot}:dangling-target`);
		}
	}

	if (conflicts.length > 0) {
		return { ok: false, conflicts };
	}
	return {
		ok: true,
		merged: {
			defaultOpacity: mergedDefaultOpacity,
			defaults: mergedDefaults,
			items: mergedItems,
		},
	};
}

function updateChatWallpapersConfigAst(
	content: string,
	filePath: string,
	wallpapers: ChatWallpapersConfigPayload,
):
	| { ok: true; nextContent: string }
	| { ok: false; reason: string; error: string } {
	const parsed = parseTsSourceFileChecked(filePath, content);
	if (!parsed.ok) {
		return {
			ok: false,
			reason: "invalid-chat-config-format",
			error: parsed.error,
		};
	}
	const exportHit = findUniqueExportedConstInitializer(parsed.sf, "chatConfig");
	if (!exportHit.ok) {
		return {
			ok: false,
			reason: "invalid-chat-config-format",
			error: exportHit.error,
		};
	}
	if (!ts.isObjectLiteralExpression(exportHit.initializer)) {
		return {
			ok: false,
			reason: "invalid-chat-config-format",
			error: "chatConfig 导出值不是对象字面量，无法安全写入。",
		};
	}
	const rootObj = exportHit.initializer;
	const found = findDirectPropertiesByName(rootObj, "wallpapers");
	if (found.invalidReason) {
		return {
			ok: false,
			reason: "invalid-chat-config-format",
			error: found.invalidReason,
		};
	}
	if (found.matches.length > 1) {
		return {
			ok: false,
			reason: "duplicate-wallpapers-property",
			error: "chatConfig 中检测到重复的 wallpapers 属性，已拒绝写入。",
		};
	}

	const eol = detectEol(content);
	const existingProp = found.matches[0] ?? null;
	if (existingProp) {
		const initCheck = validateExistingChatWallpapersInitializer(
			existingProp.initializer,
		);
		if (!initCheck.ok) {
			return {
				ok: false,
				reason: "invalid-chat-config-format",
				error: initCheck.error,
			};
		}
	}
	const firstProp = rootObj.properties[0];
	const existingPropIndent = existingProp
		? getLineIndentAt(content, existingProp.getStart(parsed.sf))
		: firstProp
			? getLineIndentAt(content, firstProp.getStart(parsed.sf))
			: undefined;
	const indentUnit = detectIndentUnit(content, existingPropIndent);
	const propIndent =
		existingPropIndent && existingPropIndent.length > 0
			? existingPropIndent
			: `${getLineIndentAt(content, rootObj.getStart(parsed.sf))}${indentUnit}`;

	const propBody = formatWallpapersPropertyBody(
		wallpapers,
		propIndent,
		indentUnit,
		eol,
	);

	const nextContent = existingProp
		? content.slice(0, existingProp.getStart(parsed.sf)) +
			propBody +
			content.slice(existingProp.getEnd())
		: insertElementAtLiteralEnd(
				content,
				parsed.sf,
				rootObj,
				propBody,
				eol,
				propIndent,
			);

	// 二次 AST 复核：确保 0 语法诊断且仅存在唯一 wallpapers 属性
	const recheck = parseTsSourceFileChecked(filePath, nextContent);
	if (!recheck.ok) {
		return {
			ok: false,
			reason: "ast-verification-failed",
			error: `聊天壁纸配置写入复核失败：${recheck.error}`,
		};
	}
	const reExport = findUniqueExportedConstInitializer(recheck.sf, "chatConfig");
	if (!reExport.ok || !ts.isObjectLiteralExpression(reExport.initializer)) {
		return {
			ok: false,
			reason: "ast-verification-failed",
			error: "聊天壁纸配置写入复核失败：chatConfig 缺失。",
		};
	}
	const reFound = findDirectPropertiesByName(
		reExport.initializer,
		"wallpapers",
	);
	if (reFound.invalidReason || reFound.matches.length !== 1) {
		return {
			ok: false,
			reason: "ast-verification-failed",
			error: "聊天壁纸配置写入复核失败：wallpapers 属性不唯一。",
		};
	}

	return { ok: true, nextContent };
}

// ---------------------------------------------------------------------------
// CAS 源写保护（闭合 K03 + P0-2：前像隔离、非 EEXIST 归还、冲突双留入主仓 conflicts/）
// ---------------------------------------------------------------------------

interface WriteSourceFileCasParams {
	contentDir: string;
	sourceFilePath: string;
	expectedOriginalSha256: string;
	nextContent: string;
	repoConflictsDir: string;
	backupRelPath: string;
	beforeSourceCommit?: (sourceFilePath: string) => void;
	installOptions?: InstallExclusiveOptions;
	hashPreimageImpl?: (preimagePath: string) => string;
}

function writeSourceFileWithCas(
	params: WriteSourceFileCasParams,
): { ok: true; sha256: string } | DevApiErrorResult {
	const {
		contentDir,
		sourceFilePath,
		expectedOriginalSha256,
		nextContent,
		repoConflictsDir,
		backupRelPath,
		beforeSourceCommit,
		installOptions,
		hashPreimageImpl,
	} = params;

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
	const preimagePath = makeTempPathInDir(parentDir, "pre");
	let preimageMoved = false;

	const restoreOrBackupPreimage = (
		knownHash: string,
	): {
		returnedToDest: boolean;
		conflictBackupPath: string | null;
	} => {
		const ret = returnCapturedPreimage(
			preimagePath,
			sourceFilePath,
			knownHash,
			repoConflictsDir,
			backupRelPath,
		);
		if (ret.pendingPreimageCleanupPath) {
			safeUnlink(ret.pendingPreimageCleanupPath);
		}
		preimageMoved = false;
		return {
			returnedToDest: ret.returnedToDest,
			conflictBackupPath: ret.conflictBackupPath,
		};
	};

	try {
		fs.writeFileSync(tmpPath, nextContent, "utf-8");
		const nextSha256 = sha256File(tmpPath);

		beforeSourceCommit?.(sourceFilePath);

		const liveStat = lstatOrNull(sourceFilePath);
		if (!liveStat?.isFile()) {
			safeUnlink(tmpPath);
			return {
				ok: false,
				status: 409,
				reason: "source-concurrently-modified",
				error: "内容源文件在提交前消失或不再是普通文件，已拒绝覆盖。",
			};
		}

		const liveHash = sha256File(sourceFilePath);
		if (liveHash !== expectedOriginalSha256) {
			safeUnlink(tmpPath);
			return {
				ok: false,
				status: 409,
				reason: "source-concurrently-modified",
				error:
					"检测到内容源文件在编辑期间已被外部并发修改，已保留外部新版本并取消覆盖。",
			};
		}

		try {
			fs.renameSync(sourceFilePath, preimagePath);
			preimageMoved = true;
		} catch (renameErr) {
			safeUnlink(tmpPath);
			return classifyFsError(renameErr, "隔离内容源文件前像失败");
		}

		// P1-4：renameSync 移走正式路径后，sha256File(preimagePath) 遇瞬时 EBUSY/EACCES 也必须立即归还前像，绝不把源留成 ENOENT
		let isolatedHash: string;
		try {
			isolatedHash = (hashPreimageImpl ?? sha256File)(preimagePath);
		} catch (hashErr) {
			safeUnlink(tmpPath);
			const ret = restoreOrBackupPreimage(expectedOriginalSha256);
			const fsErr = classifyFsError(hashErr, "复核内容源文件前像哈希失败");
			const suffix = ret.returnedToDest
				? "（原文件已安全归还原位）"
				: ret.conflictBackupPath
					? `（原前像已备份至 ${ret.conflictBackupPath}）`
					: `（未能自动归还，原前像已保留于 ${preimagePath}）`;
			return {
				...fsErr,
				error: `${fsErr.error}${suffix}`,
				...(ret.conflictBackupPath
					? { conflictBackupPath: ret.conflictBackupPath }
					: {}),
			};
		}

		if (isolatedHash !== expectedOriginalSha256) {
			safeUnlink(tmpPath);
			const ret = restoreOrBackupPreimage(isolatedHash);
			return {
				ok: false,
				status: 409,
				reason: "source-concurrently-modified",
				error: ret.returnedToDest
					? "检测到外部并发修改并已独占归还原位，取消本次覆盖。"
					: ret.conflictBackupPath
						? "检测到并发冲突，已保留外部新版本并将原前像流式备份至主仓 conflicts 目录。"
						: `检测到并发冲突且主仓备份失败，已保留外部新版本与原前像文件（${preimagePath}）。`,
				...(ret.conflictBackupPath
					? { conflictBackupPath: ret.conflictBackupPath }
					: {}),
			};
		}

		try {
			installExclusive(tmpPath, sourceFilePath, nextSha256, installOptions);
		} catch (installErr) {
			safeUnlink(tmpPath);
			if (isConcurrentInstallErr(installErr)) {
				const backupPath = copyFileToRepoConflictsDir(
					preimagePath,
					repoConflictsDir,
					backupRelPath,
				);
				if (backupPath) {
					safeUnlink(preimagePath);
				}
				preimageMoved = false;
				return {
					ok: false,
					status: 409,
					reason: "source-concurrently-modified",
					error: backupPath
						? "提交落位时检测到外部已重建内容源文件，已保留外部版本并将旧前像备份至主仓 conflicts 目录。"
						: `提交落位时检测到外部已重建内容源文件且主仓备份失败，已保留外部版本与旧前像文件（${preimagePath}）。`,
					...(backupPath ? { conflictBackupPath: backupPath } : {}),
				};
			}

			// P0-2：遇非 EEXIST 错误（如杀毒软件 EBUSY / EPERM）必须独占归还前像，防 watcher 100ms 后见 ENOENT 误还原主仓模板！
			const ret = restoreOrBackupPreimage(isolatedHash);
			const fsErr = classifyFsError(installErr, "写入内容源文件失败");
			const suffix = ret.returnedToDest
				? ""
				: ret.conflictBackupPath
					? `（原前像已备份至 ${ret.conflictBackupPath}）`
					: `（原前像已保留于 ${preimagePath}）`;
			return {
				...fsErr,
				error: `${fsErr.error}${suffix}`,
				...(ret.conflictBackupPath
					? { conflictBackupPath: ret.conflictBackupPath }
					: {}),
			};
		}

		preimageMoved = false;
		safeUnlink(preimagePath);
		return { ok: true, sha256: nextSha256 };
	} catch (err) {
		safeUnlink(tmpPath);
		if (preimageMoved) {
			const ret = restoreOrBackupPreimage(expectedOriginalSha256);
			const fsErr = classifyFsError(err, "写入内容源文件失败");
			return {
				...fsErr,
				...(ret.conflictBackupPath
					? { conflictBackupPath: ret.conflictBackupPath }
					: {}),
			};
		}
		return classifyFsError(err, "写入内容源文件失败");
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
	// B1B-R3-P1-2：Windows 下 lstatSync("regular-file/child") 抛出 ENOENT 而非 ENOTDIR，
	// 必须显式逐段巡检祖先目录，遇非目录占位立即 409 directory-collision（写前零污染内容仓）
	const ancestorSegments = normDestRel.split("/").slice(0, -1);
	let ancestorWalk = repoRoot;
	for (const seg of ancestorSegments) {
		ancestorWalk = path.join(ancestorWalk, seg);
		let ancStat: fs.Stats;
		try {
			ancStat = fs.lstatSync(ancestorWalk);
		} catch (err) {
			const code = (err as NodeJS.ErrnoException | null)?.code;
			if (code === "ENOENT") {
				break;
			}
			if (code === "ENOTDIR") {
				return {
					ok: false,
					status: 409,
					reason: "directory-collision",
					error: `主仓目标 ${normDestRel} 的上级路径段已被非目录文件占用，已拒绝写入。`,
				};
			}
			return classifyFsError(
				err,
				`读取主仓目标 ${normDestRel} 上级路径状态失败`,
			);
		}
		if (!ancStat.isDirectory()) {
			return {
				ok: false,
				status: 409,
				reason: "directory-collision",
				error: `主仓目标 ${normDestRel} 的上级路径段已被非目录文件占用，已拒绝写入。`,
			};
		}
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
		destStat = fs.lstatSync(destFull);
	} catch (err) {
		const code = (err as NodeJS.ErrnoException | null)?.code;
		if (code === "ENOENT") {
			destStat = null;
		} else if (code === "ENOTDIR") {
			// P2-1：祖先路径段被普通文件占用时显式报 409 directory-collision，绝不误放行先写内容仓
			return {
				ok: false,
				status: 409,
				reason: "directory-collision",
				error: `主仓目标 ${normDestRel} 的上级路径段已被非目录文件占用，已拒绝写入。`,
			};
		} else {
			return classifyFsError(err, `读取主仓目标 ${normDestRel} 状态失败`);
		}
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
		// P1-2 + D-4：非 deleted-preset 受管条目缺失 materializedSha256 一律 fail-closed，绝不先写脏内容仓再在同步阶段 409
		if (
			typeof manifestEntry.materializedSha256 !== "string" ||
			!manifestEntry.materializedSha256
		) {
			return {
				ok: false,
				status: 409,
				reason: "modified-since-sync",
				error: `主仓受管影子 ${normDestRel} 缺少可信清单指纹，已拒绝写入内容仓。`,
			};
		}
		let liveDestHash: string;
		try {
			liveDestHash = sha256File(destFull);
		} catch (err) {
			return classifyFsError(err, `读取主仓受管影子 ${normDestRel} 哈希失败`);
		}
		if (liveDestHash !== manifestEntry.materializedSha256) {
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
	} else if (git.getTrackedFiles().has(normDestRel)) {
		// P1-2：未入清单的 Git 跟踪配置在工作树已被删除时，写前即拦截 dirty-tracked-file，绝不先写脏内容仓
		return {
			ok: false,
			status: 409,
			reason: "dirty-tracked-file",
			error: `主仓已跟踪模板 ${normDestRel} 在工作树中缺失且未入受管清单，已拒绝写入内容仓。`,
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
 * 创建开发期双仓内容桥接实例（单一进程内异步串行队列 + 跨进程共用 op.lock + CAS 源写 + AST 范围编辑）：
 * - 统一收口 `add-friend`、`wallpaper-hue-presets`、`chat-wallpapers`、`chat-wallpapers/upload` 与 `contentRepoWatcher`；
 * - 所有开发写入口先经 `withOperationLock` 持有跨进程 `op.lock`，锁忙立即返 409 且零修改内容仓（闭合 K05）；
 * - 持锁内重验绑定源与主仓影子，走 TypeScript AST 无损范围编辑 + CAS 前像写保护（闭合 K03 + P0-2），
 *   再复用同一 `heldLock` 调 `applySinglePathWatcherEvent` 完成受管同步与写后中断幂等收敛。
 */
export function createDevContentBridge(
	options: DevContentBridgeOptions = {},
): DevContentBridge {
	const repoRoot = path.resolve(options.repoRoot ?? process.cwd());
	const manifestRelPath = options.manifestRelPath ?? DEFAULT_MANIFEST_REL_PATH;
	const manifestAbsPath = path.resolve(repoRoot, manifestRelPath);
	const repoConflictsDir = path.join(
		path.dirname(manifestAbsPath),
		"conflicts",
	);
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
		heldLock?: OperationLockGrant,
	): SinglePathWatcherResult => {
		return applySinglePathWatcherEvent({
			repoRoot,
			contentDir,
			sourceFilePath,
			eventKind,
			manifestRelPath,
			mappings,
			git: getGit(),
			...(heldLock ? { heldLock } : {}),
			...(options.destInstallOptions
				? { destInstallOptions: options.destInstallOptions }
				: {}),
		});
	};

	const runUnderOperationLock = <T>(
		task: (
			heldLock: OperationLockGrant,
		) => T extends PromiseLike<unknown> ? never : T | DevApiErrorResult,
	): T | DevApiErrorResult => {
		const locked = withOperationLock(repoRoot, manifestAbsPath, (grant) => {
			const res = task(grant);
			// P1-1：严禁借包装对象绕过 withOperationLock 的同步防线，检出 thenable 立即在持锁内抛 TypeError
			if (
				res !== null &&
				(typeof res === "object" || typeof res === "function") &&
				typeof (res as { then?: unknown }).then === "function"
			) {
				throw new TypeError(
					"withOperationLock requires a synchronous callback",
				);
			}
			return { result: res };
		});
		if (!locked.ok) {
			return {
				ok: false,
				status: 409,
				reason: "file-locked",
				error: `其他内容同步/写入进程正在持有操作锁（${locked.detail ?? locked.reason}），已拒绝写入内容仓。`,
			};
		}
		return locked.value.result;
	};

	const addFriendToContentSource = (
		input: AddFriendInput,
	): Promise<AddFriendResult> =>
		enqueueDevContentOp(() => {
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

			return runUnderOperationLock<AddFriendResult>((heldLock) => {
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

				let originalBuf: Buffer;
				try {
					originalBuf = fs.readFileSync(sourcePath);
				} catch (err) {
					return classifyFsError(
						err,
						"读取内容仓 config/friendsConfig.ts 失败",
					);
				}
				const expectedOriginalSha256 = crypto
					.createHash("sha256")
					.update(originalBuf)
					.digest("hex");
				const original = originalBuf.toString("utf-8");

				const addedAt = input.addedAt?.trim() || formatFriendAddedAt(now());
				const tagsArr =
					Array.isArray(input.tags) && input.tags.length > 0
						? input.tags
						: ["博客"];

				const astRes = updateFriendsConfigAst(original, sourcePath, {
					title: fTitle,
					desc: input.desc || "",
					siteurl,
					friendPageUrl: input.friendPageUrl || "",
					imgurl: input.imgurl || "",
					tags: tagsArr,
					addedAt,
				});
				if (!astRes.ok) {
					return {
						ok: false,
						status: 409,
						reason: astRes.reason,
						error: astRes.error,
					};
				}

				let finalSourceSha = expectedOriginalSha256;
				if (!astRes.alreadyExists) {
					const writeRes = writeSourceFileWithCas({
						contentDir: bound.contentDir,
						sourceFilePath: sourcePath,
						expectedOriginalSha256,
						nextContent: astRes.nextContent,
						repoConflictsDir,
						backupRelPath: "content-source/config/friendsConfig.ts",
						beforeSourceCommit: options.beforeSourceCommit,
						installOptions: options.sourceInstallOptions,
						hashPreimageImpl: options.hashPreimageImpl,
					});
					if (!writeRes.ok) return writeRes;
					finalSourceSha = writeRes.sha256;
				}

				// K05 幂等收敛：即使源配置已包含该 siteurl（如前次写源成功但同步前中断），
				// 仍复用 heldLock 核对并同步主仓影子与清单，仅三者完全一致才返回 200
				const syncResult = syncSingleManagedSource(
					bound.contentDir,
					sourcePath,
					"change",
					heldLock,
				);
				if (!syncResult.ok) {
					return {
						ok: false,
						status: 409,
						reason: syncResult.reason ?? "sync-failed",
						error: `受管同步主仓 friendsConfig.ts 失败（${syncResult.reason ?? "conflict"}）`,
					};
				}
				try {
					finalSourceSha = sha256File(sourcePath);
				} catch {
					// 回退已核验的写后/读前哈希，避免已同步成功后因瞬时锁抛 500
				}
				recordRecentSync(destRelPath, finalSourceSha);
				if (syncResult.action !== "skipped-identical") {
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
						auditData = JSON.parse(
							fs.readFileSync(auditFile, "utf-8"),
						) as Record<string, unknown>;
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
			if (
				configured.contentDir &&
				contentCandidate &&
				hasSymlinkSegment(configured.contentDir, contentCandidate)
			) {
				return {
					ok: false,
					status: 409,
					reason: "symlink-not-supported",
					error:
						"内容仓 config/backgroundWallpaper.ts 包含符号链接，拒绝读取作为可写基线。",
				};
			}
			const useContentSource = Boolean(
				configured.contentDir &&
					contentCandidate &&
					lstatOrNull(contentCandidate)?.isFile(),
			);
			const targetPath = useContentSource
				? (contentCandidate as string)
				: path.join(repoRoot, "src", "config", "backgroundWallpaper.ts");
			const rawBuf = fs.readFileSync(targetPath);
			const version = crypto.createHash("sha256").update(rawBuf).digest("hex");
			const content = rawBuf.toString("utf-8");
			const parsed = parseWallpaperHuePresetsAst(content, targetPath);
			if (!parsed.ok) {
				return {
					ok: false,
					status: 409,
					reason: parsed.reason,
					error: parsed.error,
				};
			}
			return {
				ok: true,
				status: 200,
				presets: parsed.presets,
				version,
				source: useContentSource ? "content-repo" : "main-template-readonly",
			};
		} catch (err) {
			return classifyFsError(err, "读取壁纸色相预设失败");
		}
	};

	const saveWallpaperHuePresetsToContentSource = (
		presets: Record<string, number>,
		saveOptions?: SaveWallpaperHuePresetsOptions,
	): Promise<SaveWallpaperHuePresetsResult> =>
		enqueueDevContentOp(() => {
			// 步骤 1：参数校验（400 invalid-params 优先，保既有 400 语义）
			if (!presets || typeof presets !== "object" || Array.isArray(presets)) {
				return {
					ok: false,
					status: 400,
					reason: "invalid-params",
					error: "Invalid presets payload",
				};
			}
			const presetEntries = Object.entries(presets);
			if (presetEntries.length === 0) {
				return {
					ok: false,
					status: 400,
					reason: "invalid-params",
					error: "Presets payload must not be empty",
				};
			}
			for (const [k, v] of presetEntries) {
				if (!k || RESERVED_OBJECT_KEYS.has(k)) {
					return {
						ok: false,
						status: 400,
						reason: "invalid-params",
						error: `Invalid reserved preset key: ${k}`,
					};
				}
				if (typeof v !== "number" || !Number.isFinite(v)) {
					return {
						ok: false,
						status: 400,
						reason: "invalid-params",
						error: `Invalid preset hue value for ${k}`,
					};
				}
			}
			if (saveOptions?.basePresets !== undefined) {
				if (
					!saveOptions.basePresets ||
					typeof saveOptions.basePresets !== "object" ||
					Array.isArray(saveOptions.basePresets)
				) {
					return {
						ok: false,
						status: 400,
						reason: "invalid-params",
						error: "Invalid basePresets payload",
					};
				}
				for (const [k, v] of Object.entries(saveOptions.basePresets)) {
					if (!k || RESERVED_OBJECT_KEYS.has(k)) {
						return {
							ok: false,
							status: 400,
							reason: "invalid-params",
							error: `Invalid reserved basePresets key: ${k}`,
						};
					}
					if (v !== null && (typeof v !== "number" || !Number.isFinite(v))) {
						return {
							ok: false,
							status: 400,
							reason: "invalid-params",
							error: `Invalid basePresets value for ${k}`,
						};
					}
				}
			}

			// 步骤 2：强制要求非空 baseVersion（无未版本化旁路，缺失即 409 missing-base-version，零写盘）
			const baseVersion =
				typeof saveOptions?.baseVersion === "string"
					? saveOptions.baseVersion.trim()
					: "";
			if (!baseVersion) {
				return {
					ok: false,
					status: 409,
					reason: "missing-base-version",
					error:
						"缺少壁纸色相配置基线版本（baseVersion），已拒绝写入以防覆盖他人修改。",
				};
			}

			return runUnderOperationLock<SaveWallpaperHuePresetsResult>(
				(heldLock) => {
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

					let originalBuf: Buffer;
					try {
						originalBuf = fs.readFileSync(sourcePath);
					} catch (err) {
						return classifyFsError(
							err,
							"读取内容仓 config/backgroundWallpaper.ts 失败",
						);
					}
					const expectedOriginalSha256 = crypto
						.createHash("sha256")
						.update(originalBuf)
						.digest("hex");
					const original = originalBuf.toString("utf-8");

					const currentParsed = parseWallpaperHuePresetsAst(
						original,
						sourcePath,
					);
					if (!currentParsed.ok) {
						return {
							ok: false,
							status: 409,
							reason: currentParsed.reason,
							error: currentParsed.error,
						};
					}
					const currentPresets = currentParsed.presets;

					// 步骤 3：版本比对与严格三路合并（使用 Object.hasOwn 免疫原型链键名）
					let merged = false;
					if (baseVersion !== expectedOriginalSha256) {
						const basePresets = saveOptions?.basePresets;
						if (!basePresets) {
							return {
								ok: false,
								status: 409,
								reason: "config-version-conflict",
								error:
									"壁纸色相配置已被其他页面修改，且缺少基线快照无法安全合并，请先刷新最新配置。",
								currentVersion: expectedOriginalSha256,
								currentPresets,
								conflictingKeys: Object.keys(presets),
							};
						}
						const conflictingKeys: string[] = [];
						for (const [k, nextVal] of presetEntries) {
							if (!Object.hasOwn(basePresets, k)) {
								conflictingKeys.push(k);
								continue;
							}
							const baseVal = basePresets[k];
							const currVal = Object.hasOwn(currentPresets, k)
								? currentPresets[k]
								: null;
							if (currVal !== baseVal && currVal !== nextVal) {
								conflictingKeys.push(k);
							}
						}
						if (conflictingKeys.length > 0) {
							return {
								ok: false,
								status: 409,
								reason: "config-version-conflict",
								error: `检测到壁纸色相键冲突（${conflictingKeys.join(", ")}），已保留最新配置并拒绝覆盖。`,
								currentVersion: expectedOriginalSha256,
								currentPresets,
								conflictingKeys,
							};
						}
						merged = true;
					}

					const astRes = updateWallpaperHuePresetsAst(
						original,
						sourcePath,
						presets,
					);
					if (!astRes.ok) {
						return {
							ok: false,
							status: 409,
							reason: astRes.reason,
							error: astRes.error,
						};
					}

					let finalSourceSha = expectedOriginalSha256;
					if (astRes.nextContent !== original) {
						const writeRes = writeSourceFileWithCas({
							contentDir: bound.contentDir,
							sourceFilePath: sourcePath,
							expectedOriginalSha256,
							nextContent: astRes.nextContent,
							repoConflictsDir,
							backupRelPath: "content-source/config/backgroundWallpaper.ts",
							beforeSourceCommit: options.beforeSourceCommit,
							installOptions: options.sourceInstallOptions,
							hashPreimageImpl: options.hashPreimageImpl,
						});
						if (!writeRes.ok) return writeRes;
						finalSourceSha = writeRes.sha256;
					}

					// K05 幂等收敛：源已等于目标文本时仍同步校验主仓与清单
					const syncResult = syncSingleManagedSource(
						bound.contentDir,
						sourcePath,
						"change",
						heldLock,
					);
					if (!syncResult.ok) {
						return {
							ok: false,
							status: 409,
							reason: syncResult.reason ?? "sync-failed",
							error: `受管同步主仓 backgroundWallpaper.ts 失败（${syncResult.reason ?? "conflict"}）`,
						};
					}

					try {
						finalSourceSha = sha256File(sourcePath);
					} catch {
						// 回退已核验哈希，防瞬时锁导致已同步后抛 500
					}
					recordRecentSync(destRelPath, finalSourceSha);
					if (syncResult.action !== "skipped-identical") {
						options.onConfigReload?.(path.join(repoRoot, destRelPath));
					}

					const authoritativePresets: Record<string, number> = {
						...currentPresets,
						...presets,
					};

					return {
						ok: true,
						status: 200,
						count: Object.keys(presets).length,
						updatedFiles: 1,
						version: finalSourceSha,
						presets: authoritativePresets,
						merged,
						destRelPath,
						syncResult,
					};
				},
			);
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

			// R05-04 / P1-1：严格校验 retryUploadId 格式与槽位前缀，杜绝跨槽/路径穿越或非法 ID 复用
			let retryUploadId: string | null = null;
			if (input.retryUploadId !== undefined) {
				if (typeof input.retryUploadId !== "string") {
					return {
						ok: false,
						status: 400,
						reason: "invalid-params",
						error: "Invalid retryUploadId",
					};
				}
				const trimmedRetryId = input.retryUploadId.trim();
				if (
					!RETRY_UPLOAD_ID_PATTERN.test(trimmedRetryId) ||
					!trimmedRetryId.startsWith(`${slot}-`)
				) {
					return {
						ok: false,
						status: 400,
						reason: "invalid-params",
						error: "Invalid retryUploadId format or slot prefix",
					};
				}
				retryUploadId = trimmedRetryId;
			}

			// 锁外预检绑定源与软链后完成耗时转码（避免长时持锁）；临时文件统一带 SYNC_TEMP_PREFIX 并在 finally 必清
			const preBoundCheck = requireBoundSource();
			if (!preBoundCheck.ok) return preBoundCheck.response;
			const preBound = preBoundCheck.bound;

			const slugBase =
				(
					displayName
						.toLowerCase()
						.replace(/[^a-z0-9_-]+/g, "-")
						.replace(/^-+|-+$/g, "") || `chat-${slot}`
				).slice(0, 48) || `chat-${slot}`;
			const id =
				retryUploadId ??
				`${slot}-${slugBase}-${now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`;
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
			const primaryOut = path.join(preBound.contentDir, destRelPath);
			const primaryThumbOut = path.join(preBound.contentDir, thumbRelPath);

			if (
				hasSymlinkSegment(preBound.contentDir, primaryOut) ||
				hasSymlinkSegment(preBound.contentDir, primaryThumbOut)
			) {
				return {
					ok: false,
					status: 409,
					reason: "symlink-not-supported",
					error: "内容仓聊天壁纸输出目录包含符号链接，拒绝写入。",
				};
			}

			const preFlightGit = getGit();
			const preMainCleanErr = checkDestShadowCleanForApiWrite(
				repoRoot,
				destRelPath,
				preBound,
				preFlightGit,
			);
			if (preMainCleanErr) return preMainCleanErr;
			const preThumbCleanErr = checkDestShadowCleanForApiWrite(
				repoRoot,
				thumbRelPath,
				preBound,
				preFlightGit,
			);
			if (preThumbCleanErr) return preThumbCleanErr;

			const mainDir = path.dirname(primaryOut);
			const thumbDir = path.dirname(primaryThumbOut);
			try {
				fs.mkdirSync(mainDir, { recursive: true });
				fs.mkdirSync(thumbDir, { recursive: true });
			} catch (err) {
				const code = (err as NodeJS.ErrnoException | null)?.code;
				if (code === "EEXIST" || code === "ENOTDIR") {
					return {
						ok: false,
						status: 409,
						reason: "directory-collision",
						error:
							"内容仓聊天壁纸输出目录的上级路径已被非目录文件占用，拒绝写入。",
					};
				}
				return classifyFsError(err, "创建内容仓聊天壁纸输出目录失败");
			}

			const mainTempPath = makeTempPathInDir(mainDir, "upload-main", ".webp");
			const thumbTempPath = makeTempPathInDir(
				thumbDir,
				"upload-thumb",
				".webp",
			);
			const encoder = input.encoder ?? defaultSharpEncoder;
			const inputBuf = Buffer.from(match[1], "base64");

			let mainHash = "";
			let thumbHash = "";
			try {
				try {
					await encoder.encodeMain(inputBuf, slot, mainTempPath);
					await encoder.encodeThumb(inputBuf, thumbTempPath);
					mainHash = sha256File(mainTempPath);
					thumbHash = sha256File(thumbTempPath);
				} catch (err) {
					return {
						ok: false,
						status: 500,
						reason: "image-encode-failed",
						error: `壁纸转码失败：${err instanceof Error ? err.message : String(err)}`,
					};
				}

				return runUnderOperationLock<UploadChatWallpaperResult>((heldLock) => {
					// D-6：持锁后二次校验绑定源一致、软链边界与主仓目标干净
					const boundCheck2 = requireBoundSource();
					if (!boundCheck2.ok) return boundCheck2.response;
					const bound2 = boundCheck2.bound;
					if (!isSameResolvedPath(bound2.contentDir, preBound.contentDir)) {
						return {
							ok: false,
							status: 409,
							reason: "content-source-changed",
							error: "图片转码期间内容仓绑定路径已变化，已中止提交。",
						};
					}
					if (
						hasSymlinkSegment(bound2.contentDir, primaryOut) ||
						hasSymlinkSegment(bound2.contentDir, primaryThumbOut)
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
						bound2,
						git,
					);
					if (mainCleanErr) return mainCleanErr;
					const thumbCleanErr = checkDestShadowCleanForApiWrite(
						repoRoot,
						thumbRelPath,
						bound2,
						git,
					);
					if (thumbCleanErr) return thumbCleanErr;

					let mainStat: fs.Stats | null;
					let thumbStat: fs.Stats | null;
					try {
						mainStat = lstatOrNull(primaryOut);
						thumbStat = lstatOrNull(primaryThumbOut);
					} catch (err) {
						return classifyFsError(err, "读取内容仓聊天壁纸输出状态失败");
					}

					let mainNewlyInstalled = false;
					let mainReused = false;
					let thumbReused = false;

					// R05-04 / P1-1：仅在携带合法 retryUploadId 且已有文件为无软链普通文件、字节哈希与期望完全吻合时安全复用
					if (mainStat !== null) {
						if (
							!retryUploadId ||
							!mainStat.isFile() ||
							hasSymlinkSegment(bound2.contentDir, primaryOut)
						) {
							return {
								ok: false,
								status: 409,
								reason: "source-concurrently-modified",
								error: "内容仓目标主图已存在或类型异常，已拒绝复用或覆盖。",
							};
						}
						let existingMainHash: string;
						try {
							existingMainHash = sha256File(primaryOut);
						} catch (err) {
							return classifyFsError(err, "校验内容仓已有主图哈希失败");
						}
						if (existingMainHash !== mainHash) {
							return {
								ok: false,
								status: 409,
								reason: "source-concurrently-modified",
								error: "内容仓已有主图字节与当前重试内容不一致，已拒绝复用。",
							};
						}
						mainReused = true;
					}

					if (thumbStat !== null) {
						if (
							!retryUploadId ||
							!thumbStat.isFile() ||
							hasSymlinkSegment(bound2.contentDir, primaryThumbOut)
						) {
							return {
								ok: false,
								status: 409,
								reason: "source-concurrently-modified",
								error: "内容仓目标缩略图已存在或类型异常，已拒绝复用或覆盖。",
							};
						}
						let existingThumbHash: string;
						try {
							existingThumbHash = sha256File(primaryThumbOut);
						} catch (err) {
							return classifyFsError(err, "校验内容仓已有缩略图哈希失败");
						}
						if (existingThumbHash !== thumbHash) {
							return {
								ok: false,
								status: 409,
								reason: "source-concurrently-modified",
								error: "内容仓已有缩略图字节与当前重试内容不一致，已拒绝复用。",
							};
						}
						thumbReused = true;
					}

					try {
						if (!mainReused) {
							if (input.renameSyncImpl) {
								input.renameSyncImpl(mainTempPath, primaryOut);
							} else {
								installExclusive(mainTempPath, primaryOut, mainHash);
							}
							mainNewlyInstalled = true;
						}
						if (!thumbReused) {
							if (input.renameSyncImpl) {
								input.renameSyncImpl(thumbTempPath, primaryThumbOut);
							} else {
								installExclusive(thumbTempPath, primaryThumbOut, thumbHash);
							}
						}
					} catch (err) {
						// P1-1：仅回滚本次新建安装的 primaryOut，绝不误删重试复用（已物化）的主图
						if (mainNewlyInstalled) {
							safeUnlink(primaryOut);
						}
						return {
							ok: false,
							status: isConcurrentInstallErr(err) ? 409 : 500,
							reason: isConcurrentInstallErr(err)
								? "source-concurrently-modified"
								: "image-encode-failed",
							error: `壁纸落盘内容仓失败：${err instanceof Error ? err.message : String(err)}`,
							...(mainReused ? { retryUploadId: id } : {}),
						};
					}

					const mainSyncResult = syncSingleManagedSource(
						bound2.contentDir,
						primaryOut,
						"add",
						heldLock,
					);
					if (!mainSyncResult.ok) {
						return {
							ok: false,
							status: 409,
							reason: mainSyncResult.reason ?? "sync-failed",
							error: `受管同步主图失败（${mainSyncResult.reason ?? "conflict"}）`,
							retryUploadId: id,
						};
					}
					recordRecentSync(destRelPath, mainHash);

					const thumbSyncResult = syncSingleManagedSource(
						bound2.contentDir,
						primaryThumbOut,
						"add",
						heldLock,
					);
					if (!thumbSyncResult.ok) {
						return {
							ok: false,
							status: 409,
							reason: thumbSyncResult.reason ?? "sync-failed",
							error: `受管同步缩略图失败（${thumbSyncResult.reason ?? "conflict"}）`,
							retryUploadId: id,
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
						opacity: safeFiniteNumber(t.opacity, 0.2),
						scale: safeFiniteNumber(t.scale, 1),
						offsetX: Math.round(safeFiniteNumber(t.offsetX, 0)),
						offsetY: Math.round(safeFiniteNumber(t.offsetY, 0)),
						blurEnabled: Boolean(t.blurEnabled),
						blur: safeFiniteNumber(t.blur, 8),
					};

					return {
						ok: true,
						status: 200,
						item,
						mainSyncResult,
						thumbSyncResult,
					};
				});
			} finally {
				safeUnlink(mainTempPath);
				safeUnlink(thumbTempPath);
			}
		});

	const readChatWallpapersFromContentSource = ():
		| ReadChatWallpapersResult
		| DevApiErrorResult => {
		try {
			const configured = resolveConfiguredContentSource(
				repoRoot,
				getEnvContentDir(),
			);
			const contentCandidate = configured.contentDir
				? path.join(configured.contentDir, "config", "chatConfig.ts")
				: null;
			if (
				configured.contentDir &&
				contentCandidate &&
				hasSymlinkSegment(configured.contentDir, contentCandidate)
			) {
				return {
					ok: false,
					status: 409,
					reason: "symlink-not-supported",
					error:
						"内容仓 config/chatConfig.ts 包含符号链接，拒绝读取作为可写基线。",
				};
			}
			const useContentSource = Boolean(
				configured.contentDir &&
					contentCandidate &&
					lstatOrNull(contentCandidate)?.isFile(),
			);
			const targetPath = useContentSource
				? (contentCandidate as string)
				: path.join(repoRoot, "src", "config", "chatConfig.ts");
			const rawBuf = fs.readFileSync(targetPath);
			const version = crypto.createHash("sha256").update(rawBuf).digest("hex");
			const parsed = parseChatWallpapersConfigAst(
				rawBuf.toString("utf-8"),
				targetPath,
			);
			if (!parsed.ok) {
				return {
					ok: false,
					status: 409,
					reason: parsed.reason,
					error: parsed.error,
				};
			}
			return {
				ok: true,
				status: 200,
				wallpapers: toPublicChatWallpapersPayload(parsed.wallpapers),
				version,
				source: useContentSource ? "content-repo" : "main-template-readonly",
			};
		} catch (err) {
			return classifyFsError(err, "读取聊天壁纸配置失败");
		}
	};

	const saveChatWallpapersConfigToContentSource = (
		wallpapers: ChatWallpapersConfigPayload,
		saveOptions?: SaveChatWallpapersConfigOptions,
	): Promise<SaveChatWallpapersConfigResult> =>
		enqueueDevContentOp(() => {
			// 步骤 1：参数校验（400 invalid-params 优先，严格拦截非法 slot / 重复或空 id / 悬空 defaults）
			const nextValidated = validateAndNormalizeChatWallpapersPayload(
				wallpapers,
				"wallpapers",
			);
			if (!nextValidated.ok) {
				return {
					ok: false,
					status: 400,
					reason: "invalid-params",
					error: nextValidated.error,
				};
			}

			let normalizedBase: NormalizedChatWallpapersConfig | null = null;
			if (saveOptions?.baseWallpapers !== undefined) {
				const baseValidated = validateAndNormalizeChatWallpapersPayload(
					saveOptions.baseWallpapers,
					"baseWallpapers",
				);
				if (!baseValidated.ok) {
					return {
						ok: false,
						status: 400,
						reason: "invalid-params",
						error: baseValidated.error,
					};
				}
				normalizedBase = baseValidated.normalized;
			}

			// 步骤 2：强制要求非空 baseVersion（无未版本化旁路，缺失即 409 missing-base-version，零写盘）
			const baseVersion =
				typeof saveOptions?.baseVersion === "string"
					? saveOptions.baseVersion.trim()
					: "";
			if (!baseVersion) {
				return {
					ok: false,
					status: 409,
					reason: "missing-base-version",
					error:
						"缺少聊天壁纸配置基线版本（baseVersion），已拒绝写入以防覆盖他人修改。",
				};
			}

			return runUnderOperationLock<SaveChatWallpapersConfigResult>(
				(heldLock) => {
					const boundCheck = requireBoundSource();
					if (!boundCheck.ok) return boundCheck.response;
					const { bound } = boundCheck;

					const destRelPath = "src/config/chatConfig.ts";
					const sourcePath = path.join(
						bound.contentDir,
						"config",
						"chatConfig.ts",
					);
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
						return classifyFsError(
							err,
							"读取内容仓 config/chatConfig.ts 状态失败",
						);
					}
					if (!chatSourceStat?.isFile()) {
						return {
							ok: false,
							status: 409,
							reason: "missing-source-file",
							error:
								"内容仓缺少 config/chatConfig.ts，拒绝回落改写开源主仓模板。",
						};
					}

					const destCleanErr = checkDestShadowCleanForApiWrite(
						repoRoot,
						destRelPath,
						bound,
						getGit(),
					);
					if (destCleanErr) return destCleanErr;

					let originalBuf: Buffer;
					try {
						originalBuf = fs.readFileSync(sourcePath);
					} catch (err) {
						return classifyFsError(err, "读取内容仓 config/chatConfig.ts 失败");
					}
					const expectedOriginalSha256 = crypto
						.createHash("sha256")
						.update(originalBuf)
						.digest("hex");
					const original = originalBuf.toString("utf-8");

					const currentParsed = parseChatWallpapersConfigAst(
						original,
						sourcePath,
					);
					if (!currentParsed.ok) {
						return {
							ok: false,
							status: 409,
							reason: currentParsed.reason,
							error: currentParsed.error,
						};
					}

					// 步骤 3：版本比对与严格三路合并
					let finalNormalized: NormalizedChatWallpapersConfig =
						nextValidated.normalized;
					let merged = false;
					if (baseVersion !== expectedOriginalSha256) {
						if (!normalizedBase) {
							return {
								ok: false,
								status: 409,
								reason: "config-version-conflict",
								error:
									"聊天壁纸配置已被其他页面修改，且缺少基线快照无法安全合并，请先刷新最新配置。",
								currentVersion: expectedOriginalSha256,
								currentWallpapers: toPublicChatWallpapersPayload(
									currentParsed.wallpapers,
								),
								conflicts: ["missing-base-wallpapers"],
							};
						}
						const mergeRes = mergeChatWallpapersThreeWay(
							normalizedBase,
							currentParsed.wallpapers,
							nextValidated.normalized,
						);
						if (!mergeRes.ok) {
							return {
								ok: false,
								status: 409,
								reason: "config-version-conflict",
								error: `检测到聊天壁纸配置冲突（${mergeRes.conflicts.join(", ")}），已保留最新配置并拒绝覆盖。`,
								currentVersion: expectedOriginalSha256,
								currentWallpapers: toPublicChatWallpapersPayload(
									currentParsed.wallpapers,
								),
								conflicts: mergeRes.conflicts,
							};
						}
						finalNormalized = mergeRes.merged;
						merged = true;
					}

					const finalPublicPayload =
						toPublicChatWallpapersPayload(finalNormalized);

					const astRes = updateChatWallpapersConfigAst(
						original,
						sourcePath,
						finalPublicPayload,
					);
					if (!astRes.ok) {
						return {
							ok: false,
							status: 409,
							reason: astRes.reason,
							error: astRes.error,
						};
					}

					let finalSourceSha = expectedOriginalSha256;
					if (astRes.nextContent !== original) {
						const writeRes = writeSourceFileWithCas({
							contentDir: bound.contentDir,
							sourceFilePath: sourcePath,
							expectedOriginalSha256,
							nextContent: astRes.nextContent,
							repoConflictsDir,
							backupRelPath: "content-source/config/chatConfig.ts",
							beforeSourceCommit: options.beforeSourceCommit,
							installOptions: options.sourceInstallOptions,
							hashPreimageImpl: options.hashPreimageImpl,
						});
						if (!writeRes.ok) return writeRes;
						finalSourceSha = writeRes.sha256;
					}

					// K05 幂等收敛：源已等于目标文本时仍同步校验主仓与清单
					const syncResult = syncSingleManagedSource(
						bound.contentDir,
						sourcePath,
						"change",
						heldLock,
					);
					if (!syncResult.ok) {
						return {
							ok: false,
							status: 409,
							reason: syncResult.reason ?? "sync-failed",
							error: `受管同步主仓 chatConfig.ts 失败（${syncResult.reason ?? "conflict"}）`,
						};
					}

					try {
						finalSourceSha = sha256File(sourcePath);
					} catch {
						// 回退已核验哈希，防瞬时锁导致已同步后抛 500
					}
					recordRecentSync(destRelPath, finalSourceSha);
					if (syncResult.action !== "skipped-identical") {
						options.onConfigReload?.(path.join(repoRoot, destRelPath));
					}

					return {
						ok: true,
						status: 200,
						version: finalSourceSha,
						merged,
						wallpapers: finalPublicPayload,
						destRelPath,
						syncResult,
					};
				},
			);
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
		readChatWallpapersFromContentSource,
		saveChatWallpapersConfigToContentSource,
		createManagedContentWatcherHandler,
	};
}
