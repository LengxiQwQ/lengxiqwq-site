import {
	CHAT_PANEL_SLOTS,
	type ChatPanelBgTransform,
	type ChatPanelSlot,
	type ChatWallpaperConfig,
	type ChatWallpaperItem,
	type ClearDevPanelWallpaperPreviewResult,
	getDevPreviewTransformKey,
	itemToPanelTransform,
	normalizePanelTransform,
	type ReadDevPanelWallpaperBlobResult,
} from "@/components/pages/chat/chatAppearance";

export const CHAT_TRANSFORM_FIELDS = [
	"mode",
	"fit",
	"opacity",
	"scale",
	"offsetX",
	"offsetY",
	"blurEnabled",
	"blur",
] as const;

export type ChatTransformField = (typeof CHAT_TRANSFORM_FIELDS)[number];

export interface DevHuePresetsBaseline {
	version: string;
	presets: Record<string, number>;
}

export interface DevChatWallpapersBaseline {
	version: string;
	wallpapers: ChatWallpaperConfig;
}

export interface ChatItemTransformEditEntry {
	itemId: string;
	/** 本会话首次修改该字段时来自可信服务器基线的原值（用于刷新后检测同字段并发冲突） */
	baseFields: Partial<ChatPanelBgTransform>;
	/** 本会话明确修改过的字段及其目标值 */
	editedFields: Partial<ChatPanelBgTransform>;
	/** 每个已修改字段的递增版本号（用于保存 200 返回时只清理已确认的编辑版本） */
	fieldRevisions: Partial<Record<ChatTransformField, number>>;
}

export interface ChatTransformFieldConflict {
	itemId: string;
	field: ChatTransformField;
	baseValue: ChatPanelBgTransform[ChatTransformField];
	remoteValue: ChatPanelBgTransform[ChatTransformField];
	localValue: ChatPanelBgTransform[ChatTransformField];
}

export interface ChatTransformEditLedger {
	nextRevision: number;
	entries: Record<string, ChatItemTransformEditEntry>;
	conflicts: Record<string, ChatTransformFieldConflict[]>;
	deletedItemIds: string[];
}

export type ChatTransformRevisionSnapshot = Record<
	string,
	Partial<Record<ChatTransformField, number>>
>;

export interface ChatSlotSelectionEditEntry {
	slot: ChatPanelSlot;
	/** 预览尚未登记时，selectedItemId 只是原图，不能用于判断预览已收敛。 */
	previewId?: string;
	/** 本会话首次改动该槽位时来自可信服务器基线的原 defaults[slot] 值 */
	baseItemId: string;
	/** 本会话用户显式选中的目标 itemId（"" 表示无图片） */
	selectedItemId: string;
	revision: number;
}

export interface ChatSlotSelectionConflict {
	slot: ChatPanelSlot;
	baseItemId: string;
	remoteItemId: string;
	localItemId: string;
}

export interface ChatSlotSelectionLedger {
	nextRevision: number;
	entries: Partial<Record<ChatPanelSlot, ChatSlotSelectionEditEntry>>;
	conflicts: Partial<Record<ChatPanelSlot, ChatSlotSelectionConflict>>;
}

export type ChatSlotSelectionRevisionSnapshot = Partial<
	Record<ChatPanelSlot, number>
>;

export interface ReconcileSlotSelectionLedgerResult {
	ledger: ChatSlotSelectionLedger;
	slotConflicts: ChatSlotSelectionConflict[];
	convergedSlots: ChatPanelSlot[];
}

export interface ReconcileTransformLedgerResult {
	ledger: ChatTransformEditLedger;
	deletedEditedItemIds: string[];
	fieldConflicts: ChatTransformFieldConflict[];
	/** 对每个仍存在且保留本地编辑的项，由最新远端未编辑字段 + 本地已编辑字段组合出的实时预览参数 */
	previewTransformsByItemId: Record<string, ChatPanelBgTransform>;
	/** 因远端已收敛到相同值而自动清空的项 ID */
	convergedItemIds: string[];
}

export interface PendingChatUploadState {
	uploadedItems: Partial<Record<ChatPanelSlot, ChatWallpaperItem>>;
	uploadedPreviewIds: Partial<Record<ChatPanelSlot, string>>;
	retryUploadIds: Partial<Record<ChatPanelSlot, string>>;
	retryPreviewIds: Partial<Record<ChatPanelSlot, string>>;
}

export interface HueDeltaSavePayload {
	presets: Record<string, number>;
	baseVersion: string;
	basePresets: Record<string, number | null>;
}

export interface CommittedPreviewBinding {
	slot: ChatPanelSlot;
	previewId: string;
}

export interface PreviewCleanupWarning {
	slot: ChatPanelSlot;
	previewId: string;
	error: string;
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
			committedPreviewBindings: CommittedPreviewBinding[];
			cleanedSlots: ChatPanelSlot[];
			skippedCleanupSlots: ChatPanelSlot[];
			cleanupWarnings: PreviewCleanupWarning[];
			clearedTransformKeys: string[];
			committedFieldRevisions: ChatTransformRevisionSnapshot;
			committedSlotSelectionRevisions: ChatSlotSelectionRevisionSnapshot;
			pendingState: PendingChatUploadState;
	  }
	| {
			ok: false;
			kind:
				| "missing-baseline"
				| "preview-mismatch"
				| "preview-missing"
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
	fieldConflicts: ChatTransformFieldConflict[];
	slotConflicts: ChatSlotSelectionConflict[];
}

export interface ReconcileSelectedWallpapersResult {
	selectedWallpapers: Record<ChatPanelSlot, string>;
	changed: boolean;
}

const RESERVED_PRESET_KEYS = new Set(["__proto__", "constructor", "prototype"]);
export const DEV_SAVE_FETCH_TIMEOUT_MS = 10000;

export function createChatTransformEditLedger(): ChatTransformEditLedger {
	return {
		nextRevision: 0,
		entries: {},
		conflicts: {},
		deletedItemIds: [],
	};
}

export function cloneChatTransformEditLedger(
	ledger: ChatTransformEditLedger,
): ChatTransformEditLedger {
	const entries: Record<string, ChatItemTransformEditEntry> = {};
	for (const [itemId, entry] of Object.entries(ledger.entries)) {
		entries[itemId] = {
			itemId: entry.itemId,
			baseFields: { ...entry.baseFields },
			editedFields: { ...entry.editedFields },
			fieldRevisions: { ...entry.fieldRevisions },
		};
	}
	const conflicts: Record<string, ChatTransformFieldConflict[]> = {};
	for (const [itemId, list] of Object.entries(ledger.conflicts)) {
		if (list.length > 0) {
			conflicts[itemId] = list.map((c) => ({ ...c }));
		}
	}
	return {
		nextRevision: ledger.nextRevision,
		entries,
		conflicts,
		deletedItemIds: [...ledger.deletedItemIds],
	};
}

function setTransformField<K extends ChatTransformField>(
	target: Partial<ChatPanelBgTransform>,
	field: K,
	value: ChatPanelBgTransform[K],
): void {
	target[field] = value;
}

/**
 * 记录单个既有壁纸条目的显式字段编辑（R06 A · P0）：
 * - 仅记录 `patch` 中用户本次明确改动的字段，绝不顺带把同条目的未编辑字段写入编辑记录；
 * - 首次编辑某字段时，从可信服务器基线条目 `baselineItem` 捕获原值；
 * - 若该字段此前存在同字段并发冲突，用户再次显式拖动即视为确认覆盖，将基线推进到最新远端值并解除该字段冲突。
 */
export function recordChatItemTransformEdit(
	ledger: ChatTransformEditLedger,
	itemId: string,
	baselineItem: ChatWallpaperItem | null | undefined,
	patch: Partial<ChatPanelBgTransform>,
	options?: { keepEntryEvenIfEqualToBase?: boolean },
): ChatTransformEditLedger {
	if (!itemId || !baselineItem) {
		return ledger;
	}
	const patchKeys = CHAT_TRANSFORM_FIELDS.filter(
		(field) => Object.hasOwn(patch, field) && patch[field] !== undefined,
	);
	if (patchKeys.length === 0) {
		return ledger;
	}

	const next = cloneChatTransformEditLedger(ledger);
	const baselineTransform = itemToPanelTransform(baselineItem);
	const existingEntry = next.entries[itemId] ?? {
		itemId,
		baseFields: {},
		editedFields: {},
		fieldRevisions: {},
	};

	// 以当前基线 + 已有显式编辑 + 本次 patch 归一化，仅提取本次明确改动的字段值
	const normalizedCombined = normalizePanelTransform(
		{
			...baselineTransform,
			...existingEntry.editedFields,
			...patch,
		},
		baselineTransform,
	);

	// 移除已删标记（若条目已存在说明已被重新找到）
	next.deletedItemIds = next.deletedItemIds.filter((id) => id !== itemId);

	for (const field of patchKeys) {
		const hadConflictOnField = Boolean(
			next.conflicts[itemId]?.some((c) => c.field === field),
		);
		if (hadConflictOnField) {
			const remaining = (next.conflicts[itemId] ?? []).filter(
				(c) => c.field !== field,
			);
			if (remaining.length > 0) {
				next.conflicts[itemId] = remaining;
			} else {
				delete next.conflicts[itemId];
			}
			// 用户显式重新拖动冲突字段：把该字段基线推进至最新远端值，允许提交新意图
			setTransformField(
				existingEntry.baseFields,
				field,
				baselineTransform[field],
			);
		} else if (!Object.hasOwn(existingEntry.baseFields, field)) {
			setTransformField(
				existingEntry.baseFields,
				field,
				baselineTransform[field],
			);
		}

		const nextVal = normalizedCombined[field];
		const baseVal = existingEntry.baseFields[field];
		if (nextVal === baseVal && !options?.keepEntryEvenIfEqualToBase) {
			delete existingEntry.editedFields[field];
			delete existingEntry.baseFields[field];
			delete existingEntry.fieldRevisions[field];
		} else {
			next.nextRevision += 1;
			setTransformField(existingEntry.editedFields, field, nextVal);
			existingEntry.fieldRevisions[field] = next.nextRevision;
		}
	}

	if (Object.keys(existingEntry.editedFields).length === 0) {
		delete next.entries[itemId];
	} else {
		next.entries[itemId] = existingEntry;
	}

	return next;
}

export function promotePreviewTransform(
	ledger: ChatTransformEditLedger,
	item: ChatWallpaperItem,
	latest: ChatPanelBgTransform,
	overrides: Record<string, ChatPanelBgTransform>,
): ChatTransformEditLedger {
	const next = recordChatItemTransformEdit(ledger, item.id, item, latest);
	if (next.entries[item.id]) overrides[item.id] = latest;
	delete overrides[getDevPreviewTransformKey(item.slot)];
	return next;
}

export function clearChatItemTransformEdit(
	ledger: ChatTransformEditLedger,
	itemId?: string,
): ChatTransformEditLedger {
	if (!itemId) {
		return createChatTransformEditLedger();
	}
	const next = cloneChatTransformEditLedger(ledger);
	delete next.entries[itemId];
	delete next.conflicts[itemId];
	next.deletedItemIds = next.deletedItemIds.filter((id) => id !== itemId);
	return next;
}

export function snapshotChatTransformEditRevisions(
	ledger: ChatTransformEditLedger,
): ChatTransformRevisionSnapshot {
	const snapshot: ChatTransformRevisionSnapshot = {};
	for (const [itemId, entry] of Object.entries(ledger.entries)) {
		const fieldRevs: Partial<Record<ChatTransformField, number>> = {};
		for (const field of CHAT_TRANSFORM_FIELDS) {
			const rev = entry.fieldRevisions[field];
			if (typeof rev === "number") {
				fieldRevs[field] = rev;
			}
		}
		if (Object.keys(fieldRevs).length > 0) {
			snapshot[itemId] = fieldRevs;
		}
	}
	return snapshot;
}

/**
 * 仅清理已确认提交的字段编辑版本（R06 A · P0）：
 * 若用户在保存请求发出后、响应回来前继续拖动了某字段（currentRev !== submittedRev），
 * 则完整保留该字段的新编辑值，并将其基线值推进到刚落盘的 `committedWallpapers`。
 */
export function acknowledgeCommittedChatTransformEdits(
	currentLedger: ChatTransformEditLedger,
	submittedRevisions: ChatTransformRevisionSnapshot,
	committedWallpapers: ChatWallpaperConfig,
): ChatTransformEditLedger {
	const next = cloneChatTransformEditLedger(currentLedger);
	const committedById = new Map(
		committedWallpapers.items.map((it) => [it.id, itemToPanelTransform(it)]),
	);

	for (const [itemId, entry] of Object.entries(next.entries)) {
		const committedSub = submittedRevisions[itemId];
		const committedItem = committedById.get(itemId);
		if (!committedSub) continue;

		for (const field of CHAT_TRANSFORM_FIELDS) {
			const subRev = committedSub[field];
			if (typeof subRev !== "number") continue;
			const curRev = entry.fieldRevisions[field];
			if (curRev === subRev) {
				delete entry.editedFields[field];
				delete entry.baseFields[field];
				delete entry.fieldRevisions[field];
			} else if (typeof curRev === "number" && committedItem) {
				// 保存期间用户又修改了该字段：保留最新编辑，推进其基线为本次已落盘值
				const newBaseVal = committedItem[field];
				if (entry.editedFields[field] === newBaseVal) {
					delete entry.editedFields[field];
					delete entry.baseFields[field];
					delete entry.fieldRevisions[field];
				} else {
					setTransformField(entry.baseFields, field, newBaseVal);
				}
			}
		}

		if (Object.keys(entry.editedFields).length === 0) {
			delete next.entries[itemId];
		}
	}

	return next;
}

/**
 * 刷新最新目录后核对字段级编辑记录（R06 A · P0）：
 * - 未编辑的字段直接以最新远端值承载；
 * - 远端未修改的已编辑字段无冲突保留草稿；
 * - 同字段远端与本地均修改且值不同 → 保留草稿并显式登记冲突，阻止静默覆写直到用户解决；
 * - 远端已删除该图片 → 登记 deletedItemIds 并拒绝静默忽略。
 */
export function reconcileChatTransformLedgerOnRefresh(
	ledger: ChatTransformEditLedger,
	latestWallpapers: ChatWallpaperConfig,
): ReconcileTransformLedgerResult {
	const next = cloneChatTransformEditLedger(ledger);
	next.conflicts = {};
	next.deletedItemIds = [];

	const remoteById = new Map(
		latestWallpapers.items.map((it) => [it.id, itemToPanelTransform(it)]),
	);
	const deletedEditedItemIds: string[] = [];
	const fieldConflicts: ChatTransformFieldConflict[] = [];
	const previewTransformsByItemId: Record<string, ChatPanelBgTransform> = {};
	const convergedItemIds: string[] = [];

	for (const [itemId, entry] of Object.entries(next.entries)) {
		const remoteTransform = remoteById.get(itemId);
		if (!remoteTransform) {
			deletedEditedItemIds.push(itemId);
			next.deletedItemIds.push(itemId);
			continue;
		}

		const itemConflicts: ChatTransformFieldConflict[] = [];
		for (const field of CHAT_TRANSFORM_FIELDS) {
			if (!Object.hasOwn(entry.editedFields, field)) continue;
			const localVal = entry.editedFields[field];
			const baseVal = entry.baseFields[field];
			const remoteVal = remoteTransform[field];
			if (localVal === undefined) continue;

			if (remoteVal === localVal) {
				// 远端已收敛到相同值
				delete entry.editedFields[field];
				delete entry.baseFields[field];
				delete entry.fieldRevisions[field];
				continue;
			}
			if (baseVal !== undefined && remoteVal !== baseVal) {
				// 同字段并发冲突：保留本地草稿并明确登记冲突
				const conflict: ChatTransformFieldConflict = {
					itemId,
					field,
					baseValue: baseVal,
					remoteValue: remoteVal,
					localValue: localVal,
				};
				itemConflicts.push(conflict);
				fieldConflicts.push(conflict);
			}
		}

		if (itemConflicts.length > 0) {
			next.conflicts[itemId] = itemConflicts;
		}

		if (Object.keys(entry.editedFields).length === 0) {
			delete next.entries[itemId];
			convergedItemIds.push(itemId);
		} else {
			previewTransformsByItemId[itemId] = normalizePanelTransform(
				{
					...remoteTransform,
					...entry.editedFields,
				},
				remoteTransform,
			);
		}
	}

	return {
		ledger: next,
		deletedEditedItemIds,
		fieldConflicts,
		previewTransformsByItemId,
		convergedItemIds,
	};
}

export function getChatTransformLedgerBlockingIssues(
	ledger: ChatTransformEditLedger,
	baselineWallpapers: ChatWallpaperConfig,
): string[] {
	const issues: string[] = [];
	const pushUnique = (token: string) => {
		if (!issues.includes(token)) issues.push(token);
	};
	const remoteById = new Map(
		baselineWallpapers.items.map((it) => [it.id, itemToPanelTransform(it)]),
	);

	for (const [itemId, list] of Object.entries(ledger.conflicts)) {
		for (const c of list) {
			pushUnique(`item:${itemId}:${c.field}`);
		}
	}
	for (const [itemId, entry] of Object.entries(ledger.entries)) {
		const remoteTransform = remoteById.get(itemId);
		if (!remoteTransform) {
			pushUnique(`item:${itemId}:deleted-remotely`);
			continue;
		}
		// 兜底防旁路：即便某条路径推进了 baseline 而未先对账，也要直接比对 baseFields vs 当前远端值
		for (const field of CHAT_TRANSFORM_FIELDS) {
			if (!Object.hasOwn(entry.editedFields, field)) continue;
			const localVal = entry.editedFields[field];
			const baseVal = entry.baseFields[field];
			const remoteVal = remoteTransform[field];
			if (
				localVal !== undefined &&
				baseVal !== undefined &&
				remoteVal !== baseVal &&
				remoteVal !== localVal
			) {
				pushUnique(`item:${itemId}:${field}`);
			}
		}
	}
	for (const itemId of ledger.deletedItemIds) {
		pushUnique(`item:${itemId}:deleted-remotely`);
	}
	return issues;
}

export function createChatSlotSelectionLedger(): ChatSlotSelectionLedger {
	return {
		nextRevision: 0,
		entries: {},
		conflicts: {},
	};
}

export function cloneChatSlotSelectionLedger(
	ledger: ChatSlotSelectionLedger,
): ChatSlotSelectionLedger {
	const entries: Partial<Record<ChatPanelSlot, ChatSlotSelectionEditEntry>> =
		{};
	const conflicts: Partial<Record<ChatPanelSlot, ChatSlotSelectionConflict>> =
		{};
	for (const slot of CHAT_PANEL_SLOTS) {
		const entry = ledger.entries[slot];
		if (entry) entries[slot] = { ...entry };
		const conflict = ledger.conflicts[slot];
		if (conflict) conflicts[slot] = { ...conflict };
	}
	return {
		nextRevision: ledger.nextRevision,
		entries,
		conflicts,
	};
}

export function recordChatSlotSelectionEdit(
	ledger: ChatSlotSelectionLedger,
	slot: ChatPanelSlot,
	baselineDefaults: Partial<Record<ChatPanelSlot, string>> | null | undefined,
	nextItemId: string,
	options?: { keepEntryEvenIfEqualToBase?: boolean },
): ChatSlotSelectionLedger {
	if (!baselineDefaults) return ledger;
	const next = cloneChatSlotSelectionLedger(ledger);
	const normalizedDefaults = normalizeChatDefaultsRecord(baselineDefaults);
	const remoteDefault = normalizedDefaults[slot];
	const hadConflict = Boolean(next.conflicts[slot]);
	const existing = next.entries[slot];

	let baseItemId = existing ? existing.baseItemId : remoteDefault;
	if (hadConflict) {
		delete next.conflicts[slot];
		// 用户显式重新点选冲突槽位：把基线推进至最新远端默认，表达确认覆盖或采用远端
		baseItemId = remoteDefault;
	}

	if (nextItemId === baseItemId && !options?.keepEntryEvenIfEqualToBase) {
		delete next.entries[slot];
	} else {
		next.nextRevision += 1;
		next.entries[slot] = {
			slot,
			baseItemId,
			selectedItemId: nextItemId,
			revision: next.nextRevision,
		};
	}

	return next;
}

export function clearChatSlotSelectionEdit(
	ledger: ChatSlotSelectionLedger,
	slot?: ChatPanelSlot,
): ChatSlotSelectionLedger {
	if (!slot) return createChatSlotSelectionLedger();
	const next = cloneChatSlotSelectionLedger(ledger);
	delete next.entries[slot];
	delete next.conflicts[slot];
	return next;
}

export function snapshotChatSlotSelectionRevisions(
	ledger: ChatSlotSelectionLedger,
): ChatSlotSelectionRevisionSnapshot {
	const snapshot: ChatSlotSelectionRevisionSnapshot = {};
	for (const slot of CHAT_PANEL_SLOTS) {
		const entry = ledger.entries[slot];
		if (entry) snapshot[slot] = entry.revision;
	}
	return snapshot;
}

export function acknowledgeCommittedChatSlotSelections(
	currentLedger: ChatSlotSelectionLedger,
	submittedRevisions: ChatSlotSelectionRevisionSnapshot,
	committedWallpapers: ChatWallpaperConfig,
): ChatSlotSelectionLedger {
	const next = cloneChatSlotSelectionLedger(currentLedger);
	const committedDefaults = normalizeChatDefaultsRecord(
		committedWallpapers.defaults,
	);
	for (const slot of CHAT_PANEL_SLOTS) {
		const subRev = submittedRevisions[slot];
		const entry = next.entries[slot];
		if (typeof subRev !== "number" || !entry) continue;
		if (entry.revision === subRev) {
			delete next.entries[slot];
			delete next.conflicts[slot];
		} else {
			// 在途期间用户再次改选该槽：推进其基线至本次刚落盘的值
			const committedVal = committedDefaults[slot];
			if (entry.selectedItemId === committedVal) {
				delete next.entries[slot];
				delete next.conflicts[slot];
			} else {
				entry.baseItemId = committedVal;
			}
		}
	}
	return next;
}

export function reconcileChatSlotSelectionLedgerOnRefresh(
	ledger: ChatSlotSelectionLedger,
	latestWallpapers: ChatWallpaperConfig,
	previews?: {
		base: ChatWallpaperConfig;
		ids: Partial<Record<ChatPanelSlot, string | null>>;
		pending: PendingChatUploadState;
	},
): ReconcileSlotSelectionLedgerResult {
	const next = cloneChatSlotSelectionLedger(ledger);
	next.conflicts = {};
	const remoteDefaults = normalizeChatDefaultsRecord(latestWallpapers.defaults);
	const slotConflicts: ChatSlotSelectionConflict[] = [];
	const convergedSlots: ChatPanelSlot[] = [];

	for (const slot of CHAT_PANEL_SLOTS) {
		// 上传也会改 defaults。推进基线前记住这次预览的原值，重复刷新不能消除冲突。
		const previewId = previews?.ids[slot];
		const baseItemId = previews?.base.defaults?.[slot] ?? "";
		if (
			previews &&
			previewId &&
			baseItemId !== remoteDefaults[slot] &&
			next.entries[slot]?.previewId !== previewId
		) {
			const uploaded =
				previews.pending.uploadedPreviewIds[slot] === previewId
					? previews.pending.uploadedItems[slot]
					: undefined;
			next.entries[slot] = {
				slot,
				previewId,
				baseItemId,
				selectedItemId: uploaded?.id ?? baseItemId,
				revision: ++next.nextRevision,
			};
		}
		const entry = next.entries[slot];
		if (!entry) continue;
		const remoteItemId = remoteDefaults[slot];
		if (
			remoteItemId === entry.selectedItemId &&
			(!entry.previewId || remoteItemId !== entry.baseItemId)
		) {
			delete next.entries[slot];
			convergedSlots.push(slot);
			continue;
		}
		if (remoteItemId !== entry.baseItemId) {
			const conflict: ChatSlotSelectionConflict = {
				slot,
				baseItemId: entry.baseItemId,
				remoteItemId,
				localItemId: entry.selectedItemId,
			};
			next.conflicts[slot] = conflict;
			slotConflicts.push(conflict);
		}
	}

	return {
		ledger: next,
		slotConflicts,
		convergedSlots,
	};
}

export function getChatSlotSelectionBlockingIssues(
	ledger: ChatSlotSelectionLedger,
	baselineWallpapers: ChatWallpaperConfig,
	devPreviewPanels?: Partial<Record<ChatPanelSlot, string>>,
): string[] {
	const issues: string[] = [];
	const pushUnique = (token: string) => {
		if (!issues.includes(token)) issues.push(token);
	};
	const remoteDefaults = normalizeChatDefaultsRecord(
		baselineWallpapers.defaults,
	);
	const baselineById = new Map(
		baselineWallpapers.items.map((it) => [it.id, it]),
	);

	for (const slot of CHAT_PANEL_SLOTS) {
		if (ledger.conflicts[slot]) {
			pushUnique(`defaults.${slot}:conflict`);
		}
		const entry = ledger.entries[slot];
		if (!entry) continue;
		const remoteDefault = remoteDefaults[slot];
		// 兜底防旁路：基线已变且与本方选择不同时一律拒绝静默覆写
		if (
			remoteDefault !== entry.baseItemId &&
			remoteDefault !== entry.selectedItemId
		) {
			pushUnique(`defaults.${slot}:conflict`);
		}
		if (!devPreviewPanels?.[slot] && entry.selectedItemId) {
			const matched = baselineById.get(entry.selectedItemId);
			if (!matched || matched.slot !== slot) {
				pushUnique(`defaults.${slot}:deleted-or-invalid-target`);
			}
		}
	}

	return issues;
}

export function createPendingChatUploadState(): PendingChatUploadState {
	return {
		uploadedItems: {},
		uploadedPreviewIds: {},
		retryUploadIds: {},
		retryPreviewIds: {},
	};
}

export function clonePendingChatUploadState(
	state: PendingChatUploadState,
): PendingChatUploadState {
	const uploadedItems: Partial<Record<ChatPanelSlot, ChatWallpaperItem>> = {};
	const uploadedPreviewIds: Partial<Record<ChatPanelSlot, string>> = {};
	const retryUploadIds: Partial<Record<ChatPanelSlot, string>> = {};
	const retryPreviewIds: Partial<Record<ChatPanelSlot, string>> = {};
	for (const slot of CHAT_PANEL_SLOTS) {
		const item = state.uploadedItems[slot];
		if (item) uploadedItems[slot] = { ...item };
		const uploadedPid = state.uploadedPreviewIds?.[slot];
		if (uploadedPid) uploadedPreviewIds[slot] = uploadedPid;
		const retryId = state.retryUploadIds[slot];
		if (retryId) retryUploadIds[slot] = retryId;
		const retryPid = state.retryPreviewIds?.[slot];
		if (retryPid) retryPreviewIds[slot] = retryPid;
	}
	return {
		uploadedItems,
		uploadedPreviewIds,
		retryUploadIds,
		retryPreviewIds,
	};
}

export function clearPendingChatUploadSlot(
	state: PendingChatUploadState,
	slot?: ChatPanelSlot,
): PendingChatUploadState {
	if (!slot) return createPendingChatUploadState();
	const next = clonePendingChatUploadState(state);
	delete next.uploadedItems[slot];
	delete next.uploadedPreviewIds[slot];
	delete next.retryUploadIds[slot];
	delete next.retryPreviewIds[slot];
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
 * 基于服务器权威基线与字段级编辑账本构造聊天壁纸提交体（R05-01 / R05-04 / R06 A & B）：
 * - 以 `baseline.wallpapers` 为唯一底稿，绝不回落过时静态目录或将无基线的旧 localStorage 变换写回仓库；
 * - 仅将 `transformEditLedger.entries[item.id].editedFields` 中明确修改过的字段应用到对应条目，
 *   其余未编辑字段严格沿用 `baseline.wallpapers` 最新值；
 * - 传入 `dirtySelectedSlots` 时，仅本会话显式改动或有待登记上传的槽位覆写 `defaults[slot]`；
 * - 复用经身份核验的 `uploadedItems[slot]` 时叠加最新滑块参数并按 `item.id` 去重。
 */
export function buildChatWallpapersSubmission(input: {
	baseline: DevChatWallpapersBaseline;
	selectedWallpapers: Partial<Record<ChatPanelSlot, string>>;
	dirtySelectedSlots?: ReadonlySet<ChatPanelSlot>;
	slotSelectionLedger?: ChatSlotSelectionLedger;
	transformEditLedger: ChatTransformEditLedger;
	uploadedItems: Partial<Record<ChatPanelSlot, ChatWallpaperItem>>;
	resolvePreviewTransform: (slot: ChatPanelSlot) => ChatPanelBgTransform;
}): {
	nextConfig: ChatWallpaperConfig;
	nextSelected: Record<ChatPanelSlot, string>;
	clearedTransformKeys: string[];
	committedFieldRevisions: ChatTransformRevisionSnapshot;
	committedSlotSelectionRevisions: ChatSlotSelectionRevisionSnapshot;
} {
	const baseCopy = cloneChatWallpaperConfig(input.baseline.wallpapers);
	const baseDefaults = normalizeChatDefaultsRecord(baseCopy.defaults);
	const committedFieldRevisions = snapshotChatTransformEditRevisions(
		input.transformEditLedger,
	);
	const committedSlotSelectionRevisions = input.slotSelectionLedger
		? snapshotChatSlotSelectionRevisions(input.slotSelectionLedger)
		: {};
	const clearedTransformKeys = new Set<string>();

	const nextItems: ChatWallpaperItem[] = baseCopy.items.map((item) => {
		const editEntry = input.transformEditLedger.entries[item.id];
		if (!editEntry || Object.keys(editEntry.editedFields).length === 0) {
			return { ...item };
		}
		clearedTransformKeys.add(item.id);
		return {
			...item,
			...editEntry.editedFields,
		};
	});

	const nextSelected: Record<ChatPanelSlot, string> = { ...baseDefaults };
	for (const slot of CHAT_PANEL_SLOTS) {
		if (input.slotSelectionLedger) {
			const slotEntry = input.slotSelectionLedger.entries[slot];
			if (slotEntry && !slotEntry.previewId) {
				nextSelected[slot] = slotEntry.selectedItemId;
			}
		} else if (input.dirtySelectedSlots !== undefined) {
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

	const nextConfig: ChatWallpaperConfig = {
		defaultOpacity: baseCopy.defaultOpacity ?? 0.2,
		defaults: { ...nextSelected },
		items: nextItems,
	};

	return {
		nextConfig,
		nextSelected,
		clearedTransformKeys: Array.from(clearedTransformKeys),
		committedFieldRevisions,
		committedSlotSelectionRevisions,
	};
}

export async function executeSaveChatWallpapers(input: {
	baseline: DevChatWallpapersBaseline | null;
	devPreviewPanels: Partial<Record<ChatPanelSlot, string>>;
	devPreviewIds: Partial<Record<ChatPanelSlot, string | null>>;
	selectedWallpapers: Partial<Record<ChatPanelSlot, string>>;
	dirtySelectedSlots?: ReadonlySet<ChatPanelSlot>;
	slotSelectionLedger?: ChatSlotSelectionLedger;
	transformEditLedger: ChatTransformEditLedger;
	pendingState: PendingChatUploadState;
	getPreviewBlob: (
		slot: ChatPanelSlot,
		expectedPreviewId: string,
	) => Promise<ReadDevPanelWallpaperBlobResult>;
	blobToDataUrl: (blob: Blob) => Promise<string>;
	resolvePreviewTransform: (slot: ChatPanelSlot) => ChatPanelBgTransform;
	clearPreviewSlot: (
		slot: ChatPanelSlot,
		expectedPreviewId: string,
	) => Promise<ClearDevPanelWallpaperPreviewResult>;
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

	// 步骤 0：检查本地未解决的同字段/同槽冲突或指向远端已删除项的编辑，禁止刷新或合并后静默覆盖
	const blockingIssues = [
		...getChatTransformLedgerBlockingIssues(
			input.transformEditLedger,
			input.baseline.wallpapers,
		),
		...(input.slotSelectionLedger
			? getChatSlotSelectionBlockingIssues(
					input.slotSelectionLedger,
					input.baseline.wallpapers,
					input.devPreviewPanels,
				)
			: []),
	];
	if (
		!input.slotSelectionLedger &&
		input.dirtySelectedSlots &&
		input.dirtySelectedSlots.size > 0
	) {
		const baselineById = new Map(
			input.baseline.wallpapers.items.map((it) => [it.id, it]),
		);
		for (const slot of input.dirtySelectedSlots) {
			if (input.devPreviewPanels[slot]) continue;
			const selId = input.selectedWallpapers[slot];
			if (!selId) continue;
			const matched = baselineById.get(selId);
			if (!matched || matched.slot !== slot) {
				blockingIssues.push(`defaults.${slot}:deleted-or-invalid-target`);
			}
		}
	}
	if (blockingIssues.length > 0) {
		return {
			ok: false,
			kind: "conflict",
			status: 409,
			reason: "unresolved-local-conflict",
			error: `存在未解决的参数冲突或远端已删除条目（${blockingIssues.join(", ")}），请重新调整冲突滑块或重置对应参数后再保存。`,
			conflicts: blockingIssues,
			pendingState: workingPending,
		};
	}

	const fetchImpl = input.fetchImpl ?? fetch;
	const timeoutMs = input.timeoutMs ?? DEV_SAVE_FETCH_TIMEOUT_MS;
	const committedPreviewBindings: CommittedPreviewBinding[] = [];
	const verifiedUploadedItems: Partial<
		Record<ChatPanelSlot, ChatWallpaperItem>
	> = {};

	// 步骤 1：逐槽严格按稳定 previewId 核对并上传预览图；读不到、无身份或身份不符一律拒绝（绝不跳过报成功！）
	for (const slot of CHAT_PANEL_SLOTS) {
		if (!input.devPreviewPanels[slot]) {
			// 无活跃预览的槽位不携带过时暂留上传项
			delete workingPending.uploadedItems[slot];
			delete workingPending.uploadedPreviewIds[slot];
			delete workingPending.retryUploadIds[slot];
			delete workingPending.retryPreviewIds[slot];
			continue;
		}

		const rawPreviewId = input.devPreviewIds[slot];
		const expectedPreviewId =
			typeof rawPreviewId === "string" ? rawPreviewId.trim() : "";
		if (!expectedPreviewId) {
			return {
				ok: false,
				kind: "preview-mismatch",
				reason: "legacy-unversioned",
				error: `槽位 ${slot} 的预览缺少有效文件身份，无法安全上传，请重新选择图片后再保存。`,
				pendingState: workingPending,
			};
		}

		// 若已上传的暂留项与当前显示中的 previewId 严格一致，则直接复用（避免 409 或另一槽失败后重复上传）
		if (
			workingPending.uploadedItems[slot] &&
			workingPending.uploadedPreviewIds[slot] === expectedPreviewId
		) {
			verifiedUploadedItems[slot] = workingPending.uploadedItems[slot];
			committedPreviewBindings.push({ slot, previewId: expectedPreviewId });
			continue;
		}

		// 身份不一致的陈旧暂留项不得跨文件复用
		if (
			workingPending.uploadedItems[slot] &&
			workingPending.uploadedPreviewIds[slot] !== expectedPreviewId
		) {
			delete workingPending.uploadedItems[slot];
			delete workingPending.uploadedPreviewIds[slot];
		}
		if (
			workingPending.retryUploadIds[slot] &&
			workingPending.retryPreviewIds[slot] !== expectedPreviewId
		) {
			delete workingPending.retryUploadIds[slot];
			delete workingPending.retryPreviewIds[slot];
		}

		let blobResult: ReadDevPanelWallpaperBlobResult;
		try {
			blobResult = await input.getPreviewBlob(slot, expectedPreviewId);
		} catch (err) {
			return {
				ok: false,
				kind: "preview-missing",
				reason: "read-error",
				error: `读取 ${slot} 槽位待上传图片异常：${err instanceof Error ? err.message : String(err)}`,
				pendingState: workingPending,
			};
		}

		if (!blobResult?.ok) {
			const reason = blobResult?.reason ?? "missing";
			const kind =
				reason === "preview-id-mismatch" || reason === "legacy-unversioned"
					? "preview-mismatch"
					: "preview-missing";
			return {
				ok: false,
				kind,
				reason,
				error:
					blobResult?.error ||
					`未能读取槽位 ${slot} 的待上传图片，已取消保存，请重新选择图片。`,
				pendingState: workingPending,
			};
		}

		if (blobResult.previewId !== expectedPreviewId) {
			return {
				ok: false,
				kind: "preview-mismatch",
				reason: "preview-id-mismatch",
				error: `槽位 ${slot} 读取到的预览文件身份不匹配，已拒绝上传。`,
				pendingState: workingPending,
			};
		}

		let dataUrl: string;
		try {
			dataUrl = await input.blobToDataUrl(blobResult.blob);
		} catch (err) {
			return {
				ok: false,
				kind: "preview-missing",
				reason: "read-error",
				error: `读取或编码 ${slot} 槽位预览文件失败：${err instanceof Error ? err.message : String(err)}`,
				pendingState: workingPending,
			};
		}
		const previewTransform = input.resolvePreviewTransform(slot);
		const retryUploadId =
			workingPending.retryPreviewIds[slot] === expectedPreviewId
				? workingPending.retryUploadIds[slot]
				: undefined;

		try {
			const uploadRes = await fetchWithTimeout(
				fetchImpl,
				"/api/chat-wallpapers/upload/",
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						slot,
						name: blobResult.name,
						filename: blobResult.name,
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
					workingPending.retryPreviewIds[slot] = expectedPreviewId;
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
			workingPending.uploadedPreviewIds[slot] = expectedPreviewId;
			delete workingPending.retryUploadIds[slot];
			delete workingPending.retryPreviewIds[slot];
			verifiedUploadedItems[slot] = workingPending.uploadedItems[slot];
			committedPreviewBindings.push({ slot, previewId: expectedPreviewId });
		} catch (err) {
			return {
				ok: false,
				kind: "network-or-timeout",
				error: `上传 ${slot} 壁纸请求异常：${err instanceof Error ? err.message : String(err)}`,
				pendingState: workingPending,
			};
		}
	}

	// 步骤 2：基于权威基线、字段级/槽位级编辑账本与已验上传项构造提交体，并携带 baseVersion + baseWallpapers 保存目录
	const submission = buildChatWallpapersSubmission({
		baseline: input.baseline,
		selectedWallpapers: input.selectedWallpapers,
		dirtySelectedSlots: input.dirtySelectedSlots,
		slotSelectionLedger: input.slotSelectionLedger,
		transformEditLedger: input.transformEditLedger,
		uploadedItems: verifiedUploadedItems,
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

		// 步骤 3：仅在目录保存返回 200 确认后，按稳定 previewId 条件清理本次已提交版本的预览，
		// 并将清理异常与登记成功清晰区分反馈（绝不误删在途期间替换的新预览）。
		const cleanedSlots: ChatPanelSlot[] = [];
		const skippedCleanupSlots: ChatPanelSlot[] = [];
		const cleanupWarnings: PreviewCleanupWarning[] = [];

		for (const binding of committedPreviewBindings) {
			try {
				const clearRes = await input.clearPreviewSlot(
					binding.slot,
					binding.previewId,
				);
				if (!clearRes.ok) {
					cleanupWarnings.push({
						slot: binding.slot,
						previewId: binding.previewId,
						error: clearRes.error,
					});
				} else {
					if (clearRes.deletedSlots.includes(binding.slot)) {
						cleanedSlots.push(binding.slot);
					}
					if (clearRes.skippedMismatchSlots.includes(binding.slot)) {
						skippedCleanupSlots.push(binding.slot);
					}
				}
			} catch (err) {
				cleanupWarnings.push({
					slot: binding.slot,
					previewId: binding.previewId,
					error: err instanceof Error ? err.message : String(err),
				});
			}
		}

		const authoritativeWallpapers = saveData.wallpapers
			? cloneChatWallpaperConfig(saveData.wallpapers)
			: cloneChatWallpaperConfig(submission.nextConfig);
		const authoritativeSelected = normalizeChatDefaultsRecord(
			authoritativeWallpapers.defaults,
		);

		return {
			ok: true,
			version: saveData.version.trim(),
			wallpapers: authoritativeWallpapers,
			merged: Boolean(saveData.merged),
			nextSelected: authoritativeSelected,
			committedSlots: committedPreviewBindings.map((b) => b.slot),
			committedPreviewBindings,
			cleanedSlots,
			skippedCleanupSlots,
			cleanupWarnings,
			clearedTransformKeys: submission.clearedTransformKeys,
			committedFieldRevisions: submission.committedFieldRevisions,
			committedSlotSelectionRevisions:
				submission.committedSlotSelectionRevisions,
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
 * 409 后点击“刷新最新配置”时，核对本地未提交编辑与远端最新目录的差异（E-2 / P1-5 / R06 A）：
 * 完整保留本地待保存编辑与暂留上传项，标注远端删除项以及同字段并发冲突供界面明确提示。
 */
export function reconcileChatRefreshWithLocalEdits(input: {
	latestWallpapers: ChatWallpaperConfig;
	selectedWallpapers: Partial<Record<ChatPanelSlot, string>>;
	transformEditLedger: ChatTransformEditLedger;
	slotSelectionLedger?: ChatSlotSelectionLedger;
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

	const ledgerReconciled = reconcileChatTransformLedgerOnRefresh(
		input.transformEditLedger,
		input.latestWallpapers,
	);
	const slotReconciled = input.slotSelectionLedger
		? reconcileChatSlotSelectionLedgerOnRefresh(
				input.slotSelectionLedger,
				input.latestWallpapers,
			)
		: null;

	return {
		deletedSelectedSlots,
		deletedEditedItemIds: ledgerReconciled.deletedEditedItemIds,
		fieldConflicts: ledgerReconciled.fieldConflicts,
		slotConflicts: slotReconciled?.slotConflicts ?? [],
	};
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
