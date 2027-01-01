import type { ChatDraft } from "../chatMentions";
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

export function parseStoredChatDraft(raw: string | null): ChatDraft | null {
	if (!raw?.trim()) return null;
	try {
		const parsed = JSON.parse(raw) as Record<string, unknown>;
		if (
			parsed?.version === 2 &&
			typeof parsed.content === "string" &&
			Array.isArray(parsed.mentionEntities)
		) {
			return {
				content: parsed.content,
				mentionEntities: parsed.mentionEntities.filter(isValidMentionEntity),
			};
		}
	} catch {
		// Fall through to legacy plain-text value stored under scoped key.
	}
	return { content: raw, mentionEntities: [] };
}

export function readScopedRoomDraft(
	userKey: string,
	roomId: string,
	storage?: ChatDraftStorageLike | null,
): ChatDraft | null {
	if (!roomId) return null;
	const key = buildRoomDraftStorageKey(userKey, roomId);
	if (!key) return null;
	const targetStorage =
		storage === undefined ? resolveDefaultStorage() : storage;
	if (!targetStorage) return null;
	try {
		return parseStoredChatDraft(targetStorage.getItem(key));
	} catch {
		return null;
	}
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
		if (!draft.content.trim() && draft.mentionEntities.length === 0) {
			targetStorage.removeItem(key);
		} else {
			targetStorage.setItem(key, JSON.stringify({ version: 2, ...draft }));
		}
		return true;
	} catch {
		return false;
	}
}

export function clearScopedRoomDraft(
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
		targetStorage.removeItem(key);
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
