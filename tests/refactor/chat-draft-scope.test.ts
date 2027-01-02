import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import vm from "node:vm";
import { compileModule } from "svelte/compiler";
import * as svelteClient from "svelte/internal/client";
import ts from "typescript";
import {
	getDefaultChatAppearance,
	getStoredMusicNoticesEnabled,
	loadChatAppearanceSettings,
	saveChatAppearanceSettings,
	setStoredMusicNoticesEnabled,
} from "../../src/components/pages/chat/chatAppearance";
import { mentionRanges } from "../../src/components/pages/chat/chatMentions";
import {
	DEFAULT_CHAT_LAYOUT_PRESET,
	DEFAULT_CHAT_THEME_PRESET,
	readStoredChatLayoutPreset,
	readStoredChatThemePreset,
	writeChatLayoutPreset,
	writeChatThemePreset,
} from "../../src/components/pages/chat/chatPreferences";
import {
	advanceTextDraftRevision,
	assertAttachmentsMatchScope,
	buildActiveAttachmentScopeTag,
	buildChatDraftTextSignature,
	buildComposerScopeKey,
	buildRoomDraftStorageKey,
	buildThreadScopeKey,
	type ChatComposerMutationSnapshot,
	type ChatComposerScope,
	type ChatDraftStorageLike,
	classifyAccountTransition,
	clearScopedRoomDraft,
	createAnonymousRecoveryStore,
	createPendingAttachmentLocalId,
	createScopedAttachmentCache,
	createTextDraftRevisionState,
	hasComposerDraftContent,
	type InflightSendBatch,
	isComposerMutationSnapshotCurrent,
	mergeRecoveryDraftWithExisting,
	normalizeChatDraftOwnerKey,
	type PendingAttachmentEntry,
	purgeAllOwnerScopedCaches,
	purgeOwnedEntriesFromMap,
	readScopedRoomDraft,
	reconcilePostSendComposerState,
	registerOwnerScopedCleanup,
	resolveComposerAnonymousRecoveryBanner,
	resolveComposerScopeTransition,
	resolveThreadReplyScopeTransition,
	shouldCancelInflightSendBatch,
	shouldClearDraftAfterSend,
	syncTextDraftSignatureWithoutBump,
	validateInflightSendBatch,
	writeScopedRoomDraft,
} from "../../src/components/pages/chat/window/chatDraftScope";
import { replaceCommittedPageUrl } from "../../src/core/selectionStore";
import { resetSessionStorageFallback } from "../../src/utils/setting-utils";

const ROOT_DIR = path.resolve(import.meta.dirname, "../..");

function createMemoryStorage(
	initial?: Record<string, string>,
): ChatDraftStorageLike & {
	data: Map<string, string>;
	removedKeys: string[];
	readKeys: string[];
} {
	const data = new Map<string, string>(Object.entries(initial ?? {}));
	const removedKeys: string[] = [];
	const readKeys: string[] = [];
	return {
		data,
		removedKeys,
		readKeys,
		getItem(key: string): string | null {
			readKeys.push(key);
			return data.has(key) ? (data.get(key) ?? null) : null;
		},
		setItem(key: string, value: string): void {
			data.set(key, value);
		},
		removeItem(key: string): void {
			removedKeys.push(key);
			data.delete(key);
		},
	};
}

describe("P1-02: Chat Account Draft Scoping, Transitions & Async Upload Guards", () => {
	it("normalizes userKey and builds account-scoped storage and thread keys without legacy key collisions", () => {
		assert.equal(normalizeChatDraftOwnerKey("  waline:42  "), "waline:42");
		assert.equal(normalizeChatDraftOwnerKey("   "), "");
		assert.equal(normalizeChatDraftOwnerKey(null), "");
		assert.equal(normalizeChatDraftOwnerKey(undefined), "");

		assert.equal(buildRoomDraftStorageKey("", "chat"), null);
		assert.equal(
			buildRoomDraftStorageKey("waline:42", "chat"),
			"chat_input_draft:u:waline%3A42:chat",
		);
		assert.equal(
			buildRoomDraftStorageKey("guest:abc", ""),
			"chat_input_draft:u:guest%3Aabc:chat",
		);

		assert.equal(buildThreadScopeKey("", "chat", "m_1"), null);
		assert.equal(buildThreadScopeKey("waline:42", "chat", ""), null);
		assert.equal(
			buildThreadScopeKey("waline:42", "chat", "m_root"),
			"u:waline:42|chat|m_root",
		);
	});

	it('preserves typed draft and claims ownership on "" -> userA login transition', () => {
		const storage = createMemoryStorage();
		// userA previously had an older saved draft in localStorage
		writeScopedRoomDraft(
			"waline:userA",
			"chat",
			{ content: "旧草稿", mentionEntities: [] },
			storage,
		);

		const prevScope: ChatComposerScope = {
			ownerKey: "",
			roomId: "chat",
			threadUid: "",
		};
		const nextScope: ChatComposerScope = {
			ownerKey: "waline:userA",
			roomId: "chat",
			threadUid: "",
		};

		const liveDraft = { content: "未登录时刚手打的消息", mentionEntities: [] };
		const action = resolveComposerScopeTransition(prevScope, nextScope, {
			hasUnsavedComposerContent: hasComposerDraftContent(liveDraft, 0),
			isEditing: false,
		});

		assert.deepEqual(action, {
			kind: "login-preserve-and-claim",
			scope: nextScope,
		});

		// Claiming writes the hand-typed draft under userA's scoped storage key
		writeScopedRoomDraft(
			action.scope.ownerKey,
			action.scope.roomId,
			liveDraft,
			storage,
		);
		assert.deepEqual(readScopedRoomDraft("waline:userA", "chat", storage), {
			content: "未登录时刚手打的消息",
			mentionEntities: [],
		});
	});

	it('loads existing saved draft when composer is empty on "" -> userA login transition', () => {
		const storage = createMemoryStorage();
		writeScopedRoomDraft(
			"waline:userA",
			"chat",
			{ content: "userA 历史草稿", mentionEntities: [] },
			storage,
		);

		const action = resolveComposerScopeTransition(
			{ ownerKey: "", roomId: "chat", threadUid: "" },
			{ ownerKey: "waline:userA", roomId: "chat", threadUid: "" },
			{
				hasUnsavedComposerContent: hasComposerDraftContent(
					{ content: "   ", mentionEntities: [] },
					0,
				),
				isEditing: false,
			},
		);

		assert.deepEqual(action, {
			kind: "login-load-saved",
			scope: { ownerKey: "waline:userA", roomId: "chat", threadUid: "" },
		});
		assert.deepEqual(readScopedRoomDraft("waline:userA", "chat", storage), {
			content: "userA 历史草稿",
			mentionEntities: [],
		});
	});

	it('clears composer state and purges owned thread caches on userA -> "" logout transition', () => {
		assert.equal(classifyAccountTransition("waline:userA", ""), "logout");

		const threadDraftMap = new Map<string, string>([
			["u:waline:userA|chat|t1", "A thread 1"],
			["u:waline:userA|interconnect|t2", "A thread 2"],
			["u:waline:userA2|chat|t1", "A2 thread 1"],
		]);
		const threadReplyMap = new Map<string, string>([
			["u:waline:userA|chat|t1", "reply-to-msg-1"],
			["u:waline:userB|chat|t1", "reply-to-msg-2"],
		]);

		const unregisterDraft = registerOwnerScopedCleanup((owner) => {
			purgeOwnedEntriesFromMap(threadDraftMap, owner);
		});
		const unregisterReply = registerOwnerScopedCleanup((owner) => {
			purgeOwnedEntriesFromMap(threadReplyMap, owner);
		});

		try {
			const action = resolveComposerScopeTransition(
				{ ownerKey: "waline:userA", roomId: "chat", threadUid: "" },
				{ ownerKey: "", roomId: "chat", threadUid: "" },
				{ hasUnsavedComposerContent: true, isEditing: false },
			);

			assert.deepEqual(action, {
				kind: "account-clear",
				prevOwnerKey: "waline:userA",
				nextScope: { ownerKey: "", roomId: "chat", threadUid: "" },
				shouldLoadNext: false,
			});

			purgeAllOwnerScopedCaches(action.prevOwnerKey);

			assert.equal(threadDraftMap.has("u:waline:userA|chat|t1"), false);
			assert.equal(threadDraftMap.has("u:waline:userA|interconnect|t2"), false);
			// Prefix boundary must NOT touch similar userKey "waline:userA2"
			assert.equal(
				threadDraftMap.get("u:waline:userA2|chat|t1"),
				"A2 thread 1",
			);
			assert.equal(threadReplyMap.has("u:waline:userA|chat|t1"), false);
			assert.equal(
				threadReplyMap.get("u:waline:userB|chat|t1"),
				"reply-to-msg-2",
			);
		} finally {
			unregisterDraft();
			unregisterReply();
		}
	});

	it("isolates room and thread drafts with zero leakage across userA -> userB switch", () => {
		const storage = createMemoryStorage();
		writeScopedRoomDraft(
			"waline:userA",
			"chat",
			{ content: "仅 A 可见的私密草稿", mentionEntities: [] },
			storage,
		);
		writeScopedRoomDraft(
			"waline:userB",
			"chat",
			{ content: "B 自己的草稿", mentionEntities: [] },
			storage,
		);

		const action = resolveComposerScopeTransition(
			{ ownerKey: "waline:userA", roomId: "chat", threadUid: "" },
			{ ownerKey: "waline:userB", roomId: "chat", threadUid: "" },
			{ hasUnsavedComposerContent: true, isEditing: false },
		);

		assert.deepEqual(action, {
			kind: "account-clear",
			prevOwnerKey: "waline:userA",
			nextScope: { ownerKey: "waline:userB", roomId: "chat", threadUid: "" },
			shouldLoadNext: true,
		});

		// userB loads only userB's draft and never sees userA's draft
		assert.deepEqual(readScopedRoomDraft("waline:userB", "chat", storage), {
			content: "B 自己的草稿",
			mentionEntities: [],
		});
		// A userC with no draft gets null (empty composer), never userA's draft
		assert.equal(readScopedRoomDraft("waline:userC", "chat", storage), null);
	});

	it("preserves room and thread drafts for the same account across page leave and return", () => {
		const storage = createMemoryStorage();
		const threadDraftMap = new Map<string, string>();

		writeScopedRoomDraft(
			"waline:userA",
			"chat",
			{ content: "离页前未发完的房间草稿", mentionEntities: [] },
			storage,
		);
		const threadKey = buildThreadScopeKey("waline:userA", "chat", "m_root_1");
		assert.ok(threadKey);
		threadDraftMap.set(threadKey, "离页前未发完的线程草稿");

		// Simulate same-account navigation away (unmount only bumps epoch, never purges storage or map)
		const beforeLeaveEpoch = 1;
		const afterLeaveEpoch = beforeLeaveEpoch + 1;
		assert.notEqual(beforeLeaveEpoch, afterLeaveEpoch);

		// Simulate remount on returning to /chat/ with same logged-in userA
		const remountAction = resolveComposerScopeTransition(
			null,
			{ ownerKey: "waline:userA", roomId: "chat", threadUid: "" },
			{ hasUnsavedComposerContent: false, isEditing: false },
		);
		assert.deepEqual(remountAction, {
			kind: "initial-load",
			scope: { ownerKey: "waline:userA", roomId: "chat", threadUid: "" },
		});
		assert.deepEqual(readScopedRoomDraft("waline:userA", "chat", storage), {
			content: "离页前未发完的房间草稿",
			mentionEntities: [],
		});
		assert.equal(threadDraftMap.get(threadKey), "离页前未发完的线程草稿");
	});

	it("never reads or deletes legacy unscoped chat_input_draft:<roomId> storage entries", () => {
		const storage = createMemoryStorage({
			"chat_input_draft:chat": JSON.stringify({
				version: 2,
				content: "旧无归属草稿数据",
				mentionEntities: [],
			}),
			"chat_input_draft:interconnect": "legacy raw text",
		});

		// Unauthenticated read/write/clear must be complete no-ops
		assert.equal(readScopedRoomDraft("", "chat", storage), null);
		assert.equal(
			writeScopedRoomDraft(
				"",
				"chat",
				{ content: "anon", mentionEntities: [] },
				storage,
			),
			false,
		);
		assert.equal(clearScopedRoomDraft("", "chat", storage), false);

		// Logged-in user must not receive legacy unscoped draft
		assert.equal(readScopedRoomDraft("waline:userA", "chat", storage), null);

		// Writing and clearing userA's scoped draft must never delete legacy unscoped keys
		writeScopedRoomDraft(
			"waline:userA",
			"chat",
			{ content: "A 的新草稿", mentionEntities: [] },
			storage,
		);
		clearScopedRoomDraft("waline:userA", "chat", storage);

		assert.equal(storage.readKeys.includes("chat_input_draft:chat"), false);
		assert.equal(storage.removedKeys.includes("chat_input_draft:chat"), false);
		assert.equal(
			storage.removedKeys.includes("chat_input_draft:interconnect"),
			false,
		);
		assert.ok(storage.data.has("chat_input_draft:chat"));
		assert.equal(
			storage.data.get("chat_input_draft:interconnect"),
			"legacy raw text",
		);
	});

	it("rejects stale async upload/send snapshots when epoch, owner, room, or thread changes", () => {
		const base: ChatComposerMutationSnapshot = {
			epoch: 3,
			ownerKey: "waline:userA",
			roomId: "chat",
			threadUid: "m_1",
		};

		assert.equal(isComposerMutationSnapshotCurrent(base, { ...base }), true);
		assert.equal(
			isComposerMutationSnapshotCurrent(base, { ...base, epoch: 4 }),
			false,
		);
		assert.equal(
			isComposerMutationSnapshotCurrent(base, {
				...base,
				ownerKey: "waline:userB",
			}),
			false,
		);
		assert.equal(
			isComposerMutationSnapshotCurrent(base, { ...base, ownerKey: "" }),
			false,
		);
		assert.equal(
			isComposerMutationSnapshotCurrent(base, {
				...base,
				roomId: "interconnect",
			}),
			false,
		);
		assert.equal(
			isComposerMutationSnapshotCurrent(base, { ...base, threadUid: "m_2" }),
			false,
		);
	});

	it("keeps draft intact when sendMessage returns false and clears only on true with matching snapshot", () => {
		const storage = createMemoryStorage();
		writeScopedRoomDraft(
			"waline:userA",
			"chat",
			{ content: "断网时尝试发送的草稿", mentionEntities: [] },
			storage,
		);

		const snap: ChatComposerMutationSnapshot = {
			epoch: 5,
			ownerKey: "waline:userA",
			roomId: "chat",
			threadUid: "",
		};

		// sendMessage === false must NOT clear draft
		assert.equal(shouldClearDraftAfterSend(false, snap, { ...snap }), false);
		assert.deepEqual(readScopedRoomDraft("waline:userA", "chat", storage), {
			content: "断网时尝试发送的草稿",
			mentionEntities: [],
		});

		// Stale epoch must NOT clear draft even if sendAccepted is true
		assert.equal(
			shouldClearDraftAfterSend(true, snap, { ...snap, epoch: 6 }),
			false,
		);

		// Matching snapshot with sendMessage === true clears scoped draft
		assert.equal(shouldClearDraftAfterSend(true, snap, { ...snap }), true);
		clearScopedRoomDraft(snap.ownerKey, snap.roomId, storage);
		assert.equal(readScopedRoomDraft("waline:userA", "chat", storage), null);
	});

	it("preserves parent-restored userB thread reply target when switching userA -> userB in an open thread (R-C01-B1 #6)", () => {
		const userAReply = { msgUid: "msg-a-target" };
		const userBReply = { msgUid: "msg-b-target" };
		const keyA = buildThreadScopeKey("waline:userA", "chat", "t1");
		const keyB = buildThreadScopeKey("waline:userB", "chat", "t1");
		assert.ok(keyA && keyB);

		const threadReplyTargetCache = new Map<string, { msgUid: string } | null>([
			[keyA, userAReply],
			[keyB, userBReply],
		]);
		const threadComposerDrafts = new Map<string, string>([
			[keyA, "A 的线程草稿"],
			[keyB, "B 的线程草稿"],
		]);

		const unregisterReply = registerOwnerScopedCleanup((owner) => {
			purgeOwnedEntriesFromMap(threadReplyTargetCache, owner);
		});
		const unregisterDraft = registerOwnerScopedCleanup((owner) => {
			purgeOwnedEntriesFromMap(threadComposerDrafts, owner);
		});

		try {
			// Step 1: Parent ChatThreadView $effect runs first on userA -> userB
			let parentReplyingTarget: { msgUid: string } | null = userAReply;
			let activeDraftKey = keyA;
			const parentTransition = classifyAccountTransition(
				"waline:userA",
				"waline:userB",
			);
			assert.equal(parentTransition, "switch");
			purgeOwnedEntriesFromMap(threadReplyTargetCache, "waline:userA");
			purgeAllOwnerScopedCaches("waline:userA");
			parentReplyingTarget = null;
			activeDraftKey = keyB;
			parentReplyingTarget = threadReplyTargetCache.get(activeDraftKey) ?? null;

			// Step 2: Child ChatComposer $effect runs next and must NOT invoke onClearReply/onClearEdit
			const composerAction = resolveComposerScopeTransition(
				{ ownerKey: "waline:userA", roomId: "chat", threadUid: "t1" },
				{ ownerKey: "waline:userB", roomId: "chat", threadUid: "t1" },
				{ hasUnsavedComposerContent: true, isEditing: false },
			);
			assert.deepEqual(composerAction, {
				kind: "account-clear",
				prevOwnerKey: "waline:userA",
				nextScope: {
					ownerKey: "waline:userB",
					roomId: "chat",
					threadUid: "t1",
				},
				shouldLoadNext: true,
			});
			purgeOwnedEntriesFromMap(
				threadComposerDrafts,
				composerAction.prevOwnerKey,
			);
			purgeAllOwnerScopedCaches(composerAction.prevOwnerKey);

			// Verify userA caches are gone while userB's restored reply target & draft remain intact
			assert.equal(threadReplyTargetCache.has(keyA), false);
			assert.equal(threadComposerDrafts.has(keyA), false);
			assert.deepEqual(parentReplyingTarget, userBReply);
			assert.deepEqual(threadReplyTargetCache.get(keyB), userBReply);
			assert.equal(threadComposerDrafts.get(keyB), "B 的线程草稿");
		} finally {
			unregisterReply();
			unregisterDraft();
		}

		// Static regression guard on ChatComposer.svelte
		const composerSrc = fs.readFileSync(
			path.join(
				ROOT_DIR,
				"src/components/pages/chat/window/ChatComposer.svelte",
			),
			"utf8",
		);
		const resetFnMatch = composerSrc.match(
			/function resetComposerForAccountTransition\([\s\S]*?\n\}/,
		);
		assert.ok(
			resetFnMatch,
			"resetComposerForAccountTransition must exist in ChatComposer.svelte",
		);
		assert.equal(
			/onClearReply\s*\(|onClearEdit\s*\(/.test(resetFnMatch[0]),
			false,
			"resetComposerForAccountTransition must not call onClearReply()/onClearEdit() because parent owns reply/edit lifecycle.",
		);
		assert.ok(
			composerSrc.includes("activeImageUploadCount") &&
				composerSrc.includes("activeMediaUploadCount"),
			"ChatComposer.svelte should track overlapping uploads with in-flight counters.",
		);
	});

	it("keeps chatAppearance and chatPreferences exception-free under hostile throwing localStorage getter and QuotaExceededError (R-C01-B1 #4C)", () => {
		const origLocalStorageDesc = Object.getOwnPropertyDescriptor(
			globalThis,
			"localStorage",
		);
		const hadWindow = "window" in globalThis;
		const origWindow = (globalThis as Record<string, unknown>).window;
		const hadDocument = "document" in globalThis;
		const origDocument = (globalThis as Record<string, unknown>).document;
		const dispatchedEvents: string[] = [];
		const docAttrs = new Map<string, string>();

		const mockWindow: Record<string, unknown> = {
			dispatchEvent(event: Event): boolean {
				dispatchedEvents.push(event.type);
				return true;
			},
		};
		Object.defineProperty(mockWindow, "localStorage", {
			configurable: true,
			get() {
				throw new Error("SecurityError: window.localStorage denied");
			},
		});
		const mockDocument = {
			documentElement: {
				setAttribute(name: string, value: string): void {
					docAttrs.set(name, value);
				},
			},
		};

		try {
			(globalThis as Record<string, unknown>).window = mockWindow;
			(globalThis as Record<string, unknown>).document = mockDocument;
			Object.defineProperty(globalThis, "localStorage", {
				configurable: true,
				get() {
					throw new Error("SecurityError: globalThis.localStorage denied");
				},
			});
			resetSessionStorageFallback();

			const defaults = getDefaultChatAppearance();
			const loaded = loadChatAppearanceSettings();
			assert.deepEqual(loaded, defaults);
			assert.equal(getStoredMusicNoticesEnabled(), false);
			assert.equal(readStoredChatThemePreset(), DEFAULT_CHAT_THEME_PRESET);
			assert.equal(readStoredChatLayoutPreset(), DEFAULT_CHAT_LAYOUT_PRESET);

			// Writes must never throw and retain in-session state via setting-utils fallback
			saveChatAppearanceSettings({
				...defaults,
				chatHue: 210,
				chatDensity: "compact",
			});
			const reloaded = loadChatAppearanceSettings();
			assert.equal(reloaded.chatHue, 210);
			assert.equal(reloaded.chatDensity, "compact");

			setStoredMusicNoticesEnabled(true);
			assert.equal(getStoredMusicNoticesEnabled(), true);

			assert.equal(writeChatThemePreset("glass"), "glass");
			assert.equal(readStoredChatThemePreset(), "glass");
			assert.equal(docAttrs.get("data-chat-theme"), "glass");
			assert.equal(writeChatLayoutPreset("focus"), "focus");
			assert.equal(readStoredChatLayoutPreset(), "focus");
			assert.equal(docAttrs.get("data-chat-layout"), "focus");
			assert.ok(dispatchedEvents.includes("chat-music-notices-change"));
			assert.ok(dispatchedEvents.includes("chat-theme-preset-change"));
			assert.ok(dispatchedEvents.includes("chat-layout-preset-change"));

			// QuotaExceededError on setItem must also degrade cleanly without throwing
			resetSessionStorageFallback();
			Object.defineProperty(globalThis, "localStorage", {
				configurable: true,
				value: {
					getItem(): string | null {
						return null;
					},
					setItem(): void {
						throw new Error("QuotaExceededError");
					},
					removeItem(): void {
						throw new Error("SecurityError");
					},
				},
			});
			assert.equal(writeChatThemePreset("minimal"), "minimal");
			assert.equal(readStoredChatThemePreset(), "minimal");
			saveChatAppearanceSettings({ ...defaults, chatFontSize: "lg" });
			assert.equal(loadChatAppearanceSettings().chatFontSize, "lg");
		} finally {
			resetSessionStorageFallback();
			if (origLocalStorageDesc) {
				Object.defineProperty(globalThis, "localStorage", origLocalStorageDesc);
			} else {
				delete (globalThis as Record<string, unknown>).localStorage;
			}
			if (hadWindow) {
				(globalThis as Record<string, unknown>).window = origWindow;
			} else {
				delete (globalThis as Record<string, unknown>).window;
			}
			if (hadDocument) {
				(globalThis as Record<string, unknown>).document = origDocument;
			} else {
				delete (globalThis as Record<string, unknown>).document;
			}
		}

		// Static guard: neither chatAppearance.ts nor chatPreferences.ts may touch raw localStorage directly
		for (const rel of [
			"src/components/pages/chat/chatAppearance.ts",
			"src/components/pages/chat/chatPreferences.ts",
		]) {
			const stripped = fs
				.readFileSync(path.join(ROOT_DIR, rel), "utf8")
				.replace(/\/\*[\s\S]*?\*\//g, "")
				.replace(/\/\/[^\n]*/g, "");
			assert.equal(
				/\blocalStorage\b/.test(stripped),
				false,
				`${rel} must access storage exclusively via safeGetStorageItem/safeSetStorageItem.`,
			);
		}
	});

	it("keeps chat.astro watchdog retry button clickable after boot failure or timeout, and cleans up all listeners on hydration or route leave (R-C01-B1-R2)", () => {
		const chatAstroSrc = fs.readFileSync(
			path.join(ROOT_DIR, "src/pages/chat.astro"),
			"utf8",
		);
		const scriptMatch = chatAstroSrc.match(/<script>([\s\S]*?)<\/script>/);
		assert.ok(scriptMatch, "chat.astro must contain boot watchdog <script>");

		const transpiled = ts.transpileModule(scriptMatch[1], {
			compilerOptions: {
				target: ts.ScriptTarget.ES2022,
				module: ts.ModuleKind.None,
			},
		}).outputText;

		const runWatchdogHarness = () => {
			const windowListeners = new Map<string, Set<(ev: unknown) => void>>();
			const docListeners = new Map<string, Set<(ev: unknown) => void>>();
			const retryListeners = new Set<() => void>();
			const activeTimers = new Map<number, () => void>();
			const observers: Array<{
				callback: () => void;
				disconnected: boolean;
			}> = [];
			let nextTimerId = 1;
			let reloadCount = 0;

			const cardEl = { dataset: { chatBootState: "loading" } };
			const titleEl = { textContent: "正在载入茶室工作区…" };
			const descEl = { textContent: "" };
			const actionsEl = { hidden: true };
			const retryBtn = {
				addEventListener(type: string, fn: () => void) {
					if (type === "click") retryListeners.add(fn);
				},
				removeEventListener(type: string, fn: () => void) {
					if (type === "click") retryListeners.delete(fn);
				},
				click() {
					for (const fn of Array.from(retryListeners)) fn();
				},
			};

			const chatPageAttrs = new Map<string, string>();
			let chatPageMounted = true;
			const chatPage = {
				get isConnected() {
					return chatPageMounted;
				},
				hasAttribute(name: string) {
					return chatPageAttrs.has(name);
				},
				setAttribute(name: string, val: string) {
					chatPageAttrs.set(name, val);
					for (const obs of observers) {
						if (!obs.disconnected) obs.callback();
					}
				},
			};
			const skeleton = {
				querySelector(selector: string) {
					switch (selector) {
						case "[data-chat-boot-retry]":
							return retryBtn;
						case "[data-chat-boot-state]":
							return cardEl;
						case "[data-chat-boot-title]":
							return titleEl;
						case "[data-chat-boot-desc]":
							return descEl;
						case "[data-chat-boot-actions]":
							return actionsEl;
						default:
							return null;
					}
				},
			};

			class MockMutationObserver {
				private entry: { callback: () => void; disconnected: boolean };
				constructor(cb: () => void) {
					this.entry = { callback: cb, disconnected: false };
					observers.push(this.entry);
				}
				observe() {}
				disconnect() {
					this.entry.disconnected = true;
				}
			}

			const win = {
				location: {
					reload() {
						reloadCount += 1;
					},
				},
				setTimeout(fn: () => void) {
					const id = nextTimerId++;
					activeTimers.set(id, fn);
					return id;
				},
				clearTimeout(id: number) {
					activeTimers.delete(id);
				},
				addEventListener(type: string, fn: (ev: unknown) => void) {
					let set = windowListeners.get(type);
					if (!set) {
						set = new Set();
						windowListeners.set(type, set);
					}
					set.add(fn);
				},
				removeEventListener(type: string, fn: (ev: unknown) => void) {
					windowListeners.get(type)?.delete(fn);
				},
				dispatch(type: string, event: unknown) {
					for (const fn of Array.from(windowListeners.get(type) ?? [])) {
						fn(event);
					}
				},
			};

			const doc = {
				getElementById(id: string) {
					if (!chatPageMounted) return null;
					if (id === "chat-page") return chatPage;
					if (id === "chat-boot-skeleton") return skeleton;
					return null;
				},
				addEventListener(type: string, fn: (ev: unknown) => void) {
					let set = docListeners.get(type);
					if (!set) {
						set = new Set();
						docListeners.set(type, set);
					}
					set.add(fn);
				},
				dispatch(type: string) {
					for (const fn of Array.from(docListeners.get(type) ?? [])) {
						fn({});
					}
				},
			};

			const sandbox: Record<string, unknown> = {
				window: win,
				document: doc,
				MutationObserver: MockMutationObserver,
				Error,
				TypeError,
				Symbol,
			};
			sandbox.globalThis = sandbox;
			vm.runInNewContext(transpiled, sandbox);

			return {
				win,
				doc,
				chatPage,
				cardEl,
				actionsEl,
				retryBtn,
				retryListeners,
				windowListeners,
				activeTimers,
				observers,
				getReloadCount: () => reloadCount,
				unmountChatPage: () => {
					chatPageMounted = false;
				},
			};
		};

		// Case 1: Real unhandledrejection boot crash disarms sensors but keeps retry button clickable; route leave removes retry listener
		{
			const h = runWatchdogHarness();
			// Unrelated generic fetch rejection must NOT trigger boot crash
			h.win.dispatch("unhandledrejection", {
				reason: new TypeError("Failed to fetch"),
			});
			assert.equal(h.cardEl.dataset.chatBootState, "loading");
			assert.equal(h.actionsEl.hidden, true);

			// Real chat module load rejection triggers error state, disarms sensors, and preserves retry click listener
			h.win.dispatch("unhandledrejection", {
				reason: new TypeError(
					"Failed to fetch dynamically imported module: https://lengxiqwq.com/_astro/ChatApp.abc123.js",
				),
			});
			assert.equal(h.cardEl.dataset.chatBootState, "error");
			assert.equal(h.actionsEl.hidden, false);
			assert.equal(h.activeTimers.size, 0);
			assert.equal(
				h.observers.every((o) => o.disconnected),
				true,
			);
			assert.equal(h.windowListeners.get("error")?.size ?? 0, 0);
			assert.equal(h.windowListeners.get("unhandledrejection")?.size ?? 0, 0);
			assert.equal(h.retryListeners.size, 1);

			h.retryBtn.click();
			assert.equal(h.getReloadCount(), 1);

			// Leaving /chat/ via Swup cleans up remaining retry button listener
			h.unmountChatPage();
			h.doc.dispatch("swup:content:replace");
			assert.equal(h.retryListeners.size, 0);
			h.retryBtn.click();
			assert.equal(h.getReloadCount(), 1);
		}

		// Case 2: Window error from chat script exposes working retry button
		{
			const h = runWatchdogHarness();
			h.win.dispatch("error", {
				message: "ReferenceError: boom",
				filename: "https://lengxiqwq.com/_astro/ChatApp.xyz.js",
				error: new Error("ReferenceError: boom"),
			});
			assert.equal(h.cardEl.dataset.chatBootState, "error");
			assert.equal(h.actionsEl.hidden, false);
			assert.equal(h.windowListeners.get("error")?.size ?? 0, 0);
			assert.equal(h.retryListeners.size, 1);
			h.retryBtn.click();
			assert.equal(h.getReloadCount(), 1);
		}

		// Case 3: 10s timeout disarms error/rejection sensors so late errors cannot kill retry button
		{
			const h = runWatchdogHarness();
			assert.equal(h.activeTimers.size, 1);
			const [timeoutCb] = Array.from(h.activeTimers.values());
			timeoutCb();
			assert.equal(h.cardEl.dataset.chatBootState, "error");
			assert.equal(h.actionsEl.hidden, false);
			assert.equal(h.windowListeners.get("error")?.size ?? 0, 0);
			assert.equal(h.windowListeners.get("unhandledrejection")?.size ?? 0, 0);
			assert.equal(
				h.observers.every((o) => o.disconnected),
				true,
			);
			assert.equal(h.retryListeners.size, 1);

			// Late error after timeout cannot disrupt retry button
			h.win.dispatch("error", {
				message: "late crash",
				filename: "https://lengxiqwq.com/_astro/ChatApp.xyz.js",
			});
			h.retryBtn.click();
			assert.equal(h.getReloadCount(), 1);
		}

		// Case 4: Hydration clears all sensors AND retry button listener
		{
			const h = runWatchdogHarness();
			h.chatPage.setAttribute("data-chat-hydrated", "true");
			assert.equal(h.activeTimers.size, 0);
			assert.equal(
				h.observers.every((o) => o.disconnected),
				true,
			);
			assert.equal(h.windowListeners.get("error")?.size ?? 0, 0);
			assert.equal(h.windowListeners.get("unhandledrejection")?.size ?? 0, 0);
			assert.equal(h.retryListeners.size, 0);
		}
	});

	it("guards static regressions across chat.astro watchdog and chat/message.css scope fixes", () => {
		const messageCss = fs.readFileSync(
			path.join(ROOT_DIR, "src/styles/pages/chat/message.css"),
			"utf8",
		);
		assert.equal(
			/:global\(/i.test(messageCss),
			false,
			"message.css is a plain CSS file and must not contain invalid :global() selectors.",
		);
		assert.equal(
			/^\s*\.hljs(?:-[\w-]+)?(?:\s|,|\{)/m.test(messageCss),
			false,
			"message.css must scope all .hljs / .hljs-* rules under #chat-page / #chat-modal-layer.",
		);
		assert.ok(
			messageCss.includes(
				'html[data-chat-page]:is(.dark:not([data-chat-scheme="light"]), [data-chat-scheme="dark"]) :is(#chat-page, #chat-modal-layer) .chat-recalled-badge',
			),
			"message.css must use canonical dark chat selector for .chat-recalled-badge.",
		);

		const chatAstro = fs.readFileSync(
			path.join(ROOT_DIR, "src/pages/chat.astro"),
			"utf8",
		);
		assert.equal(
			/isChatBootFailureText[\s\S]*failed to fetch/i.test(chatAstro),
			false,
			"chat.astro watchdog must not blindly classify generic failed to fetch errors as chat boot crashes.",
		);
		assert.ok(
			chatAstro.includes("CHAT_MODULE_LOAD_RE") &&
				chatAstro.includes("GENERIC_RESOURCE_FETCH_RE"),
			"chat.astro watchdog must distinguish chat module boot failures from unrelated fetch errors.",
		);
	});
});

describe("Codex R02 D2: Normal-Room Pending Attachment Cross-Room Isolation & Hard Send Guards", () => {
	interface MockAttachment {
		type: "image" | "file";
		url: string;
		name: string;
		size: number;
	}
	interface MockSource {
		fileName: string;
		prefer: "waline" | "chat";
	}

	function createComposerHarness(storage: ChatDraftStorageLike) {
		const roomAttachmentDrafts = createScopedAttachmentCache<
			MockAttachment,
			MockSource
		>();
		const unregisterCleanup = registerOwnerScopedCleanup((ownerKey) => {
			roomAttachmentDrafts.purgeOwner(ownerKey);
		});

		let scope: ChatComposerScope = {
			ownerKey: "",
			roomId: "chat",
			threadUid: "",
		};
		let lastScope: ChatComposerScope | null = null;
		let epoch = 0;
		let inputText = "";
		let isEditing = false;
		let hadEditingInScope = false;
		let pendingImages: MockAttachment[] = [];
		let pendingImageSources = new Map<string, MockSource>();
		let pendingAttachmentsScopeTag: string | null = null;
		const sentPayloads: Array<{
			ownerKey: string;
			roomId: string;
			content: string;
			attachments: MockAttachment[];
		}> = [];

		const captureSnapshot = (): ChatComposerMutationSnapshot => ({
			epoch,
			ownerKey: scope.ownerKey,
			roomId: scope.roomId,
			threadUid: scope.threadUid,
		});

		const syncAttachmentsCache = (
			ownerKey = scope.ownerKey,
			roomId = scope.roomId,
			threadUid = scope.threadUid,
		) => {
			if (pendingImages.length > 0) {
				pendingAttachmentsScopeTag = buildActiveAttachmentScopeTag(
					ownerKey,
					roomId,
					threadUid,
				);
			} else {
				pendingAttachmentsScopeTag = null;
			}
			if (threadUid) return;
			const key = buildComposerScopeKey(ownerKey, roomId, "");
			if (!key) return;
			if (pendingImages.length > 0) {
				roomAttachmentDrafts.save(key, pendingImages, pendingImageSources);
			} else {
				roomAttachmentDrafts.clear(key);
			}
		};

		const restoreRoomAttachmentsOnly = (ownerKey: string, roomId: string) => {
			const cached = roomAttachmentDrafts.load(
				buildComposerScopeKey(ownerKey, roomId, ""),
			);
			if (cached && cached.pendingImages.length > 0) {
				pendingImages = [...cached.pendingImages];
				pendingImageSources = new Map(cached.pendingImageSources);
				pendingAttachmentsScopeTag = buildActiveAttachmentScopeTag(
					ownerKey,
					roomId,
					"",
				);
			} else {
				pendingImages = [];
				pendingImageSources = new Map();
				pendingAttachmentsScopeTag = null;
			}
		};

		const loadScopeDraft = (
			ownerKey: string,
			roomId: string,
			options?: { ignoreEditingGuard?: boolean },
		) => {
			const ignoreEditingGuard = options?.ignoreEditingGuard ?? false;
			restoreRoomAttachmentsOnly(ownerKey, roomId);
			const saved = readScopedRoomDraft(ownerKey, roomId, storage);
			if (saved) {
				inputText = saved.content;
			} else if (ignoreEditingGuard || !isEditing) {
				inputText = "";
			}
		};

		const transitionTo = (next: ChatComposerScope) => {
			const prev = lastScope;
			const liveDraft = { content: inputText, mentionEntities: [] };
			const action = resolveComposerScopeTransition(prev, next, {
				hasUnsavedComposerContent: hasComposerDraftContent(
					liveDraft,
					pendingImages.length,
				),
				isEditing,
			});
			lastScope = {
				ownerKey: normalizeChatDraftOwnerKey(next.ownerKey),
				roomId: next.roomId,
				threadUid: next.threadUid,
			};
			scope = lastScope;

			if (
				action.kind === "initial-load" ||
				action.kind === "login-load-saved"
			) {
				loadScopeDraft(action.scope.ownerKey, action.scope.roomId);
			} else if (action.kind === "login-preserve-and-claim") {
				if (!isEditing) {
					syncAttachmentsCache(
						action.scope.ownerKey,
						action.scope.roomId,
						action.scope.threadUid,
					);
					writeScopedRoomDraft(
						action.scope.ownerKey,
						action.scope.roomId,
						liveDraft,
						storage,
					);
				}
			} else if (action.kind === "account-clear") {
				epoch += 1;
				inputText = "";
				pendingImages = [];
				pendingImageSources = new Map();
				pendingAttachmentsScopeTag = null;
				roomAttachmentDrafts.purgeOwner(action.prevOwnerKey);
				purgeAllOwnerScopedCaches(action.prevOwnerKey);
				if (action.shouldLoadNext) {
					loadScopeDraft(action.nextScope.ownerKey, action.nextScope.roomId, {
						ignoreEditingGuard: true,
					});
				}
			} else if (action.kind === "scope-switch") {
				epoch += 1;
				const prevTag = buildActiveAttachmentScopeTag(
					action.prevScope.ownerKey,
					action.prevScope.roomId,
					action.prevScope.threadUid,
				);
				const belongsToPrev = assertAttachmentsMatchScope(
					pendingAttachmentsScopeTag,
					prevTag,
					pendingImages.length,
				);
				if (action.prevScope.ownerKey) {
					if (belongsToPrev) {
						const prevKey = buildComposerScopeKey(
							action.prevScope.ownerKey,
							action.prevScope.roomId,
							"",
						);
						if (prevKey) {
							if (pendingImages.length > 0) {
								roomAttachmentDrafts.save(
									prevKey,
									pendingImages,
									pendingImageSources,
								);
							} else {
								roomAttachmentDrafts.clear(prevKey);
							}
						}
					}
					if (!isEditing && !hadEditingInScope) {
						writeScopedRoomDraft(
							action.prevScope.ownerKey,
							action.prevScope.roomId,
							liveDraft,
							storage,
						);
					}
				}
				if (isEditing) {
					restoreRoomAttachmentsOnly(
						action.nextScope.ownerKey,
						action.nextScope.roomId,
					);
				} else {
					loadScopeDraft(action.nextScope.ownerKey, action.nextScope.roomId);
				}
			}
			hadEditingInScope = isEditing;
		};

		return {
			roomAttachmentDrafts,
			sentPayloads,
			get state() {
				return {
					scope,
					epoch,
					inputText,
					isEditing,
					pendingImages,
					pendingImageSources,
					pendingAttachmentsScopeTag,
				};
			},
			transitionTo,
			captureSnapshot,
			typeText(text: string) {
				inputText = text;
				if (!isEditing) {
					writeScopedRoomDraft(
						scope.ownerKey,
						scope.roomId,
						{ content: text, mentionEntities: [] },
						storage,
					);
				}
			},
			attachImage(
				att: MockAttachment,
				source: MockSource,
				snapshot?: ChatComposerMutationSnapshot,
			): boolean {
				if (
					snapshot &&
					!isComposerMutationSnapshotCurrent(snapshot, captureSnapshot())
				) {
					return false;
				}
				pendingImages = [...pendingImages, att];
				pendingImageSources.set(att.url, source);
				syncAttachmentsCache();
				return true;
			},
			removeAttachment(index: number) {
				const removed = pendingImages[index];
				if (removed) pendingImageSources.delete(removed.url);
				pendingImages = pendingImages.filter((_, i) => i !== index);
				syncAttachmentsCache();
			},
			startEdit(originalText: string) {
				isEditing = true;
				hadEditingInScope = true;
				inputText = originalText;
			},
			cancelEditEscape() {
				isEditing = false;
				hadEditingInScope = false;
				inputText = "";
				loadScopeDraft(scope.ownerKey, scope.roomId, {
					ignoreEditingGuard: true,
				});
			},
			injectStaleCrossRoomAttachmentForGuardTest(
				att: MockAttachment,
				staleTag: string,
			) {
				pendingImages = [att];
				pendingAttachmentsScopeTag = staleTag;
			},
			send(accept = true): boolean {
				const trimmed = inputText.trim();
				if (!trimmed && pendingImages.length === 0) return false;
				const snap = captureSnapshot();
				const currentTag = buildActiveAttachmentScopeTag(
					snap.ownerKey,
					snap.roomId,
					snap.threadUid,
				);
				const validAttachments = assertAttachmentsMatchScope(
					pendingAttachmentsScopeTag,
					currentTag,
					pendingImages.length,
				);
				if (!validAttachments) {
					pendingImages = [];
					pendingImageSources = new Map();
					pendingAttachmentsScopeTag = null;
					if (!trimmed) return false;
				}
				const attachments = validAttachments ? [...pendingImages] : [];
				if (
					!isComposerMutationSnapshotCurrent(snap, captureSnapshot()) ||
					!assertAttachmentsMatchScope(
						pendingAttachmentsScopeTag,
						currentTag,
						attachments.length,
					)
				) {
					return false;
				}
				if (accept) {
					sentPayloads.push({
						ownerKey: snap.ownerKey,
						roomId: snap.roomId,
						content: trimmed,
						attachments,
					});
				}
				if (!shouldClearDraftAfterSend(accept, snap, captureSnapshot())) {
					return false;
				}
				inputText = "";
				clearScopedRoomDraft(snap.ownerKey, snap.roomId, storage);
				roomAttachmentDrafts.clear(
					buildComposerScopeKey(snap.ownerKey, snap.roomId, ""),
				);
				pendingImages = [];
				pendingImageSources = new Map();
				pendingAttachmentsScopeTag = null;
				return true;
			},
			dispose() {
				unregisterCleanup();
			},
		};
	}

	it("exports buildComposerScopeKey, buildActiveAttachmentScopeTag, createScopedAttachmentCache, and assertAttachmentsMatchScope with strict owner/room/anon boundaries", () => {
		assert.equal(buildComposerScopeKey("", "chat"), null);
		assert.equal(
			buildComposerScopeKey("  waline:userA  ", "chat"),
			"u:waline:userA|chat|__room__",
		);
		assert.equal(
			buildComposerScopeKey("waline:userA", "interconnect", "t_root"),
			"u:waline:userA|interconnect|t_root",
		);
		assert.equal(
			buildActiveAttachmentScopeTag("", "chat"),
			"anon|chat|__room__",
		);
		assert.equal(
			buildActiveAttachmentScopeTag("", "interconnect"),
			"anon|interconnect|__room__",
		);
		assert.equal(
			buildActiveAttachmentScopeTag("waline:userA", "chat"),
			"u:waline:userA|chat|__room__",
		);

		// Hard guard assertions
		assert.equal(
			assertAttachmentsMatchScope(null, "u:a|chat|__room__", 0),
			true,
		);
		assert.equal(
			assertAttachmentsMatchScope("u:a|chat|__room__", "u:a|chat|__room__", 1),
			true,
		);
		assert.equal(
			assertAttachmentsMatchScope(
				"u:a|chat|__room__",
				"u:a|interconnect|__room__",
				1,
			),
			false,
		);
		assert.equal(
			assertAttachmentsMatchScope(
				"anon|chat|__room__",
				"anon|interconnect|__room__",
				1,
			),
			false,
		);
		assert.equal(assertAttachmentsMatchScope(null, null, 1), false);

		// Scoped attachment cache defensive copying & owner prefix isolation
		const cache = createScopedAttachmentCache<string, string>();
		const keyA = buildComposerScopeKey("waline:userA", "chat");
		const keyA2 = buildComposerScopeKey("waline:userA2", "chat");
		assert.ok(keyA && keyA2);
		const srcMap = new Map([["img-1", "raw-1"]]);
		assert.equal(cache.save(null, ["img-1"], srcMap), false);
		assert.equal(cache.save(keyA, ["img-1"], srcMap), true);
		assert.equal(
			cache.save(keyA2, ["img-2"], new Map([["img-2", "raw-2"]])),
			true,
		);
		assert.equal(cache.size, 2);

		// Mutating returned copies must NOT mutate cached state
		const loaded = cache.load(keyA);
		assert.ok(loaded);
		loaded.pendingImages.push("mutated");
		loaded.pendingImageSources.set("img-1", "mutated");
		assert.deepEqual(cache.load(keyA)?.pendingImages, ["img-1"]);
		assert.equal(cache.load(keyA)?.pendingImageSources.get("img-1"), "raw-1");

		// Purging userA must NOT touch userA2
		assert.equal(cache.purgeOwner("waline:userA"), 1);
		assert.equal(cache.load(keyA), null);
		assert.deepEqual(cache.load(keyA2)?.pendingImages, ["img-2"]);
		assert.equal(cache.size, 1);

		// Saving empty array deletes key
		assert.equal(cache.save(keyA2, [], new Map()), true);
		assert.equal(cache.size, 0);
	});

	it("prevents Room A pending attachment from leaking into Room B sends and restores Room A attachment + sources intact upon returning (Codex R02 D2 counterexample)", () => {
		const storage = createMemoryStorage();
		const h = createComposerHarness(storage);
		try {
			// Step 1: userA in Room A ("chat") adds 1 synthetic attachment + text draft
			h.transitionTo({
				ownerKey: "waline:userA",
				roomId: "chat",
				threadUid: "",
			});
			const imgA: MockAttachment = {
				type: "image",
				url: "https://cdn.test/room-a-photo.webp",
				name: "room-a-photo.webp",
				size: 4096,
			};
			const srcA: MockSource = {
				fileName: "room-a-photo.png",
				prefer: "waline",
			};
			assert.equal(h.attachImage(imgA, srcA), true);
			h.typeText("A 房未发完的图文");
			assert.equal(h.state.pendingImages.length, 1);
			assert.equal(
				h.state.pendingAttachmentsScopeTag,
				"u:waline:userA|chat|__room__",
			);

			// Step 2: Switch to Room B ("interconnect") -> Room B must start with 0 attachments
			h.transitionTo({
				ownerKey: "waline:userA",
				roomId: "interconnect",
				threadUid: "",
			});
			assert.equal(h.state.pendingImages.length, 0);
			assert.equal(h.state.pendingImageSources.size, 0);
			assert.equal(h.state.pendingAttachmentsScopeTag, null);

			// Type and send Room B's text draft -> payload sent to Room B MUST have 0 attachments!
			h.typeText("发给 B 房的纯文本消息");
			assert.equal(h.send(true), true);
			assert.equal(h.sentPayloads.length, 1);
			assert.equal(h.sentPayloads[0].roomId, "interconnect");
			assert.equal(h.sentPayloads[0].content, "发给 B 房的纯文本消息");
			assert.equal(
				h.sentPayloads[0].attachments.length,
				0,
				"Room B send payload must NEVER carry Room A pending attachments",
			);

			// Hard guard check: even if stale Room A attachment were forcefully present in Room B, send drops it
			h.typeText("二次硬守卫校验");
			h.injectStaleCrossRoomAttachmentForGuardTest(
				imgA,
				"u:waline:userA|chat|__room__",
			);
			assert.equal(h.send(true), true);
			assert.equal(h.sentPayloads[1].roomId, "interconnect");
			assert.equal(h.sentPayloads[1].attachments.length, 0);

			// Step 3: Switch back to Room A -> original attachment, pendingImageSources, and text draft MUST restore intact!
			h.transitionTo({
				ownerKey: "waline:userA",
				roomId: "chat",
				threadUid: "",
			});
			assert.equal(h.state.inputText, "A 房未发完的图文");
			assert.deepEqual(h.state.pendingImages, [imgA]);
			assert.deepEqual(h.state.pendingImageSources.get(imgA.url), srcA);
			assert.equal(
				h.state.pendingAttachmentsScopeTag,
				"u:waline:userA|chat|__room__",
			);
		} finally {
			h.dispose();
		}
	});

	it('claims unsaved attachment on "" -> userA login, preserves normal-room attachment on Esc edit cancel, isolates editingMessage room switch, clears anon room switch, rejects stale mid-upload switch, prevents post-send zombie restore, and degrades cleanly under blocked storage', () => {
		const storage = createMemoryStorage();
		const h = createComposerHarness(storage);
		try {
			const imgClaim: MockAttachment = {
				type: "image",
				url: "https://cdn.test/anon-claim.webp",
				name: "anon-claim.webp",
				size: 1024,
			};
			const srcClaim: MockSource = {
				fileName: "anon-claim.png",
				prefer: "chat",
			};

			// 1. Anonymous room switch clears attachments unconditionally and never caches them
			h.transitionTo({ ownerKey: "", roomId: "chat", threadUid: "" });
			h.attachImage(imgClaim, srcClaim);
			assert.equal(h.state.pendingAttachmentsScopeTag, "anon|chat|__room__");
			assert.equal(h.roomAttachmentDrafts.size, 0);
			h.transitionTo({ ownerKey: "", roomId: "interconnect", threadUid: "" });
			assert.equal(h.state.pendingImages.length, 0);
			assert.equal(h.state.pendingAttachmentsScopeTag, null);
			h.transitionTo({ ownerKey: "", roomId: "chat", threadUid: "" });
			assert.equal(h.state.pendingImages.length, 0);

			// 2. "" -> userA first-login with attachment claims ownership and sends successfully
			h.attachImage(imgClaim, srcClaim);
			h.typeText("登录后立即发出的图文");
			h.transitionTo({
				ownerKey: "waline:userA",
				roomId: "chat",
				threadUid: "",
			});
			assert.equal(
				h.state.pendingAttachmentsScopeTag,
				"u:waline:userA|chat|__room__",
			);
			assert.equal(h.roomAttachmentDrafts.size, 1);

			// Failed send (offline) preserves both text draft and cached attachment
			assert.equal(h.send(false), false);
			assert.equal(h.state.pendingImages.length, 1);
			assert.equal(h.roomAttachmentDrafts.size, 1);

			// Accepted send clears roomAttachmentDrafts so switching B -> A does NOT resurrect ("不诈尸")
			assert.equal(h.send(true), true);
			assert.equal(h.sentPayloads[0].attachments.length, 1);
			assert.equal(h.sentPayloads[0].attachments[0].url, imgClaim.url);
			assert.equal(h.roomAttachmentDrafts.size, 0);
			h.transitionTo({
				ownerKey: "waline:userA",
				roomId: "interconnect",
				threadUid: "",
			});
			h.transitionTo({
				ownerKey: "waline:userA",
				roomId: "chat",
				threadUid: "",
			});
			assert.equal(h.state.pendingImages.length, 0);

			// 3. Edit cancel (Esc) preserves normal-room pending attachment & draft
			const imgEdit: MockAttachment = {
				type: "image",
				url: "https://cdn.test/edit-keep.webp",
				name: "edit-keep.webp",
				size: 2048,
			};
			const srcEdit: MockSource = {
				fileName: "edit-keep.png",
				prefer: "waline",
			};
			h.attachImage(imgEdit, srcEdit);
			h.typeText("保留的普通房草稿");
			h.startEdit("某条旧消息正文");
			h.cancelEditEscape();
			assert.equal(h.state.inputText, "保留的普通房草稿");
			assert.deepEqual(h.state.pendingImages, [imgEdit]);
			assert.deepEqual(h.state.pendingImageSources.get(imgEdit.url), srcEdit);

			// 4. Switching room while editingMessage is active: saves Room A attachment, clears Room B attachments immediately without touching editing text
			h.startEdit("正在编辑的消息文本");
			h.transitionTo({
				ownerKey: "waline:userA",
				roomId: "interconnect",
				threadUid: "",
			});
			assert.equal(
				h.state.inputText,
				"正在编辑的消息文本",
				"switching scope while editing must not clobber active edit input",
			);
			assert.equal(
				h.state.pendingImages.length,
				0,
				"switching scope while editing must still clear/switch pending attachments immediately",
			);
			assert.equal(h.state.pendingAttachmentsScopeTag, null);
			// Returning to Room A after cancelling edit restores Room A's attachment intact
			h.cancelEditEscape();
			h.transitionTo({
				ownerKey: "waline:userA",
				roomId: "chat",
				threadUid: "",
			});
			assert.deepEqual(h.state.pendingImages, [imgEdit]);

			// 5. Mid-upload room switch and account switch discard stale upload results
			const midUploadRoomSnap = h.captureSnapshot();
			h.transitionTo({
				ownerKey: "waline:userA",
				roomId: "interconnect",
				threadUid: "",
			});
			assert.equal(
				h.attachImage(
					{
						type: "image",
						url: "https://cdn.test/late-room-upload.webp",
						name: "late.webp",
						size: 512,
					},
					{ fileName: "late.png", prefer: "waline" },
					midUploadRoomSnap,
				),
				false,
			);
			assert.equal(h.state.pendingImages.length, 0);

			const midUploadAcctSnap = h.captureSnapshot();
			h.transitionTo({
				ownerKey: "waline:userB",
				roomId: "interconnect",
				threadUid: "",
			});
			assert.equal(
				h.attachImage(
					{
						type: "image",
						url: "https://cdn.test/late-acct-upload.webp",
						name: "late2.webp",
						size: 512,
					},
					{ fileName: "late2.png", prefer: "waline" },
					midUploadAcctSnap,
				),
				false,
			);
			// userA's cached attachment in Room A must be purged on userA -> userB switch
			assert.equal(h.roomAttachmentDrafts.size, 0);
			assert.equal(h.state.pendingImages.length, 0);
		} finally {
			h.dispose();
		}

		// 6. Blocked/throwing storage degradation: roomAttachmentDrafts still isolates & restores cleanly with zero exceptions
		const throwingStorage: ChatDraftStorageLike = {
			getItem() {
				throw new Error("SecurityError: storage blocked");
			},
			setItem() {
				throw new Error("SecurityError: storage blocked");
			},
			removeItem() {
				throw new Error("SecurityError: storage blocked");
			},
		};
		const blockedHarness = createComposerHarness(throwingStorage);
		try {
			blockedHarness.transitionTo({
				ownerKey: "waline:userA",
				roomId: "chat",
				threadUid: "",
			});
			const imgMem: MockAttachment = {
				type: "image",
				url: "https://cdn.test/mem-only.webp",
				name: "mem-only.webp",
				size: 777,
			};
			assert.doesNotThrow(() => {
				blockedHarness.typeText("禁存储模式文案");
				blockedHarness.attachImage(imgMem, {
					fileName: "mem-only.png",
					prefer: "chat",
				});
				blockedHarness.transitionTo({
					ownerKey: "waline:userA",
					roomId: "interconnect",
					threadUid: "",
				});
			});
			assert.equal(blockedHarness.state.pendingImages.length, 0);
			blockedHarness.transitionTo({
				ownerKey: "waline:userA",
				roomId: "chat",
				threadUid: "",
			});
			assert.deepEqual(blockedHarness.state.pendingImages, [imgMem]);
		} finally {
			blockedHarness.dispose();
		}

		// 7. Static regression guard on ChatComposer.svelte wiring
		const composerSrc = fs.readFileSync(
			path.join(
				ROOT_DIR,
				"src/components/pages/chat/window/ChatComposer.svelte",
			),
			"utf8",
		);
		assert.ok(
			composerSrc.includes(
				"const roomAttachmentDrafts = createScopedAttachmentCache",
			) && composerSrc.includes("roomAttachmentDrafts.purgeOwner(ownerKey)"),
			"ChatComposer.svelte must create module-level roomAttachmentDrafts and register owner cleanup.",
		);
		assert.ok(
			composerSrc.includes(
				"let pendingAttachmentsScopeTag: string | null = null;",
			) &&
				composerSrc.includes("syncCurrentRoomAttachmentsCache(") &&
				composerSrc.includes("restoreScopeAttachmentsOnly(") &&
				composerSrc.includes("assertAttachmentsMatchScope("),
			"ChatComposer.svelte must track pendingAttachmentsScopeTag, sync cache immediately, restore on loadScopeDraft/scope-switch, and enforce assertAttachmentsMatchScope before send.",
		);
		assert.ok(
			composerSrc.includes("roomAttachmentDrafts.clear("),
			"ChatComposer.svelte handleSend must clear roomAttachmentDrafts after accepted send.",
		);
	});
});

describe("Codex R03 F05/F06 & C-5: In-Flight Send Batch Reconciliation, Edit Seed Guard & Same-Context First Login", () => {
	interface MockImage {
		type: "image" | "file";
		url: string;
		name: string;
		size: number;
	}
	interface MockImageSource {
		fileName: string;
		prefer: "waline" | "chat";
	}

	function createDeferred<T>() {
		let resolve!: (value: T) => void;
		let reject!: (reason?: unknown) => void;
		const promise = new Promise<T>((res, rej) => {
			resolve = res;
			reject = rej;
		});
		return { promise, resolve, reject };
	}

	function createAsyncSendComposerDriver(storage: ChatDraftStorageLike) {
		const roomAttachmentDrafts = createScopedAttachmentCache<
			PendingAttachmentEntry<MockImage>,
			MockImageSource
		>();
		let scope: ChatComposerScope = {
			ownerKey: "waline:userA",
			roomId: "chat",
			threadUid: "",
		};
		let epoch = 1;
		let sendUploadSeq = 0;
		let inflightSendBatch: InflightSendBatch | null = null;
		let isSendingAttachments = false;
		let imageQuality: "compressed" | "original" = "original";
		let inputDraft = {
			content: "",
			mentionEntities: [] as Array<{
				offset: number;
				length: number;
				userKey: string;
			}>,
		};
		let textDraftRevisionState = createTextDraftRevisionState();
		let editingMessageUid = "";
		let replyingToUid = "";
		let pendingImages: PendingAttachmentEntry<MockImage>[] = [];
		let pendingImageSources = new Map<string, MockImageSource>();
		let pendingAttachmentsScopeTag: string | null = null;
		let onClearReplyCalls = 0;
		const sentPayloads: Array<{
			content: string;
			attachments: MockImage[];
			replyToUid?: string;
			roomId: string;
		}> = [];
		const uploadQueue: Array<{
			localId: string;
			deferred: ReturnType<typeof createDeferred<MockImage>>;
		}> = [];

		const captureSnapshot = (): ChatComposerMutationSnapshot => ({
			epoch,
			ownerKey: scope.ownerKey,
			roomId: scope.roomId,
			threadUid: scope.threadUid,
		});

		const syncAttachmentsCache = () => {
			pendingAttachmentsScopeTag =
				pendingImages.length > 0
					? buildActiveAttachmentScopeTag(
							scope.ownerKey,
							scope.roomId,
							scope.threadUid,
						)
					: null;
			const key = buildComposerScopeKey(scope.ownerKey, scope.roomId, "");
			if (!key) return;
			if (pendingImages.length > 0) {
				roomAttachmentDrafts.save(key, pendingImages, pendingImageSources);
			} else {
				roomAttachmentDrafts.clear(key);
			}
		};

		return {
			sentPayloads,
			uploadQueue,
			roomAttachmentDrafts,
			get state() {
				return {
					scope,
					epoch,
					sendUploadSeq,
					inflightSendBatch,
					isSendingAttachments,
					imageQuality,
					inputDraft,
					textDraftRevision: textDraftRevisionState.revision,
					editingMessageUid,
					replyingToUid,
					pendingImages,
					pendingImageSources,
					onClearReplyCalls,
				};
			},
			typeDraft(
				content: string,
				mentionEntities: Array<{
					offset: number;
					length: number;
					userKey: string;
				}> = [],
			) {
				inputDraft = { content, mentionEntities };
				const step = advanceTextDraftRevision(
					textDraftRevisionState,
					inputDraft,
					{ isEditing: Boolean(editingMessageUid) },
				);
				textDraftRevisionState = step.state;
				if (step.shouldPersistDraft) {
					writeScopedRoomDraft(
						scope.ownerKey,
						scope.roomId,
						inputDraft,
						storage,
					);
				}
			},
			clickInputWithoutEditingText() {
				const step = advanceTextDraftRevision(
					textDraftRevisionState,
					inputDraft,
					{ isEditing: Boolean(editingMessageUid) },
				);
				textDraftRevisionState = step.state;
			},
			startEditBeforePropFlush(msgUid: string, msgContent: string) {
				// Simulate C-5: handleStartEdit invokes setInputDraft({ isEditingSeed: true })
				// BEFORE Svelte 5 prop flush updates child `editingMessage`.
				inputDraft = { content: msgContent, mentionEntities: [] };
				const step = advanceTextDraftRevision(
					textDraftRevisionState,
					inputDraft,
					{ isEditing: false, isEditingSeed: true },
				);
				textDraftRevisionState = step.state;
				if (step.shouldPersistDraft) {
					writeScopedRoomDraft(
						scope.ownerKey,
						scope.roomId,
						inputDraft,
						storage,
					);
				}
				// Prop then arrives on child
				editingMessageUid = msgUid;
			},
			cancelEdit() {
				editingMessageUid = "";
				const saved = readScopedRoomDraft(
					scope.ownerKey,
					scope.roomId,
					storage,
				);
				inputDraft = saved ?? { content: "", mentionEntities: [] };
				textDraftRevisionState = syncTextDraftSignatureWithoutBump(
					textDraftRevisionState,
					inputDraft,
				);
			},
			setReplyingTo(msgUid: string) {
				replyingToUid = msgUid;
			},
			setImageQuality(quality: "compressed" | "original") {
				imageQuality = quality;
			},
			addAttachment(att: MockImage, source?: MockImageSource): string {
				const localId = createPendingAttachmentLocalId();
				pendingImages = [...pendingImages, { localId, attachment: att }];
				if (source) {
					pendingImageSources.set(localId, source);
				}
				syncAttachmentsCache();
				return localId;
			},
			removeAttachment(localId: string) {
				pendingImageSources.delete(localId);
				pendingImages = pendingImages.filter((e) => e.localId !== localId);
				if (shouldCancelInflightSendBatch(inflightSendBatch, localId)) {
					sendUploadSeq += 1;
					inflightSendBatch = null;
					isSendingAttachments = false;
				}
				syncAttachmentsCache();
			},
			switchRoom(nextRoomId: string) {
				epoch += 1;
				sendUploadSeq += 1;
				inflightSendBatch = null;
				isSendingAttachments = false;
				scope = { ...scope, roomId: nextRoomId };
				const cached = roomAttachmentDrafts.load(
					buildComposerScopeKey(scope.ownerKey, nextRoomId, ""),
				);
				pendingImages = cached ? [...cached.pendingImages] : [];
				pendingImageSources = cached
					? new Map(cached.pendingImageSources)
					: new Map();
				pendingAttachmentsScopeTag =
					pendingImages.length > 0
						? buildActiveAttachmentScopeTag(scope.ownerKey, nextRoomId, "")
						: null;
				const saved = readScopedRoomDraft(scope.ownerKey, nextRoomId, storage);
				inputDraft = saved ?? { content: "", mentionEntities: [] };
				textDraftRevisionState = syncTextDraftSignatureWithoutBump(
					textDraftRevisionState,
					inputDraft,
				);
			},
			async startSend(acceptSend = true): Promise<boolean> {
				if (isSendingAttachments) return false;
				const snapshot = captureSnapshot();
				const sentTextDraftRevision = textDraftRevisionState.revision;
				const sentReplyToUid = replyingToUid;
				const trimmed = inputDraft.content.trim();
				const batchEntries = [...pendingImages];
				const batchLocalIds = new Set(batchEntries.map((e) => e.localId));
				let activeUploadSeq = sendUploadSeq;
				let payloadAttachments = batchEntries.map((e) => e.attachment);

				const checkBatch = (seq: number) =>
					validateInflightSendBatch({
						snapshot,
						currentSnapshot: captureSnapshot(),
						expectedUploadSeq: seq,
						currentUploadSeq: sendUploadSeq,
						batchLocalIds,
						currentPendingAttachments: pendingImages,
						attachmentsScopeTag: pendingAttachmentsScopeTag,
						currentScopeTag: buildActiveAttachmentScopeTag(
							scope.ownerKey,
							scope.roomId,
							scope.threadUid,
						),
					});

				if (
					batchEntries.length > 0 &&
					imageQuality === "original" &&
					batchEntries.some((e) => pendingImageSources.has(e.localId))
				) {
					const uploadSeq = ++sendUploadSeq;
					activeUploadSeq = uploadSeq;
					inflightSendBatch = { uploadSeq, localIds: batchLocalIds };
					isSendingAttachments = true;
					try {
						const uploaded: MockImage[] = [];
						for (const entry of batchEntries) {
							if (!pendingImageSources.has(entry.localId)) {
								uploaded.push(entry.attachment);
								continue;
							}
							const deferred = createDeferred<MockImage>();
							uploadQueue.push({ localId: entry.localId, deferred });
							const result = await deferred.promise;
							if (!checkBatch(uploadSeq)) {
								return false;
							}
							uploaded.push(result);
						}
						if (!checkBatch(uploadSeq)) {
							return false;
						}
						payloadAttachments = uploaded;
					} finally {
						if (sendUploadSeq === uploadSeq) {
							if (inflightSendBatch?.uploadSeq === uploadSeq) {
								inflightSendBatch = null;
							}
							if (
								isComposerMutationSnapshotCurrent(snapshot, captureSnapshot())
							) {
								isSendingAttachments = false;
							}
						}
					}
				}

				if (!checkBatch(activeUploadSeq)) {
					return false;
				}

				if (acceptSend) {
					sentPayloads.push({
						content: trimmed,
						attachments: payloadAttachments,
						replyToUid: sentReplyToUid || undefined,
						roomId: snapshot.roomId,
					});
				}

				const postSend = reconcilePostSendComposerState({
					sendAccepted: acceptSend,
					snapshot,
					currentSnapshot: captureSnapshot(),
					sentLocalIds: batchLocalIds,
					currentPendingAttachments: pendingImages,
					currentPendingSources: pendingImageSources,
					sentTextDraftRevision,
					currentTextDraftRevision: textDraftRevisionState.revision,
					isEditingNow: Boolean(editingMessageUid),
					sentReplyToUid,
					currentReplyToUid: replyingToUid,
				});
				if (!postSend.applied) {
					return false;
				}
				if (postSend.shouldClearInput) {
					inputDraft = { content: "", mentionEntities: [] };
					textDraftRevisionState = syncTextDraftSignatureWithoutBump(
						textDraftRevisionState,
						inputDraft,
					);
				}
				if (postSend.shouldClearPersistedTextDraft) {
					clearScopedRoomDraft(snapshot.ownerKey, snapshot.roomId, storage);
				}
				pendingImages = postSend.remainingAttachments;
				pendingImageSources = postSend.remainingSources;
				syncAttachmentsCache();
				if (postSend.shouldClearReply) {
					replyingToUid = "";
					onClearReplyCalls += 1;
				}
				if (postSend.shouldResetImageQuality) {
					imageQuality = "compressed";
				}
				return true;
			},
		};
	}

	it("F05 core counterexamples (1-4): room switch mid-upload aborts; typing T2 mid-upload preserves T2; adding attachment B delivers only A and preserves B + quality; removing B while A uploads cancels batch immediately", async () => {
		// 1. Room switch mid-upload bumps epoch & uploadSeq -> zero sends, zero draft clear
		{
			const storage = createMemoryStorage();
			writeScopedRoomDraft(
				"waline:userA",
				"interconnect",
				{ content: "B 房已有草稿", mentionEntities: [] },
				storage,
			);
			const d = createAsyncSendComposerDriver(storage);
			d.typeDraft("A 房图文");
			const idA = d.addAttachment(
				{ type: "image", url: "https://cdn/a.webp", name: "a.webp", size: 100 },
				{ fileName: "a.png", prefer: "waline" },
			);
			const sendPromise = d.startSend(true);
			assert.equal(d.uploadQueue.length, 1);
			assert.equal(d.uploadQueue[0].localId, idA);

			d.switchRoom("interconnect");
			d.uploadQueue[0].deferred.resolve({
				type: "image",
				url: "https://cdn/a-orig.png",
				name: "a.png",
				size: 500,
			});
			assert.equal(await sendPromise, false);
			assert.equal(d.sentPayloads.length, 0);
			assert.equal(d.state.inputDraft.content, "B 房已有草稿");
			assert.deepEqual(readScopedRoomDraft("waline:userA", "chat", storage), {
				content: "A 房图文",
				mentionEntities: [],
			});
		}

		// 2. Same-room typing T2 mid-upload preserves T2 (input + persisted) while removing sent attachment A
		{
			const storage = createMemoryStorage();
			const d = createAsyncSendComposerDriver(storage);
			d.typeDraft("T1 旧正文");
			const revAfterT1 = d.state.textDraftRevision;
			// Clicking/cursor movement without content change must NOT bump revision
			d.clickInputWithoutEditingText();
			assert.equal(d.state.textDraftRevision, revAfterT1);

			d.addAttachment(
				{ type: "image", url: "https://cdn/a.webp", name: "a.webp", size: 100 },
				{ fileName: "a.png", prefer: "waline" },
			);
			const sendPromise = d.startSend(true);
			d.typeDraft("T2 新输入草稿");
			assert.ok(d.state.textDraftRevision > revAfterT1);

			d.uploadQueue[0].deferred.resolve({
				type: "image",
				url: "https://cdn/a-orig.png",
				name: "a.png",
				size: 500,
			});
			assert.equal(await sendPromise, true);
			assert.equal(d.sentPayloads.length, 1);
			assert.equal(d.sentPayloads[0].content, "T1 旧正文");
			assert.equal(d.sentPayloads[0].attachments.length, 1);
			assert.equal(d.state.inputDraft.content, "T2 新输入草稿");
			assert.deepEqual(readScopedRoomDraft("waline:userA", "chat", storage), {
				content: "T2 新输入草稿",
				mentionEntities: [],
			});
			assert.equal(d.state.pendingImages.length, 0);
			assert.equal(d.state.imageQuality, "compressed");
		}

		// 3. Same-room adding attachment B (even with identical URL!) mid-upload delivers only A and preserves B + source + imageQuality
		{
			const storage = createMemoryStorage();
			const d = createAsyncSendComposerDriver(storage);
			d.typeDraft("发 A");
			const idA = d.addAttachment(
				{
					type: "image",
					url: "https://cdn/same-hash.webp",
					name: "a.webp",
					size: 100,
				},
				{ fileName: "a-orig.png", prefer: "waline" },
			);
			const sendPromise = d.startSend(true);
			const idB = d.addAttachment(
				{
					type: "image",
					url: "https://cdn/same-hash.webp",
					name: "b.webp",
					size: 200,
				},
				{ fileName: "b-orig.png", prefer: "chat" },
			);
			assert.notEqual(idA, idB, "identical URLs must get distinct localIds");

			d.uploadQueue[0].deferred.resolve({
				type: "image",
				url: "https://cdn/a-orig.png",
				name: "a-orig.png",
				size: 500,
			});
			assert.equal(await sendPromise, true);
			assert.equal(d.sentPayloads.length, 1);
			assert.equal(d.sentPayloads[0].attachments.length, 1);
			assert.equal(
				d.sentPayloads[0].attachments[0].url,
				"https://cdn/a-orig.png",
			);
			// B and B's source remain intact, and imageQuality stays "original"
			assert.equal(d.state.pendingImages.length, 1);
			assert.equal(d.state.pendingImages[0].localId, idB);
			assert.deepEqual(d.state.pendingImageSources.get(idB), {
				fileName: "b-orig.png",
				prefer: "chat",
			});
			assert.equal(d.state.pendingImageSources.has(idA), false);
			assert.equal(d.state.imageQuality, "original");
			// Room attachment cache also preserves B
			const cached = d.roomAttachmentDrafts.load(
				buildComposerScopeKey("waline:userA", "chat", ""),
			);
			assert.equal(cached?.pendingImages.length, 1);
			assert.equal(cached?.pendingImages[0].localId, idB);
		}

		// 4. Two pending attachments [A, B]: removing B while A is uploading cancels in-flight batch immediately and never sends removed B
		{
			const storage = createMemoryStorage();
			const d = createAsyncSendComposerDriver(storage);
			const idA = d.addAttachment(
				{ type: "image", url: "https://cdn/a.webp", name: "a.webp", size: 100 },
				{ fileName: "a.png", prefer: "waline" },
			);
			const idB = d.addAttachment(
				{ type: "image", url: "https://cdn/b.webp", name: "b.webp", size: 200 },
				{ fileName: "b.png", prefer: "waline" },
			);
			const sendPromise = d.startSend(true);
			assert.equal(d.state.isSendingAttachments, true);
			assert.equal(d.uploadQueue.length, 1);

			// User clicks × on B while A is uploading -> immediate batch cancellation & send button restored
			d.removeAttachment(idB);
			assert.equal(d.state.isSendingAttachments, false);
			assert.equal(d.state.inflightSendBatch, null);
			assert.equal(d.state.pendingImages.length, 1);
			assert.equal(d.state.pendingImages[0].localId, idA);

			// Old upload for A resolves late -> aborted cleanly, zero payloads sent
			d.uploadQueue[0].deferred.resolve({
				type: "image",
				url: "https://cdn/a-orig.png",
				name: "a.png",
				size: 500,
			});
			assert.equal(await sendPromise, false);
			assert.equal(d.sentPayloads.length, 0);
			// A remains ready for immediate re-send
			assert.equal(d.state.pendingImages.length, 1);
			assert.equal(d.state.pendingImages[0].localId, idA);
		}

		// 4b. Adding a new attachment C mid-upload and then removing C (NOT in inflight batch) must NOT cancel A's batch
		{
			const storage = createMemoryStorage();
			const d = createAsyncSendComposerDriver(storage);
			d.addAttachment(
				{ type: "image", url: "https://cdn/a.webp", name: "a.webp", size: 100 },
				{ fileName: "a.png", prefer: "waline" },
			);
			const sendPromise = d.startSend(true);
			const idC = d.addAttachment(
				{ type: "image", url: "https://cdn/c.webp", name: "c.webp", size: 300 },
				{ fileName: "c.png", prefer: "waline" },
			);
			d.removeAttachment(idC);
			assert.equal(d.state.isSendingAttachments, true);
			d.uploadQueue[0].deferred.resolve({
				type: "image",
				url: "https://cdn/a-orig.png",
				name: "a.png",
				size: 500,
			});
			assert.equal(await sendPromise, true);
			assert.equal(d.sentPayloads.length, 1);
			assert.equal(d.sentPayloads[0].attachments.length, 1);
			assert.equal(d.state.pendingImages.length, 0);
		}
	});

	it("F05 extended counterexamples (5-8) & C-5: rejected send keeps pending items; T1 -> T2 -> Edit M preserves edit box M AND persisted T2; T1 -> Edit M (no T2) clears persisted T1; new/switched reply mid-upload is never wiped", async () => {
		// 5. Rejected send (sendMessage === false) preserves all pending attachments, sources, and text draft
		{
			const storage = createMemoryStorage();
			const d = createAsyncSendComposerDriver(storage);
			d.typeDraft("断网重发草稿");
			const idA = d.addAttachment(
				{ type: "image", url: "https://cdn/a.webp", name: "a.webp", size: 100 },
				{ fileName: "a.png", prefer: "waline" },
			);
			d.setReplyingTo("msg-r1");
			const sendPromise = d.startSend(false);
			d.uploadQueue[0].deferred.resolve({
				type: "image",
				url: "https://cdn/a-orig.png",
				name: "a.png",
				size: 500,
			});
			assert.equal(await sendPromise, false);
			assert.equal(d.state.inputDraft.content, "断网重发草稿");
			assert.equal(d.state.pendingImages.length, 1);
			assert.equal(d.state.pendingImages[0].localId, idA);
			assert.equal(d.state.replyingToUid, "msg-r1");
			assert.equal(d.state.imageQuality, "original");
			assert.deepEqual(readScopedRoomDraft("waline:userA", "chat", storage), {
				content: "断网重发草稿",
				mentionEntities: [],
			});
		}

		// 6. P1-5 + C-5: Send T1 -> type T2 (persisted) -> click Edit M (isEditingSeed=true before prop flush) -> old send finishes -> preserves edit box M AND persisted T2
		{
			const storage = createMemoryStorage();
			const d = createAsyncSendComposerDriver(storage);
			d.typeDraft("T1");
			d.addAttachment(
				{ type: "image", url: "https://cdn/a.webp", name: "a.webp", size: 100 },
				{ fileName: "a.png", prefer: "waline" },
			);
			const sendPromise = d.startSend(true);

			// User types T2 while uploading (persisted to storage)
			d.typeDraft("T2 未发完的新草稿");
			assert.deepEqual(readScopedRoomDraft("waline:userA", "chat", storage), {
				content: "T2 未发完的新草稿",
				mentionEntities: [],
			});

			// User clicks Edit M -> setInputDraft(..., { isEditingSeed: true }) must NOT overwrite persisted T2 or bump revision
			const revBeforeEdit = d.state.textDraftRevision;
			d.startEditBeforePropFlush("msg-M", "历史消息 M 原文");
			assert.equal(d.state.textDraftRevision, revBeforeEdit);
			assert.deepEqual(readScopedRoomDraft("waline:userA", "chat", storage), {
				content: "T2 未发完的新草稿",
				mentionEntities: [],
			});

			// User edits M further in edit mode -> still must NOT bump revision or touch persisted T2
			d.typeDraft("历史消息 M 修改版");
			assert.equal(d.state.textDraftRevision, revBeforeEdit);

			// Old send of T1 + A finishes
			d.uploadQueue[0].deferred.resolve({
				type: "image",
				url: "https://cdn/a-orig.png",
				name: "a.png",
				size: 500,
			});
			assert.equal(await sendPromise, true);
			assert.equal(d.state.inputDraft.content, "历史消息 M 修改版");
			assert.deepEqual(readScopedRoomDraft("waline:userA", "chat", storage), {
				content: "T2 未发完的新草稿",
				mentionEntities: [],
			});

			// Cancelling edit restores T2 intact
			d.cancelEdit();
			assert.equal(d.state.inputDraft.content, "T2 未发完的新草稿");
		}

		// 7. P1-5 second half + C-5: Send T1 -> do NOT type T2 -> directly click Edit M -> old send finishes -> preserves edit box M, clears old persisted T1 so cancelling edit does NOT resurrect T1
		{
			const storage = createMemoryStorage();
			const d = createAsyncSendComposerDriver(storage);
			d.typeDraft("T1 已发正文");
			d.addAttachment(
				{ type: "image", url: "https://cdn/a.webp", name: "a.webp", size: 100 },
				{ fileName: "a.png", prefer: "waline" },
			);
			const sendPromise = d.startSend(true);

			// Directly enter Edit M without typing T2 (C-5 isEditingSeed keeps revision === sentTextDraftRevision)
			const revSent = d.state.textDraftRevision;
			d.startEditBeforePropFlush("msg-M", "历史消息 M 原文");
			assert.equal(d.state.textDraftRevision, revSent);
			d.typeDraft("历史消息 M 修改中");
			assert.equal(d.state.textDraftRevision, revSent);

			// Old send of T1 + A finishes
			d.uploadQueue[0].deferred.resolve({
				type: "image",
				url: "https://cdn/a-orig.png",
				name: "a.png",
				size: 500,
			});
			assert.equal(await sendPromise, true);
			// Edit box is untouched
			assert.equal(d.state.inputDraft.content, "历史消息 M 修改中");
			// Persisted T1 IS cleared so cancelling edit won't resurrect already-sent T1
			assert.equal(readScopedRoomDraft("waline:userA", "chat", storage), null);
			d.cancelEdit();
			assert.equal(d.state.inputDraft.content, "");
		}

		// 8. Replying started or switched mid-upload must NOT be cleared by old send; matching reply IS cleared
		{
			const storage = createMemoryStorage();
			const d = createAsyncSendComposerDriver(storage);
			d.typeDraft("无回复消息");
			d.addAttachment(
				{ type: "image", url: "https://cdn/a.webp", name: "a.webp", size: 100 },
				{ fileName: "a.png", prefer: "waline" },
			);
			const sendPromise = d.startSend(true);
			// Mid-upload, user clicks Reply on msg-new
			d.setReplyingTo("msg-new");
			d.uploadQueue[0].deferred.resolve({
				type: "image",
				url: "https://cdn/a-orig.png",
				name: "a.png",
				size: 500,
			});
			assert.equal(await sendPromise, true);
			assert.equal(d.state.replyingToUid, "msg-new");
			assert.equal(d.state.onClearReplyCalls, 0);
			assert.equal(d.state.imageQuality, "compressed");

			// Now re-enable original quality, send while replying to msg-new, and switch reply target to msg-other mid-upload
			d.setImageQuality("original");
			d.typeDraft("回复 msg-new");
			d.addAttachment(
				{ type: "image", url: "https://cdn/b.webp", name: "b.webp", size: 100 },
				{ fileName: "b.png", prefer: "waline" },
			);
			const sendPromise2 = d.startSend(true);
			d.setReplyingTo("msg-other");
			d.uploadQueue[1].deferred.resolve({
				type: "image",
				url: "https://cdn/b-orig.png",
				name: "b.png",
				size: 500,
			});
			assert.equal(await sendPromise2, true);
			assert.equal(d.state.replyingToUid, "msg-other");
			assert.equal(d.state.onClearReplyCalls, 0);

			// Finally send while replying to msg-other without switching -> SHOULD clear reply
			d.typeDraft("真正发给 msg-other");
			assert.equal(await d.startSend(true), true);
			assert.equal(d.state.replyingToUid, "");
			assert.equal(d.state.onClearReplyCalls, 1);
		}

		// Verify mention entity signature sensitivity in buildChatDraftTextSignature
		assert.notEqual(
			buildChatDraftTextSignature({
				content: "@Alice hi",
				mentionEntities: [{ offset: 0, length: 6, userKey: "u:alice1" }],
			}),
			buildChatDraftTextSignature({
				content: "@Alice hi",
				mentionEntities: [{ offset: 0, length: 6, userKey: "u:alice2" }],
			}),
		);
	});

	it("F06 counterexamples (9-11): same-room/same-thread first login preserves & claims; cross-room (assistant -> chat) and cross-thread first login return login-switch-scope without overwriting target draft; same-room login while editing returns noop", () => {
		// 9. Same-room and same-thread first login preserve and claim
		assert.deepEqual(
			resolveComposerScopeTransition(
				{ ownerKey: "", roomId: "chat", threadUid: "" },
				{ ownerKey: "waline:userA", roomId: "chat", threadUid: "" },
				{ hasUnsavedComposerContent: true, isEditing: false },
			),
			{
				kind: "login-preserve-and-claim",
				scope: { ownerKey: "waline:userA", roomId: "chat", threadUid: "" },
			},
		);
		assert.deepEqual(
			resolveComposerScopeTransition(
				{ ownerKey: "", roomId: "chat", threadUid: "root_1" },
				{ ownerKey: "waline:userA", roomId: "chat", threadUid: "root_1" },
				{ hasUnsavedComposerContent: true, isEditing: false },
			),
			{
				kind: "login-preserve-and-claim",
				scope: {
					ownerKey: "waline:userA",
					roomId: "chat",
					threadUid: "root_1",
				},
			},
		);

		// 10a. Cross-room first login (""|assistant -> U|chat via room:init or auth:ok) returns login-switch-scope and preserves target room's saved draft
		const storage = createMemoryStorage();
		writeScopedRoomDraft(
			"waline:userA",
			"chat",
			{ content: "userA 在闲聊房的既有草稿", mentionEntities: [] },
			storage,
		);
		const crossRoomAction = resolveComposerScopeTransition(
			{ ownerKey: "", roomId: "assistant", threadUid: "" },
			{ ownerKey: "waline:userA", roomId: "chat", threadUid: "" },
			{ hasUnsavedComposerContent: true, isEditing: false },
		);
		assert.deepEqual(crossRoomAction, {
			kind: "login-switch-scope",
			prevScope: { ownerKey: "", roomId: "assistant", threadUid: "" },
			nextScope: { ownerKey: "waline:userA", roomId: "chat", threadUid: "" },
		});
		// Target room draft must NEVER be overwritten and loads cleanly
		assert.deepEqual(
			readScopedRoomDraft(
				crossRoomAction.nextScope.ownerKey,
				crossRoomAction.nextScope.roomId,
				storage,
			),
			{ content: "userA 在闲聊房的既有草稿", mentionEntities: [] },
		);

		// 10b. Cross-thread first login (""|chat|t1 -> U|chat|t2) returns login-switch-scope
		assert.deepEqual(
			resolveComposerScopeTransition(
				{ ownerKey: "", roomId: "chat", threadUid: "t1" },
				{ ownerKey: "waline:userA", roomId: "chat", threadUid: "t2" },
				{ hasUnsavedComposerContent: true, isEditing: false },
			),
			{
				kind: "login-switch-scope",
				prevScope: { ownerKey: "", roomId: "chat", threadUid: "t1" },
				nextScope: {
					ownerKey: "waline:userA",
					roomId: "chat",
					threadUid: "t2",
				},
			},
		);

		// 10c. Thread reply scope transition (ChatThreadView production function)
		assert.deepEqual(
			resolveThreadReplyScopeTransition(
				{ ownerKey: "", roomId: "chat", rootUid: "r1" },
				{ ownerKey: "waline:userA", roomId: "chat", rootUid: "r1" },
			),
			{ kind: "login-claim-or-restore" },
		);
		assert.deepEqual(
			resolveThreadReplyScopeTransition(
				{ ownerKey: "", roomId: "assistant", rootUid: "r1" },
				{ ownerKey: "waline:userA", roomId: "chat", rootUid: "r1" },
			),
			{ kind: "login-reset-and-restore" },
		);
		assert.deepEqual(
			resolveThreadReplyScopeTransition(
				{ ownerKey: "", roomId: "chat", rootUid: "r1" },
				{ ownerKey: "waline:userA", roomId: "chat", rootUid: "r2" },
			),
			{ kind: "login-reset-and-restore" },
		);
		assert.deepEqual(
			resolveThreadReplyScopeTransition(
				{ ownerKey: "waline:userA", roomId: "chat", rootUid: "r1" },
				{ ownerKey: "", roomId: "chat", rootUid: "r1" },
			),
			{ kind: "logout-clear", prevOwnerKey: "waline:userA" },
		);
		assert.deepEqual(
			resolveThreadReplyScopeTransition(
				{ ownerKey: "waline:userA", roomId: "chat", rootUid: "r1" },
				{ ownerKey: "waline:userB", roomId: "chat", rootUid: "r1" },
			),
			{ kind: "switch-clear-and-restore", prevOwnerKey: "waline:userA" },
		);

		// 11. Same-room first login while editing prioritizes isEditing -> returns noop (even with unsaved content!)
		assert.deepEqual(
			resolveComposerScopeTransition(
				{ ownerKey: "", roomId: "chat", threadUid: "" },
				{ ownerKey: "waline:userA", roomId: "chat", threadUid: "" },
				{ hasUnsavedComposerContent: true, isEditing: true },
			),
			{ kind: "noop" },
		);

		// Static production wiring checks across ChatComposer, ChatWindow, and ChatThreadView
		const composerSrc = fs.readFileSync(
			path.join(
				ROOT_DIR,
				"src/components/pages/chat/window/ChatComposer.svelte",
			),
			"utf8",
		);
		assert.ok(
			composerSrc.includes("validateInflightSendBatch(") &&
				composerSrc.includes("reconcilePostSendComposerState(") &&
				composerSrc.includes("shouldCancelInflightSendBatch(") &&
				composerSrc.includes("advanceTextDraftRevision(") &&
				composerSrc.includes("createPendingAttachmentLocalId()"),
			"ChatComposer.svelte must wire all production F05 helpers from chatDraftScope.ts.",
		);
		assert.ok(
			composerSrc.includes("{#each pendingImages as att (att.localId)}"),
			"ChatComposer.svelte must key pendingImages by stable att.localId (C-5).",
		);
		assert.ok(
			composerSrc.includes('action.kind === "login-switch-scope"'),
			"ChatComposer.svelte must handle login-switch-scope with transient sweep and isolated load.",
		);

		const windowSrc = fs.readFileSync(
			path.join(ROOT_DIR, "src/components/pages/chat/ChatWindow.svelte"),
			"utf8",
		);
		assert.ok(
			windowSrc.includes("isEditingSeed: true"),
			"ChatWindow.svelte handleStartEdit must pass { isEditingSeed: true } to setInputDraft (C-5).",
		);

		const threadSrc = fs.readFileSync(
			path.join(ROOT_DIR, "src/components/pages/chat/ChatThreadView.svelte"),
			"utf8",
		);
		assert.ok(
			threadSrc.includes("isEditingSeed: true") &&
				threadSrc.includes("resolveThreadReplyScopeTransition(") &&
				threadSrc.includes("lastThreadScope"),
			"ChatThreadView.svelte must pass { isEditingSeed: true } and guard first-login reply claim with lastThreadScope.",
		);
	});

	it("K06 + D-5: in-memory anonymous cross-scope recovery preserves text & shifted @mentions without touching localStorage, isolates accounts/rooms/threads, and unregisters cleanup on ChatSessionStore.dispose()", () => {
		const loadChatSessionStore = () => {
			const relPath = "src/components/pages/chat/stores/chatSession.svelte.ts";
			const raw = fs.readFileSync(path.join(ROOT_DIR, relPath), "utf8");
			const esmJs = ts.transpileModule(raw, {
				compilerOptions: {
					target: ts.ScriptTarget.ES2022,
					module: ts.ModuleKind.ESNext,
				},
			}).outputText;
			const compiled = compileModule(esmJs, {
				filename: path.basename(relPath),
				generate: "client",
			}).js.code;
			const cjsJs = ts.transpileModule(compiled, {
				compilerOptions: {
					target: ts.ScriptTarget.ES2022,
					module: ts.ModuleKind.CommonJS,
				},
			}).outputText;
			const moduleExports: Record<string, unknown> = {};
			const moduleObj = { exports: moduleExports };
			const evaluator = new Function("require", "exports", "module", cjsJs) as (
				req: (specifier: string) => unknown,
				exp: Record<string, unknown>,
				mod: { exports: Record<string, unknown> },
			) => void;
			evaluator(
				(specifier: string) => {
					switch (specifier) {
						case "svelte/internal/client":
							return svelteClient;
						case "@/core/selectionStore":
							return { replaceCommittedPageUrl };
						case "../window/chatDraftScope":
							return {
								createAnonymousRecoveryStore,
								normalizeChatDraftOwnerKey,
								registerOwnerScopedCleanup,
							};
						case "../services/auth":
							return {
								readInitialCachedUser: () => null,
								resolveInitialAuth: () => null,
							};
						case "../services/format":
							return { getOrCreateVisitorId: () => "v-test" };
						case "../chatSwipeDismiss":
							return { formatSwipeBackdropAlpha: () => "0.5" };
						case "../chatPush":
							return {
								chatPushUnavailableReason: () => null,
								disableChatPush: async () => {},
								enableChatPush: async () => {},
								isIOSDevice: () => false,
								prepareChatPush: async () => ({ subscription: null }),
								readChatPushSettings: () => null,
								requestNotificationPermission: async () => "default",
								supportsChatPush: () => false,
								testChatPush: async () => ({ status: "sent", cooldownMs: 0 }),
								updateChatPushMode: async () => "missing",
							};
						default:
							throw new Error(
								`Unexpected import in ChatSessionStore: ${specifier}`,
							);
					}
				},
				moduleExports,
				moduleObj,
			);
			return moduleObj.exports.ChatSessionStore as new () => {
				currentUser: { userKey: string; name: string } | null;
				readonly anonymousRecoveryEntry: {
					content: string;
					mentionEntities: Array<{
						offset: number;
						length: number;
						userKey: string;
					}>;
					originRoomId: string;
					originThreadUid: string;
					sessionOwnerKey: string;
					stashedAt: number;
				} | null;
				activeThreadComposerContext: {
					roomId: string;
					threadRootUid: string;
				} | null;
				registerActiveThreadComposerContext: (context: {
					roomId: string;
					threadRootUid: string;
				}) => () => void;
				stashAnonymousRecovery: (entry: {
					content: string;
					mentionEntities: Array<{
						offset: number;
						length: number;
						userKey: string;
					}>;
					originRoomId: string;
					originThreadUid: string;
					sessionOwnerKey: string;
					stashedAt?: number;
				}) => unknown;
				getAnonymousRecoveryForSession: (ownerKey: string) => unknown;
				findMatchingAnonymousRecovery: (
					ownerKey: string,
					roomId: string,
					threadUid?: string,
				) => {
					content: string;
					mentionEntities: Array<{
						offset: number;
						length: number;
						userKey: string;
					}>;
					originRoomId: string;
					originThreadUid: string;
					sessionOwnerKey: string;
					stashedAt: number;
				} | null;
				clearAnonymousRecoveryContext: (
					ownerKey: string,
					roomId: string,
					threadUid?: string,
				) => boolean;
				clearAnonymousRecoveryForOwner: (ownerKey: string) => boolean;
				clearAllAnonymousRecovery: () => boolean;
				dispose: () => void;
			};
		};

		// 1. Same-room first login continues to preserve & claim (no cross-scope recovery needed)
		assert.deepEqual(
			resolveComposerScopeTransition(
				{ ownerKey: "", roomId: "chat", threadUid: "" },
				{ ownerKey: "waline:user1", roomId: "chat", threadUid: "" },
				{ hasUnsavedComposerContent: true, isEditing: false },
			),
			{
				kind: "login-preserve-and-claim",
				scope: { ownerKey: "waline:user1", roomId: "chat", threadUid: "" },
			},
		);

		// 2. Anonymous input with @mention in room A ("assistant") -> same-tick login redirect to room B ("chat")
		const storage = createMemoryStorage();
		writeScopedRoomDraft(
			"waline:user1",
			"chat",
			{
				content: "user1 在闲聊房的原草稿",
				mentionEntities: [],
			},
			storage,
		);
		const storageKeysBeforeLogin = Array.from(storage.data.keys());
		const storageSnapshotBeforeLogin = new Map(storage.data);

		const anonContent = "你好 @Alice 这是匿名房 A 未发出的问题 @Bob 请看";
		const aliceOffset = anonContent.indexOf("@Alice");
		const bobOffset = anonContent.indexOf("@Bob");
		const anonDraftInA = {
			content: anonContent,
			mentionEntities: [
				{ offset: aliceOffset, length: 6, userKey: "waline:alice" },
				{ offset: bobOffset, length: 4, userKey: "waline:bob" },
			],
		};
		assert.equal(
			anonDraftInA.content.slice(
				anonDraftInA.mentionEntities[0].offset,
				anonDraftInA.mentionEntities[0].offset +
					anonDraftInA.mentionEntities[0].length,
			),
			"@Alice",
		);
		assert.equal(
			anonDraftInA.content.slice(
				anonDraftInA.mentionEntities[1].offset,
				anonDraftInA.mentionEntities[1].offset +
					anonDraftInA.mentionEntities[1].length,
			),
			"@Bob",
		);

		const crossAction = resolveComposerScopeTransition(
			{ ownerKey: "", roomId: "assistant", threadUid: "" },
			{ ownerKey: "waline:user1", roomId: "chat", threadUid: "" },
			{ hasUnsavedComposerContent: true, isEditing: false },
		);
		assert.equal(crossAction.kind, "login-switch-scope");

		// Pure in-memory store with ZERO localStorage/sessionStorage access
		const recoveryStore = createAnonymousRecoveryStore();
		// Reject blank content or missing roomId for both logged-in and anonymous sessions
		assert.equal(
			recoveryStore.stash({
				content: "   ",
				mentionEntities: [],
				originRoomId: "assistant",
				originThreadUid: "",
				sessionOwnerKey: "waline:user1",
			}),
			null,
		);
		assert.equal(
			recoveryStore.stash({
				content: "   ",
				mentionEntities: [],
				originRoomId: "assistant",
				originThreadUid: "",
				sessionOwnerKey: "",
			}),
			null,
		);
		assert.equal(
			recoveryStore.stash({
				content: "缺少房间标识",
				mentionEntities: [],
				originRoomId: "   ",
				originThreadUid: "",
				sessionOwnerKey: "",
			}),
			null,
		);
		// R05-05 contract: sessionOwnerKey === "" stashes into isolated in-memory anonymous slot
		// (strictly invisible to logged-in accounts until explicitly claimed)
		const anonSessionEntry = recoveryStore.stash({
			content: "当前匿名会话暂存文本",
			mentionEntities: [],
			originRoomId: "assistant",
			originThreadUid: "",
			sessionOwnerKey: "",
		});
		assert.ok(anonSessionEntry);
		assert.equal(anonSessionEntry.sessionOwnerKey, "");
		assert.equal(
			recoveryStore.getForSession("")?.content,
			"当前匿名会话暂存文本",
		);
		assert.equal(recoveryStore.getForSession("waline:user1"), null);
		assert.equal(
			recoveryStore.findMatchingContext("waline:user1", "assistant", ""),
			null,
		);
		assert.equal(recoveryStore.clearContext("", "assistant", ""), true);
		assert.equal(recoveryStore.size, 0);

		const stashed = recoveryStore.stash({
			content: anonDraftInA.content,
			mentionEntities: anonDraftInA.mentionEntities,
			originRoomId: crossAction.prevScope.roomId,
			originThreadUid: crossAction.prevScope.threadUid,
			sessionOwnerKey: crossAction.nextScope.ownerKey,
			stashedAt: 1700000000000,
		});
		assert.ok(stashed);
		assert.equal(stashed.content, anonDraftInA.content);
		assert.deepEqual(stashed.mentionEntities, anonDraftInA.mentionEntities);
		assert.equal(stashed.originRoomId, "assistant");
		assert.equal(stashed.originThreadUid, "");
		assert.equal(stashed.sessionOwnerKey, "waline:user1");

		// Target room B draft is completely untouched, and ZERO anonymous entry was written to storage
		assert.deepEqual(readScopedRoomDraft("waline:user1", "chat", storage), {
			content: "user1 在闲聊房的原草稿",
			mentionEntities: [],
		});
		assert.deepEqual(Array.from(storage.data.keys()), storageKeysBeforeLogin);
		assert.deepEqual(storage.data, storageSnapshotBeforeLogin);

		// Strict context isolation: room B ("chat") and thread ("assistant", "t1") must NOT match origin ("assistant", "")
		assert.equal(
			recoveryStore.findMatchingContext("waline:user1", "chat", ""),
			null,
		);
		assert.equal(
			recoveryStore.findMatchingContext("waline:user1", "assistant", "t1"),
			null,
		);
		// Cross-account isolation: user2 sees neither session entry nor matching context
		assert.equal(recoveryStore.getForSession("waline:user2"), null);
		assert.equal(
			recoveryStore.findMatchingContext("waline:user2", "assistant", ""),
			null,
		);
		// Session-level banner in room B can still copy original text for user1
		assert.equal(
			recoveryStore.getForSession("waline:user1")?.content,
			anonDraftInA.content,
		);

		// 3. Returning to origin room A: empty composer -> mode "restore"; non-empty composer -> mode "append" with exact +(existing.length + 1) @mention offset shift
		const matchedOrigin = recoveryStore.findMatchingContext(
			"waline:user1",
			"assistant",
			"",
		);
		assert.ok(matchedOrigin);

		const restoredIntoEmpty = mergeRecoveryDraftWithExisting(
			{ content: "   ", mentionEntities: [] },
			{
				content: matchedOrigin.content,
				mentionEntities: matchedOrigin.mentionEntities,
			},
		);
		assert.equal(restoredIntoEmpty.mode, "restore");
		assert.equal(restoredIntoEmpty.draft.content, anonDraftInA.content);
		assert.deepEqual(
			restoredIntoEmpty.draft.mentionEntities,
			anonDraftInA.mentionEntities,
		);

		const existingInOrigin = {
			content: "已有草稿 @Carol",
			mentionEntities: [{ offset: 5, length: 6, userKey: "waline:carol" }],
		};
		assert.equal(
			existingInOrigin.content.slice(
				existingInOrigin.mentionEntities[0].offset,
				existingInOrigin.mentionEntities[0].offset +
					existingInOrigin.mentionEntities[0].length,
			),
			"@Carol",
		);

		const appendedToNonEmpty = mergeRecoveryDraftWithExisting(
			existingInOrigin,
			{
				content: matchedOrigin.content,
				mentionEntities: matchedOrigin.mentionEntities,
			},
		);
		assert.equal(appendedToNonEmpty.mode, "append");
		const expectedMergedContent = `${existingInOrigin.content}\n${anonDraftInA.content}`;
		const expectedShift = existingInOrigin.content.length + 1;
		assert.equal(appendedToNonEmpty.draft.content, expectedMergedContent);
		assert.deepEqual(appendedToNonEmpty.draft.mentionEntities, [
			{ offset: 5, length: 6, userKey: "waline:carol" },
			{
				offset: anonDraftInA.mentionEntities[0].offset + expectedShift,
				length: 6,
				userKey: "waline:alice",
			},
			{
				offset: anonDraftInA.mentionEntities[1].offset + expectedShift,
				length: 4,
				userKey: "waline:bob",
			},
		]);
		// Verify every single merged @mention slices back to its exact label and survives mentionRanges() intact
		const normalizedRanges = mentionRanges(
			appendedToNonEmpty.draft.content,
			appendedToNonEmpty.draft.mentionEntities,
		);
		assert.equal(normalizedRanges.length, 3);
		assert.deepEqual(
			normalizedRanges.map((m) =>
				appendedToNonEmpty.draft.content.slice(m.offset, m.offset + m.length),
			),
			["@Carol", "@Alice", "@Bob"],
		);

		// 4. Real compiled ChatSessionStore lifecycle: shared across main/thread composers, owner-scoped cleanup, logout/switch purge, and zero-leak dispose()
		const ChatSessionStoreCtor = loadChatSessionStore();
		const session = new ChatSessionStoreCtor();
		try {
			session.currentUser = { userKey: "waline:user1", name: "User 1" };
			session.stashAnonymousRecovery({
				content: anonDraftInA.content,
				mentionEntities: anonDraftInA.mentionEntities,
				originRoomId: "chat",
				originThreadUid: "t_root_1",
				sessionOwnerKey: "waline:user1",
			});

			// Reactive entry visible to user1, matches only exact thread (chat, t_root_1)
			assert.equal(
				session.anonymousRecoveryEntry?.content,
				anonDraftInA.content,
			);
			assert.equal(
				session.findMatchingAnonymousRecovery("waline:user1", "chat", ""),
				null,
			);
			assert.equal(
				session.findMatchingAnonymousRecovery(
					"waline:user1",
					"chat",
					"t_root_2",
				),
				null,
			);
			assert.equal(
				session.findMatchingAnonymousRecovery(
					"waline:user1",
					"chat",
					"t_root_1",
				)?.content,
				anonDraftInA.content,
			);

			// Switching to user2 immediately hides user1's entry; owner-scoped cleanup destroys user1's entry
			session.currentUser = { userKey: "waline:user2", name: "User 2" };
			assert.equal(session.anonymousRecoveryEntry, null);
			purgeAllOwnerScopedCaches("waline:user1");
			assert.equal(
				session.getAnonymousRecoveryForSession("waline:user1"),
				null,
			);
			// Re-logging into user1 after logout/switch must NEVER resurrect cleared draft
			session.currentUser = { userKey: "waline:user1", name: "User 1" };
			assert.equal(session.anonymousRecoveryEntry, null);

			// Stash again, then verify dispose() clears entries AND unregisters owner-scoped cleanup hook (zero Set closure leak)
			session.stashAnonymousRecovery({
				content: "离页待清理草稿",
				mentionEntities: [],
				originRoomId: "assistant",
				originThreadUid: "",
				sessionOwnerKey: "waline:user1",
			});
			assert.equal(session.anonymousRecoveryEntry?.content, "离页待清理草稿");

			let clearForOwnerCallsAfterDispose = 0;
			const origClearForOwner =
				session.clearAnonymousRecoveryForOwner.bind(session);
			session.clearAnonymousRecoveryForOwner = (ownerKey: string) => {
				clearForOwnerCallsAfterDispose += 1;
				return origClearForOwner(ownerKey);
			};

			session.dispose();
			assert.equal(session.anonymousRecoveryEntry, null);
			assert.equal(
				session.getAnonymousRecoveryForSession("waline:user1"),
				null,
			);

			// After dispose(), purging owner caches globally MUST NOT invoke the disposed session's callback
			purgeAllOwnerScopedCaches("waline:user1");
			assert.equal(
				clearForOwnerCallsAfterDispose,
				0,
				"ChatSessionStore.dispose() must unregister its registerOwnerScopedCleanup callback to prevent module-level Set closure leaks",
			);
		} finally {
			session.dispose();
		}

		// 5. Static wiring guard on ChatComposer.svelte for K06 + D-5 + R-C04-B2B-B (P1-1, P2-2)
		const composerSrc = fs.readFileSync(
			path.join(
				ROOT_DIR,
				"src/components/pages/chat/window/ChatComposer.svelte",
			),
			"utf8",
		);
		assert.ok(
			composerSrc.includes("session.stashAnonymousRecovery(") &&
				composerSrc.includes("mergeRecoveryDraftWithExisting(") &&
				composerSrc.includes("resolveComposerAnonymousRecoveryBanner(") &&
				composerSrc.includes("session.registerActiveThreadComposerContext(") &&
				composerSrc.includes("wasPreviewingMarkdown") &&
				composerSrc.includes("void tick().then(() => {") &&
				composerSrc.includes("focusInput(true);") &&
				composerSrc.includes("恢复到输入框") &&
				composerSrc.includes("追加到末尾") &&
				composerSrc.includes("复制原文字") &&
				composerSrc.includes("忽略") &&
				composerSrc.includes("navigator.clipboard.writeText"),
			"ChatComposer.svelte must wire K06 + D-5 stash, non-overwrite merge, unified banner resolver, thread composer registration, post-preview tick() focus, inline recovery actions, and clipboard fallback.",
		);
	});

	it("R-C04-B2B-B P1-1 & P2-1: arbitrates split/center/modal/stats single-banner quadrants (Paths A/B/C + Matrix $eventId alias) and clips out-of-bounds/negative mentionEntities", () => {
		const loadChatSessionStore = () => {
			const relPath = "src/components/pages/chat/stores/chatSession.svelte.ts";
			const raw = fs.readFileSync(path.join(ROOT_DIR, relPath), "utf8");
			const esmJs = ts.transpileModule(raw, {
				compilerOptions: {
					target: ts.ScriptTarget.ES2022,
					module: ts.ModuleKind.ESNext,
				},
			}).outputText;
			const compiled = compileModule(esmJs, {
				filename: path.basename(relPath),
				generate: "client",
			}).js.code;
			const cjsJs = ts.transpileModule(compiled, {
				compilerOptions: {
					target: ts.ScriptTarget.ES2022,
					module: ts.ModuleKind.CommonJS,
				},
			}).outputText;
			const moduleExports: Record<string, unknown> = {};
			const moduleObj = { exports: moduleExports };
			const evaluator = new Function("require", "exports", "module", cjsJs) as (
				req: (specifier: string) => unknown,
				exp: Record<string, unknown>,
				mod: { exports: Record<string, unknown> },
			) => void;
			evaluator(
				(specifier: string) => {
					switch (specifier) {
						case "svelte/internal/client":
							return svelteClient;
						case "@/core/selectionStore":
							return { replaceCommittedPageUrl };
						case "../window/chatDraftScope":
							return {
								createAnonymousRecoveryStore,
								normalizeChatDraftOwnerKey,
								registerOwnerScopedCleanup,
							};
						case "../services/auth":
							return {
								readInitialCachedUser: () => null,
								resolveInitialAuth: () => null,
							};
						case "../services/format":
							return { getOrCreateVisitorId: () => "v-p1" };
						case "../chatSwipeDismiss":
							return { formatSwipeBackdropAlpha: () => "0.5" };
						case "../chatPush":
							return {
								chatPushUnavailableReason: () => null,
								disableChatPush: async () => {},
								enableChatPush: async () => {},
								isIOSDevice: () => false,
								prepareChatPush: async () => ({ subscription: null }),
								readChatPushSettings: () => null,
								requestNotificationPermission: async () => "default",
								supportsChatPush: () => false,
								testChatPush: async () => ({ status: "sent", cooldownMs: 0 }),
								updateChatPushMode: async () => "missing",
							};
						default:
							throw new Error(
								`Unexpected import in ChatSessionStore: ${specifier}`,
							);
					}
				},
				moduleExports,
				moduleObj,
			);
			return moduleObj.exports.ChatSessionStore as new () => {
				currentUser: { userKey: string; name: string } | null;
				activeThreadComposerContext: {
					roomId: string;
					threadRootUid: string;
				} | null;
				registerActiveThreadComposerContext: (context: {
					roomId: string;
					threadRootUid: string;
				}) => () => void;
				stashAnonymousRecovery: (entry: {
					content: string;
					mentionEntities: Array<{
						offset: number;
						length: number;
						userKey: string;
					}>;
					originRoomId: string;
					originThreadUid: string;
					sessionOwnerKey: string;
				}) => {
					content: string;
					mentionEntities: Array<{
						offset: number;
						length: number;
						userKey: string;
					}>;
					originRoomId: string;
					originThreadUid: string;
					sessionOwnerKey: string;
					stashedAt: number;
				} | null;
				readonly anonymousRecoveryEntry: {
					content: string;
					mentionEntities: Array<{
						offset: number;
						length: number;
						userKey: string;
					}>;
					originRoomId: string;
					originThreadUid: string;
					sessionOwnerKey: string;
					stashedAt: number;
				} | null;
				findMatchingAnonymousRecovery: (
					ownerKey: string,
					roomId: string,
					threadUid?: string,
				) => {
					content: string;
					mentionEntities: Array<{
						offset: number;
						length: number;
						userKey: string;
					}>;
					originRoomId: string;
					originThreadUid: string;
					sessionOwnerKey: string;
					stashedAt: number;
				} | null;
				dispose: () => void;
			};
		};

		const ChatSessionStoreCtor = loadChatSessionStore();
		const session = new ChatSessionStoreCtor();
		try {
			session.currentUser = { userKey: "waline:user1", name: "User 1" };

			// Path A: split + centerViewMode="chat", cross-thread t1 -> t2 must render ONLY on main composer (0 duplication)
			const threadOriginEntry = session.stashAnonymousRecovery({
				content: "线程 t1 未发送草稿",
				mentionEntities: [],
				originRoomId: "chat",
				originThreadUid: "t1",
				sessionOwnerKey: "waline:user1",
			});
			assert.ok(threadOriginEntry);
			const unregT2 = session.registerActiveThreadComposerContext({
				roomId: "chat",
				threadRootUid: "t2",
			});
			const pathAMain = resolveComposerAnonymousRecoveryBanner({
				activeUserKey: "waline:user1",
				isThreadMode: false,
				centerViewMode: "chat",
				inspectorPlacement: "split",
				matchingEntry: session.findMatchingAnonymousRecovery(
					"waline:user1",
					"chat",
					"",
				),
				sessionEntry: session.anonymousRecoveryEntry,
				activeThreadComposerContext: session.activeThreadComposerContext,
				fallbackActiveThreadCandidates: [
					{ roomId: "chat", threadRootUid: "t2" },
				],
			});
			const pathAThread = resolveComposerAnonymousRecoveryBanner({
				activeUserKey: "waline:user1",
				isThreadMode: true,
				centerViewMode: "chat",
				inspectorPlacement: "split",
				matchingEntry: session.findMatchingAnonymousRecovery(
					"waline:user1",
					"chat",
					"t2",
				),
				sessionEntry: session.anonymousRecoveryEntry,
				activeThreadComposerContext: session.activeThreadComposerContext,
			});
			assert.deepEqual(pathAMain, {
				entry: threadOriginEntry,
				isOriginContext: false,
			});
			assert.equal(
				pathAThread,
				null,
				"Path A: split thread t2 must suppress duplicate non-origin banner when main composer is visible",
			);

			// Path B: split + centerViewMode="stats" with room-origin stash -> hidden main composer returns null, visible split thread takes over (never 0 visible banners!)
			const roomOriginEntry = session.stashAnonymousRecovery({
				content: "主房未发送草稿",
				mentionEntities: [],
				originRoomId: "assistant",
				originThreadUid: "",
				sessionOwnerKey: "waline:user1",
			});
			assert.ok(roomOriginEntry);
			const pathBMain = resolveComposerAnonymousRecoveryBanner({
				activeUserKey: "waline:user1",
				isThreadMode: false,
				centerViewMode: "stats",
				inspectorPlacement: "split",
				matchingEntry: session.findMatchingAnonymousRecovery(
					"waline:user1",
					"assistant",
					"",
				),
				sessionEntry: session.anonymousRecoveryEntry,
				activeThreadComposerContext: session.activeThreadComposerContext,
			});
			const pathBThread = resolveComposerAnonymousRecoveryBanner({
				activeUserKey: "waline:user1",
				isThreadMode: true,
				centerViewMode: "stats",
				inspectorPlacement: "split",
				matchingEntry: session.findMatchingAnonymousRecovery(
					"waline:user1",
					"chat",
					"t2",
				),
				sessionEntry: session.anonymousRecoveryEntry,
				activeThreadComposerContext: session.activeThreadComposerContext,
			});
			assert.equal(
				pathBMain,
				null,
				"Path B: hidden main composer under stats mode must not emit hidden role=status banner",
			);
			assert.deepEqual(
				pathBThread,
				{
					entry: roomOriginEntry,
					isOriginContext: false,
				},
				"Path B: visible split thread composer must take over banner while main composer is hidden by stats",
			);

			// Path C: Matrix $eventId alias ($ev1 in activeThreadRoute vs canonical m_100 from fetchedRoot)
			const matrixThreadEntry = session.stashAnonymousRecovery({
				content: "互联线程 m_100 匿名草稿",
				mentionEntities: [],
				originRoomId: "interconnect",
				originThreadUid: "m_100",
				sessionOwnerKey: "waline:user1",
			});
			assert.ok(matrixThreadEntry);

			// C1: Mounted thread composer registers canonical m_100 (even when fetchedRoot is NOT in room.messages and route.rootUid is "$ev1")
			const unregM100 = session.registerActiveThreadComposerContext({
				roomId: "interconnect",
				threadRootUid: "m_100",
			});
			// Stale unregister from previous thread t2 MUST NOT clobber newer m_100 registration!
			unregT2();
			assert.deepEqual(session.activeThreadComposerContext, {
				roomId: "interconnect",
				threadRootUid: "m_100",
			});

			const pathC1Main = resolveComposerAnonymousRecoveryBanner({
				activeUserKey: "waline:user1",
				isThreadMode: false,
				centerViewMode: "chat",
				inspectorPlacement: "split",
				matchingEntry: null,
				sessionEntry: session.anonymousRecoveryEntry,
				activeThreadComposerContext: session.activeThreadComposerContext,
				fallbackActiveThreadCandidates: [
					{ roomId: "interconnect", threadRootUid: "$ev1" },
				],
			});
			const pathC1Thread = resolveComposerAnonymousRecoveryBanner({
				activeUserKey: "waline:user1",
				isThreadMode: true,
				centerViewMode: "chat",
				inspectorPlacement: "split",
				matchingEntry: session.findMatchingAnonymousRecovery(
					"waline:user1",
					"interconnect",
					"m_100",
				),
				sessionEntry: session.anonymousRecoveryEntry,
				activeThreadComposerContext: session.activeThreadComposerContext,
			});
			assert.equal(
				pathC1Main,
				null,
				"Path C: main composer must suppress contradictory banner when split thread composer matches canonical m_100",
			);
			assert.deepEqual(pathC1Thread, {
				entry: matrixThreadEntry,
				isOriginContext: true,
			});

			// C2: First-frame fallback before $effect registers activeThreadComposerContext (resolved via room.messages alias "$ev1" -> "m_100")
			const pathC2MainFirstFrame = resolveComposerAnonymousRecoveryBanner({
				activeUserKey: "waline:user1",
				isThreadMode: false,
				centerViewMode: "chat",
				inspectorPlacement: "split",
				matchingEntry: null,
				sessionEntry: session.anonymousRecoveryEntry,
				activeThreadComposerContext: null,
				fallbackActiveThreadCandidates: [
					{ roomId: "interconnect", threadRootUid: "$ev1" },
					{ roomId: "interconnect", threadRootUid: "m_100" },
				],
			});
			assert.equal(pathC2MainFirstFrame, null);

			// Center & modal inspector placements: hidden/covered main composer yields to thread composer
			for (const placement of ["center", "modal"] as const) {
				const hiddenMain = resolveComposerAnonymousRecoveryBanner({
					activeUserKey: "waline:user1",
					isThreadMode: false,
					centerViewMode: "chat",
					inspectorPlacement: placement,
					matchingEntry: null,
					sessionEntry: session.anonymousRecoveryEntry,
					activeThreadComposerContext: session.activeThreadComposerContext,
				});
				const activeThreadOrigin = resolveComposerAnonymousRecoveryBanner({
					activeUserKey: "waline:user1",
					isThreadMode: true,
					centerViewMode: "chat",
					inspectorPlacement: placement,
					matchingEntry: matrixThreadEntry,
					sessionEntry: session.anonymousRecoveryEntry,
					activeThreadComposerContext: session.activeThreadComposerContext,
				});
				const activeThreadOther = resolveComposerAnonymousRecoveryBanner({
					activeUserKey: "waline:user1",
					isThreadMode: true,
					centerViewMode: "chat",
					inspectorPlacement: placement,
					matchingEntry: null,
					sessionEntry: session.anonymousRecoveryEntry,
					activeThreadComposerContext: session.activeThreadComposerContext,
				});
				assert.equal(hiddenMain, null);
				assert.deepEqual(activeThreadOrigin, {
					entry: matrixThreadEntry,
					isOriginContext: true,
				});
				assert.deepEqual(activeThreadOther, {
					entry: matrixThreadEntry,
					isOriginContext: false,
				});
			}

			// Exiting thread drawer unregisters activeThreadComposerContext and seamlessly flows recovery banner back to main composer
			unregM100();
			assert.equal(session.activeThreadComposerContext, null);
			const afterExitMain = resolveComposerAnonymousRecoveryBanner({
				activeUserKey: "waline:user1",
				isThreadMode: false,
				centerViewMode: "chat",
				inspectorPlacement: "none",
				matchingEntry: null,
				sessionEntry: session.anonymousRecoveryEntry,
				activeThreadComposerContext: session.activeThreadComposerContext,
			});
			assert.deepEqual(afterExitMain, {
				entry: matrixThreadEntry,
				isOriginContext: false,
			});

			// dispose() also clears activeThreadComposerContext cleanly
			session.registerActiveThreadComposerContext({
				roomId: "chat",
				threadRootUid: "t9",
			});
			assert.deepEqual(session.activeThreadComposerContext, {
				roomId: "chat",
				threadRootUid: "t9",
			});
			session.dispose();
			assert.equal(session.activeThreadComposerContext, null);
		} finally {
			session.dispose();
		}

		// P2-1: mentionEntities bounds clipping, negative/overlapping filtering, and empty-existing classification
		const store = createAnonymousRecoveryStore();
		const text = "hi @Alice ok";
		const aliceStart = text.indexOf("@Alice");
		const stashedSanitized = store.stash({
			content: text,
			mentionEntities: [
				{ offset: -3, length: 5, userKey: "waline:neg" },
				{ offset: 1.5, length: 3, userKey: "waline:float" },
				{ offset: aliceStart, length: 0, userKey: "waline:zero" },
				{ offset: aliceStart, length: 6, userKey: "" },
				{ offset: aliceStart, length: 6, userKey: "waline:alice" },
				{ offset: aliceStart + 2, length: 4, userKey: "waline:overlap" },
				{ offset: text.length - 2, length: 10, userKey: "waline:oob" },
			],
			originRoomId: "chat",
			originThreadUid: "",
			sessionOwnerKey: "waline:user1",
		});
		assert.ok(stashedSanitized);
		assert.deepEqual(stashedSanitized.mentionEntities, [
			{ offset: aliceStart, length: 6, userKey: "waline:alice" },
		]);

		// Blank existing draft containing ONLY an out-of-bounds/negative entity MUST resolve to mode="restore" (not append!)
		const restoreOverCorruptBlank = mergeRecoveryDraftWithExisting(
			{
				content: "   ",
				mentionEntities: [
					{ offset: -1, length: 2, userKey: "waline:neg" },
					{ offset: 0, length: 10, userKey: "waline:oob" },
				],
			},
			{
				content: text,
				mentionEntities: [
					{ offset: -2, length: 4, userKey: "waline:bad" },
					{ offset: aliceStart, length: 6, userKey: "waline:alice" },
					{ offset: 99, length: 3, userKey: "waline:oob" },
				],
			},
		);
		assert.equal(restoreOverCorruptBlank.mode, "restore");
		assert.equal(restoreOverCorruptBlank.draft.content, text);
		assert.deepEqual(restoreOverCorruptBlank.draft.mentionEntities, [
			{ offset: aliceStart, length: 6, userKey: "waline:alice" },
		]);

		// Non-empty existing draft + malformed recovered entities: negative offset MUST be dropped BEFORE +(existing.length + 1) shift so it NEVER lands inside existing text!
		const existingText = "已有正文 @Bob";
		const bobStart = existingText.indexOf("@Bob");
		const appendSanitized = mergeRecoveryDraftWithExisting(
			{
				content: existingText,
				mentionEntities: [
					{ offset: -4, length: 2, userKey: "waline:neg-existing" },
					{ offset: bobStart, length: 4, userKey: "waline:bob" },
					{ offset: bobStart + 1, length: 5, userKey: "waline:oob-existing" },
				],
			},
			{
				content: text,
				mentionEntities: [
					{ offset: -5, length: 4, userKey: "waline:poison-into-existing" },
					{ offset: aliceStart, length: 6, userKey: "waline:alice" },
					{ offset: text.length, length: 2, userKey: "waline:oob-recovered" },
				],
			},
		);
		assert.equal(appendSanitized.mode, "append");
		const expectedShift = existingText.length + 1;
		assert.equal(appendSanitized.draft.content, `${existingText}\n${text}`);
		assert.deepEqual(appendSanitized.draft.mentionEntities, [
			{ offset: bobStart, length: 4, userKey: "waline:bob" },
			{
				offset: aliceStart + expectedShift,
				length: 6,
				userKey: "waline:alice",
			},
		]);
		assert.deepEqual(
			appendSanitized.draft.mentionEntities.map((m) =>
				appendSanitized.draft.content.slice(m.offset, m.offset + m.length),
			),
			["@Bob", "@Alice"],
		);
	});
});

describe("Codex R05-05 & B2B-B-R2 P2-1: Anonymous Scope-Switch/Thread-Unmount Recovery, Login Claim, P1-3 Isolation & Reverse Matrix Alias", () => {
	interface CompiledSessionStoreInstance {
		currentUser: { userKey: string; name: string } | null;
		readonly isDisposed: boolean;
		readonly anonymousRecoveryEntry: {
			content: string;
			mentionEntities: Array<{
				offset: number;
				length: number;
				userKey: string;
			}>;
			originRoomId: string;
			originThreadUid: string;
			sessionOwnerKey: string;
			stashedAt: number;
		} | null;
		activeThreadComposerContext: {
			roomId: string;
			threadRootUid: string;
		} | null;
		registerActiveThreadComposerContext: (context: {
			roomId: string;
			threadRootUid: string;
		}) => () => void;
		stashAnonymousRecovery: (entry: {
			content: string;
			mentionEntities: Array<{
				offset: number;
				length: number;
				userKey: string;
			}>;
			originRoomId: string;
			originThreadUid: string;
			sessionOwnerKey: string;
			stashedAt?: number;
		}) => {
			content: string;
			mentionEntities: Array<{
				offset: number;
				length: number;
				userKey: string;
			}>;
			originRoomId: string;
			originThreadUid: string;
			sessionOwnerKey: string;
			stashedAt: number;
		} | null;
		claimAnonymousRecoveryForOwner: (ownerKey: string) => number;
		getAnonymousRecoveryForSession: (ownerKey: string) => {
			content: string;
			mentionEntities: Array<{
				offset: number;
				length: number;
				userKey: string;
			}>;
			originRoomId: string;
			originThreadUid: string;
			sessionOwnerKey: string;
			stashedAt: number;
		} | null;
		findMatchingAnonymousRecovery: (
			ownerKey: string,
			roomId: string,
			threadUid?: string,
		) => {
			content: string;
			mentionEntities: Array<{
				offset: number;
				length: number;
				userKey: string;
			}>;
			originRoomId: string;
			originThreadUid: string;
			sessionOwnerKey: string;
			stashedAt: number;
		} | null;
		clearAnonymousRecoveryContext: (
			ownerKey: string,
			roomId: string,
			threadUid?: string,
		) => boolean;
		clearAnonymousRecoveryForOwner: (ownerKey: string) => boolean;
		clearAllAnonymousRecovery: () => boolean;
		dispose: () => void;
	}

	function loadCompiledChatSessionStore(): new () => CompiledSessionStoreInstance {
		const relPath = "src/components/pages/chat/stores/chatSession.svelte.ts";
		const raw = fs.readFileSync(path.join(ROOT_DIR, relPath), "utf8");
		const esmJs = ts.transpileModule(raw, {
			compilerOptions: {
				target: ts.ScriptTarget.ES2022,
				module: ts.ModuleKind.ESNext,
			},
		}).outputText;
		const compiled = compileModule(esmJs, {
			filename: path.basename(relPath),
			generate: "client",
		}).js.code;
		const cjsJs = ts.transpileModule(compiled, {
			compilerOptions: {
				target: ts.ScriptTarget.ES2022,
				module: ts.ModuleKind.CommonJS,
			},
		}).outputText;
		const moduleExports: Record<string, unknown> = {};
		const moduleObj = { exports: moduleExports };
		const evaluator = new Function("require", "exports", "module", cjsJs) as (
			req: (specifier: string) => unknown,
			exp: Record<string, unknown>,
			mod: { exports: Record<string, unknown> },
		) => void;
		evaluator(
			(specifier: string) => {
				switch (specifier) {
					case "svelte/internal/client":
						return svelteClient;
					case "@/core/selectionStore":
						return { replaceCommittedPageUrl };
					case "../window/chatDraftScope":
						return {
							createAnonymousRecoveryStore,
							normalizeChatDraftOwnerKey,
							registerOwnerScopedCleanup,
						};
					case "../services/auth":
						return {
							readInitialCachedUser: () => null,
							resolveInitialAuth: () => null,
						};
					case "../services/format":
						return { getOrCreateVisitorId: () => "v-r05-05" };
					case "../chatSwipeDismiss":
						return { formatSwipeBackdropAlpha: () => "0.5" };
					case "../chatPush":
						return {
							chatPushUnavailableReason: () => null,
							disableChatPush: async () => {},
							enableChatPush: async () => {},
							isIOSDevice: () => false,
							prepareChatPush: async () => ({ subscription: null }),
							readChatPushSettings: () => null,
							requestNotificationPermission: async () => "default",
							supportsChatPush: () => false,
							testChatPush: async () => ({ status: "sent", cooldownMs: 0 }),
							updateChatPushMode: async () => "missing",
						};
					default:
						throw new Error(
							`Unexpected import in ChatSessionStore: ${specifier}`,
						);
				}
			},
			moduleExports,
			moduleObj,
		);
		return moduleObj.exports
			.ChatSessionStore as new () => CompiledSessionStoreInstance;
	}

	function createR05ComposerDriver(
		session: CompiledSessionStoreInstance,
		storage: ChatDraftStorageLike,
		options?: { isThreadMode?: boolean },
	) {
		const isThreadMode = Boolean(options?.isThreadMode);
		let lastComposerScope: ChatComposerScope | null = null;
		let activeUserKey = "";
		let roomId = "assistant";
		let threadRootUid = "";
		let inputDraft = {
			content: "",
			mentionEntities: [] as Array<{
				offset: number;
				length: number;
				userKey: string;
			}>,
		};
		let pendingImages: string[] = [];
		let editingMessage = false;
		let hadEditingInScope = false;

		const loadScope = (ownerKey: string, rId: string, tUid: string) => {
			pendingImages = [];
			if (!ownerKey || tUid) {
				if (!editingMessage) {
					inputDraft = { content: "", mentionEntities: [] };
				}
				return;
			}
			const saved = readScopedRoomDraft(ownerKey, rId, storage);
			if (saved) {
				inputDraft = {
					content: saved.content,
					mentionEntities: [...saved.mentionEntities],
				};
			} else if (!editingMessage) {
				inputDraft = { content: "", mentionEntities: [] };
			}
		};

		const applyScope = (nextScope: ChatComposerScope) => {
			activeUserKey = normalizeChatDraftOwnerKey(nextScope.ownerKey);
			roomId = nextScope.roomId;
			threadRootUid = nextScope.threadUid;
			session.currentUser = activeUserKey
				? { userKey: activeUserKey, name: activeUserKey }
				: null;

			const prevScope = lastComposerScope;
			const liveDraft = {
				content: inputDraft.content,
				mentionEntities: [...inputDraft.mentionEntities],
			};
			const action = resolveComposerScopeTransition(prevScope, nextScope, {
				hasUnsavedComposerContent: hasComposerDraftContent(
					liveDraft,
					pendingImages.length,
				),
				isEditing: editingMessage,
			});
			lastComposerScope = {
				ownerKey: activeUserKey,
				roomId: nextScope.roomId,
				threadUid: nextScope.threadUid,
			};

			if (action.kind === "initial-load") {
				if (action.scope.ownerKey) {
					session.claimAnonymousRecoveryForOwner(action.scope.ownerKey);
				}
				loadScope(
					action.scope.ownerKey,
					action.scope.roomId,
					action.scope.threadUid,
				);
			} else if (action.kind === "login-preserve-and-claim") {
				session.claimAnonymousRecoveryForOwner(action.scope.ownerKey);
				if (!editingMessage && !action.scope.threadUid) {
					writeScopedRoomDraft(
						action.scope.ownerKey,
						action.scope.roomId,
						liveDraft,
						storage,
					);
				}
			} else if (action.kind === "login-load-saved") {
				session.claimAnonymousRecoveryForOwner(action.scope.ownerKey);
				loadScope(
					action.scope.ownerKey,
					action.scope.roomId,
					action.scope.threadUid,
				);
			} else if (action.kind === "login-switch-scope") {
				session.claimAnonymousRecoveryForOwner(action.nextScope.ownerKey);
				if (
					!editingMessage &&
					!hadEditingInScope &&
					liveDraft.content.trim().length > 0
				) {
					session.stashAnonymousRecovery({
						content: liveDraft.content,
						mentionEntities: liveDraft.mentionEntities,
						originRoomId: action.prevScope.roomId,
						originThreadUid: action.prevScope.threadUid,
						sessionOwnerKey: action.nextScope.ownerKey,
					});
				}
				inputDraft = { content: "", mentionEntities: [] };
				pendingImages = [];
				loadScope(
					action.nextScope.ownerKey,
					action.nextScope.roomId,
					action.nextScope.threadUid,
				);
			} else if (action.kind === "account-clear") {
				inputDraft = { content: "", mentionEntities: [] };
				pendingImages = [];
				purgeAllOwnerScopedCaches(action.prevOwnerKey);
				if (action.shouldLoadNext) {
					loadScope(
						action.nextScope.ownerKey,
						action.nextScope.roomId,
						action.nextScope.threadUid,
					);
				}
			} else if (action.kind === "scope-switch") {
				if (action.prevScope.ownerKey) {
					if (
						!action.prevScope.threadUid &&
						!editingMessage &&
						!hadEditingInScope
					) {
						writeScopedRoomDraft(
							action.prevScope.ownerKey,
							action.prevScope.roomId,
							liveDraft,
							storage,
						);
					}
				} else if (
					!editingMessage &&
					!hadEditingInScope &&
					liveDraft.content.trim().length > 0
				) {
					session.stashAnonymousRecovery({
						content: liveDraft.content,
						mentionEntities: liveDraft.mentionEntities,
						originRoomId: action.prevScope.roomId,
						originThreadUid: action.prevScope.threadUid,
						sessionOwnerKey: "",
					});
				}
				if (!editingMessage) {
					loadScope(
						action.nextScope.ownerKey,
						action.nextScope.roomId,
						action.nextScope.threadUid,
					);
				}
			}
			hadEditingInScope = editingMessage;
			return action;
		};

		return {
			get state() {
				return {
					activeUserKey,
					roomId,
					threadRootUid,
					inputDraft,
					pendingImages,
					editingMessage,
					hadEditingInScope,
					lastComposerScope,
				};
			},
			applyScope,
			type(
				content: string,
				mentionEntities: Array<{
					offset: number;
					length: number;
					userKey: string;
				}> = [],
			) {
				inputDraft = { content, mentionEntities };
				if (!editingMessage && !isThreadMode) {
					writeScopedRoomDraft(activeUserKey, roomId, inputDraft, storage);
				}
			},
			addSyntheticAttachment(id: string) {
				pendingImages = [...pendingImages, id];
			},
			setEditing(next: boolean, syncHadEditing = true) {
				editingMessage = next;
				if (syncHadEditing) {
					hadEditingInScope = next;
				}
			},
			setActiveUserKeyWithoutScopeEffect(nextOwnerKey: string) {
				activeUserKey = normalizeChatDraftOwnerKey(nextOwnerKey);
				session.currentUser = activeUserKey
					? { userKey: activeUserKey, name: activeUserKey }
					: null;
			},
			restoreMatching(): "none" | "restore" | "append" {
				const entry = session.findMatchingAnonymousRecovery(
					activeUserKey,
					roomId,
					threadRootUid,
				);
				if (
					!entry ||
					normalizeChatDraftOwnerKey(entry.sessionOwnerKey) !== activeUserKey ||
					editingMessage
				) {
					return "none";
				}
				const merged = mergeRecoveryDraftWithExisting(inputDraft, {
					content: entry.content,
					mentionEntities: entry.mentionEntities,
				});
				inputDraft = merged.draft;
				if (!isThreadMode) {
					writeScopedRoomDraft(activeUserKey, roomId, inputDraft, storage);
				}
				session.clearAnonymousRecoveryContext(
					activeUserKey,
					entry.originRoomId,
					entry.originThreadUid,
				);
				return merged.mode;
			},
			unmount(unmountOpts?: { liveDomDraft?: typeof inputDraft | null }) {
				if (
					isThreadMode &&
					lastComposerScope !== null &&
					!lastComposerScope.ownerKey &&
					!activeUserKey &&
					!session.isDisposed &&
					!editingMessage &&
					!hadEditingInScope
				) {
					const unmountDraft = unmountOpts?.liveDomDraft ?? inputDraft;
					if (unmountDraft.content.trim().length > 0) {
						session.stashAnonymousRecovery({
							content: unmountDraft.content,
							mentionEntities: unmountDraft.mentionEntities,
							originRoomId: lastComposerScope.roomId,
							originThreadUid: lastComposerScope.threadUid,
							sessionOwnerKey: "",
						});
					}
				}
			},
		};
	}

	it("R05-05 core path (anon A -> anon B -> login B): stashes A in pure memory (0 storage, 0 attachments, 0 B auto-fill), claims on login B, and restores/appends with exact UTF-16 @mention offsets back in A", () => {
		const ChatSessionStoreCtor = loadCompiledChatSessionStore();
		const session = new ChatSessionStoreCtor();
		const storage = createMemoryStorage();
		writeScopedRoomDraft(
			"waline:user1",
			"chat",
			{ content: "user1 在 B 房的既有草稿", mentionEntities: [] },
			storage,
		);
		const existingAContent = "🌟 A 房已有 @Carol";
		const carolOffset = existingAContent.indexOf("@Carol");
		writeScopedRoomDraft(
			"waline:user1",
			"assistant",
			{
				content: existingAContent,
				mentionEntities: [
					{ offset: carolOffset, length: 6, userKey: "waline:carol" },
				],
			},
			storage,
		);
		const storageSnapshotBeforeAnon = new Map(storage.data);

		try {
			const composer = createR05ComposerDriver(session, storage);
			// Step 1: Anonymous in Room A types UTF-16 surrogate emoji + @Alice + @Bob and attaches synthetic file
			composer.applyScope({
				ownerKey: "",
				roomId: "assistant",
				threadUid: "",
			});
			const anonAContent = "🔥 你好 @Alice 匿名 A 房草稿 @Bob 请查收";
			const aliceOffset = anonAContent.indexOf("@Alice");
			const bobOffset = anonAContent.indexOf("@Bob");
			composer.type(anonAContent, [
				{ offset: aliceOffset, length: 6, userKey: "waline:alice" },
				{ offset: bobOffset, length: 4, userKey: "waline:bob" },
			]);
			composer.addSyntheticAttachment("att_anon_should_drop");

			// Step 2: Anonymous switches Room A -> Room B (scope-switch)
			const switchAction = composer.applyScope({
				ownerKey: "",
				roomId: "chat",
				threadUid: "",
			});
			assert.equal(switchAction.kind, "scope-switch");
			// Zero Web Storage writes during anonymous session
			assert.deepEqual(storage.data, storageSnapshotBeforeAnon);
			// Target Room B starts completely clean (zero auto-fill, zero attachments)
			assert.equal(composer.state.inputDraft.content, "");
			assert.equal(composer.state.pendingImages.length, 0);

			// Anonymous banner in Room B exposes non-origin recovery owned by ""
			assert.equal(session.anonymousRecoveryEntry?.sessionOwnerKey, "");
			assert.equal(session.anonymousRecoveryEntry?.content, anonAContent);
			assert.equal(session.findMatchingAnonymousRecovery("", "chat", ""), null);
			const anonBannerInB = resolveComposerAnonymousRecoveryBanner({
				activeUserKey: "",
				isThreadMode: false,
				centerViewMode: "chat",
				inspectorPlacement: "none",
				matchingEntry: session.findMatchingAnonymousRecovery("", "chat", ""),
				sessionEntry: session.anonymousRecoveryEntry,
			});
			assert.deepEqual(anonBannerInB, {
				entry: session.anonymousRecoveryEntry,
				isOriginContext: false,
			});

			// Step 3: User logs in as waline:user1 while in Room B (login-load-saved)
			const loginAction = composer.applyScope({
				ownerKey: "waline:user1",
				roomId: "chat",
				threadUid: "",
			});
			assert.equal(loginAction.kind, "login-load-saved");
			// Unclaimed "" slot is now empty and migrated to waline:user1
			assert.equal(session.getAnonymousRecoveryForSession(""), null);
			assert.equal(
				session.anonymousRecoveryEntry?.sessionOwnerKey,
				"waline:user1",
			);
			assert.equal(session.anonymousRecoveryEntry?.content, anonAContent);
			// Room B loaded user1's own saved draft (NEVER auto-filled with A's text)
			assert.equal(
				composer.state.inputDraft.content,
				"user1 在 B 房的既有草稿",
			);
			const loggedInBannerInB = resolveComposerAnonymousRecoveryBanner({
				activeUserKey: "waline:user1",
				isThreadMode: false,
				centerViewMode: "chat",
				inspectorPlacement: "none",
				matchingEntry: session.findMatchingAnonymousRecovery(
					"waline:user1",
					"chat",
					"",
				),
				sessionEntry: session.anonymousRecoveryEntry,
			});
			assert.equal(loggedInBannerInB?.isOriginContext, false);
			assert.equal(loggedInBannerInB?.entry.sessionOwnerKey, "waline:user1");

			// Step 4: Return to Room A -> banner switches to origin context, non-overwrite append shifts UTF-16 @mentions accurately
			composer.applyScope({
				ownerKey: "waline:user1",
				roomId: "assistant",
				threadUid: "",
			});
			assert.equal(composer.state.inputDraft.content, existingAContent);
			const loggedInBannerInA = resolveComposerAnonymousRecoveryBanner({
				activeUserKey: "waline:user1",
				isThreadMode: false,
				centerViewMode: "chat",
				inspectorPlacement: "none",
				matchingEntry: session.findMatchingAnonymousRecovery(
					"waline:user1",
					"assistant",
					"",
				),
				sessionEntry: session.anonymousRecoveryEntry,
			});
			assert.equal(loggedInBannerInA?.isOriginContext, true);

			const mode = composer.restoreMatching();
			assert.equal(mode, "append");
			assert.equal(session.anonymousRecoveryEntry, null);
			const expectedContent = `${existingAContent}\n${anonAContent}`;
			const expectedShift = existingAContent.length + 1;
			assert.equal(composer.state.inputDraft.content, expectedContent);
			assert.deepEqual(composer.state.inputDraft.mentionEntities, [
				{ offset: carolOffset, length: 6, userKey: "waline:carol" },
				{
					offset: aliceOffset + expectedShift,
					length: 6,
					userKey: "waline:alice",
				},
				{
					offset: bobOffset + expectedShift,
					length: 4,
					userKey: "waline:bob",
				},
			]);
			assert.deepEqual(
				mentionRanges(
					composer.state.inputDraft.content,
					composer.state.inputDraft.mentionEntities,
				).map((m) =>
					composer.state.inputDraft.content.slice(
						m.offset,
						m.offset + m.length,
					),
				),
				["@Carol", "@Alice", "@Bob"],
			);

			// Also verify non-overwrite restore into an EMPTY origin room (both anonymous and post-login)
			const emptyStorage = createMemoryStorage();
			const emptySession = new ChatSessionStoreCtor();
			try {
				const emptyComposer = createR05ComposerDriver(
					emptySession,
					emptyStorage,
				);
				emptyComposer.applyScope({
					ownerKey: "",
					roomId: "assistant",
					threadUid: "",
				});
				emptyComposer.type("空房直接恢复草稿 @Alice", [
					{ offset: 9, length: 6, userKey: "waline:alice" },
				]);
				emptyComposer.applyScope({
					ownerKey: "",
					roomId: "chat",
					threadUid: "",
				});
				assert.equal(emptyComposer.state.inputDraft.content, "");
				// Return to Room A while still anonymous -> direct restore (zero storage writes)
				emptyComposer.applyScope({
					ownerKey: "",
					roomId: "assistant",
					threadUid: "",
				});
				assert.equal(emptyComposer.restoreMatching(), "restore");
				assert.equal(
					emptyComposer.state.inputDraft.content,
					"空房直接恢复草稿 @Alice",
				);
				assert.equal(emptyStorage.data.size, 0);
				// Switch away again -> login in B -> return to empty A -> direct restore owned by user1
				emptyComposer.applyScope({
					ownerKey: "",
					roomId: "chat",
					threadUid: "",
				});
				emptyComposer.applyScope({
					ownerKey: "waline:user1",
					roomId: "chat",
					threadUid: "",
				});
				emptyComposer.applyScope({
					ownerKey: "waline:user1",
					roomId: "assistant",
					threadUid: "",
				});
				assert.equal(emptyComposer.restoreMatching(), "restore");
				assert.equal(
					emptyComposer.state.inputDraft.content,
					"空房直接恢复草稿 @Alice",
				);
			} finally {
				emptySession.dispose();
			}
		} finally {
			session.dispose();
		}
	});

	it("R05-05 same-room claim + multi-room stash + initial-load remount claim + recency protection", () => {
		// A: anon A -> anon B (type B draft) -> login B (login-preserve-and-claim) keeps B AND claims A
		{
			const ChatSessionStoreCtor = loadCompiledChatSessionStore();
			const session = new ChatSessionStoreCtor();
			const storage = createMemoryStorage();
			try {
				const composer = createR05ComposerDriver(session, storage);
				composer.applyScope({
					ownerKey: "",
					roomId: "assistant",
					threadUid: "",
				});
				composer.type("匿名 A 房草稿");
				composer.applyScope({ ownerKey: "", roomId: "chat", threadUid: "" });
				assert.equal(composer.state.inputDraft.content, "");
				composer.type("匿名 B 房刚手打草稿");
				const loginAction = composer.applyScope({
					ownerKey: "waline:user1",
					roomId: "chat",
					threadUid: "",
				});
				assert.equal(loginAction.kind, "login-preserve-and-claim");
				assert.deepEqual(readScopedRoomDraft("waline:user1", "chat", storage), {
					content: "匿名 B 房刚手打草稿",
					mentionEntities: [],
				});
				assert.equal(
					session.findMatchingAnonymousRecovery("waline:user1", "assistant", "")
						?.content,
					"匿名 A 房草稿",
				);
				assert.equal(session.getAnonymousRecoveryForSession(""), null);
			} finally {
				session.dispose();
			}
		}

		// B: anon A -> anon B -> same-tick login redirect to C (login-switch-scope) claims A AND stashes B (ordered by recency)
		{
			const ChatSessionStoreCtor = loadCompiledChatSessionStore();
			const session = new ChatSessionStoreCtor();
			const storage = createMemoryStorage();
			try {
				const composer = createR05ComposerDriver(session, storage);
				composer.applyScope({
					ownerKey: "",
					roomId: "assistant",
					threadUid: "",
				});
				composer.type("来自 A 的旧稿");
				composer.applyScope({ ownerKey: "", roomId: "chat", threadUid: "" });
				composer.type("来自 B 的新稿");
				const redirectLogin = composer.applyScope({
					ownerKey: "waline:user1",
					roomId: "interconnect",
					threadUid: "",
				});
				assert.equal(redirectLogin.kind, "login-switch-scope");
				assert.equal(session.anonymousRecoveryEntry?.content, "来自 B 的新稿");
				assert.equal(
					session.findMatchingAnonymousRecovery("waline:user1", "assistant", "")
						?.content,
					"来自 A 的旧稿",
				);
				assert.equal(
					session.findMatchingAnonymousRecovery("waline:user1", "chat", "")
						?.content,
					"来自 B 的新稿",
				);
				// Dismissing newer B seamlessly reveals A next
				assert.equal(
					session.clearAnonymousRecoveryContext("waline:user1", "chat", ""),
					true,
				);
				assert.equal(session.anonymousRecoveryEntry?.content, "来自 A 的旧稿");
			} finally {
				session.dispose();
			}
		}

		// C: initial-load claim (composer unmounted across stats/layout switch, remounts already logged in)
		{
			const ChatSessionStoreCtor = loadCompiledChatSessionStore();
			const session = new ChatSessionStoreCtor();
			const storage = createMemoryStorage();
			try {
				const firstMount = createR05ComposerDriver(session, storage);
				firstMount.applyScope({
					ownerKey: "",
					roomId: "assistant",
					threadUid: "",
				});
				firstMount.type("重挂前匿名草稿");
				firstMount.applyScope({ ownerKey: "", roomId: "chat", threadUid: "" });
				assert.equal(
					session.getAnonymousRecoveryForSession("")?.content,
					"重挂前匿名草稿",
				);

				// Fresh composer mounts after login (prevScope === null -> initial-load)
				const remounted = createR05ComposerDriver(session, storage);
				const initAction = remounted.applyScope({
					ownerKey: "waline:user1",
					roomId: "chat",
					threadUid: "",
				});
				assert.equal(initAction.kind, "initial-load");
				assert.equal(session.getAnonymousRecoveryForSession(""), null);
				assert.equal(
					session.anonymousRecoveryEntry?.sessionOwnerKey,
					"waline:user1",
				);
				assert.equal(session.anonymousRecoveryEntry?.content, "重挂前匿名草稿");
			} finally {
				session.dispose();
			}
		}

		// D: claimAnonymousEntriesForOwner never overwrites a newer entry in (nextOwnerKey, room, thread) AND always cleans stale "" slot
		{
			const store = createAnonymousRecoveryStore();
			store.stash({
				content: "已登录较晚条目",
				mentionEntities: [],
				originRoomId: "chat",
				originThreadUid: "",
				sessionOwnerKey: "waline:user1",
				stashedAt: 2000,
			});
			store.stash({
				content: "匿名较早条目",
				mentionEntities: [],
				originRoomId: "chat",
				originThreadUid: "",
				sessionOwnerKey: "",
				stashedAt: 1000,
			});
			store.stash({
				content: "匿名他房条目",
				mentionEntities: [],
				originRoomId: "assistant",
				originThreadUid: "",
				sessionOwnerKey: "",
				stashedAt: 1500,
			});
			assert.equal(store.claimAnonymousEntriesForOwner("  "), 0);
			assert.equal(store.claimAnonymousEntriesForOwner("waline:user1"), 1);
			assert.equal(store.getForSession(""), null);
			assert.equal(
				store.findMatchingContext("waline:user1", "chat", "")?.content,
				"已登录较晚条目",
			);
			assert.equal(
				store.findMatchingContext("waline:user1", "assistant", "")?.content,
				"匿名他房条目",
			);
			// Newer anonymous entry DOES replace older owner entry
			store.stash({
				content: "匿名更新条目",
				mentionEntities: [],
				originRoomId: "chat",
				originThreadUid: "",
				sessionOwnerKey: "",
				stashedAt: 3000,
			});
			assert.equal(store.claimAnonymousEntriesForOwner("waline:user1"), 1);
			assert.equal(
				store.findMatchingContext("waline:user1", "chat", "")?.content,
				"匿名更新条目",
			);
			assert.equal(
				store.getForSession("waline:user1")?.content,
				"匿名更新条目",
			);
		}
	});

	it('R05-05 P1-3 security & lifecycle guards: anonymous thread unmount stashes cleanly, logged-in logout thread unmount NEVER leaks into "", session.dispose() prevents backfill, clearForOwner wipes both owner & "", and edit mode never stashes', () => {
		const ChatSessionStoreCtor = loadCompiledChatSessionStore();

		// 1. Anonymous thread unmount stashes cleanly (both with live DOM draft and inputEl-null fallback)
		{
			const session = new ChatSessionStoreCtor();
			const storage = createMemoryStorage();
			try {
				const threadComposer = createR05ComposerDriver(session, storage, {
					isThreadMode: true,
				});
				threadComposer.applyScope({
					ownerKey: "",
					roomId: "chat",
					threadUid: "t_anon_1",
				});
				threadComposer.type("匿名线程未发 @Bob", [
					{ offset: 7, length: 4, userKey: "waline:bob" },
				]);
				// Unmount using live DOM draft first, then test fallback state (simulating bind:this already nulled)
				threadComposer.unmount({
					liveDomDraft: {
						content: "来自实时 DOM 的线程未发 @Bob",
						mentionEntities: [{ offset: 14, length: 4, userKey: "waline:bob" }],
					},
				});
				assert.equal(
					session.findMatchingAnonymousRecovery("", "chat", "t_anon_1")
						?.content,
					"来自实时 DOM 的线程未发 @Bob",
				);
				threadComposer.unmount({ liveDomDraft: null });
				assert.equal(
					session.findMatchingAnonymousRecovery("", "chat", "t_anon_1")
						?.content,
					"匿名线程未发 @Bob",
				);
				assert.equal(storage.data.size, 0);

				// Logging in claims the unmounted thread draft for waline:user1
				assert.equal(session.claimAnonymousRecoveryForOwner("waline:user1"), 1);
				session.currentUser = { userKey: "waline:user1", name: "User 1" };
				assert.equal(
					session.findMatchingAnonymousRecovery(
						"waline:user1",
						"chat",
						"t_anon_1",
					)?.content,
					"匿名线程未发 @Bob",
				);
			} finally {
				session.dispose();
			}
		}

		// 2. P1-3 Counterexample: logged-in user1 logs out triggering thread unmount -> MUST NEVER leak user1's private draft into ""!
		{
			const session = new ChatSessionStoreCtor();
			const storage = createMemoryStorage();
			try {
				const threadComposer = createR05ComposerDriver(session, storage, {
					isThreadMode: true,
				});
				threadComposer.applyScope({
					ownerKey: "waline:user1",
					roomId: "chat",
					threadUid: "t_private",
				});
				threadComposer.type("user1 私密线程草稿绝不可泄漏");
				// Simulate logout changing reactive activeUserKey to "" BEFORE scope $effect runs, immediately followed by thread unmount
				threadComposer.setActiveUserKeyWithoutScopeEffect("");
				threadComposer.unmount();

				assert.equal(
					session.getAnonymousRecoveryForSession(""),
					null,
					'P1-3: logged-in thread unmount after logout must NEVER write private draft into "" slot',
				);
				assert.equal(session.anonymousRecoveryEntry, null);
				// Even if user2 logs in immediately after, 0 entries are claimed or visible
				assert.equal(session.claimAnonymousRecoveryForOwner("waline:user2"), 0);
				session.currentUser = { userKey: "waline:user2", name: "User 2" };
				assert.equal(session.anonymousRecoveryEntry, null);
			} finally {
				session.dispose();
			}
		}

		// 3. session.dispose() leaving /chat/ blocks post-dispose backfill in BOTH unmount orders
		{
			// Order A: session.dispose() runs BEFORE thread composer unmount
			const sessionA = new ChatSessionStoreCtor();
			const storageA = createMemoryStorage();
			const threadA = createR05ComposerDriver(sessionA, storageA, {
				isThreadMode: true,
			});
			threadA.applyScope({
				ownerKey: "",
				roomId: "chat",
				threadUid: "t_leave_a",
			});
			threadA.type("离页不应倒灌 A");
			assert.equal(sessionA.isDisposed, false);
			sessionA.dispose();
			assert.equal(sessionA.isDisposed, true);
			threadA.unmount();
			assert.equal(sessionA.getAnonymousRecoveryForSession(""), null);
			// Direct post-dispose stash is also rejected by ChatSessionStore
			assert.equal(
				sessionA.stashAnonymousRecovery({
					content: "已销毁后写入",
					mentionEntities: [],
					originRoomId: "chat",
					originThreadUid: "",
					sessionOwnerKey: "",
				}),
				null,
			);

			// Order B: thread composer unmounts BEFORE session.dispose()
			const sessionB = new ChatSessionStoreCtor();
			const storageB = createMemoryStorage();
			const threadB = createR05ComposerDriver(sessionB, storageB, {
				isThreadMode: true,
			});
			threadB.applyScope({
				ownerKey: "",
				roomId: "chat",
				threadUid: "t_leave_b",
			});
			threadB.type("离页不应残留 B");
			threadB.unmount();
			assert.equal(
				sessionB.getAnonymousRecoveryForSession("")?.content,
				"离页不应残留 B",
			);
			sessionB.dispose();
			assert.equal(sessionB.isDisposed, true);
			assert.equal(sessionB.getAnonymousRecoveryForSession(""), null);
		}

		// 4. Logout / account-switch clearForOwner wipes BOTH prevOwnerKey AND "" unclaimed slot (zero account-2 inheritance)
		{
			const store = createAnonymousRecoveryStore();
			store.stash({
				content: "未认领匿名槽",
				mentionEntities: [],
				originRoomId: "assistant",
				originThreadUid: "",
				sessionOwnerKey: "",
			});
			store.stash({
				content: "账号 1 草稿",
				mentionEntities: [],
				originRoomId: "chat",
				originThreadUid: "",
				sessionOwnerKey: "waline:user1",
			});
			store.stash({
				content: "账号 2 独立草稿",
				mentionEntities: [],
				originRoomId: "interconnect",
				originThreadUid: "",
				sessionOwnerKey: "waline:user2",
			});
			assert.equal(store.clearForOwner("waline:user1"), true);
			assert.equal(store.getForSession("waline:user1"), null);
			assert.equal(store.getForSession(""), null);
			assert.equal(
				store.getForSession("waline:user2")?.content,
				"账号 2 独立草稿",
			);

			const session = new ChatSessionStoreCtor();
			try {
				session.stashAnonymousRecovery({
					content: "账号 1 遗留未认领槽",
					mentionEntities: [],
					originRoomId: "assistant",
					originThreadUid: "",
					sessionOwnerKey: "",
				});
				session.stashAnonymousRecovery({
					content: "账号 1 已认领槽",
					mentionEntities: [],
					originRoomId: "chat",
					originThreadUid: "",
					sessionOwnerKey: "waline:user1",
				});
				purgeAllOwnerScopedCaches("waline:user1");
				assert.equal(session.getAnonymousRecoveryForSession(""), null);
				assert.equal(
					session.getAnonymousRecoveryForSession("waline:user1"),
					null,
				);
				assert.equal(session.claimAnonymousRecoveryForOwner("waline:user2"), 0);
				session.currentUser = { userKey: "waline:user2", name: "User 2" };
				assert.equal(session.anonymousRecoveryEntry, null);
			} finally {
				session.dispose();
			}
		}

		// 5. Edit mode protection: editingMessage / hadEditingInScope never stashes edit text into anonymous recovery
		{
			const session = new ChatSessionStoreCtor();
			const storage = createMemoryStorage();
			try {
				const composer = createR05ComposerDriver(session, storage, {
					isThreadMode: true,
				});
				composer.applyScope({
					ownerKey: "",
					roomId: "chat",
					threadUid: "t_edit",
				});
				composer.setEditing(true);
				composer.type("正在编辑的旧消息文本");
				composer.applyScope({
					ownerKey: "",
					roomId: "interconnect",
					threadUid: "t_other",
				});
				assert.equal(session.getAnonymousRecoveryForSession(""), null);
				composer.unmount();
				assert.equal(session.getAnonymousRecoveryForSession(""), null);

				// Restore must also refuse when editingMessage is active
				session.stashAnonymousRecovery({
					content: "等待恢复的草稿",
					mentionEntities: [],
					originRoomId: "interconnect",
					originThreadUid: "t_other",
					sessionOwnerKey: "",
				});
				assert.equal(composer.restoreMatching(), "none");
				assert.equal(composer.state.inputDraft.content, "正在编辑的旧消息文本");
			} finally {
				session.dispose();
			}
		}
	});

	it("R05-05 & B2B-B-R2 P2-1: arbitrates anonymous/logged-in split/stats quadrants, blocks cross-owner banners, and eliminates 0-banner race on reverse Matrix $eventId alias", () => {
		const ChatSessionStoreCtor = loadCompiledChatSessionStore();
		const session = new ChatSessionStoreCtor();
		try {
			// 1. Anonymous split + stats view: hidden main returns null, visible split thread takes over (never 0 banners)
			const anonRoomEntry = session.stashAnonymousRecovery({
				content: "匿名主房未发草稿",
				mentionEntities: [],
				originRoomId: "assistant",
				originThreadUid: "",
				sessionOwnerKey: "",
			});
			assert.ok(anonRoomEntry);
			assert.equal(
				resolveComposerAnonymousRecoveryBanner({
					activeUserKey: "",
					isThreadMode: false,
					centerViewMode: "stats",
					inspectorPlacement: "split",
					matchingEntry: null,
					sessionEntry: session.anonymousRecoveryEntry,
				}),
				null,
			);
			assert.deepEqual(
				resolveComposerAnonymousRecoveryBanner({
					activeUserKey: "",
					isThreadMode: true,
					centerViewMode: "stats",
					inspectorPlacement: "split",
					matchingEntry: null,
					sessionEntry: session.anonymousRecoveryEntry,
				}),
				{ entry: anonRoomEntry, isOriginContext: false },
			);

			// Strict cross-owner isolation: logged-in user NEVER sees "" entry, anonymous NEVER sees user1 entry
			assert.equal(
				resolveComposerAnonymousRecoveryBanner({
					activeUserKey: "waline:user1",
					isThreadMode: false,
					centerViewMode: "chat",
					inspectorPlacement: "none",
					matchingEntry: anonRoomEntry,
					sessionEntry: anonRoomEntry,
				}),
				null,
			);

			// 2. B2B-B-R2 P2-1 Reverse Matrix $eventId alias counterexample:
			// Entry stashed with Matrix alias "$ev_reverse", while mounted split thread composer
			// resolved canonical root "m_200" (activeThreadComposerContext is non-null).
			// fallbackActiveThreadCandidates contains "$ev_reverse" AND "m_200".
			// Because activeThreadComposerContext is present and does NOT match "$ev_reverse",
			// main composer MUST NOT consult fallbackActiveThreadCandidates -> renders 1 banner (NOT 0!).
			for (const ownerKey of ["", "waline:user1"] as const) {
				session.clearAllAnonymousRecovery();
				session.currentUser = ownerKey
					? { userKey: ownerKey, name: ownerKey }
					: null;
				const reverseAliasEntry = session.stashAnonymousRecovery({
					content: `反向别名草稿(${ownerKey || "anon"})`,
					mentionEntities: [],
					originRoomId: "interconnect",
					originThreadUid: "$ev_reverse",
					sessionOwnerKey: ownerKey,
				});
				assert.ok(reverseAliasEntry);
				const unreg = session.registerActiveThreadComposerContext({
					roomId: "interconnect",
					threadRootUid: "m_200",
				});
				try {
					const threadBanner = resolveComposerAnonymousRecoveryBanner({
						activeUserKey: ownerKey,
						isThreadMode: true,
						centerViewMode: "chat",
						inspectorPlacement: "split",
						matchingEntry: session.findMatchingAnonymousRecovery(
							ownerKey,
							"interconnect",
							"m_200",
						),
						sessionEntry: session.anonymousRecoveryEntry,
						activeThreadComposerContext: session.activeThreadComposerContext,
					});
					const mainBanner = resolveComposerAnonymousRecoveryBanner({
						activeUserKey: ownerKey,
						isThreadMode: false,
						centerViewMode: "chat",
						inspectorPlacement: "split",
						matchingEntry: null,
						sessionEntry: session.anonymousRecoveryEntry,
						activeThreadComposerContext: session.activeThreadComposerContext,
						fallbackActiveThreadCandidates: [
							{ roomId: "interconnect", threadRootUid: "$ev_reverse" },
							{ roomId: "interconnect", threadRootUid: "m_200" },
						],
					});
					assert.equal(
						threadBanner,
						null,
						"Thread composer with canonical m_200 does not match $ev_reverse while main is visible",
					);
					assert.deepEqual(
						mainBanner,
						{ entry: reverseAliasEntry, isOriginContext: false },
						"B2B-B-R2 P2-1: main composer must NOT suppress banner via fallbackActiveThreadCandidates when activeThreadComposerContext is already mounted",
					);
				} finally {
					unreg();
				}
			}
		} finally {
			session.dispose();
		}

		// 3. Static production wiring guards on ChatComposer.svelte & chatSession.svelte.ts
		const composerSrc = fs.readFileSync(
			path.join(
				ROOT_DIR,
				"src/components/pages/chat/window/ChatComposer.svelte",
			),
			"utf8",
		);
		const claimCalls =
			composerSrc.match(/session\.claimAnonymousRecoveryForOwner\(/g) ?? [];
		assert.ok(
			claimCalls.length >= 4,
			`ChatComposer.svelte must call session.claimAnonymousRecoveryForOwner in all 4 login/initial-load paths (found ${claimCalls.length}).`,
		);
		assert.ok(
			composerSrc.includes('sessionOwnerKey: ""'),
			'ChatComposer.svelte must stash anonymous drafts into sessionOwnerKey: "".',
		);
		assert.ok(
			composerSrc.includes(
				"!lastComposerScope.ownerKey &&\n\t\t\t!activeUserKey &&\n\t\t\t!session.isDisposed &&\n\t\t\t!editingMessage &&\n\t\t\t!hadEditingInScope",
			),
			"ChatComposer.svelte onMount cleanup must enforce the exact P1-3 anonymous thread unmount guard.",
		);
		assert.ok(
			composerSrc.includes('activeUserKey ? "登录前" : "切换频道前"'),
			"ChatComposer.svelte must distinguish anonymous vs logged-in recovery copy (P2-3).",
		);
		assert.equal(
			composerSrc.includes("{#if activeUserKey && activeAnonymousRecovery"),
			false,
			"ChatComposer.svelte template must no longer hard-block anonymous recovery banner with activeUserKey &&.",
		);

		const sessionSrc = fs.readFileSync(
			path.join(
				ROOT_DIR,
				"src/components/pages/chat/stores/chatSession.svelte.ts",
			),
			"utf8",
		);
		assert.ok(
			sessionSrc.includes("get isDisposed(): boolean") &&
				sessionSrc.includes("claimAnonymousRecoveryForOwner("),
			"ChatSessionStore must expose isDisposed and claimAnonymousRecoveryForOwner().",
		);
		assert.equal(
			/private _anonymousRecoveryEntry[\s\S]*?if \(!ownerKey\) return null;/.test(
				sessionSrc,
			),
			false,
			"ChatSessionStore._anonymousRecoveryEntry must no longer hard-block empty ownerKey.",
		);
	});
});
