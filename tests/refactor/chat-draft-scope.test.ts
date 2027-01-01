import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import {
	getDefaultChatAppearance,
	getStoredMusicNoticesEnabled,
	loadChatAppearanceSettings,
	saveChatAppearanceSettings,
	setStoredMusicNoticesEnabled,
} from "../../src/components/pages/chat/chatAppearance";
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
	createPendingAttachmentLocalId,
	createScopedAttachmentCache,
	createTextDraftRevisionState,
	hasComposerDraftContent,
	type InflightSendBatch,
	isComposerMutationSnapshotCurrent,
	normalizeChatDraftOwnerKey,
	type PendingAttachmentEntry,
	purgeAllOwnerScopedCaches,
	purgeOwnedEntriesFromMap,
	readScopedRoomDraft,
	reconcilePostSendComposerState,
	registerOwnerScopedCleanup,
	resolveComposerScopeTransition,
	resolveThreadReplyScopeTransition,
	shouldCancelInflightSendBatch,
	shouldClearDraftAfterSend,
	syncTextDraftSignatureWithoutBump,
	validateInflightSendBatch,
	writeScopedRoomDraft,
} from "../../src/components/pages/chat/window/chatDraftScope";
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
});
