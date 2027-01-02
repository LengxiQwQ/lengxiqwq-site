import { type ChatDraft, mentionRanges, trimChatDraft } from "../chatMentions";
import type { ChatMentionEntity } from "../chatTypes";

export interface ChatDraftStorageLike {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
}

export interface ChatComposerScope {
	ownerKey: string;
	roomId: string;
	threadUid: string;
}

export interface ChatComposerMutationSnapshot {
	epoch: number;
	ownerKey: string;
	roomId: string;
	threadUid: string;
}

export interface PendingAttachmentEntry<TItem> {
	localId: string;
	attachment: TItem;
}

export interface ScopedPendingAttachment<TItem, TSource>
	extends PendingAttachmentEntry<TItem> {
	source?: TSource;
}

export interface InflightSendBatch {
	uploadSeq: number;
	localIds: ReadonlySet<string>;
}

export interface TextDraftRevisionState {
	revision: number;
	lastTrackedSig: string;
}

export interface ValidateInflightSendBatchInput<TItem> {
	snapshot: ChatComposerMutationSnapshot;
	currentSnapshot: ChatComposerMutationSnapshot;
	expectedUploadSeq: number;
	currentUploadSeq: number;
	batchLocalIds: ReadonlySet<string>;
	currentPendingAttachments: readonly PendingAttachmentEntry<TItem>[];
	attachmentsScopeTag: string | null;
	currentScopeTag: string | null;
}

export interface ReconcilePostSendInput<TItem, TSource> {
	sendAccepted: boolean;
	snapshot: ChatComposerMutationSnapshot;
	currentSnapshot: ChatComposerMutationSnapshot;
	sentLocalIds: ReadonlySet<string>;
	currentPendingAttachments: readonly PendingAttachmentEntry<TItem>[];
	currentPendingSources: ReadonlyMap<string, TSource>;
	sentTextDraftRevision: number;
	currentTextDraftRevision: number;
	isEditingNow: boolean;
	sentReplyToUid: string;
	currentReplyToUid: string;
}

export interface ReconcilePostSendResult<TItem, TSource> {
	applied: boolean;
	remainingAttachments: PendingAttachmentEntry<TItem>[];
	remainingSources: Map<string, TSource>;
	shouldResetImageQuality: boolean;
	shouldClearInput: boolean;
	shouldClearPersistedTextDraft: boolean;
	shouldClearReply: boolean;
}

export interface ThreadReplyScope {
	ownerKey: string;
	roomId: string;
	rootUid: string;
}

export type ThreadReplyScopeTransitionAction =
	| { kind: "init" }
	| { kind: "noop" }
	| { kind: "login-claim-or-restore" }
	| { kind: "login-reset-and-restore" }
	| { kind: "logout-clear"; prevOwnerKey: string }
	| { kind: "switch-clear-and-restore"; prevOwnerKey: string };

export interface ScopedPendingAttachmentEntry<TItem, TSource> {
	pendingImages: TItem[];
	pendingImageSources: Map<string, TSource>;
}

export interface ScopedAttachmentCache<TItem, TSource> {
	save(
		scopeKey: string | null | undefined,
		items: readonly TItem[],
		sources: ReadonlyMap<string, TSource>,
	): boolean;
	load(
		scopeKey: string | null | undefined,
	): ScopedPendingAttachmentEntry<TItem, TSource> | null;
	clear(scopeKey: string | null | undefined): boolean;
	purgeOwner(ownerKey: string): number;
	readonly size: number;
}

export type ChatAccountTransitionKind = "same" | "login" | "logout" | "switch";

export type ChatComposerScopeTransitionAction =
	| { kind: "noop" }
	| { kind: "initial-load"; scope: ChatComposerScope }
	| { kind: "login-preserve-and-claim"; scope: ChatComposerScope }
	| { kind: "login-load-saved"; scope: ChatComposerScope }
	| {
			kind: "login-switch-scope";
			prevScope: ChatComposerScope;
			nextScope: ChatComposerScope;
	  }
	| {
			kind: "account-clear";
			prevOwnerKey: string;
			nextScope: ChatComposerScope;
			shouldLoadNext: boolean;
	  }
	| {
			kind: "scope-switch";
			prevScope: ChatComposerScope;
			nextScope: ChatComposerScope;
	  };

const ownerScopedCleanupHooks: Set<(ownerKey: string) => void> = new Set();
let pendingAttachmentLocalIdSeq = 0;

export function createPendingAttachmentLocalId(): string {
	pendingAttachmentLocalIdSeq += 1;
	return `att_${pendingAttachmentLocalIdSeq}`;
}

export function buildChatDraftTextSignature(draft: ChatDraft): string {
	if (draft.mentionEntities.length === 0) {
		return JSON.stringify([draft.content]);
	}
	return JSON.stringify([
		draft.content,
		draft.mentionEntities.map((m) => [m.offset, m.length, m.userKey]),
	]);
}

export function createTextDraftRevisionState(
	initialDraft: ChatDraft = { content: "", mentionEntities: [] },
): TextDraftRevisionState {
	return {
		revision: 0,
		lastTrackedSig: buildChatDraftTextSignature(initialDraft),
	};
}

export function advanceTextDraftRevision(
	state: TextDraftRevisionState,
	draft: ChatDraft,
	options?: { isEditing?: boolean; isEditingSeed?: boolean },
): {
	state: TextDraftRevisionState;
	changed: boolean;
	shouldPersistDraft: boolean;
} {
	const inEditMode = Boolean(options?.isEditing || options?.isEditingSeed);
	if (inEditMode) {
		return {
			state,
			changed: false,
			shouldPersistDraft: false,
		};
	}
	const nextSig = buildChatDraftTextSignature(draft);
	if (nextSig === state.lastTrackedSig) {
		return {
			state,
			changed: false,
			shouldPersistDraft: true,
		};
	}
	return {
		state: {
			revision: state.revision + 1,
			lastTrackedSig: nextSig,
		},
		changed: true,
		shouldPersistDraft: true,
	};
}

export function syncTextDraftSignatureWithoutBump(
	state: TextDraftRevisionState,
	draft: ChatDraft,
): TextDraftRevisionState {
	return {
		revision: state.revision,
		lastTrackedSig: buildChatDraftTextSignature(draft),
	};
}

export function normalizeChatDraftOwnerKey(userKey?: string | null): string {
	return typeof userKey === "string" ? userKey.trim() : "";
}

export function buildRoomDraftStorageKey(
	userKey: string,
	roomId: string,
): string | null {
	const ownerKey = normalizeChatDraftOwnerKey(userKey);
	if (!ownerKey) return null;
	return `chat_input_draft:u:${encodeURIComponent(ownerKey)}:${roomId || "chat"}`;
}

export function buildThreadScopeKey(
	userKey: string,
	roomId: string,
	threadUid: string,
): string | null {
	const ownerKey = normalizeChatDraftOwnerKey(userKey);
	const cleanThreadUid = threadUid.trim();
	if (!ownerKey || !cleanThreadUid) return null;
	return `u:${ownerKey}|${roomId || "chat"}|${cleanThreadUid}`;
}

export function buildComposerScopeKey(
	userKey: string,
	roomId: string,
	threadUid?: string,
): string | null {
	const ownerKey = normalizeChatDraftOwnerKey(userKey);
	if (!ownerKey) return null;
	const cleanThread = (threadUid || "").trim();
	return cleanThread
		? `u:${ownerKey}|${roomId || "chat"}|${cleanThread}`
		: `u:${ownerKey}|${roomId || "chat"}|__room__`;
}

export function buildActiveAttachmentScopeTag(
	userKey: string,
	roomId: string,
	threadUid?: string,
): string {
	const scoped = buildComposerScopeKey(userKey, roomId, threadUid);
	if (scoped) return scoped;
	const cleanThread = (threadUid || "").trim();
	return `anon|${roomId || "chat"}|${cleanThread || "__room__"}`;
}

export function createScopedAttachmentCache<
	TItem,
	TSource,
>(): ScopedAttachmentCache<TItem, TSource> {
	const entries = new Map<
		string,
		ScopedPendingAttachmentEntry<TItem, TSource>
	>();
	return {
		save(
			scopeKey: string | null | undefined,
			items: readonly TItem[],
			sources: ReadonlyMap<string, TSource>,
		): boolean {
			if (!scopeKey) return false;
			if (items.length === 0) {
				entries.delete(scopeKey);
				return true;
			}
			entries.set(scopeKey, {
				pendingImages: [...items],
				pendingImageSources: new Map(sources),
			});
			return true;
		},
		load(
			scopeKey: string | null | undefined,
		): ScopedPendingAttachmentEntry<TItem, TSource> | null {
			if (!scopeKey) return null;
			const entry = entries.get(scopeKey);
			if (!entry) return null;
			return {
				pendingImages: [...entry.pendingImages],
				pendingImageSources: new Map(entry.pendingImageSources),
			};
		},
		clear(scopeKey: string | null | undefined): boolean {
			if (!scopeKey) return false;
			return entries.delete(scopeKey);
		},
		purgeOwner(ownerKey: string): number {
			return purgeOwnedEntriesFromMap(entries, ownerKey);
		},
		get size(): number {
			return entries.size;
		},
	};
}

export function assertAttachmentsMatchScope(
	attachmentsScopeKey: string | null,
	currentScopeKey: string | null,
	attachmentCount: number,
): boolean {
	if (attachmentCount <= 0) return true;
	return (
		Boolean(attachmentsScopeKey) &&
		Boolean(currentScopeKey) &&
		attachmentsScopeKey === currentScopeKey
	);
}

export function getThreadScopeOwnerPrefix(userKey: string): string | null {
	const ownerKey = normalizeChatDraftOwnerKey(userKey);
	if (!ownerKey) return null;
	return `u:${ownerKey}|`;
}

export function purgeOwnedEntriesFromMap<T>(
	map: Map<string, T>,
	ownerKey: string,
): number {
	const prefix = getThreadScopeOwnerPrefix(ownerKey);
	if (!prefix) return 0;
	let removed = 0;
	for (const key of Array.from(map.keys())) {
		if (key.startsWith(prefix)) {
			map.delete(key);
			removed += 1;
		}
	}
	return removed;
}

export function registerOwnerScopedCleanup(
	cleanup: (ownerKey: string) => void,
): () => void {
	ownerScopedCleanupHooks.add(cleanup);
	return () => {
		ownerScopedCleanupHooks.delete(cleanup);
	};
}

export function purgeAllOwnerScopedCaches(ownerKey: string): void {
	const normalized = normalizeChatDraftOwnerKey(ownerKey);
	if (!normalized) return;
	for (const cleanup of ownerScopedCleanupHooks) {
		cleanup(normalized);
	}
}

function resolveDefaultStorage(): ChatDraftStorageLike | null {
	if (typeof window === "undefined") return null;
	try {
		return window.localStorage;
	} catch {
		return null;
	}
}

function isValidMentionEntity(value: unknown): value is ChatMentionEntity {
	if (!value || typeof value !== "object") return false;
	const item = value as Record<string, unknown>;
	return (
		typeof item.offset === "number" &&
		typeof item.length === "number" &&
		typeof item.userKey === "string"
	);
}

export interface StoredRoomDraftRecord {
	draft: ChatDraft | null;
	preservedDraft: ChatDraft | null;
}

export interface ClearScopedRoomDraftOptions {
	includePreserved?: boolean;
}

function parsePreservedDraftPayload(value: unknown): ChatDraft | null {
	if (!value || typeof value !== "object") return null;
	const obj = value as Record<string, unknown>;
	if (typeof obj.content !== "string") return null;
	const rawMentions = Array.isArray(obj.mentionEntities)
		? obj.mentionEntities.filter(isValidMentionEntity)
		: [];
	const cleaned: ChatDraft = {
		content: obj.content,
		mentionEntities: sanitizeDraftMentionEntities(obj.content, rawMentions),
	};
	return hasEffectiveChatDraftText(cleaned) ? cleaned : null;
}

function normalizeDraftForStorage(
	draft: ChatDraft | null | undefined,
): ChatDraft | null {
	if (!draft) return null;
	const content = typeof draft.content === "string" ? draft.content : "";
	const mentionEntities = Array.isArray(draft.mentionEntities)
		? draft.mentionEntities.filter(isValidMentionEntity)
		: [];
	if (!content.trim() && mentionEntities.length === 0) return null;
	return { content, mentionEntities };
}

function normalizePreservedDraftForStorage(
	draft: ChatDraft | null | undefined,
): ChatDraft | null {
	if (!draft) return null;
	const content = typeof draft.content === "string" ? draft.content : "";
	const rawMentions = Array.isArray(draft.mentionEntities)
		? draft.mentionEntities.filter(isValidMentionEntity)
		: [];
	const cleaned: ChatDraft = {
		content,
		mentionEntities: sanitizeDraftMentionEntities(content, rawMentions),
	};
	return hasEffectiveChatDraftText(cleaned) ? cleaned : null;
}

function writeRoomDraftRecordToStorage(
	targetStorage: ChatDraftStorageLike,
	key: string,
	draft: ChatDraft | null | undefined,
	preservedDraft: ChatDraft | null | undefined,
): void {
	const cleanMain = normalizeDraftForStorage(draft);
	const cleanPreserved = normalizePreservedDraftForStorage(preservedDraft);
	if (!cleanMain && !cleanPreserved) {
		targetStorage.removeItem(key);
		return;
	}
	if (!cleanPreserved && cleanMain) {
		targetStorage.setItem(
			key,
			JSON.stringify({
				version: 2,
				content: cleanMain.content,
				mentionEntities: cleanMain.mentionEntities,
			}),
		);
		return;
	}
	targetStorage.setItem(
		key,
		JSON.stringify({
			version: 2,
			content: cleanMain?.content ?? "",
			mentionEntities: cleanMain?.mentionEntities ?? [],
			preservedDraft: cleanPreserved,
		}),
	);
}

export function parseStoredRoomDraftRecord(
	raw: string | null,
): StoredRoomDraftRecord {
	if (!raw?.trim()) {
		return { draft: null, preservedDraft: null };
	}
	try {
		const parsed = JSON.parse(raw) as Record<string, unknown>;
		if (
			parsed?.version === 2 &&
			typeof parsed.content === "string" &&
			Array.isArray(parsed.mentionEntities)
		) {
			const mentionEntities =
				parsed.mentionEntities.filter(isValidMentionEntity);
			const preservedDraft = parsePreservedDraftPayload(parsed.preservedDraft);
			const hasMainContent =
				parsed.content.trim().length > 0 || mentionEntities.length > 0;
			return {
				draft: hasMainContent
					? { content: parsed.content, mentionEntities }
					: null,
				preservedDraft,
			};
		}
	} catch {
		// Fall through to legacy plain-text value stored under scoped key.
	}
	return {
		draft: { content: raw, mentionEntities: [] },
		preservedDraft: null,
	};
}

export function parseStoredChatDraft(raw: string | null): ChatDraft | null {
	return parseStoredRoomDraftRecord(raw).draft;
}

export function readScopedRoomDraftRecord(
	userKey: string,
	roomId: string,
	storage?: ChatDraftStorageLike | null,
): StoredRoomDraftRecord {
	if (!roomId) return { draft: null, preservedDraft: null };
	const key = buildRoomDraftStorageKey(userKey, roomId);
	if (!key) return { draft: null, preservedDraft: null };
	const targetStorage =
		storage === undefined ? resolveDefaultStorage() : storage;
	if (!targetStorage) return { draft: null, preservedDraft: null };
	try {
		return parseStoredRoomDraftRecord(targetStorage.getItem(key));
	} catch {
		return { draft: null, preservedDraft: null };
	}
}

export function readScopedRoomDraft(
	userKey: string,
	roomId: string,
	storage?: ChatDraftStorageLike | null,
): ChatDraft | null {
	return readScopedRoomDraftRecord(userKey, roomId, storage).draft;
}

export function writeScopedRoomDraft(
	userKey: string,
	roomId: string,
	draft: ChatDraft,
	storage?: ChatDraftStorageLike | null,
): boolean {
	if (!roomId) return false;
	const key = buildRoomDraftStorageKey(userKey, roomId);
	if (!key) return false;
	const targetStorage =
		storage === undefined ? resolveDefaultStorage() : storage;
	if (!targetStorage) return false;
	try {
		const existingPreserved = parseStoredRoomDraftRecord(
			targetStorage.getItem(key),
		).preservedDraft;
		writeRoomDraftRecordToStorage(targetStorage, key, draft, existingPreserved);
		return true;
	} catch {
		return false;
	}
}

export function writeScopedRoomDraftWithPreserved(
	userKey: string,
	roomId: string,
	draft: ChatDraft | null,
	preservedDraft: ChatDraft | null,
	storage?: ChatDraftStorageLike | null,
): boolean {
	if (!roomId) return false;
	const key = buildRoomDraftStorageKey(userKey, roomId);
	if (!key) return false;
	const targetStorage =
		storage === undefined ? resolveDefaultStorage() : storage;
	if (!targetStorage) return false;
	try {
		writeRoomDraftRecordToStorage(targetStorage, key, draft, preservedDraft);
		return true;
	} catch {
		return false;
	}
}

export function clearScopedPreservedRoomDraft(
	userKey: string,
	roomId: string,
	storage?: ChatDraftStorageLike | null,
): boolean {
	if (!roomId) return false;
	const key = buildRoomDraftStorageKey(userKey, roomId);
	if (!key) return false;
	const targetStorage =
		storage === undefined ? resolveDefaultStorage() : storage;
	if (!targetStorage) return false;
	try {
		const raw = targetStorage.getItem(key);
		if (raw === null) return true;
		const existing = parseStoredRoomDraftRecord(raw);
		if (!existing.preservedDraft) return true;
		writeRoomDraftRecordToStorage(targetStorage, key, existing.draft, null);
		return true;
	} catch {
		return false;
	}
}

export function clearScopedRoomDraft(
	userKey: string,
	roomId: string,
	storage?: ChatDraftStorageLike | null,
	options?: ClearScopedRoomDraftOptions,
): boolean {
	if (!roomId) return false;
	const key = buildRoomDraftStorageKey(userKey, roomId);
	if (!key) return false;
	const targetStorage =
		storage === undefined ? resolveDefaultStorage() : storage;
	if (!targetStorage) return false;
	try {
		if (options?.includePreserved) {
			targetStorage.removeItem(key);
			return true;
		}
		const existingPreserved = parseStoredRoomDraftRecord(
			targetStorage.getItem(key),
		).preservedDraft;
		writeRoomDraftRecordToStorage(targetStorage, key, null, existingPreserved);
		return true;
	} catch {
		return false;
	}
}

export function hasComposerDraftContent(
	draft: ChatDraft,
	pendingAttachmentCount: number,
): boolean {
	return (
		draft.content.trim().length > 0 ||
		draft.mentionEntities.length > 0 ||
		pendingAttachmentCount > 0
	);
}

export function classifyAccountTransition(
	prevUserKey: string,
	nextUserKey: string,
): ChatAccountTransitionKind {
	const prev = normalizeChatDraftOwnerKey(prevUserKey);
	const next = normalizeChatDraftOwnerKey(nextUserKey);
	if (prev === next) return "same";
	if (!prev && next) return "login";
	if (prev && !next) return "logout";
	return "switch";
}

export function resolveComposerScopeTransition(
	prevScope: ChatComposerScope | null,
	nextScope: ChatComposerScope,
	options: {
		hasUnsavedComposerContent: boolean;
		isEditing: boolean;
	},
): ChatComposerScopeTransitionAction {
	const normalizedNext: ChatComposerScope = {
		ownerKey: normalizeChatDraftOwnerKey(nextScope.ownerKey),
		roomId: nextScope.roomId,
		threadUid: nextScope.threadUid,
	};

	if (!prevScope) {
		if (!normalizedNext.ownerKey || options.isEditing) {
			return { kind: "noop" };
		}
		return { kind: "initial-load", scope: normalizedNext };
	}

	const normalizedPrev: ChatComposerScope = {
		ownerKey: normalizeChatDraftOwnerKey(prevScope.ownerKey),
		roomId: prevScope.roomId,
		threadUid: prevScope.threadUid,
	};

	const accountTransition = classifyAccountTransition(
		normalizedPrev.ownerKey,
		normalizedNext.ownerKey,
	);

	if (accountTransition === "login") {
		const sameContext =
			normalizedPrev.roomId === normalizedNext.roomId &&
			normalizedPrev.threadUid === normalizedNext.threadUid;
		if (!sameContext) {
			return {
				kind: "login-switch-scope",
				prevScope: normalizedPrev,
				nextScope: normalizedNext,
			};
		}
		if (options.isEditing) {
			return { kind: "noop" };
		}
		if (options.hasUnsavedComposerContent) {
			return { kind: "login-preserve-and-claim", scope: normalizedNext };
		}
		return { kind: "login-load-saved", scope: normalizedNext };
	}

	if (accountTransition === "logout" || accountTransition === "switch") {
		return {
			kind: "account-clear",
			prevOwnerKey: normalizedPrev.ownerKey,
			nextScope: normalizedNext,
			shouldLoadNext: accountTransition === "switch",
		};
	}

	if (
		normalizedPrev.roomId !== normalizedNext.roomId ||
		normalizedPrev.threadUid !== normalizedNext.threadUid
	) {
		return {
			kind: "scope-switch",
			prevScope: normalizedPrev,
			nextScope: normalizedNext,
		};
	}

	return { kind: "noop" };
}

export function isComposerMutationSnapshotCurrent(
	snapshot: ChatComposerMutationSnapshot,
	current: ChatComposerMutationSnapshot,
): boolean {
	return (
		snapshot.epoch === current.epoch &&
		normalizeChatDraftOwnerKey(snapshot.ownerKey) ===
			normalizeChatDraftOwnerKey(current.ownerKey) &&
		snapshot.roomId === current.roomId &&
		snapshot.threadUid === current.threadUid
	);
}

export function shouldClearDraftAfterSend(
	sendAccepted: boolean,
	snapshot: ChatComposerMutationSnapshot,
	current: ChatComposerMutationSnapshot,
): boolean {
	return (
		sendAccepted === true &&
		isComposerMutationSnapshotCurrent(snapshot, current)
	);
}

export function shouldCancelInflightSendBatch(
	batch: InflightSendBatch | null,
	removedLocalId: string,
): boolean {
	return Boolean(batch?.localIds.has(removedLocalId));
}

export function validateInflightSendBatch<TItem>(
	input: ValidateInflightSendBatchInput<TItem>,
): boolean {
	if (
		!isComposerMutationSnapshotCurrent(input.snapshot, input.currentSnapshot)
	) {
		return false;
	}
	if (input.expectedUploadSeq !== input.currentUploadSeq) {
		return false;
	}
	if (
		!assertAttachmentsMatchScope(
			input.attachmentsScopeTag,
			input.currentScopeTag,
			input.batchLocalIds.size,
		)
	) {
		return false;
	}
	if (input.batchLocalIds.size === 0) {
		return true;
	}
	const currentIds = new Set<string>();
	for (const entry of input.currentPendingAttachments) {
		currentIds.add(entry.localId);
	}
	for (const localId of input.batchLocalIds) {
		if (!currentIds.has(localId)) {
			return false;
		}
	}
	return true;
}

export function reconcilePostSendComposerState<TItem, TSource>(
	input: ReconcilePostSendInput<TItem, TSource>,
): ReconcilePostSendResult<TItem, TSource> {
	const canApply = shouldClearDraftAfterSend(
		input.sendAccepted,
		input.snapshot,
		input.currentSnapshot,
	);
	if (!canApply) {
		return {
			applied: false,
			remainingAttachments: [...input.currentPendingAttachments],
			remainingSources: new Map(input.currentPendingSources),
			shouldResetImageQuality: false,
			shouldClearInput: false,
			shouldClearPersistedTextDraft: false,
			shouldClearReply: false,
		};
	}

	const remainingAttachments: PendingAttachmentEntry<TItem>[] = [];
	const remainingIds = new Set<string>();
	for (const entry of input.currentPendingAttachments) {
		if (!input.sentLocalIds.has(entry.localId)) {
			remainingAttachments.push(entry);
			remainingIds.add(entry.localId);
		}
	}

	const remainingSources = new Map<string, TSource>();
	for (const [localId, source] of input.currentPendingSources.entries()) {
		if (remainingIds.has(localId)) {
			remainingSources.set(localId, source);
		}
	}

	const textDraftUnchanged =
		input.currentTextDraftRevision === input.sentTextDraftRevision;

	return {
		applied: true,
		remainingAttachments,
		remainingSources,
		shouldResetImageQuality: remainingAttachments.length === 0,
		shouldClearInput: !input.isEditingNow && textDraftUnchanged,
		shouldClearPersistedTextDraft: textDraftUnchanged,
		shouldClearReply:
			Boolean(input.sentReplyToUid) &&
			input.currentReplyToUid === input.sentReplyToUid,
	};
}

export function resolveThreadReplyScopeTransition(
	prevScope: ThreadReplyScope | null,
	nextScope: ThreadReplyScope,
): ThreadReplyScopeTransitionAction {
	if (!prevScope) {
		return { kind: "init" };
	}
	const prevOwnerKey = normalizeChatDraftOwnerKey(prevScope.ownerKey);
	const nextOwnerKey = normalizeChatDraftOwnerKey(nextScope.ownerKey);
	const transition = classifyAccountTransition(prevOwnerKey, nextOwnerKey);
	if (transition === "same") {
		return { kind: "noop" };
	}
	if (transition === "login") {
		const sameContext =
			prevScope.roomId === nextScope.roomId &&
			prevScope.rootUid === nextScope.rootUid;
		return sameContext
			? { kind: "login-claim-or-restore" }
			: { kind: "login-reset-and-restore" };
	}
	if (transition === "logout") {
		return { kind: "logout-clear", prevOwnerKey };
	}
	return { kind: "switch-clear-and-restore", prevOwnerKey };
}

export type ChatRecoveryDraftSource = "anonymous" | "saved-draft";

export type SameRoomLoginDraftClaimResolution =
	| { kind: "claim-live" }
	| { kind: "load-saved-keep-attachments"; savedDraft: ChatDraft }
	| { kind: "preserve-both"; savedDraft: ChatDraft };

export type SameRoomLoginDraftRecordPlan =
	| {
			kind: "claim-live";
			nextMainDraft: ChatDraft;
			nextPreservedDraft: ChatDraft | null;
			extraRecoveryDrafts: ChatDraft[];
	  }
	| {
			kind: "load-saved-keep-attachments";
			loadedDraft: ChatDraft;
			nextPreservedDraft: ChatDraft | null;
			shouldRewriteStorage: boolean;
	  }
	| {
			kind: "preserve-both";
			nextMainDraft: ChatDraft;
			nextPreservedDraft: ChatDraft;
			extraRecoveryDrafts: ChatDraft[];
	  };

export interface AnonymousCrossScopeRecoveryEntry {
	entryId?: string;
	content: string;
	mentionEntities: ChatMentionEntity[];
	originRoomId: string;
	originThreadUid: string;
	sessionOwnerKey: string;
	stashedAt: number;
	source?: ChatRecoveryDraftSource;
}

export type AnonymousCrossScopeRecoveryInput = Omit<
	AnonymousCrossScopeRecoveryEntry,
	"stashedAt" | "entryId"
> & {
	stashedAt?: number;
	preserveExisting?: boolean;
};

export interface ClearAnonymousRecoveryOptions {
	entryId?: string;
	source?: ChatRecoveryDraftSource;
}

export interface AnonymousRecoveryStore {
	stash(
		entry: AnonymousCrossScopeRecoveryInput,
	): AnonymousCrossScopeRecoveryEntry | null;
	getForSession(ownerKey: string): AnonymousCrossScopeRecoveryEntry | null;
	findMatchingContext(
		ownerKey: string,
		roomId: string,
		threadUid?: string,
		source?: ChatRecoveryDraftSource,
	): AnonymousCrossScopeRecoveryEntry | null;
	hasContextSource(
		ownerKey: string,
		roomId: string,
		threadUid: string,
		source: ChatRecoveryDraftSource,
	): boolean;
	claimAnonymousEntriesForOwner(nextOwnerKey: string): number;
	clearEntry(entryId: string): boolean;
	clearContext(
		ownerKey: string,
		roomId: string,
		threadUid?: string,
		options?: ClearAnonymousRecoveryOptions,
	): boolean;
	clearForOwner(ownerKey: string): boolean;
	clearAll(): boolean;
	readonly size: number;
}

export interface MergeRecoveryDraftResult {
	mode: "restore" | "append";
	draft: ChatDraft;
}

export interface ComposerThreadContextSnapshot {
	roomId: string;
	threadRootUid: string;
}

export interface ResolveComposerAnonymousRecoveryBannerInput {
	activeUserKey: string;
	isThreadMode: boolean;
	centerViewMode: "chat" | "stats";
	inspectorPlacement: "none" | "split" | "center" | "modal";
	matchingEntry: AnonymousCrossScopeRecoveryEntry | null;
	sessionEntry: AnonymousCrossScopeRecoveryEntry | null;
	activeThreadComposerContext?: ComposerThreadContextSnapshot | null;
	fallbackActiveThreadCandidates?: readonly ComposerThreadContextSnapshot[];
}

export interface ResolvedComposerAnonymousRecoveryBanner {
	entry: AnonymousCrossScopeRecoveryEntry;
	isOriginContext: boolean;
}

function sanitizeDraftMentionEntities(
	content: string,
	entities: readonly ChatMentionEntity[],
): ChatMentionEntity[] {
	const text = typeof content === "string" ? content : "";
	return mentionRanges(text, entities).map((entity) => ({
		offset: entity.offset,
		length: entity.length,
		userKey: entity.userKey,
	}));
}

function normalizeRecoveryDraftSource(
	source?: ChatRecoveryDraftSource,
): ChatRecoveryDraftSource {
	return source === "saved-draft" ? "saved-draft" : "anonymous";
}

export function hasEffectiveChatDraftText(
	draft: ChatDraft | null | undefined,
): boolean {
	if (!draft) return false;
	const content = typeof draft.content === "string" ? draft.content : "";
	if (content.trim().length > 0) return true;
	return (
		sanitizeDraftMentionEntities(content, draft.mentionEntities).length > 0
	);
}

export function areChatDraftsEquivalent(a: ChatDraft, b: ChatDraft): boolean {
	const aContent = typeof a.content === "string" ? a.content : "";
	const bContent = typeof b.content === "string" ? b.content : "";
	if (aContent !== bContent) return false;
	const aMentions = sanitizeDraftMentionEntities(aContent, a.mentionEntities);
	const bMentions = sanitizeDraftMentionEntities(bContent, b.mentionEntities);
	if (aMentions.length !== bMentions.length) return false;
	for (let i = 0; i < aMentions.length; i += 1) {
		const am = aMentions[i];
		const bm = bMentions[i];
		if (
			am.offset !== bm.offset ||
			am.length !== bm.length ||
			am.userKey !== bm.userKey
		) {
			return false;
		}
	}
	return true;
}

export function resolveSameRoomLoginDraftClaim(
	liveDraft: ChatDraft,
	savedDraft: ChatDraft | null,
): SameRoomLoginDraftClaimResolution {
	const savedContent =
		savedDraft && typeof savedDraft.content === "string"
			? savedDraft.content
			: "";
	const cleanSaved: ChatDraft | null = savedDraft
		? {
				content: savedContent,
				mentionEntities: sanitizeDraftMentionEntities(
					savedContent,
					savedDraft.mentionEntities,
				),
			}
		: null;
	if (!hasEffectiveChatDraftText(cleanSaved) || !cleanSaved) {
		return { kind: "claim-live" };
	}

	const liveContent =
		typeof liveDraft.content === "string" ? liveDraft.content : "";
	const cleanLive: ChatDraft = {
		content: liveContent,
		mentionEntities: sanitizeDraftMentionEntities(
			liveContent,
			liveDraft.mentionEntities,
		),
	};
	if (!hasEffectiveChatDraftText(cleanLive)) {
		return {
			kind: "load-saved-keep-attachments",
			savedDraft: cleanSaved,
		};
	}
	if (areChatDraftsEquivalent(cleanLive, cleanSaved)) {
		return { kind: "claim-live" };
	}
	return {
		kind: "preserve-both",
		savedDraft: cleanSaved,
	};
}

export function resolveSameRoomLoginDraftRecordClaim(
	liveDraft: ChatDraft,
	savedRecord: StoredRoomDraftRecord,
): SameRoomLoginDraftRecordPlan {
	const cleanSavedMain = normalizePreservedDraftForStorage(savedRecord.draft);
	const rawSavedPreserved = normalizePreservedDraftForStorage(
		savedRecord.preservedDraft,
	);
	const cleanSavedPreserved =
		cleanSavedMain &&
		rawSavedPreserved &&
		areChatDraftsEquivalent(cleanSavedMain, rawSavedPreserved)
			? null
			: rawSavedPreserved;

	const liveContent =
		typeof liveDraft.content === "string" ? liveDraft.content : "";
	const cleanLive: ChatDraft = {
		content: liveContent,
		mentionEntities: sanitizeDraftMentionEntities(
			liveContent,
			liveDraft.mentionEntities,
		),
	};

	if (!cleanSavedMain && !cleanSavedPreserved) {
		return {
			kind: "claim-live",
			nextMainDraft: cleanLive,
			nextPreservedDraft: null,
			extraRecoveryDrafts: [],
		};
	}

	if (!cleanSavedMain && cleanSavedPreserved) {
		const singlePlan = resolveSameRoomLoginDraftClaim(
			cleanLive,
			cleanSavedPreserved,
		);
		if (singlePlan.kind === "load-saved-keep-attachments") {
			return {
				kind: "load-saved-keep-attachments",
				loadedDraft: singlePlan.savedDraft,
				nextPreservedDraft: null,
				shouldRewriteStorage: true,
			};
		}
		if (singlePlan.kind === "claim-live") {
			return {
				kind: "claim-live",
				nextMainDraft: cleanLive,
				nextPreservedDraft: null,
				extraRecoveryDrafts: [],
			};
		}
		return {
			kind: "preserve-both",
			nextMainDraft: cleanLive,
			nextPreservedDraft: singlePlan.savedDraft,
			extraRecoveryDrafts: [],
		};
	}

	const mainDraft = cleanSavedMain as ChatDraft;
	if (!cleanSavedPreserved) {
		const singlePlan = resolveSameRoomLoginDraftClaim(cleanLive, mainDraft);
		if (singlePlan.kind === "load-saved-keep-attachments") {
			return {
				kind: "load-saved-keep-attachments",
				loadedDraft: singlePlan.savedDraft,
				nextPreservedDraft: null,
				shouldRewriteStorage: Boolean(savedRecord.preservedDraft),
			};
		}
		if (singlePlan.kind === "claim-live") {
			return {
				kind: "claim-live",
				nextMainDraft: cleanLive,
				nextPreservedDraft: null,
				extraRecoveryDrafts: [],
			};
		}
		return {
			kind: "preserve-both",
			nextMainDraft: cleanLive,
			nextPreservedDraft: singlePlan.savedDraft,
			extraRecoveryDrafts: [],
		};
	}

	if (!hasEffectiveChatDraftText(cleanLive)) {
		return {
			kind: "load-saved-keep-attachments",
			loadedDraft: mainDraft,
			nextPreservedDraft: cleanSavedPreserved,
			shouldRewriteStorage: false,
		};
	}
	if (areChatDraftsEquivalent(cleanLive, mainDraft)) {
		return {
			kind: "preserve-both",
			nextMainDraft: cleanLive,
			nextPreservedDraft: cleanSavedPreserved,
			extraRecoveryDrafts: [],
		};
	}
	if (areChatDraftsEquivalent(cleanLive, cleanSavedPreserved)) {
		return {
			kind: "preserve-both",
			nextMainDraft: cleanLive,
			nextPreservedDraft: mainDraft,
			extraRecoveryDrafts: [],
		};
	}
	return {
		kind: "preserve-both",
		nextMainDraft: cleanLive,
		nextPreservedDraft: mainDraft,
		extraRecoveryDrafts: [cleanSavedPreserved],
	};
}

export function shouldClearPreservedDraftAfterSend(
	rawSentDraft: ChatDraft,
	trimmedSentDraft: ChatDraft,
	preservedDraft: ChatDraft | null,
): boolean {
	if (!preservedDraft || !hasEffectiveChatDraftText(preservedDraft)) {
		return false;
	}
	if (
		areChatDraftsEquivalent(rawSentDraft, preservedDraft) ||
		areChatDraftsEquivalent(trimmedSentDraft, preservedDraft)
	) {
		return true;
	}
	return areChatDraftsEquivalent(
		trimmedSentDraft,
		trimChatDraft(preservedDraft),
	);
}

function cloneAnonymousRecoveryEntry(
	entry: AnonymousCrossScopeRecoveryEntry,
): AnonymousCrossScopeRecoveryEntry {
	return {
		...entry,
		source: normalizeRecoveryDraftSource(entry.source),
		mentionEntities: sanitizeDraftMentionEntities(
			entry.content,
			entry.mentionEntities,
		),
	};
}

function buildAnonymousRecoveryContextKey(
	ownerKey: string,
	roomId: string,
	threadUid = "",
): string | null {
	const normalizedOwner = normalizeChatDraftOwnerKey(ownerKey);
	const normalizedRoom = (roomId || "").trim();
	const normalizedThread = (threadUid || "").trim();
	if (!normalizedRoom) return null;
	return JSON.stringify([normalizedOwner, normalizedRoom, normalizedThread]);
}

interface StoredAnonymousRecoveryRecord {
	id: string;
	contextKey: string;
	entry: AnonymousCrossScopeRecoveryEntry;
	seq: number;
}

function isStoredRecoveryRecordNewer(
	candidate: StoredAnonymousRecoveryRecord,
	baseline: StoredAnonymousRecoveryRecord,
): boolean {
	if (candidate.entry.stashedAt !== baseline.entry.stashedAt) {
		return candidate.entry.stashedAt > baseline.entry.stashedAt;
	}
	return candidate.seq > baseline.seq;
}

/**
 * 纯内存短期匿名跨房/跨线程与同房旧稿冲突恢复槽（严禁触碰 localStorage / sessionStorage）：
 * - 支持当前页面匿名会话槽位（sessionOwnerKey === ""）与已登录账号槽位，按
 *   (sessionOwnerKey, originRoomId, originThreadUid) 严格隔离，绝不跨账号、跨房或跨线程泄露；
 * - 支持同上下文多来源共存（"anonymous" 与 "saved-draft" 互不静默覆盖，并可按 entryId 逐条释放），
 *   内容与清洗后 @mention 完全等价时幂等去重、不制造重复条目；
 * - 仅保存未提交文字与经 mentionRanges 合法裁剪的 @mention 实体，绝不携带附件；
 * - 首登时通过 claimAnonymousEntriesForOwner 将 "" 槽认领迁移至首个登录账号；
 * - 随 ChatSessionStore 生灭，登出、切号时同时清空原账号与 "" 未认领槽，离页销毁时立即清零。
 */
export function createAnonymousRecoveryStore(): AnonymousRecoveryStore {
	const records = new Map<string, StoredAnonymousRecoveryRecord>();
	let mutationSeq = 0;
	let entryIdSeq = 0;

	return {
		stash(
			input: AnonymousCrossScopeRecoveryInput,
		): AnonymousCrossScopeRecoveryEntry | null {
			const normalizedOwner = normalizeChatDraftOwnerKey(input.sessionOwnerKey);
			const normalizedRoom = (input.originRoomId || "").trim();
			const normalizedThread = (input.originThreadUid || "").trim();
			const source = normalizeRecoveryDraftSource(input.source);
			const preserveExisting = Boolean(input.preserveExisting);
			const sanitizedMentions = sanitizeDraftMentionEntities(
				input.content,
				input.mentionEntities,
			);
			if (
				!normalizedRoom ||
				!hasEffectiveChatDraftText({
					content: input.content,
					mentionEntities: sanitizedMentions,
				})
			) {
				return null;
			}
			const contextKey = buildAnonymousRecoveryContextKey(
				normalizedOwner,
				normalizedRoom,
				normalizedThread,
			);
			if (!contextKey) return null;

			const stashedAt =
				typeof input.stashedAt === "number" && Number.isFinite(input.stashedAt)
					? input.stashedAt
					: Date.now();
			const incomingDraft: ChatDraft = {
				content: input.content,
				mentionEntities: sanitizedMentions,
			};
			const existingInContext = Array.from(records.values()).filter(
				(record) => record.contextKey === contextKey,
			);

			// 同上下文等价草稿幂等去重，绝不制造重复条目，且不降级已有 saved-draft 保护标记
			const equivalentRecord = existingInContext.find((record) =>
				areChatDraftsEquivalent(record.entry, incomingDraft),
			);
			if (equivalentRecord) {
				const mergedSource: ChatRecoveryDraftSource =
					equivalentRecord.entry.source === "saved-draft" ||
					source === "saved-draft"
						? "saved-draft"
						: "anonymous";
				if (mergedSource === "saved-draft") {
					for (const other of existingInContext) {
						if (
							other.id !== equivalentRecord.id &&
							normalizeRecoveryDraftSource(other.entry.source) === "saved-draft"
						) {
							records.delete(other.id);
						}
					}
				}
				mutationSeq += 1;
				const updated: AnonymousCrossScopeRecoveryEntry = {
					entryId: equivalentRecord.id,
					content: input.content,
					mentionEntities: sanitizedMentions,
					originRoomId: normalizedRoom,
					originThreadUid: normalizedThread,
					sessionOwnerKey: normalizedOwner,
					stashedAt: Math.max(equivalentRecord.entry.stashedAt, stashedAt),
					source: mergedSource,
				};
				records.delete(equivalentRecord.id);
				records.set(equivalentRecord.id, {
					id: equivalentRecord.id,
					contextKey,
					entry: updated,
					seq: mutationSeq,
				});
				return cloneAnonymousRecoveryEntry(updated);
			}

			if (source === "saved-draft") {
				// 同上下文至多保留一份最新 saved-draft，绝不静默覆盖较早的 anonymous 待恢复项
				for (const record of existingInContext) {
					if (
						normalizeRecoveryDraftSource(record.entry.source) === "saved-draft"
					) {
						records.delete(record.id);
					}
				}
			} else if (!preserveExisting) {
				// 默认按同来源更新最新匿名暂存，绝不覆盖同上下文的 saved-draft 冲突条目
				for (const record of existingInContext) {
					if (
						normalizeRecoveryDraftSource(record.entry.source) === "anonymous"
					) {
						records.delete(record.id);
					}
				}
			}

			entryIdSeq += 1;
			mutationSeq += 1;
			const id = `rec_${entryIdSeq}`;
			const stored: AnonymousCrossScopeRecoveryEntry = {
				entryId: id,
				content: input.content,
				mentionEntities: sanitizedMentions,
				originRoomId: normalizedRoom,
				originThreadUid: normalizedThread,
				sessionOwnerKey: normalizedOwner,
				stashedAt,
				source,
			};
			records.set(id, { id, contextKey, entry: stored, seq: mutationSeq });
			return cloneAnonymousRecoveryEntry(stored);
		},

		getForSession(ownerKey: string): AnonymousCrossScopeRecoveryEntry | null {
			const normalizedOwner = normalizeChatDraftOwnerKey(ownerKey);
			let latest: StoredAnonymousRecoveryRecord | null = null;
			for (const record of records.values()) {
				if (record.entry.sessionOwnerKey !== normalizedOwner) continue;
				if (!latest || isStoredRecoveryRecordNewer(record, latest)) {
					latest = record;
				}
			}
			return latest ? cloneAnonymousRecoveryEntry(latest.entry) : null;
		},

		findMatchingContext(
			ownerKey: string,
			roomId: string,
			threadUid = "",
			source?: ChatRecoveryDraftSource,
		): AnonymousCrossScopeRecoveryEntry | null {
			const normalizedOwner = normalizeChatDraftOwnerKey(ownerKey);
			const normalizedRoom = (roomId || "").trim();
			const normalizedThread = (threadUid || "").trim();
			const contextKey = buildAnonymousRecoveryContextKey(
				normalizedOwner,
				normalizedRoom,
				normalizedThread,
			);
			if (!contextKey) return null;
			let latest: StoredAnonymousRecoveryRecord | null = null;
			for (const record of records.values()) {
				if (
					record.contextKey !== contextKey ||
					record.entry.sessionOwnerKey !== normalizedOwner ||
					record.entry.originRoomId !== normalizedRoom ||
					record.entry.originThreadUid !== normalizedThread
				) {
					continue;
				}
				if (
					source !== undefined &&
					normalizeRecoveryDraftSource(record.entry.source) !== source
				) {
					continue;
				}
				if (!latest || isStoredRecoveryRecordNewer(record, latest)) {
					latest = record;
				}
			}
			return latest ? cloneAnonymousRecoveryEntry(latest.entry) : null;
		},

		hasContextSource(
			ownerKey: string,
			roomId: string,
			threadUid: string,
			source: ChatRecoveryDraftSource,
		): boolean {
			const contextKey = buildAnonymousRecoveryContextKey(
				ownerKey,
				roomId,
				threadUid,
			);
			if (!contextKey) return false;
			for (const record of records.values()) {
				if (
					record.contextKey === contextKey &&
					normalizeRecoveryDraftSource(record.entry.source) === source
				) {
					return true;
				}
			}
			return false;
		},

		claimAnonymousEntriesForOwner(nextOwnerKey: string): number {
			const normalizedNextOwner = normalizeChatDraftOwnerKey(nextOwnerKey);
			if (!normalizedNextOwner) return 0;
			const preExistingOwnerIds = new Set<string>();
			for (const record of records.values()) {
				if (record.entry.sessionOwnerKey === normalizedNextOwner) {
					preExistingOwnerIds.add(record.id);
				}
			}
			let claimedCount = 0;
			for (const record of Array.from(records.values())) {
				if (record.entry.sessionOwnerKey !== "") continue;
				records.delete(record.id);
				const targetContextKey = buildAnonymousRecoveryContextKey(
					normalizedNextOwner,
					record.entry.originRoomId,
					record.entry.originThreadUid,
				);
				if (!targetContextKey) continue;
				const recordSource = normalizeRecoveryDraftSource(record.entry.source);
				const existingInTarget = Array.from(records.values()).filter(
					(item) => item.contextKey === targetContextKey,
				);

				// 目标上下文已有等价草稿时幂等去重，且绝不降级已有 saved-draft 标记
				const equivalentExisting = existingInTarget.find((item) =>
					areChatDraftsEquivalent(item.entry, record.entry),
				);
				if (equivalentExisting) {
					if (isStoredRecoveryRecordNewer(record, equivalentExisting)) {
						const mergedSource: ChatRecoveryDraftSource =
							equivalentExisting.entry.source === "saved-draft" ||
							recordSource === "saved-draft"
								? "saved-draft"
								: "anonymous";
						const updatedEntry: AnonymousCrossScopeRecoveryEntry = {
							...cloneAnonymousRecoveryEntry(equivalentExisting.entry),
							entryId: equivalentExisting.id,
							stashedAt: record.entry.stashedAt,
							source: mergedSource,
						};
						records.delete(equivalentExisting.id);
						records.set(equivalentExisting.id, {
							id: equivalentExisting.id,
							contextKey: targetContextKey,
							entry: updatedEntry,
							seq: Math.max(equivalentExisting.seq, record.seq),
						});
					}
					continue;
				}

				// 仅与认领前已属于目标账号的同来源条目比较新旧，绝不误伤或覆盖不同来源（saved-draft）条目
				const sameSourcePreExisting = existingInTarget.filter(
					(item) =>
						preExistingOwnerIds.has(item.id) &&
						normalizeRecoveryDraftSource(item.entry.source) === recordSource,
				);
				if (
					sameSourcePreExisting.some((item) =>
						isStoredRecoveryRecordNewer(item, record),
					)
				) {
					continue;
				}
				for (const older of sameSourcePreExisting) {
					records.delete(older.id);
				}

				const migratedEntry: AnonymousCrossScopeRecoveryEntry = {
					...cloneAnonymousRecoveryEntry(record.entry),
					entryId: record.id,
					sessionOwnerKey: normalizedNextOwner,
					source: recordSource,
				};
				records.set(record.id, {
					id: record.id,
					contextKey: targetContextKey,
					entry: migratedEntry,
					seq: record.seq,
				});
				claimedCount += 1;
			}
			return claimedCount;
		},

		clearEntry(entryId: string): boolean {
			if (!entryId) return false;
			return records.delete(entryId);
		},

		clearContext(
			ownerKey: string,
			roomId: string,
			threadUid = "",
			options?: ClearAnonymousRecoveryOptions,
		): boolean {
			const contextKey = buildAnonymousRecoveryContextKey(
				ownerKey,
				roomId,
				threadUid,
			);
			if (!contextKey) return false;
			let removed = 0;
			if (options?.entryId) {
				const target = records.get(options.entryId);
				if (
					target &&
					target.contextKey === contextKey &&
					(!options.source ||
						normalizeRecoveryDraftSource(target.entry.source) ===
							options.source)
				) {
					records.delete(target.id);
					removed += 1;
				}
				return removed > 0;
			}
			for (const record of Array.from(records.values())) {
				if (record.contextKey !== contextKey) continue;
				if (
					options?.source &&
					normalizeRecoveryDraftSource(record.entry.source) !== options.source
				) {
					continue;
				}
				records.delete(record.id);
				removed += 1;
			}
			return removed > 0;
		},

		clearForOwner(ownerKey: string): boolean {
			const normalizedOwner = normalizeChatDraftOwnerKey(ownerKey);
			let removed = 0;
			for (const record of Array.from(records.values())) {
				if (
					record.entry.sessionOwnerKey === normalizedOwner ||
					record.entry.sessionOwnerKey === ""
				) {
					records.delete(record.id);
					removed += 1;
				}
			}
			return removed > 0;
		},

		clearAll(): boolean {
			if (records.size === 0) return false;
			records.clear();
			return true;
		},

		get size(): number {
			return records.size;
		},
	};
}

/**
 * 将暂存的匿名恢复草稿合并回原房间/原线程输入框（闭合 K06 + D-5 + P2-1）：
 * - 先对现有草稿与恢复草稿分别执行 mentionRanges 合法边界裁剪与去重叠，杜绝越界/负偏移实体污染；
 * - 原输入框为空时直接整段恢复（mode: "restore"）；
 * - 原输入框已有内容时以 "\n" 追加至末尾（mode: "append"），并将恢复稿中全部合法 @mention 实体的
 *   offset 精确平移 +(existingDraft.content.length + 1)，绝不覆盖已有稿且胶囊零错位。
 */
export function mergeRecoveryDraftWithExisting(
	existingDraft: ChatDraft,
	recoveredDraft: ChatDraft,
): MergeRecoveryDraftResult {
	const existingContent =
		typeof existingDraft.content === "string" ? existingDraft.content : "";
	const recoveredContent =
		typeof recoveredDraft.content === "string" ? recoveredDraft.content : "";
	const existingEntities = sanitizeDraftMentionEntities(
		existingContent,
		existingDraft.mentionEntities,
	);
	const recoveredEntities = sanitizeDraftMentionEntities(
		recoveredContent,
		recoveredDraft.mentionEntities,
	);
	const isExistingEmpty =
		!existingContent.trim() && existingEntities.length === 0;
	if (isExistingEmpty) {
		return {
			mode: "restore",
			draft: {
				content: recoveredContent,
				mentionEntities: recoveredEntities,
			},
		};
	}
	const offsetShift = existingContent.length + 1;
	const shiftedRecoveredEntities = recoveredEntities.map((entity) => ({
		...entity,
		offset: entity.offset + offsetShift,
	}));
	return {
		mode: "append",
		draft: {
			content: `${existingContent}\n${recoveredContent}`,
			mentionEntities: [...existingEntities, ...shiftedRecoveredEntities],
		},
	};
}

/**
 * 裁决单个 ChatComposer 实例应否展示跨房/跨线程匿名恢复条或同房已保存旧稿恢复条（闭合 R-C04-B2B-B P1-1、R05-05、B2B-B-R2 P2-1 与 R06 C）：
 * - 同步支持匿名会话槽位（activeUserKey === "" 仅匹配 sessionOwnerKey === ""）与已登录账号槽位；
 * - 保证任意布局象限（none / split / center / modal × chat / stats）在至少有一个输入框可见时，
 *   同一条恢复项严格只由唯一可见输入框承接（零重复、零漏渲染、零隐藏 DOM 残留 role="status"）；
 * - 桌面 `split` 分栏下，若主频道与当前打开线程各自存在匹配本原上下文的独立恢复项（双原上下文共存），
 *   则主输入框与线程输入框各自展示所属原上下文的恢复条；当仅存在单条恢复项或非原上下文兜底提示时，
 *   由原上下文一侧独家展示（否则归可见主输入框，主框不可见时归可见线程框）；
 * - 分栏下仅当 !activeThreadComposerContext（首帧未挂载）时降级匹配 fallbackActiveThreadCandidates，
 *   彻底消除反向 Matrix `$eventId` 别名导致的 0 条提示条竞态。
 */
export function resolveComposerAnonymousRecoveryBanner(
	input: ResolveComposerAnonymousRecoveryBannerInput,
): ResolvedComposerAnonymousRecoveryBanner | null {
	const ownerKey = normalizeChatDraftOwnerKey(input.activeUserKey);

	const validMatching =
		input.matchingEntry &&
		normalizeChatDraftOwnerKey(input.matchingEntry.sessionOwnerKey) === ownerKey
			? input.matchingEntry
			: null;
	const validSession =
		input.sessionEntry &&
		normalizeChatDraftOwnerKey(input.sessionEntry.sessionOwnerKey) === ownerKey
			? input.sessionEntry
			: null;

	const isMainComposerVisible =
		input.centerViewMode === "chat" &&
		input.inspectorPlacement !== "center" &&
		input.inspectorPlacement !== "modal";

	if (input.isThreadMode) {
		if (validMatching) {
			return { entry: validMatching, isOriginContext: true };
		}
		if (!validSession) return null;
		// 只要主输入框可见，非原上下文提示统一归主输入框承载（闭合路径 A 与路径 B）
		if (isMainComposerVisible) return null;
		return { entry: validSession, isOriginContext: false };
	}

	// 主输入框在 stats / center 侧栏 / modal 线程遮蔽时处于隐藏或背景态，交由可见线程输入框承接
	if (!isMainComposerVisible) return null;
	if (validMatching) {
		return { entry: validMatching, isOriginContext: true };
	}
	if (!validSession) return null;

	// 分栏下若可见线程输入框正匹配该暂存的原上下文，由线程侧独家展示；
	// 仅在首帧尚未注册 activeThreadComposerContext 时降级使用 fallbackActiveThreadCandidates，
	// 避免已挂载线程的规范 msgUid 与旧 Matrix $eventId 别名反向失配时双方同时返回 null（B2B-B-R2 P2-1）。
	if (input.inspectorPlacement === "split" && validSession.originThreadUid) {
		const matchesThreadContext = (
			ctx: ComposerThreadContextSnapshot | null | undefined,
		): boolean =>
			Boolean(
				ctx &&
					(ctx.roomId || "").trim() === validSession.originRoomId &&
					(ctx.threadRootUid || "").trim() === validSession.originThreadUid,
			);
		const hasActiveThreadContext = Boolean(
			input.activeThreadComposerContext &&
				(input.activeThreadComposerContext.roomId || "").trim() &&
				(input.activeThreadComposerContext.threadRootUid || "").trim(),
		);
		const threadOwnsOrigin = hasActiveThreadContext
			? matchesThreadContext(input.activeThreadComposerContext)
			: Boolean(
					input.fallbackActiveThreadCandidates?.some((candidate) =>
						matchesThreadContext(candidate),
					),
				);
		if (threadOwnsOrigin) {
			return null;
		}
	}

	return { entry: validSession, isOriginContext: false };
}
