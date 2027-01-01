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
		if (options.hasUnsavedComposerContent) {
			return { kind: "login-preserve-and-claim", scope: normalizedNext };
		}
		if (options.isEditing) {
			return { kind: "noop" };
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
