import {
	CHAT_PANEL_SLOTS,
	type ChatPanelBgTransform,
	type ChatPanelSlot,
	type ChatWallpaperConfig,
	type ChatWallpaperItem,
	getDevPreviewTransformKey,
} from "@/components/pages/chat/chatAppearance";

export interface DevHuePresetsBaseline {
	version: string;
	presets: Record<string, number>;
}

export interface DevChatWallpapersBaseline {
	version: string;
	wallpapers: ChatWallpaperConfig;
}

export interface PendingChatUploadState {
	uploadedItems: Partial<Record<ChatPanelSlot, ChatWallpaperItem>>;
	retryUploadIds: Partial<Record<ChatPanelSlot, string>>;
}

export interface HueDeltaSavePayload {
	presets: Record<string, number>;
	baseVersion: string;
	basePresets: Record<string, number | null>;
}

export type SaveHuePresetsOutcome =
	| {
			ok: true;
			version: string;
			presets: Record<string, number>;
			merged: boolean;
			changedKeys: string[];
	  }
	| {
			ok: false;
			kind:
				| "missing-baseline"
				| "invalid-input"
				| "conflict"
				| "save-failed"
				| "network-or-timeout";
			status?: number;
			reason?: string;
			error: string;
			currentVersion?: string;
			currentPresets?: Record<string, number>;
			conflictingKeys?: string[];
	  };

export type SaveChatWallpapersOutcome =
	| {
			ok: true;
			version: string;
			wallpapers: ChatWallpaperConfig;
			merged: boolean;
			nextSelected: Record<ChatPanelSlot, string>;
			committedSlots: ChatPanelSlot[];
			clearedTransformKeys: string[];
			pendingState: PendingChatUploadState;
	  }
	| {
			ok: false;
			kind:
				| "missing-baseline"
				| "upload-failed"
				| "conflict"
				| "save-failed"
				| "network-or-timeout";
			status?: number;
			reason?: string;
			error: string;
			pendingState: PendingChatUploadState;
			currentVersion?: string;
			currentWallpapers?: ChatWallpaperConfig;
			conflicts?: string[];
	  };

export interface ChatRefreshReconciliation {
	deletedSelectedSlots: ChatPanelSlot[];
	deletedEditedItemIds: string[];
}

export interface ReconcileSelectedWallpapersResult {
	selectedWallpapers: Record<ChatPanelSlot, string>;
	changed: boolean;
}

const RESERVED_PRESET_KEYS = new Set(["__proto__", "constructor", "prototype"]);
export const DEV_SAVE_FETCH_TIMEOUT_MS = 10000;

export function createPendingChatUploadState(): PendingChatUploadState {
	return {
		uploadedItems: {},
		retryUploadIds: {},
	};
}

export function clonePendingChatUploadState(
	state: PendingChatUploadState,
): PendingChatUploadState {
	const uploadedItems: Partial<Record<ChatPanelSlot, ChatWallpaperItem>> = {};
	const retryUploadIds: Partial<Record<ChatPanelSlot, string>> = {};
	for (const slot of CHAT_PANEL_SLOTS) {
		const item = state.uploadedItems[slot];
		if (item) uploadedItems[slot] = { ...item };
		const retryId = state.retryUploadIds[slot];
		if (retryId) retryUploadIds[slot] = retryId;
	}
	return { uploadedItems, retryUploadIds };
}

export function clearPendingChatUploadSlot(
	state: PendingChatUploadState,
	slot?: ChatPanelSlot,
): PendingChatUploadState {
	if (!slot) return createPendingChatUploadState();
	const next = clonePendingChatUploadState(state);
	delete next.uploadedItems[slot];
	delete next.retryUploadIds[slot];
	return next;
}

export function normalizeChatDefaultsRecord(
	defaults?: Partial<Record<ChatPanelSlot, string>>,
): Record<ChatPanelSlot, string> {
	return {
		left: typeof defaults?.left === "string" ? defaults.left : "",
		center: typeof defaults?.center === "string" ? defaults.center : "",
		right: typeof defaults?.right === "string" ? defaults.right : "",
		input: typeof defaults?.input === "string" ? defaults.input : "",
	};
}

export function cloneChatWallpaperConfig(
	cfg: ChatWallpaperConfig,
): ChatWallpaperConfig {
	return {
		defaultOpacity:
			typeof cfg.defaultOpacity === "number" &&
			Number.isFinite(cfg.defaultOpacity)
				? cfg.defaultOpacity
				: 0.2,
		defaults: normalizeChatDefaultsRecord(cfg.defaults),
		items: Array.isArray(cfg.items)
			? cfg.items.map((item) => ({ ...item }))
			: [],
	};
}

function sanitizePresetsRecord(raw: unknown): Record<string, number> {
	const out: Record<string, number> = {};
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
	for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
		if (!k || RESERVED_PRESET_KEYS.has(k)) continue;
		if (typeof v === "number" && Number.isFinite(v)) {
			out[k] = v;
		}
	}
	return out;
}

async function fetchWithTimeout(
	fetchImpl: typeof fetch,
	input: string,
	init: RequestInit,
	timeoutMs = DEV_SAVE_FETCH_TIMEOUT_MS,
): Promise<Response> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		return await fetchImpl(input, {
			...init,
			signal: controller.signal,
		});
	} finally {
		clearTimeout(timer);
	}
}

export async function fetchDevHuePresetsBaseline(
	fetchImpl: typeof fetch = fetch,
	timeoutMs: number = DEV_SAVE_FETCH_TIMEOUT_MS,
): Promise<
	{ ok: true; baseline: DevHuePresetsBaseline } | { ok: false; error: string }
> {
	try {
		const res = await fetchWithTimeout(
			fetchImpl,
			"/api/wallpaper-hue-presets/",
			{ method: "GET" },
			timeoutMs,
		);
		const data = (await res.json().catch(() => null)) as {
			success?: boolean;
			version?: unknown;
			presets?: unknown;
			error?: string;
		} | null;
		if (
			!res.ok ||
			!data?.success ||
			typeof data.version !== "string" ||
			!data.version.trim()
		) {
			return {
				ok: false,
				error: data?.error || `读取壁纸色相基线失败 (${res.status})`,
			};
		}
		return {
			ok: true,
			baseline: {
				version: data.version.trim(),
				presets: sanitizePresetsRecord(data.presets),
			},
		};
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : String(err),
		};
	}
}

export async function fetchDevChatWallpapersBaseline(
	fetchImpl: typeof fetch = fetch,
	timeoutMs: number = DEV_SAVE_FETCH_TIMEOUT_MS,
): Promise<
	| { ok: true; baseline: DevChatWallpapersBaseline }
	| { ok: false; error: string }
> {
	try {
		const res = await fetchWithTimeout(
			fetchImpl,
			"/api/chat-wallpapers/",
			{ method: "GET" },
			timeoutMs,
		);
		const data = (await res.json().catch(() => null)) as {
			success?: boolean;
			version?: unknown;
			wallpapers?: ChatWallpaperConfig;
			error?: string;
		} | null;
		if (
			!res.ok ||
			!data?.success ||
			typeof data.version !== "string" ||
			!data.version.trim() ||
			!data.wallpapers ||
			!Array.isArray(data.wallpapers.items)
		) {
			return {
				ok: false,
				error: data?.error || `读取聊天壁纸基线失败 (${res.status})`,
			};
		}
		return {
			ok: true,
			baseline: {
				version: data.version.trim(),
				wallpapers: cloneChatWallpaperConfig(data.wallpapers),
			},
		};
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : String(err),
		};
	}
}

/**
 * 为当前所选壁纸构造最小色相差量载荷（R05-01 / E-2）：
 * - 绝不把历史 localStorage 或其他未改动壁纸的旧值塞进请求体；
 * - 对当前壁纸的 3 个别名键显式填充 `basePresets[k] = orig ?? null`，确保新增别名键三路合并无误报。
 */
export function buildWallpaperHueDeltaPayload(input: {
	targetSrc: string;
	targetHue: number;
	baseline: DevHuePresetsBaseline | null;
	normalizeWallpaperKey: (src: string) => string;
}):
	| { ok: true; payload: HueDeltaSavePayload; changedKeys: string[] }
	| { ok: false; kind: "missing-baseline" | "invalid-input"; error: string } {
	if (!input.baseline?.version.trim()) {
		return {
			ok: false,
			kind: "missing-baseline",
			error: "配置基线未就绪，请先点击刷新最新配置后再保存。",
		};
	}
	if (
		typeof input.targetHue !== "number" ||
		!Number.isFinite(input.targetHue)
	) {
		return {
			ok: false,
			kind: "invalid-input",
			error: "当前色相值无效。",
		};
	}
	const clean = input.normalizeWallpaperKey(input.targetSrc || "").trim();
	if (!clean) {
		return {
			ok: false,
			kind: "invalid-input",
			error: "未选中可保存的壁纸。",
		};
	}
	const filename = (clean.split("/").pop() || "").trim();
	const nameWithoutExt = filename.replace(/\.[^.]+$/, "").trim();
	const candidateKeys = Array.from(
		new Set([nameWithoutExt, filename, clean].filter(Boolean)),
	).filter((k) => !RESERVED_PRESET_KEYS.has(k));

	if (candidateKeys.length === 0) {
		return {
			ok: false,
			kind: "invalid-input",
			error: "壁纸键名非法，无法保存。",
		};
	}

	const presets: Record<string, number> = {};
	const basePresets: Record<string, number | null> = {};
	for (const key of candidateKeys) {
		presets[key] = input.targetHue;
		basePresets[key] = Object.hasOwn(input.baseline.presets, key)
			? input.baseline.presets[key]
			: null;
	}

	return {
		ok: true,
		changedKeys: candidateKeys,
		payload: {
			presets,
			baseVersion: input.baseline.version.trim(),
			basePresets,
		},
	};
}

export async function executeSaveWallpaperHuePresets(input: {
	targetSrc: string;
	targetHue: number;
	baseline: DevHuePresetsBaseline | null;
	normalizeWallpaperKey: (src: string) => string;
	fetchImpl?: typeof fetch;
	timeoutMs?: number;
}): Promise<SaveHuePresetsOutcome> {
	const built = buildWallpaperHueDeltaPayload({
		targetSrc: input.targetSrc,
		targetHue: input.targetHue,
		baseline: input.baseline,
		normalizeWallpaperKey: input.normalizeWallpaperKey,
	});
	if (!built.ok) {
		return {
			ok: false,
			kind: built.kind,
			error: built.error,
		};
	}

	const fetchImpl = input.fetchImpl ?? fetch;
	const timeoutMs = input.timeoutMs ?? DEV_SAVE_FETCH_TIMEOUT_MS;
	try {
		const res = await fetchWithTimeout(
			fetchImpl,
			"/api/wallpaper-hue-presets/",
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(built.payload),
			},
			timeoutMs,
		);
		const data = (await res.json().catch(() => null)) as {
			success?: boolean;
			version?: unknown;
			presets?: unknown;
			merged?: boolean;
			reason?: string;
			error?: string;
			currentVersion?: string;
			currentPresets?: unknown;
			conflictingKeys?: string[];
		} | null;

		if (
			res.ok &&
			data?.success &&
			typeof data.version === "string" &&
			data.version.trim()
		) {
			const mergedPresets = data.presets
				? sanitizePresetsRecord(data.presets)
				: {
						...(input.baseline?.presets ?? {}),
						...built.payload.presets,
					};
			return {
				ok: true,
				version: data.version.trim(),
				presets: mergedPresets,
				merged: Boolean(data.merged),
				changedKeys: built.changedKeys,
			};
		}

		if (res.status === 409) {
			return {
				ok: false,
				kind: "conflict",
				status: 409,
				reason: data?.reason || "config-version-conflict",
				error:
					data?.error ||
					"检测到壁纸色相配置已被其他页面修改，已拒绝覆盖，请先刷新最新配置。",
				currentVersion:
					typeof data?.currentVersion === "string"
						? data.currentVersion
						: undefined,
				currentPresets: data?.currentPresets
					? sanitizePresetsRecord(data.currentPresets)
					: undefined,
				conflictingKeys: Array.isArray(data?.conflictingKeys)
					? data.conflictingKeys
					: undefined,
			};
		}

		return {
			ok: false,
			kind: "save-failed",
			status: res.status,
			reason: data?.reason,
			error: data?.error || `保存壁纸色相配置失败 (${res.status})`,
		};
	} catch (err) {
		return {
			ok: false,
			kind: "network-or-timeout",
			error:
				err instanceof Error && err.name === "AbortError"
					? "保存请求超时，状态未确认，请刷新最新配置核对。"
					: `保存请求网络异常，状态未确认：${err instanceof Error ? err.message : String(err)}`,
		};
	}
}

/**
 * 基于服务器权威基线构造聊天壁纸提交体（R05-01 / R05-04 / P1-5 / R-C05-B1B P0-1）：
 * - 以 `baseline.wallpapers` 为唯一底稿，绝不回落过时的打包期静态目录；
 * - 传入 `dirtySelectedSlots` 时，仅本会话显式改动或有待登记上传的槽位覆写 `defaults[slot]`，
 *   其余未触碰槽位严格沿用权威基线 `baseline.wallpapers.defaults[slot]`，彻底杜绝历史 localStorage
 *   或未同步旧选态静默覆盖他人配置；
 * - 复用 `pendingUploadedItems[slot]` 时叠加用户最新滑块参数并按 `item.id` 去重，避免 409 后丢参数或重复 ID。
 */
export function buildChatWallpapersSubmission(input: {
	baseline: DevChatWallpapersBaseline;
	selectedWallpapers: Partial<Record<ChatPanelSlot, string>>;
	dirtySelectedSlots?: ReadonlySet<ChatPanelSlot>;
	devItemTransforms: Record<string, Partial<ChatPanelBgTransform>>;
	uploadedItems: Partial<Record<ChatPanelSlot, ChatWallpaperItem>>;
	resolvePreviewTransform: (slot: ChatPanelSlot) => ChatPanelBgTransform;
}): {
	nextConfig: ChatWallpaperConfig;
	nextSelected: Record<ChatPanelSlot, string>;
	clearedTransformKeys: string[];
} {
	const baseCopy = cloneChatWallpaperConfig(input.baseline.wallpapers);
	const baseDefaults = normalizeChatDefaultsRecord(baseCopy.defaults);
	const nextItems: ChatWallpaperItem[] = baseCopy.items.map((item) => {
		const override = input.devItemTransforms[item.id];
		return override ? { ...item, ...override } : { ...item };
	});
	const nextSelected: Record<ChatPanelSlot, string> = { ...baseDefaults };
	for (const slot of CHAT_PANEL_SLOTS) {
		if (input.dirtySelectedSlots !== undefined) {
			if (
				input.dirtySelectedSlots.has(slot) &&
				typeof input.selectedWallpapers[slot] === "string"
			) {
				nextSelected[slot] = input.selectedWallpapers[slot];
			}
		} else if (typeof input.selectedWallpapers[slot] === "string") {
			nextSelected[slot] = input.selectedWallpapers[slot];
		}
	}
	const clearedTransformKeys = new Set<string>();

	for (const slot of CHAT_PANEL_SLOTS) {
		const uploaded = input.uploadedItems[slot];
		if (!uploaded) continue;
		const latestTransform = input.resolvePreviewTransform(slot);
		const updatedItem: ChatWallpaperItem = {
			...uploaded,
			mode: latestTransform.mode,
			fit: latestTransform.fit,
			opacity: latestTransform.opacity,
			scale: latestTransform.scale,
			offsetX: Math.round(latestTransform.offsetX) || 0,
			offsetY: Math.round(latestTransform.offsetY) || 0,
			blurEnabled: Boolean(latestTransform.blurEnabled),
			blur: latestTransform.blur,
		};
		const existingIdx = nextItems.findIndex((it) => it.id === updatedItem.id);
		if (existingIdx >= 0) {
			nextItems[existingIdx] = updatedItem;
		} else {
			nextItems.push(updatedItem);
		}
		nextSelected[slot] = updatedItem.id;
		clearedTransformKeys.add(getDevPreviewTransformKey(slot));
	}

	for (const item of nextItems) {
		clearedTransformKeys.add(item.id);
	}

	const nextConfig: ChatWallpaperConfig = {
		defaultOpacity: baseCopy.defaultOpacity ?? 0.2,
		defaults: { ...nextSelected },
		items: nextItems,
	};

	return {
		nextConfig,
		nextSelected,
		clearedTransformKeys: Array.from(clearedTransformKeys),
	};
}

export async function executeSaveChatWallpapers(input: {
	baseline: DevChatWallpapersBaseline | null;
	devPreviewPanels: Partial<Record<ChatPanelSlot, string>>;
	selectedWallpapers: Partial<Record<ChatPanelSlot, string>>;
	dirtySelectedSlots?: ReadonlySet<ChatPanelSlot>;
	devItemTransforms: Record<string, Partial<ChatPanelBgTransform>>;
	pendingState: PendingChatUploadState;
	getPreviewBlob: (
		slot: ChatPanelSlot,
	) => Promise<{ blob: Blob; name: string } | null>;
	blobToDataUrl: (blob: Blob) => Promise<string>;
	resolvePreviewTransform: (slot: ChatPanelSlot) => ChatPanelBgTransform;
	clearPreviewSlot: (slot: ChatPanelSlot) => Promise<void>;
	fetchImpl?: typeof fetch;
	timeoutMs?: number;
}): Promise<SaveChatWallpapersOutcome> {
	const workingPending = clonePendingChatUploadState(input.pendingState);
	if (!input.baseline?.version.trim()) {
		return {
			ok: false,
			kind: "missing-baseline",
			error: "聊天壁纸配置基线未就绪，请先点击刷新最新配置后再保存。",
			pendingState: workingPending,
		};
	}

	const fetchImpl = input.fetchImpl ?? fetch;
	const timeoutMs = input.timeoutMs ?? DEV_SAVE_FETCH_TIMEOUT_MS;
	const previewSlotsToClear: ChatPanelSlot[] = [];

	// 步骤 1：逐槽上传尚无暂留结果的预览图；已上传成功的暂留项直接复用（绝不提前清预览！）
	for (const slot of CHAT_PANEL_SLOTS) {
		if (!input.devPreviewPanels[slot]) continue;
		previewSlotsToClear.push(slot);
		if (workingPending.uploadedItems[slot]) {
			continue;
		}
		const payload = await input.getPreviewBlob(slot);
		if (!payload) continue;
		const dataUrl = await input.blobToDataUrl(payload.blob);
		const previewTransform = input.resolvePreviewTransform(slot);
		const retryUploadId = workingPending.retryUploadIds[slot];

		try {
			const uploadRes = await fetchWithTimeout(
				fetchImpl,
				"/api/chat-wallpapers/upload/",
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						slot,
						name: payload.name,
						filename: payload.name,
						dataUrl,
						transform: previewTransform,
						...(retryUploadId ? { retryUploadId } : {}),
					}),
				},
				timeoutMs,
			);
			const uploadData = (await uploadRes.json().catch(() => null)) as {
				success?: boolean;
				item?: ChatWallpaperItem;
				retryUploadId?: string;
				reason?: string;
				error?: string;
			} | null;

			if (!uploadRes.ok || !uploadData?.item) {
				if (
					typeof uploadData?.retryUploadId === "string" &&
					uploadData.retryUploadId.trim()
				) {
					workingPending.retryUploadIds[slot] = uploadData.retryUploadId.trim();
				}
				return {
					ok: false,
					kind: "upload-failed",
					status: uploadRes.status,
					reason: uploadData?.reason,
					error:
						uploadData?.error || `上传 ${slot} 壁纸失败 (${uploadRes.status})`,
					pendingState: workingPending,
				};
			}

			workingPending.uploadedItems[slot] = { ...uploadData.item };
			delete workingPending.retryUploadIds[slot];
		} catch (err) {
			return {
				ok: false,
				kind: "network-or-timeout",
				error: `上传 ${slot} 壁纸请求异常：${err instanceof Error ? err.message : String(err)}`,
				pendingState: workingPending,
			};
		}
	}

	// 步骤 2：基于权威基线与暂留上传项构造提交体，并携带 baseVersion + baseWallpapers 保存目录
	const submission = buildChatWallpapersSubmission({
		baseline: input.baseline,
		selectedWallpapers: input.selectedWallpapers,
		dirtySelectedSlots: input.dirtySelectedSlots,
		devItemTransforms: input.devItemTransforms,
		uploadedItems: workingPending.uploadedItems,
		resolvePreviewTransform: input.resolvePreviewTransform,
	});

	try {
		const saveRes = await fetchWithTimeout(
			fetchImpl,
			"/api/chat-wallpapers/",
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					wallpapers: submission.nextConfig,
					baseVersion: input.baseline.version.trim(),
					baseWallpapers: input.baseline.wallpapers,
				}),
			},
			timeoutMs,
		);
		const saveData = (await saveRes.json().catch(() => null)) as {
			success?: boolean;
			version?: unknown;
			wallpapers?: ChatWallpaperConfig;
			merged?: boolean;
			reason?: string;
			error?: string;
			currentVersion?: string;
			currentWallpapers?: ChatWallpaperConfig;
			conflicts?: string[];
		} | null;

		if (
			!saveRes.ok ||
			!saveData?.success ||
			typeof saveData.version !== "string" ||
			!saveData.version.trim()
		) {
			return {
				ok: false,
				kind: saveRes.status === 409 ? "conflict" : "save-failed",
				status: saveRes.status,
				reason: saveData?.reason,
				error:
					saveData?.error ||
					(saveRes.status === 409
						? "检测到聊天壁纸配置已被其他页面修改，已保留待保存项，请先刷新最新配置。"
						: `保存配置失败 (${saveRes.status})`),
				pendingState: workingPending,
				currentVersion:
					typeof saveData?.currentVersion === "string"
						? saveData.currentVersion
						: undefined,
				currentWallpapers: saveData?.currentWallpapers
					? cloneChatWallpaperConfig(saveData.currentWallpapers)
					: undefined,
				conflicts: Array.isArray(saveData?.conflicts)
					? saveData.conflicts
					: undefined,
			};
		}

		// 步骤 3：仅在目录保存返回 200 确认后，才清理对应槽位预览与暂留态，并以服务端权威目录回刷
		for (const slot of previewSlotsToClear) {
			await input.clearPreviewSlot(slot);
		}
		const authoritativeWallpapers = saveData.wallpapers
			? cloneChatWallpaperConfig(saveData.wallpapers)
			: cloneChatWallpaperConfig(submission.nextConfig);
		// R-C05-B1B P0-1 & P1-1：200 OK（含三路合并 merged:true）必须以服务端权威 defaults 回刷全部 4 槽，
		// 防止未触碰槽位保留旧值导致二次保存以最新 baseVersion 静默清空他方已保存 defaults[slot]
		const authoritativeSelected = normalizeChatDefaultsRecord(
			authoritativeWallpapers.defaults,
		);

		return {
			ok: true,
			version: saveData.version.trim(),
			wallpapers: authoritativeWallpapers,
			merged: Boolean(saveData.merged),
			nextSelected: authoritativeSelected,
			committedSlots: previewSlotsToClear,
			clearedTransformKeys: submission.clearedTransformKeys,
			pendingState: createPendingChatUploadState(),
		};
	} catch (err) {
		return {
			ok: false,
			kind: "network-or-timeout",
			error:
				err instanceof Error && err.name === "AbortError"
					? "保存聊天壁纸配置超时，已保留待保存项，请刷新核对。"
					: `保存聊天壁纸配置请求异常，已保留待保存项：${err instanceof Error ? err.message : String(err)}`,
			pendingState: workingPending,
		};
	}
}

/**
 * 409 后点击“刷新最新配置”时，核对本地未提交编辑与远端最新目录的差异（E-2 / P1-5）：
 * 完整保留本地待保存编辑与暂留上传项，仅精确标注被远端删除的壁纸 ID 供界面提醒。
 */
export function reconcileChatRefreshWithLocalEdits(input: {
	latestWallpapers: ChatWallpaperConfig;
	selectedWallpapers: Partial<Record<ChatPanelSlot, string>>;
	devItemTransforms: Record<string, Partial<ChatPanelBgTransform>>;
	pendingState: PendingChatUploadState;
}): ChatRefreshReconciliation {
	const existingIds = new Set(input.latestWallpapers.items.map((it) => it.id));
	const pendingIds = new Set<string>();
	for (const slot of CHAT_PANEL_SLOTS) {
		const item = input.pendingState.uploadedItems[slot];
		if (item?.id) pendingIds.add(item.id);
	}

	const deletedSelectedSlots: ChatPanelSlot[] = [];
	for (const slot of CHAT_PANEL_SLOTS) {
		const selectedId = input.selectedWallpapers[slot];
		if (
			selectedId &&
			!existingIds.has(selectedId) &&
			!pendingIds.has(selectedId)
		) {
			deletedSelectedSlots.push(slot);
		}
	}

	const deletedEditedItemIds: string[] = [];
	for (const key of Object.keys(input.devItemTransforms)) {
		if (key.startsWith("__dev__:")) continue;
		if (!existingIds.has(key) && !pendingIds.has(key)) {
			deletedEditedItemIds.push(key);
		}
	}

	return { deletedSelectedSlots, deletedEditedItemIds };
}

/**
 * 刷新最新聊天壁纸配置时，安全对齐未改动槽位的 `selectedWallpapers`（R-C05-B1B P0-1）：
 * - 用户显式触发刷新（409 后点击“刷新最新配置”）：未改动且无暂留上传的槽位跟随推进到 `nextBaseline.wallpapers.defaults[slot]`；
 *   用户显式改过（`dirtySelectedSlots`）或有暂留上传的槽位保留当前选择，交由 `reconcileChatRefreshWithLocalEdits` 提示远程删除项。
 * - 首载同步（`prevBaseline === null` 且 `!userInitiated`）：仅修复已不存在于最新目录或跨槽失配的失效 localStorage 选中项，
 *   保留有效个人本地偏好；提交阶段由 `dirtySelectedSlots` 保证未触碰槽位绝不反向覆盖仓库配置。
 */
export function reconcileSelectedWallpapersOnRefresh(input: {
	prevBaseline: DevChatWallpapersBaseline | null;
	nextBaseline: DevChatWallpapersBaseline;
	currentSelected: Partial<Record<ChatPanelSlot, string>>;
	dirtySelectedSlots?: ReadonlySet<ChatPanelSlot>;
	pendingState: PendingChatUploadState;
	userInitiated: boolean;
}): ReconcileSelectedWallpapersResult {
	const nextDefaults = normalizeChatDefaultsRecord(
		input.nextBaseline.wallpapers.defaults,
	);
	const prevDefaults = input.prevBaseline
		? normalizeChatDefaultsRecord(input.prevBaseline.wallpapers.defaults)
		: null;
	const itemById = new Map(
		input.nextBaseline.wallpapers.items.map((it) => [it.id, it]),
	);
	const nextSelected: Record<ChatPanelSlot, string> = {
		left: "",
		center: "",
		right: "",
		input: "",
	};
	let changed = false;

	for (const slot of CHAT_PANEL_SLOTS) {
		const curVal =
			typeof input.currentSelected[slot] === "string"
				? input.currentSelected[slot]
				: "";
		const hasPending = Boolean(input.pendingState.uploadedItems[slot]);
		const isDirty = Boolean(input.dirtySelectedSlots?.has(slot));
		let resolvedVal = curVal;

		if (!hasPending && !isDirty) {
			if (input.userInitiated) {
				resolvedVal = nextDefaults[slot];
			} else if (prevDefaults !== null && curVal === prevDefaults[slot]) {
				resolvedVal = nextDefaults[slot];
			} else if (curVal) {
				const existing = itemById.get(curVal);
				if (!existing || existing.slot !== slot) {
					resolvedVal = nextDefaults[slot];
				}
			} else if (nextDefaults[slot]) {
				resolvedVal = nextDefaults[slot];
			}
		}

		nextSelected[slot] = resolvedVal;
		if (resolvedVal !== curVal) {
			changed = true;
		}
	}

	return { selectedWallpapers: nextSelected, changed };
}
