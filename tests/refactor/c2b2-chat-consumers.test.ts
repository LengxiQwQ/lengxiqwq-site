import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { compileModule } from "svelte/compiler";
import * as svelteClient from "svelte/internal/client";
import ts from "typescript";
import {
	getCachedAiAssistantIdentity,
	peekCachedAiAssistantIdentity,
} from "../../src/components/pages/chat/aiAssistantAdminClient";
import {
	disableChatPush,
	readChatPushSettings,
	updateChatPushMode,
} from "../../src/components/pages/chat/chatPush";
import {
	CHAT_COMPACT_ATTR,
	CHAT_KEYBOARD_OPEN_ATTR,
	CHAT_MOBILE_MEDIA_QUERY,
	createChatCompactLatch,
	installChatKeyboardViewport,
	isChatKeyboardOpen,
	isEditingChatInput,
	readChatCompactState,
} from "../../src/components/pages/chat/chatViewport";
import { RoomAudioPlayer } from "../../src/components/pages/chat/roomAudioPlayer";
import {
	clearGuestAuth,
	clearStoredChatUser,
	clearWalineAuth,
	consumeUrlWalineToken,
	isWalineAutoLoginPaused,
	persistGuestAuth,
	persistStoredChatUser,
	persistWalineAuth,
	persistWalineCommentMeta,
	readInitialCachedUser,
	readStoredChatUser,
	readStoredGuestMeta,
	readStoredGuestToken,
	readStoredWalineToken,
	readWalineCommentMeta,
	resolveCurrentUserEmail,
	resolveInitialAuth,
	setWalineAutoLoginPaused,
	syncChatUserToWalineStorage,
} from "../../src/components/pages/chat/services/auth";
import {
	getOrCreateVisitorId,
	getSafeLocalStorage,
	getSafeSessionStorage,
	sanitizeChatUrl,
} from "../../src/components/pages/chat/services/format";
import {
	createAnonymousRecoveryStore,
	normalizeChatDraftOwnerKey,
	registerOwnerScopedCleanup,
} from "../../src/components/pages/chat/window/chatDraftScope";
import { createAudioFocusCoordinator } from "../../src/core/audioCoordinator";
import {
	clearSwupVisitUncommitted,
	getCommittedPathname,
	getCommittedSearch,
	getCommittedUrl,
	getSelectionCoordinator,
	markSwupVisitUncommitted,
	replaceCommittedPageUrl,
	setCommittedPathname,
} from "../../src/core/selectionStore";
import {
	acquireSiteChromeInertHandle,
	acquireSiteModalHandle,
	getSiteChromeInertCount,
	reclaimDisconnectedSiteModalHandles,
	registerSiteActionHostAdapter,
	resetSiteChromeInert,
	type SiteActionHostAdapter,
} from "../../src/core/siteActions";
import {
	acquireDocumentScrollLockHandle,
	getDocumentScrollLockCount,
	reclaimDisconnectedDocumentScrollLocks,
	resetDocumentScrollLocks,
} from "../../src/core/siteOverlayState.svelte";

const ROOT = process.cwd();

function readRepoFile(relPath: string): string {
	return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function stripComments(src: string): string {
	return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

function loadCompiledSvelteTsModule(
	relPath: string,
	resolveImport: (specifier: string) => unknown,
	transformRaw?: (raw: string) => string,
): Record<string, unknown> {
	const raw = transformRaw
		? transformRaw(readRepoFile(relPath))
		: readRepoFile(relPath);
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
	evaluator(resolveImport, moduleExports, moduleObj);
	return moduleObj.exports;
}

describe("Batch C2B-2 + K10: ChatModal unified modal & document scroll lock handles", () => {
	it("upgrades ChatModal to acquireSiteModalHandle('chat-modal', 'workspace-modal', backdrop) + acquireDocumentScrollLockHandle('chat-modal', backdrop) released together on $effect cleanup", () => {
		const src = readRepoFile("src/components/pages/chat/ChatModal.svelte");
		const code = stripComments(src);

		assert.equal(
			/\bmodalChromeInertAcquired\b/.test(code),
			false,
			"ChatModal.svelte must remove module-level modalChromeInertAcquired boolean",
		);
		assert.equal(
			/\bsetSiteChromeInert\b/.test(code),
			false,
			"ChatModal.svelte must not import or call bare setSiteChromeInert()",
		);
		assert.equal(
			code.includes("acquireSiteModalHandle") &&
				code.includes("ModalLayerHandle") &&
				code.includes("OverlayLockHandle"),
			true,
			"ChatModal.svelte must import acquireSiteModalHandle, ModalLayerHandle, and OverlayLockHandle from @/core/siteActions",
		);
		assert.equal(
			code.includes("acquireDocumentScrollLockHandle") &&
				code.includes("@/core/siteOverlayState.svelte"),
			true,
			"ChatModal.svelte must import acquireDocumentScrollLockHandle from @/core/siteOverlayState.svelte",
		);
		assert.equal(
			/acquireSiteModalHandle\(\s*"chat-modal"\s*,\s*"workspace-modal"\s*,\s*backdrop\s*,?\s*\)/.test(
				code,
			),
			true,
			'ChatModal.svelte must acquire a unified modal handle via acquireSiteModalHandle("chat-modal", "workspace-modal", backdrop)',
		);
		assert.equal(
			/acquireDocumentScrollLockHandle\(\s*"chat-modal"\s*,\s*backdrop\s*,?\s*\)/.test(
				code,
			),
			true,
			'ChatModal.svelte must acquire a paired scroll lock handle via acquireDocumentScrollLockHandle("chat-modal", backdrop)',
		);
		assert.equal(
			code.includes("modalHandle.release()") &&
				code.includes("scrollLockHandle.release()"),
			true,
			"ChatModal.svelte must release both modalHandle and scrollLockHandle inside $effect cleanup",
		);
		// Preserve modal stack, preserveBehind, #chat-modal-layer, data-chat-modal-open attribute, Escape, and Tab focus trap
		assert.equal(code.includes("activeChatModals"), true);
		assert.equal(code.includes("syncModalStack"), true);
		assert.equal(code.includes("data-chat-preserve-behind"), true);
		assert.equal(code.includes("chat-modal-layer"), true);
		assert.equal(
			code.includes('root.setAttribute("data-chat-modal-open", "true")'),
			true,
		);
		assert.equal(code.includes('e.key === "Escape"'), true);
		assert.equal(code.includes('e.key === "Tab"'), true);

		// Runtime verification: nested ChatModal & site-overlay handles remain strictly independent, idempotent, and reclaimable on disconnect
		const g = globalThis as Record<string, unknown>;
		const hadDoc = "document" in globalThis;
		const origDoc = g.document;
		const docOverflowLog: string[] = [];
		let currentOverflow = "";
		g.document = {
			documentElement: {
				style: {
					get overflow() {
						return currentOverflow;
					},
					set overflow(val: string) {
						currentOverflow = val;
						docOverflowLog.push(val);
					},
				},
			},
		};

		const inertTransitions: boolean[] = [];
		const unregisterAdapter = registerSiteActionHostAdapter({
			applyChromeInert: (inert: boolean) => {
				inertTransitions.push(inert);
			},
		} as unknown as SiteActionHostAdapter);
		resetSiteChromeInert();
		resetDocumentScrollLocks();
		try {
			const fakeBackdropOuter = { isConnected: true } as unknown as HTMLElement;
			const fakeBackdropInner = { isConnected: true } as unknown as HTMLElement;
			const fakeSearchPanel = { isConnected: true } as unknown as HTMLElement;

			// Site overlay opens first, then ChatModal opens above it -> closing site overlay MUST NOT unlock ChatModal's inert or scroll lock
			const siteOverlayModal = acquireSiteModalHandle(
				"site-search",
				"site-overlay",
				fakeSearchPanel,
			);
			const siteOverlayScroll = acquireDocumentScrollLockHandle(
				"site-search",
				fakeSearchPanel,
			);
			const outerModal = acquireSiteModalHandle(
				"chat-modal",
				"workspace-modal",
				fakeBackdropOuter,
			);
			const outerScroll = acquireDocumentScrollLockHandle(
				"chat-modal",
				fakeBackdropOuter,
			);
			const innerModal = acquireSiteModalHandle(
				"chat-modal",
				"workspace-modal",
				fakeBackdropInner,
			);
			const innerScroll = acquireDocumentScrollLockHandle(
				"chat-modal",
				fakeBackdropInner,
			);
			assert.equal(getSiteChromeInertCount(), 3);
			assert.equal(getDocumentScrollLockCount(), 3);
			assert.equal(currentOverflow, "hidden");
			assert.deepEqual(inertTransitions, [true]);

			// Closing underlying site overlay keeps ChatModal's background isolation and scroll lock active
			assert.equal(siteOverlayModal.release(), true);
			assert.equal(siteOverlayScroll.release(), true);
			assert.equal(getSiteChromeInertCount(), 2);
			assert.equal(getDocumentScrollLockCount(), 2);
			assert.equal(currentOverflow, "hidden");
			assert.deepEqual(inertTransitions, [true]);

			// Repeated inner release must never unlock outer modal's background inert or scroll lock
			assert.equal(innerModal.release(), true);
			assert.equal(innerModal.release(), false);
			assert.equal(innerScroll.release(), true);
			assert.equal(innerScroll.release(), false);
			assert.equal(getSiteChromeInertCount(), 1);
			assert.equal(getDocumentScrollLockCount(), 1);
			assert.equal(outerModal.active, true);
			assert.equal(outerScroll.active, true);
			assert.equal(currentOverflow, "hidden");

			// Disconnected outer backdrop can be reclaimed cleanly on route swap without leaving stale locks
			(fakeBackdropOuter as unknown as { isConnected: boolean }).isConnected =
				false;
			assert.equal(reclaimDisconnectedSiteModalHandles(), 1);
			assert.equal(reclaimDisconnectedDocumentScrollLocks(), 1);
			assert.equal(outerModal.active, false);
			assert.equal(outerScroll.active, false);
			assert.equal(getSiteChromeInertCount(), 0);
			assert.equal(getDocumentScrollLockCount(), 0);
			assert.equal(currentOverflow, "");
			assert.deepEqual(inertTransitions, [true, false]);

			// Legacy acquireSiteChromeInertHandle still shares the exact same coordinator
			const compat = acquireSiteChromeInertHandle("chat-modal");
			assert.equal(getSiteChromeInertCount(), 1);
			assert.equal(compat.release(), true);
			assert.equal(getSiteChromeInertCount(), 0);
		} finally {
			resetSiteChromeInert();
			resetDocumentScrollLocks();
			unregisterAdapter();
			if (hadDoc) g.document = origDoc;
			else delete g.document;
		}
	});
});

describe("Batch C2B-2: musicPanelState ('chat-room') AudioFocusCoordinator integration", () => {
	it("registers 'chat-room', acquires token, guards MediaSession writes with isCurrent(), releases via token.release() in stop/empty/destroy, and forbids bare releaseFocus", () => {
		const src = readRepoFile(
			"src/components/pages/chat/music/musicPanelState.svelte.ts",
		);
		const code = stripComments(src);

		assert.equal(
			code.includes('from "@/core/audioCoordinator"'),
			true,
			"musicPanelState must import audio focus helpers from @/core/audioCoordinator",
		);
		assert.equal(
			code.includes("acquireAudioFocus") &&
				code.includes("registerAudioFocusSource") &&
				code.includes("AudioFocusToken"),
			true,
		);
		assert.equal(
			code.includes('registerAudioFocusSource("chat-room"'),
			true,
			'musicPanelState must register "chat-room" participant',
		);
		assert.equal(
			code.includes('acquireAudioFocus("chat-room")'),
			true,
			'musicPanelState must acquire focus token via acquireAudioFocus("chat-room")',
		);
		// Must NEVER call bare releaseFocus("chat-room") / releaseAudioFocus("chat-room") without epoch
		assert.equal(
			/\brelease(?:Audio)?Focus\s*\(/.test(code),
			false,
			"musicPanelState must NEVER call bare releaseFocus/releaseAudioFocus; always release via AudioFocusToken.release()",
		);

		// pause() callback registered with coordinator must never call acquireAudioFocus
		const registerStart = code.indexOf('registerAudioFocusSource("chat-room"');
		const registerEnd = code.indexOf("private claimRoomAudioFocus(");
		assert.ok(registerStart > 0 && registerEnd > registerStart);
		const registerSlice = code.slice(registerStart, registerEnd);
		assert.equal(
			registerSlice.includes("acquireAudioFocus"),
			false,
			"chat-room pause() callback must never re-acquire audio focus",
		);

		// updateMediaSessionMetadata & registerMediaSessionHandlers must guard with roomFocusToken?.isCurrent()
		const updateMetaStart = code.indexOf("updateMediaSessionMetadata(): void");
		const updateMetaSlice = code.slice(updateMetaStart, updateMetaStart + 420);
		assert.equal(
			updateMetaSlice.includes("this.roomFocusToken?.isCurrent()"),
			true,
			"updateMediaSessionMetadata must verify this.roomFocusToken?.isCurrent() before writing metadata/playbackState",
		);

		const regHandlersStart = code.indexOf(
			"\n\tregisterMediaSessionHandlers(): void",
		);
		assert.ok(regHandlersStart > 0);
		const regHandlersSlice = code.slice(
			regHandlersStart,
			regHandlersStart + 320,
		);
		assert.equal(
			regHandlersSlice.includes("this.roomFocusToken?.isCurrent()"),
			true,
			"registerMediaSessionHandlers must verify this.roomFocusToken?.isCurrent() before setActionHandler/setPositionState",
		);

		// releaseRoomAudioFocus must clear own MediaSession only when token.isCurrent(), BEFORE token.release()
		const releaseHelperStart = code.indexOf("releaseRoomAudioFocus(): void");
		const releaseHelperSlice = code.slice(
			releaseHelperStart,
			releaseHelperStart + 500,
		);
		const isCurrentIdx = releaseHelperSlice.indexOf("token.isCurrent()");
		const unregHandlersIdx = releaseHelperSlice.indexOf(
			"unregisterMediaSessionHandlers()",
		);
		const tokenReleaseIdx = releaseHelperSlice.indexOf("token.release()");
		assert.ok(
			isCurrentIdx > 0 &&
				unregHandlersIdx > isCurrentIdx &&
				tokenReleaseIdx > unregHandlersIdx,
			"releaseRoomAudioFocus must check token.isCurrent(), clear own MediaSession handlers, then call token.release()",
		);

		// muteLocally, empty track (!active), and destroy() / mountLifecycle cleanup must release room focus
		const muteStart = code.indexOf("muteLocally(): void");
		assert.equal(
			code
				.slice(muteStart, muteStart + 180)
				.includes("this.releaseRoomAudioFocus()"),
			true,
			"muteLocally() must release room audio focus via token",
		);

		const emptyTrackStart = code.indexOf("if (!active) {");
		assert.equal(
			code
				.slice(emptyTrackStart, emptyTrackStart + 160)
				.includes("this.releaseRoomAudioFocus()"),
			true,
			"syncCurrentPlayToPlayer empty-room branch must release room audio focus",
		);

		const destroyStart = code.indexOf("destroy(): void");
		const destroySlice = code.slice(destroyStart, destroyStart + 260);
		assert.equal(
			destroySlice.includes("this.releaseRoomAudioFocus()") &&
				destroySlice.includes("this.unregisterAudioFocus?.()"),
			true,
			"destroy() must release room focus token and unregister chat-room participant",
		);
		assert.equal(
			code
				.slice(code.indexOf("mountLifecycle(): () => void"))
				.includes("this.destroy()"),
			true,
			"mountLifecycle() cleanup must invoke this.destroy()",
		);

		// P1-2 static guard order: status callback must reject stale playing BEFORE writing audioStatus/listenIntent/isListening
		const syncAudioStart = code.indexOf(
			"syncAudioElement(element: HTMLAudioElement | null)",
		);
		assert.ok(syncAudioStart > 0);
		const statusCbStart = code.indexOf(
			"status: (status, intent, diagnostic) =>",
			syncAudioStart,
		);
		assert.ok(statusCbStart > syncAudioStart);
		const statusCbSlice = code.slice(statusCbStart, statusCbStart + 650);
		const stalePlayingGuardIdx = statusCbSlice.indexOf(
			'if (status === "playing" && !this.roomFocusToken?.isCurrent())',
		);
		const writeAudioStatusIdx = statusCbSlice.indexOf(
			"this.audioStatus = status;",
		);
		const writeListenIntentIdx = statusCbSlice.indexOf(
			"this.listenIntent = intent;",
		);
		assert.ok(
			stalePlayingGuardIdx > 0 &&
				writeAudioStatusIdx > stalePlayingGuardIdx &&
				writeListenIntentIdx > stalePlayingGuardIdx,
			"status callback must guard stale playing BEFORE mutating audioStatus/listenIntent/isListening",
		);

		// P1-2 static guard: shouldInitialListen must only dispatch lx-chat-music-preview-stop inside if (hasPlayableSource)
		const initialListenStart = code.indexOf(
			"if (this.shouldInitialListen) {",
			syncAudioStart,
		);
		assert.ok(initialListenStart > syncAudioStart);
		const initialListenEnd = code.indexOf("return () => {", initialListenStart);
		const initialListenSlice = code.slice(initialListenStart, initialListenEnd);
		const hasPlayableIdx = initialListenSlice.indexOf(
			"if (hasPlayableSource) {",
		);
		const previewStopIdx = initialListenSlice.indexOf(
			"lx-chat-music-preview-stop",
		);
		const elseBranchIdx = initialListenSlice.indexOf("} else");
		assert.ok(
			hasPlayableIdx > 0 &&
				previewStopIdx > hasPlayableIdx &&
				(elseBranchIdx === -1 || previewStopIdx < elseBranchIdx),
			"shouldInitialListen must dispatch lx-chat-music-preview-stop strictly when hasPlayableSource is true",
		);
	});

	it("runs real MusicPanelController state machine: skips lx-chat-music-preview-stop on empty/unplayable tracks, blocks stale playing without dirtying listenIntent or stealing focus, and releases token on mute/destroy (P1-2)", () => {
		const g = globalThis as Record<string, unknown>;
		const savedKeys = [
			"window",
			"document",
			"MediaMetadata",
			"CustomEvent",
		] as const;
		const saved: Record<string, unknown> = {};
		for (const key of savedKeys) saved[key] = g[key];
		const savedNavigatorDesc = Object.getOwnPropertyDescriptor(
			globalThis,
			"navigator",
		);

		const coordinator = createAudioFocusCoordinator();
		let sitePaused = 0;
		let siteMediaSessionRestored = 0;
		const unregSite = coordinator.registerSource("site-music", {
			pause: () => {
				sitePaused += 1;
			},
			restoreMediaSession: () => {
				siteMediaSessionRestored += 1;
				mediaSession.playbackState = "paused";
			},
		});

		const mediaSessionHandlers = new Map<string, unknown>();
		const mediaSession = {
			metadata: null as unknown,
			playbackState: "none",
			setActionHandler: (action: string, handler: unknown) => {
				mediaSessionHandlers.set(action, handler);
			},
			setPositionState: () => {},
		};
		const dispatchedEvents: string[] = [];

		class FakeMediaMetadata {
			constructor(public init: unknown) {}
		}

		const createFakeRoomAudio = () => {
			let srcVal = "";
			const listeners = new Map<string, Set<() => void>>();
			const el = {
				preload: "none",
				muted: false,
				volume: 1,
				paused: true,
				ended: false,
				seeking: false,
				readyState: 4,
				duration: 180,
				currentTime: 0,
				error: null as unknown,
				pauseCalls: 0,
				playCalls: 0,
				get src() {
					return srcVal;
				},
				set src(next: string) {
					srcVal = next;
				},
				get currentSrc() {
					return srcVal;
				},
				getAttribute(name: string) {
					return name === "src" ? srcVal || null : null;
				},
				hasAttribute(name: string) {
					return name === "src" && Boolean(srcVal);
				},
				removeAttribute(name: string) {
					if (name === "src") srcVal = "";
				},
				load() {},
				play() {
					this.playCalls += 1;
					this.paused = false;
					return Promise.resolve();
				},
				pause() {
					this.pauseCalls += 1;
					this.paused = true;
				},
				addEventListener(type: string, fn: () => void) {
					let set = listeners.get(type);
					if (!set) {
						set = new Set();
						listeners.set(type, set);
					}
					set.add(fn);
				},
				removeEventListener(type: string, fn: () => void) {
					listeners.get(type)?.delete(fn);
				},
			};
			return el;
		};

		let lastRoomStatusCallback:
			| ((status: string, intent: boolean, diagnostic: unknown) => void)
			| null = null;

		class SpyRoomAudioPlayer extends RoomAudioPlayer {
			constructor(
				audio: HTMLAudioElement,
				callbacks: ConstructorParameters<typeof RoomAudioPlayer>[1],
			) {
				super(audio, callbacks);
				lastRoomStatusCallback = callbacks.status as (
					status: string,
					intent: boolean,
					diagnostic: unknown,
				) => void;
			}
		}

		try {
			g.window = {
				location: {
					origin: "https://lengxiqwq.com",
					href: "https://lengxiqwq.com/chat/",
				},
				addEventListener: () => {},
				removeEventListener: () => {},
				dispatchEvent: (ev: { type: string }) => {
					dispatchedEvents.push(ev.type);
					return true;
				},
				setTimeout: () => 1,
				clearTimeout: () => {},
				setInterval: () => 1,
				clearInterval: () => {},
				matchMedia: () => ({
					matches: false,
					addEventListener: () => {},
					removeEventListener: () => {},
				}),
			};
			g.document = {
				hidden: false,
				addEventListener: () => {},
				removeEventListener: () => {},
			};
			Object.defineProperty(globalThis, "navigator", {
				configurable: true,
				value: { mediaSession },
			});
			g.MediaMetadata = FakeMediaMetadata;
			g.CustomEvent = class {
				constructor(
					public type: string,
					public init?: unknown,
				) {}
			};

			const mod = loadCompiledSvelteTsModule(
				"src/components/pages/chat/music/musicPanelState.svelte.ts",
				(specifier: string) => {
					switch (specifier) {
						case "svelte/internal/client":
							return svelteClient;
						case "svelte":
							return {
								getContext: () => undefined,
								setContext: (_k: unknown, v: unknown) => v,
								tick: () => Promise.resolve(),
								untrack: <T>(fn: () => T) => fn(),
							};
						case "@/core/audioCoordinator":
							return {
								acquireAudioFocus: coordinator.acquireFocus,
								registerAudioFocusSource: coordinator.registerSource,
							};
						case "../roomAudioPlayer":
							return { RoomAudioPlayer: SpyRoomAudioPlayer };
						case "../chatPrivateMusic.svelte":
							return {
								privateMusic: {
									volume: 0.8,
									ownsMediaSession: false,
									setVolume: () => {},
								},
								resolveMusicExternalHref: () => "",
							};
						case "./musicHelpers":
							return {
								dedupeTracksById: <T>(x: T[]) => x,
								getTrackTitleArtistKey: () => "",
								normalizeMatchTitle: (s: string) => s,
								normalizeRotationPlaylistIds: () => [],
								parseLrc: () => [],
								playlistAuthKey: () => "",
								resolveMusicOriginalCoverUrl: (u: string) => u,
								resolveMusicThumbUrl: (u: string) => u,
								SEARCH_PROVIDERS: [{ id: "qq", label: "QQ" }],
							};
						default:
							return new Proxy(
								{},
								{
									get: () => () => {},
								},
							);
					}
				},
			);

			const MusicPanelControllerCtor = mod.MusicPanelController as new (
				chat: unknown,
			) => {
				audioStatus: string;
				listenIntent: boolean;
				isListening: boolean;
				syncAudioElement: (
					el: HTMLAudioElement | null,
				) => (() => void) | undefined;
				syncCurrentPlayToPlayer: () => void;
				startOrResumeAudio: () => void;
				muteLocally: () => void;
				destroy: () => void;
			};

			const makeChatCtx = (
				currentPlay: unknown,
				audioEl: ReturnType<typeof createFakeRoomAudio>,
				isListeningIntent = true,
			) => ({
				config: {
					normalizedChatServer: "https://chat.test",
					playlistOutApiUrl: "",
					musicTracks: [],
				},
				room: {
					currentRoom: "chat",
					mentionMembers: [],
					onlineMembers: [],
				},
				session: {
					currentUser: null,
					currentAuth: null,
					walineToken: "",
					showNotice: () => {},
				},
				music: {
					isListeningIntent,
					chatAudio: audioEl,
					musicState: {
						current: currentPlay,
						next: null,
						queue: [],
						rotationQueue: [],
					},
					musicAudience: { onlineCount: 1, listeningCount: 1 },
					localAudioDiagnostic: null,
					serverNow: () => Date.now(),
				},
				engine: {
					reportError: () => {},
					trackEnded: () => {},
					reportDuration: () => {},
					skipTrack: () => {},
					voteSkip: () => {},
				},
			});

			// 1. Empty room with shouldInitialListen=true MUST NOT dispatch lx-chat-music-preview-stop or steal focus
			const emptyAudio = createFakeRoomAudio();
			const emptyMp = new MusicPanelControllerCtor(
				makeChatCtx(null, emptyAudio, true),
			);
			const cleanupEmpty = emptyMp.syncAudioElement(
				emptyAudio as unknown as HTMLAudioElement,
			);
			assert.equal(
				dispatchedEvents.includes("lx-chat-music-preview-stop"),
				false,
				"empty room must NEVER broadcast lx-chat-music-preview-stop",
			);
			assert.equal(coordinator.getActiveOwner(), null);
			assert.equal(sitePaused, 0);
			cleanupEmpty?.();
			emptyMp.destroy();

			// 2. Track without playable streamUrl/proxyUrl MUST NOT dispatch lx-chat-music-preview-stop or steal focus
			dispatchedEvents.length = 0;
			const unplayableAudio = createFakeRoomAudio();
			const unplayableMp = new MusicPanelControllerCtor(
				makeChatCtx(
					{
						uid: "u-empty",
						startedAt: Date.now() - 1000,
						durationSec: 180,
						phase: "playing",
						isFallback: false,
						requesterName: "Tester",
						skipVotes: [],
						track: {
							id: "t-empty",
							title: "Broken",
							artist: "Nobody",
							cover: "",
							streamUrl: "",
							proxyUrl: "",
						},
					},
					unplayableAudio,
					true,
				),
			);
			const cleanupUnplayable = unplayableMp.syncAudioElement(
				unplayableAudio as unknown as HTMLAudioElement,
			);
			assert.equal(
				dispatchedEvents.includes("lx-chat-music-preview-stop"),
				false,
				"track without streamUrl/proxyUrl must NEVER broadcast lx-chat-music-preview-stop",
			);
			assert.equal(coordinator.getActiveOwner(), null);
			assert.equal(sitePaused, 0);
			cleanupUnplayable?.();
			unplayableMp.destroy();

			// 3. Playable track with shouldInitialListen=true claims chat-room focus and pauses site-music
			dispatchedEvents.length = 0;
			const playableAudio = createFakeRoomAudio();
			const playableTrack = {
				uid: "u-live",
				startedAt: Date.now() - 2000,
				durationSec: 180,
				phase: "playing",
				isFallback: false,
				requesterName: "Tester",
				skipVotes: [],
				track: {
					id: "t-live",
					title: "Room Song",
					artist: "Band",
					cover: "",
					streamUrl: "https://cdn.test/room.mp3",
					proxyUrl: "",
				},
			};
			const liveMp = new MusicPanelControllerCtor(
				makeChatCtx(playableTrack, playableAudio, true),
			);
			const cleanupLive = liveMp.syncAudioElement(
				playableAudio as unknown as HTMLAudioElement,
			);
			assert.equal(coordinator.getActiveOwner()?.sourceId, "chat-room");
			assert.equal(
				dispatchedEvents.includes("lx-chat-music-preview-stop"),
				true,
			);
			assert.equal(sitePaused, 1);

			// 4. Site-music steals focus -> stale playing status callback MUST NOT dirty listenIntent or trigger focus re-theft
			const siteToken = coordinator.acquireFocus("site-music");
			mediaSession.playbackState = "playing";
			mediaSession.metadata = { title: "Blog Song" };
			assert.equal(liveMp.listenIntent, false);
			assert.equal(liveMp.isListening, false);
			assert.equal(playableAudio.paused, true);

			// Simulate a late stale status("playing", true) event arriving after focus loss
			playableAudio.paused = false;
			const pausesBeforeStale = playableAudio.pauseCalls;
			assert.ok(lastRoomStatusCallback);
			lastRoomStatusCallback("playing", true, {
				uid: "u-live",
				revision: 0,
				status: "playing",
			});
			assert.equal(
				liveMp.audioStatus,
				"idle",
				"stale playing status must reset audioStatus to idle instead of writing 'playing'",
			);
			assert.equal(
				liveMp.listenIntent,
				false,
				"stale playing status must NEVER leave listenIntent=true",
			);
			assert.equal(liveMp.isListening, false);
			assert.ok(playableAudio.pauseCalls > pausesBeforeStale);
			assert.equal(playableAudio.paused, true);

			// Simulate Svelte $effect(() => mp.syncCurrentPlayToPlayer()) running right after: must NOT re-claim focus!
			liveMp.syncCurrentPlayToPlayer();
			assert.equal(
				siteToken.isCurrent(),
				true,
				"syncCurrentPlayToPlayer must NOT steal focus back from site-music after stale playing guard",
			);
			assert.equal(
				(mediaSession.metadata as { title?: string })?.title,
				"Blog Song",
			);
			siteToken.release();

			// 5. Explicit startOrResumeAudio -> muteLocally -> startOrResumeAudio -> destroy restores site MediaSession cleanly
			const restoresBeforeMute = siteMediaSessionRestored;
			liveMp.startOrResumeAudio();
			assert.equal(coordinator.getActiveOwner()?.sourceId, "chat-room");
			liveMp.muteLocally();
			assert.equal(coordinator.getActiveOwner(), null);
			assert.equal(siteMediaSessionRestored, restoresBeforeMute + 1);
			assert.equal(mediaSession.playbackState, "paused");

			liveMp.startOrResumeAudio();
			assert.equal(coordinator.getActiveOwner()?.sourceId, "chat-room");
			cleanupLive?.();
			liveMp.destroy();
			assert.equal(coordinator.getActiveOwner(), null);
			assert.equal(siteMediaSessionRestored, restoresBeforeMute + 2);
		} finally {
			unregSite();
			for (const key of savedKeys) {
				if (saved[key] === undefined) delete g[key];
				else g[key] = saved[key];
			}
			if (savedNavigatorDesc) {
				Object.defineProperty(globalThis, "navigator", savedNavigatorDesc);
			} else {
				delete g.navigator;
			}
		}
	});
});

describe("Batch C2B-2: chatPrivateMusic ('chat-private') AudioFocusCoordinator integration", () => {
	it("registers 'chat-private', guards async onplaying & MediaSession writes with isCurrent(), pauses immediately if stale, and releases via token.release()", () => {
		const src = readRepoFile(
			"src/components/pages/chat/chatPrivateMusic.svelte.ts",
		);
		const code = stripComments(src);

		assert.equal(
			code.includes('from "@/core/audioCoordinator"'),
			true,
			"chatPrivateMusic must import audio focus helpers from @/core/audioCoordinator",
		);
		assert.equal(
			code.includes('registerAudioFocusSource("chat-private"'),
			true,
			'chatPrivateMusic must register "chat-private" participant',
		);
		assert.equal(
			code.includes('acquireAudioFocus("chat-private")'),
			true,
			'chatPrivateMusic must acquire focus via acquireAudioFocus("chat-private")',
		);
		assert.equal(
			/\brelease(?:Audio)?Focus\s*\(/.test(code),
			false,
			"chatPrivateMusic must NEVER call bare releaseFocus/releaseAudioFocus without epoch",
		);

		// F07 unified attempt gate: isAttemptCurrent must enforce player, requestSeq, activeAttemptSeq, and boundToken.isCurrent()
		const attemptGateStart = code.indexOf("private isAttemptCurrent(");
		assert.ok(attemptGateStart > 0);
		const attemptGateSlice = code.slice(
			attemptGateStart,
			attemptGateStart + 420,
		);
		assert.equal(
			attemptGateSlice.includes("requestSeq === this.playRequestSeq") &&
				attemptGateSlice.includes("attemptSeq === this.activeAttemptSeq") &&
				attemptGateSlice.includes("this.privateFocusToken === expectedToken") &&
				attemptGateSlice.includes("expectedToken.isCurrent()"),
			true,
			"isAttemptCurrent must verify requestSeq, activeAttemptSeq, and expectedToken.isCurrent()",
		);

		// Async player.onplaying MUST check isCurrentAttempt() and immediately player.pause() when stale
		const onplayingStart = code.indexOf("player.onplaying = () =>");
		const onplayingSlice = code.slice(onplayingStart, onplayingStart + 620);
		assert.equal(
			onplayingSlice.includes("!isCurrentAttempt()") &&
				onplayingSlice.includes("isSupersededBySameOrNewerPrivateAttempt") &&
				onplayingSlice.includes("player.pause()"),
			true,
			"player.onplaying must check isCurrentAttempt() and immediately pause() when stale",
		);

		// P0-1, D3-Chat & F07 C-6 static guard: existingSrc fast path must capture local player, allocate resumeAttemptSeq, re-bind audio events before player.play(), and guard catch fallthrough
		const existingSrcStart = code.indexOf(
			'const existingSrc = this.audioEl?.getAttribute("src") || "";',
		);
		assert.ok(existingSrcStart > 0);
		const existingSrcSlice = code.slice(
			existingSrcStart,
			existingSrcStart + 1100,
		);
		const localPlayerIdx = existingSrcSlice.indexOf(
			"const player = this.audioEl;",
		);
		const rebindIdx = existingSrcSlice.indexOf("this.bindAudioEvents(");
		const fastPlayIdx = existingSrcSlice.indexOf("await player.play()");
		assert.ok(
			localPlayerIdx > 0 &&
				rebindIdx > localPlayerIdx &&
				fastPlayIdx > rebindIdx,
			"startPlayback existingSrc fast path must capture local player and re-call bindAudioEvents(..., reqSeq, resumeAttemptSeq, ...) before player.play()",
		);
		const existingCatchIdx = existingSrcSlice.indexOf("catch (err)");
		assert.ok(existingCatchIdx > fastPlayIdx);
		const existingCatchSlice = existingSrcSlice.slice(existingCatchIdx);
		assert.equal(
			existingSrcSlice.includes(
				"this.isSupersededBySameOrNewerPrivateAttempt(",
			) &&
				existingCatchSlice.includes(
					"!this.isAttemptCurrent(player, reqSeq, resumeAttemptSeq, focusToken)",
				),
			true,
			"existingSrc fast path must guard late pause and catch fallthrough with resumeAttemptSeq",
		);

		// D3-Chat & F07 static guards: onpause, onended, onerror -> handleSourceFailure, and bind-before-src in loadAndPlayAttempt
		const onpauseStart = code.indexOf("player.onpause = () =>");
		const onpauseSlice = code.slice(onpauseStart, onpauseStart + 240);
		assert.equal(
			onpauseSlice.includes("!player.paused") &&
				onpauseSlice.includes("!isCurrentAttempt()"),
			true,
			"player.onpause must guard !player.paused and !isCurrentAttempt()",
		);

		const onendedStart = code.indexOf("player.onended = () =>");
		const onendedSlice = code.slice(onendedStart, onendedStart + 220);
		assert.equal(
			onendedSlice.includes("!isCurrentAttempt()") &&
				onendedSlice.includes("this.stop(true, true)"),
			true,
			"player.onended must verify isCurrentAttempt() before calling stop()",
		);

		const onerrorStart = code.indexOf("player.onerror = async () =>");
		const onerrorEnd = code.indexOf(
			"pause(notifyRoom = true): void",
			onerrorStart,
		);
		assert.ok(onerrorStart > 0 && onerrorEnd > onerrorStart);
		const onerrorSlice = code.slice(onerrorStart, onerrorEnd);
		assert.equal(
			onerrorSlice.includes("this.privateFocusToken?.isCurrent()"),
			false,
			"player.onerror and recovery pipeline must use bound focusToken via isAttemptCurrent() rather than mutable this.privateFocusToken?.isCurrent()",
		);
		const loadAttemptIdx = onerrorSlice.indexOf(
			"private async loadAndPlayAttempt(",
		);
		const bindInAttemptIdx = onerrorSlice.indexOf(
			"this.bindAudioEvents(",
			loadAttemptIdx,
		);
		const srcInAttemptIdx = onerrorSlice.indexOf(
			"player.src = url;",
			loadAttemptIdx,
		);
		assert.ok(
			loadAttemptIdx > 0 &&
				bindInAttemptIdx > loadAttemptIdx &&
				srcInAttemptIdx > bindInAttemptIdx,
			"loadAndPlayAttempt must bindAudioEvents strictly BEFORE assigning player.src = url",
		);
		assert.equal(
			onerrorSlice.includes("this.isSupersededBySameOrNewerPrivateAttempt("),
			true,
			"loadAndPlayAttempt must guard late pause() with isSupersededBySameOrNewerPrivateAttempt",
		);

		// syncMediaSessionPosition & syncMediaSession must check privateFocusToken?.isCurrent()
		const syncPosStart = code.indexOf(
			"private syncMediaSessionPosition(): void",
		);
		assert.equal(
			code
				.slice(syncPosStart, syncPosStart + 260)
				.includes("!this.privateFocusToken?.isCurrent()"),
			true,
			"syncMediaSessionPosition must verify privateFocusToken?.isCurrent()",
		);

		const syncMetaStart = code.indexOf("private syncMediaSession(): void");
		assert.equal(
			code
				.slice(syncMetaStart, syncMetaStart + 260)
				.includes("!this.privateFocusToken?.isCurrent()"),
			true,
			"syncMediaSession must verify privateFocusToken?.isCurrent()",
		);

		// releasePrivateAudioFocus must clearMediaSession() ONLY when token.isCurrent() BEFORE token.release()
		const releasePrivStart = code.indexOf(
			"private releasePrivateAudioFocus(): void",
		);
		const releasePrivSlice = code.slice(
			releasePrivStart,
			releasePrivStart + 320,
		);
		const isCurrentIdx = releasePrivSlice.indexOf("token.isCurrent()");
		const clearMsIdx = releasePrivSlice.indexOf("this.clearMediaSession()");
		const tokenRelIdx = releasePrivSlice.indexOf("token.release()");
		assert.ok(
			isCurrentIdx > 0 && clearMsIdx > isCurrentIdx && tokenRelIdx > clearMsIdx,
			"releasePrivateAudioFocus must check token.isCurrent(), clearMediaSession(), then call token.release()",
		);

		// stop() must invoke releasePrivateAudioFocus(), and resetSessionState() must NOT wipe MediaSession after stop()
		const stopStart = code.indexOf(
			"stop(resetTime = false, notifyRoom = true): void",
		);
		const stopEnd = code.indexOf(
			"private teardownAudioOnly(): void",
			stopStart,
		);
		assert.ok(stopStart > 0 && stopEnd > stopStart);
		const stopSlice = code.slice(stopStart, stopEnd);
		assert.equal(
			stopSlice.includes("this.beginNextSourceAttempt()") &&
				stopSlice.includes("this.releasePrivateAudioFocus()"),
			true,
			"stop() must advance source attempt sequence and release private audio focus via token",
		);

		const teardownSlice = code.slice(stopEnd, stopEnd + 220);
		assert.equal(
			teardownSlice.includes("this.beginNextSourceAttempt()"),
			true,
			"teardownAudioOnly() must advance source attempt sequence to invalidate in-flight recoveries",
		);

		const resetStart = code.indexOf("resetSessionState(): void");
		const resetSlice = code.slice(resetStart, resetStart + 320);
		assert.equal(
			resetSlice.includes("this.stop(true, true)") &&
				!resetSlice.includes("this.clearMediaSession()"),
			true,
			"resetSessionState() must delegate MediaSession cleanup & token release to stop() so restored blog MediaSession is never overwritten afterward",
		);
	});

	it("runs real PrivateMusicController state machine: play -> pause -> resume & seek-resume succeed without self-pause or token leak, stale onplaying is blocked, and resetSessionState restores blog MediaSession (P0-1)", async () => {
		const g = globalThis as Record<string, unknown>;
		const savedKeys = [
			"window",
			"Audio",
			"MediaMetadata",
			"CustomEvent",
			"fetch",
		] as const;
		const saved: Record<string, unknown> = {};
		for (const key of savedKeys) saved[key] = g[key];
		const savedNavigatorDesc = Object.getOwnPropertyDescriptor(
			globalThis,
			"navigator",
		);

		const coordinator = createAudioFocusCoordinator();
		let sitePaused = 0;
		let siteMediaSessionRestored = 0;
		const mediaSessionHandlers = new Map<string, unknown>();
		const mediaSession = {
			metadata: null as unknown,
			playbackState: "none",
			setActionHandler: (action: string, handler: unknown) => {
				mediaSessionHandlers.set(action, handler);
			},
			setPositionState: () => {},
		};
		const unregSite = coordinator.registerSource("site-music", {
			pause: () => {
				sitePaused += 1;
			},
			restoreMediaSession: () => {
				siteMediaSessionRestored += 1;
				mediaSession.playbackState = "paused";
			},
		});

		interface MockAudio {
			preload: string;
			muted: boolean;
			volume: number;
			paused: boolean;
			readyState: number;
			duration: number;
			currentTime: number;
			playbackRate: number;
			error: unknown;
			pauseCalls: number;
			playCalls: number;
			src: string;
			onplaying: (() => void) | null;
			onpause: (() => void) | null;
			onwaiting: (() => void) | null;
			onended: (() => void) | null;
			onerror: (() => void) | null;
			ontimeupdate: (() => void) | null;
			onloadedmetadata: (() => void) | null;
			onseeked: (() => void) | null;
			getAttribute: (name: string) => string | null;
			removeAttribute: (name: string) => void;
			load: () => void;
			play: () => Promise<void>;
			pause: () => void;
		}

		const audioInstances: MockAudio[] = [];
		let holdNextPlay = false;
		let releaseHeldPlay: (() => void) | null = null;

		class FakeAudio implements MockAudio {
			preload = "none";
			muted = false;
			volume = 1;
			paused = true;
			readyState = 4;
			duration = 180;
			currentTime = 0;
			playbackRate = 1;
			error: unknown = null;
			pauseCalls = 0;
			playCalls = 0;
			private _src = "";
			onplaying: (() => void) | null = null;
			onpause: (() => void) | null = null;
			onwaiting: (() => void) | null = null;
			onended: (() => void) | null = null;
			onerror: (() => void) | null = null;
			ontimeupdate: (() => void) | null = null;
			onloadedmetadata: (() => void) | null = null;
			onseeked: (() => void) | null = null;

			constructor() {
				audioInstances.push(this);
			}
			get src(): string {
				return this._src;
			}
			set src(value: string) {
				this._src = value;
			}
			getAttribute(name: string): string | null {
				return name === "src" ? this._src || null : null;
			}
			removeAttribute(name: string): void {
				if (name === "src") this._src = "";
			}
			load(): void {}
			play(): Promise<void> {
				this.playCalls += 1;
				this.paused = false;
				if (holdNextPlay) {
					holdNextPlay = false;
					return new Promise<void>((resolve) => {
						releaseHeldPlay = () => {
							resolve();
						};
					});
				}
				return Promise.resolve().then(() => {
					if (!this.paused) {
						this.onplaying?.();
					}
				});
			}
			pause(): void {
				this.pauseCalls += 1;
				this.paused = true;
				this.onpause?.();
			}
		}

		class FakeMediaMetadata {
			constructor(public init: unknown) {}
		}

		const storage = new Map<string, string>();
		const winListeners = new Map<string, Set<(ev?: unknown) => void>>();

		try {
			g.window = {
				location: { origin: "https://lengxiqwq.com" },
				localStorage: {
					getItem: (k: string) => storage.get(k) ?? null,
					setItem: (k: string, v: string) => {
						storage.set(k, v);
					},
				},
				addEventListener: (type: string, fn: (ev?: unknown) => void) => {
					let set = winListeners.get(type);
					if (!set) {
						set = new Set();
						winListeners.set(type, set);
					}
					set.add(fn);
				},
				dispatchEvent: () => true,
			};
			Object.defineProperty(globalThis, "navigator", {
				configurable: true,
				value: { mediaSession },
			});
			g.Audio = FakeAudio;
			g.MediaMetadata = FakeMediaMetadata;
			g.CustomEvent = class {
				constructor(
					public type: string,
					public init?: unknown,
				) {}
			};
			g.fetch = async () => ({
				ok: false,
				status: 404,
				text: async () => "",
				json: async () => ({ ok: false }),
			});

			const mod = loadCompiledSvelteTsModule(
				"src/components/pages/chat/chatPrivateMusic.svelte.ts",
				(specifier: string) => {
					switch (specifier) {
						case "svelte/internal/client":
							return svelteClient;
						case "@/core/audioCoordinator":
							return {
								acquireAudioFocus: coordinator.acquireFocus,
								registerAudioFocusSource: coordinator.registerSource,
							};
						case "./services/format":
							return { getSafeLocalStorage, sanitizeChatUrl };
						default:
							throw new Error(
								`Unexpected import in chatPrivateMusic: ${specifier}`,
							);
					}
				},
			);

			const pm = mod.privateMusic as {
				activeData: unknown;
				isPlaying: boolean;
				isLoading: boolean;
				currentTimeSec: number;
				ownsMediaSession: boolean;
				playOrToggle: (req: unknown) => Promise<void>;
				toggleActivePlay: () => Promise<void>;
				pause: (notifyRoom?: boolean) => void;
				commitScrubRatio: (ratio: number, startIfPaused?: boolean) => void;
				resetSessionState: () => void;
			};

			const trackA = {
				id: "qq:track-a",
				title: "Song A",
				artist: "Artist A",
				durationSec: 180,
				sharedAudioUrl: "https://cdn.test/song-a.mp3",
			};

			// 1. Initial play
			await pm.playOrToggle({
				data: trackA,
				msgUid: "msg-a",
				chatServerUrl: "https://chat.test",
			});
			assert.equal(audioInstances.length, 1);
			const audio = audioInstances[0];
			assert.equal(pm.isPlaying, true);
			assert.equal(audio.paused, false);
			assert.equal(sitePaused, 1);
			assert.equal(coordinator.getActiveOwner()?.sourceId, "chat-private");
			assert.equal(pm.ownsMediaSession, true);
			assert.equal(mediaSession.playbackState, "playing");
			const staleFirstOnPlaying = audio.onplaying;
			assert.ok(staleFirstOnPlaying);

			// 2. Pause -> bumps playRequestSeq, keeps audio.src intact, releases token & restores site MediaSession
			pm.pause(true);
			assert.equal(pm.isPlaying, false);
			assert.equal(audio.paused, true);
			assert.equal(audio.getAttribute("src"), "https://cdn.test/song-a.mp3");
			assert.equal(coordinator.getActiveOwner(), null);
			assert.equal(siteMediaSessionRestored, 1);
			assert.equal(mediaSession.playbackState, "paused");

			// 3. Resume via existingSrc fast path (P0-1): MUST rebind events to latest reqSeq, stay playing, no self-pause or token leak!
			await pm.toggleActivePlay();
			assert.equal(
				audioInstances.length,
				1,
				"resume must reuse the existing Audio element via existingSrc fast path",
			);
			assert.equal(
				pm.isPlaying,
				true,
				"P0-1 regression: resuming paused private audio must remain playing instead of self-pausing on stale reqSeq",
			);
			assert.equal(audio.paused, false);
			assert.equal(coordinator.getActiveOwner()?.sourceId, "chat-private");
			assert.equal(pm.ownsMediaSession, true);
			assert.equal(mediaSession.playbackState, "playing");

			// 4. Stale closure from play #1 firing late during active play #2 MUST NOT kill play #2 or release its token
			staleFirstOnPlaying();
			assert.equal(pm.isPlaying, true);
			assert.equal(audio.paused, false);
			assert.equal(coordinator.getActiveOwner()?.sourceId, "chat-private");

			// 5. Paused scrub-resume (commitScrubRatio while paused) also rebinds cleanly
			pm.pause(true);
			assert.equal(coordinator.getActiveOwner(), null);
			pm.commitScrubRatio(0.5, true);
			await Promise.resolve();
			await Promise.resolve();
			assert.equal(pm.isPlaying, true);
			assert.equal(audio.paused, false);
			assert.equal(audio.currentTime, 90);
			assert.equal(coordinator.getActiveOwner()?.sourceId, "chat-private");

			// 6. Focus stolen during pending async play -> delayed stale onplaying MUST pause & NEVER overwrite thief's MediaSession
			holdNextPlay = true;
			const pendingPlay = pm.playOrToggle({
				data: {
					id: "qq:track-b",
					title: "Song B",
					artist: "Artist B",
					durationSec: 200,
					sharedAudioUrl: "https://cdn.test/song-b.mp3",
				},
				msgUid: "msg-b",
				chatServerUrl: "https://chat.test",
			});
			await Promise.resolve();
			const staleTrackBOnPlaying = audio.onplaying;
			assert.ok(staleTrackBOnPlaying);

			const roomToken = coordinator.acquireFocus("chat-room");
			mediaSession.metadata = { title: "Room Track" };
			mediaSession.playbackState = "playing";
			assert.equal(pm.ownsMediaSession, false);
			assert.equal(audio.paused, true);

			releaseHeldPlay?.();
			await pendingPlay;
			// Explicitly fire delayed stale onplaying event after focus theft
			audio.paused = false;
			staleTrackBOnPlaying();
			assert.equal(
				audio.paused,
				true,
				"delayed stale onplaying after focus theft must immediately pause()",
			);
			assert.equal(pm.isPlaying, false);
			assert.equal(roomToken.isCurrent(), true);
			assert.equal(
				(mediaSession.metadata as { title?: string })?.title,
				"Room Track",
			);
			assert.equal(mediaSession.playbackState, "playing");
			roomToken.release();

			// 7. Active play -> resetSessionState() clears private handlers BEFORE releasing token so restored blog MediaSession stays intact
			const restoresBeforeReset = siteMediaSessionRestored;
			await pm.toggleActivePlay();
			assert.equal(pm.isPlaying, true);
			assert.equal(coordinator.getActiveOwner()?.sourceId, "chat-private");
			pm.resetSessionState();
			assert.equal(pm.activeData, null);
			assert.equal(pm.isPlaying, false);
			assert.equal(coordinator.getActiveOwner(), null);
			assert.equal(siteMediaSessionRestored, restoresBeforeReset + 1);
			assert.equal(
				mediaSession.playbackState,
				"paused",
				"resetSessionState must NOT wipe blog MediaSession back to 'none' after token.release() restored it",
			);
		} finally {
			unregSite();
			for (const key of savedKeys) {
				if (saved[key] === undefined) delete g[key];
				else g[key] = saved[key];
			}
			if (savedNavigatorDesc) {
				Object.defineProperty(globalThis, "navigator", savedNavigatorDesc);
			} else {
				delete g.navigator;
			}
		}
	});

	it("guards out-of-order play() Promises on the same audio element (tryPlayWithFallback, existingSrc, onerror) and blocks stale onended/onpause events without interrupting newer chat-private playback (Codex R02 D3-Chat)", async () => {
		const g = globalThis as Record<string, unknown>;
		const savedKeys = [
			"window",
			"Audio",
			"MediaMetadata",
			"CustomEvent",
			"fetch",
		] as const;
		const saved: Record<string, unknown> = {};
		for (const key of savedKeys) saved[key] = g[key];
		const savedNavigatorDesc = Object.getOwnPropertyDescriptor(
			globalThis,
			"navigator",
		);

		const coordinator = createAudioFocusCoordinator();
		const mediaSession = {
			metadata: null as unknown,
			playbackState: "none",
			setActionHandler: () => {},
			setPositionState: () => {},
		};
		const unregSite = coordinator.registerSource("site-music", {
			pause: () => {},
			restoreMediaSession: () => {
				mediaSession.playbackState = "paused";
			},
		});

		interface MockAudio {
			preload: string;
			muted: boolean;
			volume: number;
			paused: boolean;
			readyState: number;
			duration: number;
			currentTime: number;
			playbackRate: number;
			error: unknown;
			pauseCalls: number;
			playCalls: number;
			src: string;
			onplaying: (() => void) | null;
			onpause: (() => void) | null;
			onwaiting: (() => void) | null;
			onended: (() => void) | null;
			onerror: (() => Promise<void> | void) | null;
			ontimeupdate: (() => void) | null;
			onloadedmetadata: (() => void) | null;
			onseeked: (() => void) | null;
			getAttribute: (name: string) => string | null;
			removeAttribute: (name: string) => void;
			load: () => void;
			play: () => Promise<void>;
			pause: () => void;
		}

		const audioInstances: MockAudio[] = [];
		const playBehaviors: Array<() => Promise<void>> = [];

		class QueueFakeAudio implements MockAudio {
			preload = "none";
			muted = false;
			volume = 1;
			paused = true;
			readyState = 4;
			duration = 180;
			currentTime = 0;
			playbackRate = 1;
			error: unknown = null;
			pauseCalls = 0;
			playCalls = 0;
			private _src = "";
			onplaying: (() => void) | null = null;
			onpause: (() => void) | null = null;
			onwaiting: (() => void) | null = null;
			onended: (() => void) | null = null;
			onerror: (() => Promise<void> | void) | null = null;
			ontimeupdate: (() => void) | null = null;
			onloadedmetadata: (() => void) | null = null;
			onseeked: (() => void) | null = null;

			constructor() {
				audioInstances.push(this);
			}
			get src(): string {
				return this._src;
			}
			set src(value: string) {
				this._src = value;
			}
			getAttribute(name: string): string | null {
				return name === "src" ? this._src || null : null;
			}
			removeAttribute(name: string): void {
				if (name === "src") this._src = "";
			}
			load(): void {}
			play(): Promise<void> {
				this.playCalls += 1;
				this.paused = false;
				const nextBehavior = playBehaviors.shift();
				if (nextBehavior) {
					return nextBehavior();
				}
				return Promise.resolve().then(() => {
					if (!this.paused) {
						this.onplaying?.();
					}
				});
			}
			pause(): void {
				this.pauseCalls += 1;
				this.paused = true;
				this.onpause?.();
			}
		}

		const previewStateEvents: boolean[] = [];
		const storage = new Map<string, string>();
		let previewFetchPayload: Record<string, unknown> = {
			ok: true,
			streamUrl: "https://cdn.test/direct-c.mp3",
			proxyUrl: "https://cdn.test/proxy-c.mp3",
			durationSec: 180,
		};

		try {
			g.window = {
				location: { origin: "https://lengxiqwq.com" },
				localStorage: {
					getItem: (k: string) => storage.get(k) ?? null,
					setItem: (k: string, v: string) => {
						storage.set(k, v);
					},
				},
				addEventListener: () => {},
				dispatchEvent: (ev: {
					type: string;
					detail?: { playing?: boolean };
				}) => {
					if (
						ev.type === "lx-chat-music-preview-state" &&
						typeof ev.detail?.playing === "boolean"
					) {
						previewStateEvents.push(ev.detail.playing);
					}
					return true;
				},
			};
			Object.defineProperty(globalThis, "navigator", {
				configurable: true,
				value: { mediaSession },
			});
			g.Audio = QueueFakeAudio;
			g.MediaMetadata = class {
				constructor(public init: unknown) {}
			};
			g.CustomEvent = class {
				detail: unknown;
				constructor(
					public type: string,
					init?: { detail?: unknown },
				) {
					this.detail = init?.detail;
				}
			};
			g.fetch = async (input: string) => {
				if (String(input).includes("/api/music/preview")) {
					return {
						ok: true,
						status: 200,
						text: async () => "",
						json: async () => previewFetchPayload,
					};
				}
				return {
					ok: false,
					status: 404,
					text: async () => "",
					json: async () => ({ ok: false }),
				};
			};

			const mod = loadCompiledSvelteTsModule(
				"src/components/pages/chat/chatPrivateMusic.svelte.ts",
				(specifier: string) => {
					switch (specifier) {
						case "svelte/internal/client":
							return svelteClient;
						case "@/core/audioCoordinator":
							return {
								acquireAudioFocus: coordinator.acquireFocus,
								registerAudioFocusSource: coordinator.registerSource,
							};
						case "./services/format":
							return { getSafeLocalStorage, sanitizeChatUrl };
						default:
							throw new Error(
								`Unexpected import in chatPrivateMusic: ${specifier}`,
							);
					}
				},
			);

			const pm = mod.privateMusic as {
				isPlaying: boolean;
				isLoading: boolean;
				currentTimeSec: number;
				ownsMediaSession: boolean;
				playOrToggle: (req: unknown) => Promise<void>;
				toggleActivePlay: () => Promise<void>;
				pause: (notifyRoom?: boolean) => void;
				resetSessionState: () => void;
			};

			const makeDeferred = () => {
				let resolve!: () => void;
				const promise = new Promise<void>((r) => {
					resolve = r;
				});
				return { promise, resolve };
			};

			// 1. Same-element out-of-order play() Promises on tryPlayWithFallback path:
			//    req #1 resolves AFTER req #2 is already playing -> MUST NOT pause() req #2!
			const req1Deferred = makeDeferred();
			playBehaviors.push(() => req1Deferred.promise);
			const play1 = pm.playOrToggle({
				data: {
					id: "qq:d3-a",
					title: "D3 Track A",
					artist: "Artist A",
					durationSec: 180,
					sharedAudioUrl: "https://cdn.test/d3-a.mp3",
				},
				msgUid: "msg-d3-a",
				chatServerUrl: "https://chat.test",
			});
			await Promise.resolve();
			assert.equal(audioInstances.length, 1);
			const audio = audioInstances[0];

			// Start req #2 on same element and let it resolve & start playing FIRST
			await pm.playOrToggle({
				data: {
					id: "qq:d3-b",
					title: "D3 Track B",
					artist: "Artist B",
					durationSec: 180,
					sharedAudioUrl: "https://cdn.test/d3-b.mp3",
				},
				msgUid: "msg-d3-b",
				chatServerUrl: "https://chat.test",
			});
			assert.equal(audioInstances.length, 1);
			assert.equal(pm.isPlaying, true);
			assert.equal(audio.paused, false);
			assert.equal(coordinator.getActiveOwner()?.sourceId, "chat-private");
			const pausesBeforeReq1Resolve = audio.pauseCalls;

			// Now req #1 resolves LATE -> must NOT call audio.pause() or break req #2!
			req1Deferred.resolve();
			await play1;
			assert.equal(
				audio.pauseCalls,
				pausesBeforeReq1Resolve,
				"stale req #1 resolving after newer chat-private req #2 must NEVER call player.pause()",
			);
			assert.equal(audio.paused, false);
			assert.equal(pm.isPlaying, true);
			assert.equal(pm.ownsMediaSession, true);
			assert.equal(coordinator.getActiveOwner()?.sourceId, "chat-private");

			// 2. Same-element out-of-order play() Promises on existingSrc fast path:
			pm.pause(true);
			assert.equal(audio.paused, true);
			const fastDeferred = makeDeferred();
			playBehaviors.push(() => fastDeferred.promise);
			const fastPlay1 = pm.playOrToggle({
				data: {
					id: "qq:d3-b",
					title: "D3 Track B",
					artist: "Artist B",
					durationSec: 180,
					sharedAudioUrl: "https://cdn.test/d3-b.mp3",
				},
				msgUid: "msg-d3-b",
				chatServerUrl: "https://chat.test",
				seekToSec: 15,
			});
			await Promise.resolve();

			// Second fast-path play with new seek resolves FIRST
			await pm.playOrToggle({
				data: {
					id: "qq:d3-b",
					title: "D3 Track B",
					artist: "Artist B",
					durationSec: 180,
					sharedAudioUrl: "https://cdn.test/d3-b.mp3",
				},
				msgUid: "msg-d3-b",
				chatServerUrl: "https://chat.test",
				seekToSec: 45,
			});
			assert.equal(pm.isPlaying, true);
			assert.equal(audio.paused, false);
			assert.equal(audio.currentTime, 45);
			const pausesBeforeFast1Resolve = audio.pauseCalls;

			fastDeferred.resolve();
			await fastPlay1;
			assert.equal(
				audio.pauseCalls,
				pausesBeforeFast1Resolve,
				"stale existingSrc play() resolving after newer fast-path play() must NEVER pause active playback",
			);
			assert.equal(pm.isPlaying, true);
			assert.equal(audio.paused, false);

			// 3. Same-element out-of-order play() Promise inside player.onerror backupProxy retry:
			//    Notice ensurePrimedAudioElement calls play() synchronously for silent WAV prime, then direct URL plays.
			previewFetchPayload = {
				ok: true,
				streamUrl: "https://cdn.test/direct-c.mp3",
				proxyUrl: "https://cdn.test/proxy-c.mp3",
				durationSec: 180,
			};
			await pm.playOrToggle({
				data: {
					id: "qq:d3-c",
					title: "D3 Track C",
					artist: "Artist C",
					durationSec: 180,
				},
				msgUid: "msg-d3-c",
				chatServerUrl: "https://chat.test",
			});
			assert.equal(pm.isPlaying, true);
			const onerrorRetryDeferred = makeDeferred();
			playBehaviors.push(() => onerrorRetryDeferred.promise);
			const errRetryPromise = audio.onerror?.();
			await Promise.resolve();

			// Newer Track D takes over while Track C's onerror backupProxy play() is still pending
			await pm.playOrToggle({
				data: {
					id: "qq:d3-d",
					title: "D3 Track D",
					artist: "Artist D",
					durationSec: 180,
					sharedAudioUrl: "https://cdn.test/d3-d.mp3",
				},
				msgUid: "msg-d3-d",
				chatServerUrl: "https://chat.test",
			});
			assert.equal(pm.isPlaying, true);
			assert.equal(audio.paused, false);
			const pausesBeforeErrRetryResolve = audio.pauseCalls;

			onerrorRetryDeferred.resolve();
			await errRetryPromise;
			assert.equal(
				audio.pauseCalls,
				pausesBeforeErrRetryResolve,
				"stale player.onerror retry resolving after newer chat-private play() must NEVER pause Track D",
			);
			assert.equal(pm.isPlaying, true);
			assert.equal(audio.paused, false);
			assert.equal(coordinator.getActiveOwner()?.sourceId, "chat-private");

			// 4. External focus theft (chat-room) while play() is pending MUST still pause when late Promise resolves
			const externalStolenDeferred = makeDeferred();
			playBehaviors.push(() => externalStolenDeferred.promise);
			const stolenPlay = pm.playOrToggle({
				data: {
					id: "qq:d3-e",
					title: "D3 Track E",
					artist: "Artist E",
					durationSec: 180,
					sharedAudioUrl: "https://cdn.test/d3-e.mp3",
				},
				msgUid: "msg-d3-e",
				chatServerUrl: "https://chat.test",
			});
			await Promise.resolve();
			const roomToken = coordinator.acquireFocus("chat-room");
			assert.equal(pm.ownsMediaSession, false);
			// Simulate browser unexpectedly flipping paused=false right as stale Promise resolves
			audio.paused = false;
			externalStolenDeferred.resolve();
			await stolenPlay;
			assert.equal(
				audio.paused,
				true,
				"late play() resolution after external focus theft MUST still call player.pause()",
			);
			assert.equal(roomToken.isCurrent(), true);
			roomToken.release();

			// 5. Stale onended & onpause events MUST NOT stop newer request, clear isLoading, or emit notifyRoomPreviewState(false)
			await pm.playOrToggle({
				data: {
					id: "qq:d3-f",
					title: "D3 Track F",
					artist: "Artist F",
					durationSec: 180,
					sharedAudioUrl: "https://cdn.test/d3-f.mp3",
				},
				msgUid: "msg-d3-f",
				chatServerUrl: "https://chat.test",
			});
			const staleOnEnded = audio.onended;
			const staleOnPause = audio.onpause;
			assert.ok(staleOnEnded && staleOnPause);

			// Start Track G and keep it in loading state first
			const trackGDeferred = makeDeferred();
			playBehaviors.push(() => trackGDeferred.promise);
			const playG = pm.playOrToggle({
				data: {
					id: "qq:d3-g",
					title: "D3 Track G",
					artist: "Artist G",
					durationSec: 180,
					sharedAudioUrl: "https://cdn.test/d3-g.mp3",
				},
				msgUid: "msg-d3-g",
				chatServerUrl: "https://chat.test",
			});
			await Promise.resolve();
			assert.equal(pm.isLoading, true);
			assert.equal(pm.isPlaying, false);
			previewStateEvents.length = 0;

			// Stale onpause / onended during loading must be completely ignored
			staleOnPause();
			assert.equal(
				pm.isLoading,
				true,
				"stale onpause must NEVER clear isLoading of newer request",
			);
			staleOnEnded();
			assert.equal(
				pm.isLoading,
				true,
				"stale onended must NEVER stop newer loading request",
			);
			assert.equal(coordinator.getActiveOwner()?.sourceId, "chat-private");
			assert.equal(
				previewStateEvents.includes(false),
				false,
				"stale onended must NEVER emit notifyRoomPreviewState(false)",
			);

			// Finish starting Track G -> active playing state
			trackGDeferred.resolve();
			await playG;
			// QueueFakeAudio deferred play did not auto-fire onplaying; fire active onplaying now
			audio.onplaying?.();
			assert.equal(pm.isPlaying, true);
			assert.equal(pm.isLoading, false);
			assert.equal(audio.paused, false);
			previewStateEvents.length = 0;

			// Stale onended & onpause AND queued pause event while !audio.paused must all be ignored
			staleOnEnded();
			staleOnPause();
			audio.onpause?.();
			assert.equal(pm.isPlaying, true);
			assert.equal(audio.paused, false);
			assert.equal(coordinator.getActiveOwner()?.sourceId, "chat-private");
			assert.equal(previewStateEvents.includes(false), false);

			// Legitimate pause (audio.paused === true on current reqSeq) updates playing state cleanly
			audio.paused = true;
			audio.onpause?.();
			assert.equal(pm.isPlaying, false);

			// Resume and verify legitimate onended on active Track G stops cleanly and emits preview-state=false
			await pm.toggleActivePlay();
			assert.equal(pm.isPlaying, true);
			previewStateEvents.length = 0;
			audio.onended?.();
			assert.equal(pm.isPlaying, false);
			assert.equal(pm.currentTimeSec, 0);
			assert.equal(coordinator.getActiveOwner(), null);
			assert.deepEqual(previewStateEvents, [false]);
		} finally {
			unregSite();
			for (const key of savedKeys) {
				if (saved[key] === undefined) delete g[key];
				else g[key] = saved[key];
			}
			if (savedNavigatorDesc) {
				Object.defineProperty(globalThis, "navigator", savedNavigatorDesc);
			} else {
				delete g.navigator;
			}
		}
	});

	it("guarantees single atomic failure recovery per source attempt (F07 + C-6): blocks concurrent error + play() reject double fallback, NotAllowedError source switch, existingSrc fallthrough, and stale attempt events", async () => {
		const g = globalThis as Record<string, unknown>;
		const savedKeys = [
			"window",
			"Audio",
			"MediaMetadata",
			"CustomEvent",
			"fetch",
		] as const;
		const saved: Record<string, unknown> = {};
		for (const key of savedKeys) saved[key] = g[key];
		const savedNavigatorDesc = Object.getOwnPropertyDescriptor(
			globalThis,
			"navigator",
		);

		const coordinator = createAudioFocusCoordinator();
		const mediaSession = {
			metadata: null as unknown,
			playbackState: "none",
			setActionHandler: () => {},
			setPositionState: () => {},
		};
		const unregSite = coordinator.registerSource("site-music", {
			pause: () => {},
			restoreMediaSession: () => {
				mediaSession.playbackState = "paused";
			},
		});

		type PlayAction = (audio: F07Audio) => Promise<void>;
		const playQueue: PlayAction[] = [];
		const audioInstances: F07Audio[] = [];
		const srcSetOrder: Array<{
			url: string;
			hasOnError: boolean;
			onErrorChangedBeforeSrc: boolean;
		}> = [];
		let prevOnErrorAtSrcSet: (() => Promise<void> | void) | null = null;

		class F07Audio {
			preload = "auto";
			muted = false;
			volume = 1;
			paused = true;
			readyState = 4;
			duration = 180;
			currentTime = 0;
			playbackRate = 1;
			error: unknown = null;
			pauseCalls = 0;
			playCalls = 0;
			private _src = "";
			onplaying: (() => void) | null = null;
			onpause: (() => void) | null = null;
			onwaiting: (() => void) | null = null;
			onended: (() => void) | null = null;
			onerror: (() => Promise<void> | void) | null = null;
			ontimeupdate: (() => void) | null = null;
			onloadedmetadata: (() => void) | null = null;
			onseeked: (() => void) | null = null;

			constructor() {
				audioInstances.push(this);
			}

			get src(): string {
				return this._src;
			}
			set src(val: string) {
				this._src = val;
				// Verify a fresh onerror closure was already bound BEFORE src assignment (even on 2nd+ swaps!)
				srcSetOrder.push({
					url: val,
					hasOnError: Boolean(this.onerror),
					onErrorChangedBeforeSrc:
						Boolean(this.onerror) && this.onerror !== prevOnErrorAtSrcSet,
				});
				if (this.onerror) {
					prevOnErrorAtSrcSet = this.onerror;
				}
			}
			getAttribute(name: string): string | null {
				return name === "src" ? this._src || null : null;
			}
			removeAttribute(name: string): void {
				if (name === "src") this._src = "";
			}
			load(): void {}
			play(): Promise<void> {
				this.playCalls += 1;
				this.paused = false;
				const action = playQueue.shift();
				if (action) {
					return action(this);
				}
				return Promise.resolve().then(() => {
					if (!this.paused) {
						this.onplaying?.();
					}
				});
			}
			pause(): void {
				this.pauseCalls += 1;
				this.paused = true;
				this.onpause?.();
			}
		}

		let previewFetchCount = 0;
		let previewFetchHandler: () => Promise<{
			ok: boolean;
			status: number;
			text: () => Promise<string>;
			json: () => Promise<Record<string, unknown>>;
		}> = async () => ({
			ok: true,
			status: 200,
			text: async () => "",
			json: async () => ({
				ok: true,
				streamUrl: "https://cdn.test/fallback-ok.mp3",
				proxyUrl: "https://cdn.test/fallback-proxy.mp3",
				durationSec: 180,
			}),
		});

		try {
			g.window = {
				location: { origin: "https://lengxiqwq.com" },
				localStorage: {
					getItem: () => null,
					setItem: () => {},
				},
				addEventListener: () => {},
				dispatchEvent: () => true,
			};
			Object.defineProperty(globalThis, "navigator", {
				configurable: true,
				value: { mediaSession },
			});
			g.Audio = F07Audio;
			g.MediaMetadata = class {
				constructor(public init: unknown) {}
			};
			g.CustomEvent = class {
				detail: unknown;
				constructor(
					public type: string,
					init?: { detail?: unknown },
				) {
					this.detail = init?.detail;
				}
			};
			g.fetch = async (input: string) => {
				if (String(input).includes("/api/music/preview")) {
					previewFetchCount += 1;
					return previewFetchHandler();
				}
				return {
					ok: false,
					status: 404,
					text: async () => "",
					json: async () => ({ ok: false }),
				};
			};

			const mod = loadCompiledSvelteTsModule(
				"src/components/pages/chat/chatPrivateMusic.svelte.ts",
				(specifier: string) => {
					switch (specifier) {
						case "svelte/internal/client":
							return svelteClient;
						case "@/core/audioCoordinator":
							return {
								acquireAudioFocus: coordinator.acquireFocus,
								registerAudioFocusSource: coordinator.registerSource,
							};
						case "./services/format":
							return { getSafeLocalStorage, sanitizeChatUrl };
						default:
							throw new Error(
								`Unexpected import in chatPrivateMusic: ${specifier}`,
							);
					}
				},
			);

			const pm = mod.privateMusic as {
				isPlaying: boolean;
				isLoading: boolean;
				audioError: string;
				ownsMediaSession: boolean;
				playOrToggle: (req: unknown) => Promise<void>;
				pause: (notifyRoom?: boolean) => void;
			};

			// Case 1 (Exact Codex R03 F07 counterexample, Order A: error event fires FIRST, fallback reaches playing BEFORE old play() rejects):
			// Must invoke /api/music/preview ONCE (never twice) and keep winning fallback stream playing!
			previewFetchCount = 0;
			let rejectDirectPlay!: (err: unknown) => void;
			playQueue.push(
				() =>
					new Promise<void>((_res, rej) => {
						rejectDirectPlay = rej;
					}),
			);
			const startP1 = pm.playOrToggle({
				data: {
					id: "qq:f07-1",
					title: "F07 Dual Fail A",
					artist: "Artist",
					durationSec: 180,
					sharedAudioUrl: "https://cdn.test/direct-bad-1.mp3",
				},
				msgUid: "msg-f07-1",
				chatServerUrl: "https://chat.test",
			});
			await Promise.resolve();
			const audio = audioInstances[0];
			assert.ok(
				srcSetOrder.some(
					(s) =>
						s.url === "https://cdn.test/direct-bad-1.mp3" &&
						s.hasOnError &&
						s.onErrorChangedBeforeSrc,
				),
				"bindAudioEvents MUST bind a fresh onerror closure strictly before player.src assignment",
			);

			const staleOnPlayingAttempt1 = audio.onplaying;
			const staleOnPauseAttempt1 = audio.onpause;
			const staleOnEndedAttempt1 = audio.onended;
			assert.ok(
				staleOnPlayingAttempt1 && staleOnPauseAttempt1 && staleOnEndedAttempt1,
			);

			// Fire error event FIRST and let fallback-ok.mp3 FULLY reach isPlaying === true BEFORE old play() rejects!
			const errP1 = audio.onerror?.();
			await errP1;
			assert.equal(previewFetchCount, 1);
			assert.equal(audio.src, "https://cdn.test/fallback-ok.mp3");
			assert.ok(
				srcSetOrder.some(
					(s) =>
						s.url === "https://cdn.test/fallback-ok.mp3" &&
						s.onErrorChangedBeforeSrc,
				),
				"subsequent fallback attempt MUST also bind a fresh onerror before setting player.src",
			);
			assert.equal(pm.isPlaying, true);
			assert.equal(audio.paused, false);

			// Now old attempt #1's play() rejects LATE while fallback is ALREADY playing -> MUST NOT pause, stop, or double-fetch!
			const pausesAfterFallbackPlaying = audio.pauseCalls;
			rejectDirectPlay(new DOMException("unsupported", "NotSupportedError"));
			await startP1;

			assert.equal(
				previewFetchCount,
				1,
				"concurrent onerror + late play() reject MUST trigger /api/music/preview strictly ONCE",
			);
			assert.equal(audio.pauseCalls, pausesAfterFallbackPlaying);
			assert.equal(audio.src, "https://cdn.test/fallback-ok.mp3");
			assert.equal(pm.isPlaying, true);
			assert.equal(audio.paused, false);
			assert.equal(coordinator.getActiveOwner()?.sourceId, "chat-private");

			// Same-requestSeq stale onplaying / onpause / onended from attempt #1 MUST NOT pause or disrupt active attempt #2!
			staleOnPlayingAttempt1();
			assert.equal(
				audio.pauseCalls,
				pausesAfterFallbackPlaying,
				"stale onplaying from earlier attempt in SAME requestSeq must NOT pause active fallback playback",
			);
			audio.paused = true;
			staleOnPauseAttempt1();
			assert.equal(pm.isPlaying, true);
			audio.paused = false;
			staleOnEndedAttempt1();
			assert.equal(pm.isPlaying, true);
			assert.equal(coordinator.getActiveOwner()?.sourceId, "chat-private");

			// Case 1b: Same-requestSeq late play() RESOLVE from attempt #1 after attempt #2 is already playing (falsifies isSupersededBySameOrNewerPrivateAttempt same-request branch!)
			previewFetchCount = 0;
			let resolveDirectLate!: () => void;
			playQueue.push(
				() =>
					new Promise<void>((res) => {
						resolveDirectLate = res;
					}),
			);
			const startP1b = pm.playOrToggle({
				data: {
					id: "qq:f07-1b",
					title: "F07 Same-Req Late Resolve",
					artist: "Artist",
					durationSec: 180,
					sharedAudioUrl: "https://cdn.test/direct-slow-1b.mp3",
				},
				msgUid: "msg-f07-1b",
				chatServerUrl: "https://chat.test",
			});
			await Promise.resolve();
			await audio.onerror?.();
			assert.equal(pm.isPlaying, true);
			assert.equal(audio.src, "https://cdn.test/fallback-ok.mp3");
			const pausesBeforeSameReqResolve = audio.pauseCalls;
			resolveDirectLate();
			await startP1b;
			assert.equal(
				audio.pauseCalls,
				pausesBeforeSameReqResolve,
				"late play() resolve from earlier attempt in SAME requestSeq must NEVER call player.pause()",
			);
			assert.equal(pm.isPlaying, true);
			assert.equal(audio.paused, false);

			// Case 2 (Genuine Order B: play() rejects FIRST and claims recovery via microtasks BEFORE stale onerror arrives!):
			previewFetchCount = 0;
			let releasePreviewB!: () => void;
			const previewGateB = new Promise<void>((res) => {
				releasePreviewB = res;
			});
			previewFetchHandler = async () => {
				await previewGateB;
				return {
					ok: true,
					status: 200,
					text: async () => "",
					json: async () => ({
						ok: true,
						streamUrl: "https://cdn.test/fallback-order-b.mp3",
						proxyUrl: "https://cdn.test/fallback-order-b-proxy.mp3",
						durationSec: 180,
					}),
				};
			};
			let rejectDirectPlay2!: (err: unknown) => void;
			playQueue.push(
				() =>
					new Promise<void>((_res, rej) => {
						rejectDirectPlay2 = rej;
					}),
			);
			const startP2 = pm.playOrToggle({
				data: {
					id: "qq:f07-2",
					title: "F07 Dual Fail B",
					artist: "Artist",
					durationSec: 180,
					sharedAudioUrl: "https://cdn.test/direct-bad-2.mp3",
				},
				msgUid: "msg-f07-2",
				chatServerUrl: "https://chat.test",
			});
			await Promise.resolve();
			const capturedOldOnError = audio.onerror;
			rejectDirectPlay2(new DOMException("unsupported", "NotSupportedError"));
			// Flush microtasks so loadAndPlayAttempt's catch runs FIRST and claims recovery BEFORE stale onerror fires!
			await Promise.resolve();
			await Promise.resolve();
			assert.equal(
				previewFetchCount,
				1,
				"Order B: play().catch() MUST have already claimed recovery and invoked /api/music/preview BEFORE stale onerror arrives",
			);
			const lateErrP2 = capturedOldOnError?.();
			releasePreviewB();
			await Promise.all([startP2, lateErrP2]);

			assert.equal(previewFetchCount, 1);
			assert.equal(audio.src, "https://cdn.test/fallback-order-b.mp3");
			assert.equal(pm.isPlaying, true);
			assert.equal(audio.paused, false);
			assert.equal(coordinator.getActiveOwner()?.sourceId, "chat-private");

			// Case 2b: In-flight fetchFallbackPreviewUrls aborted by pause() and by external chat-room focus theft -> late resolve MUST NOT steal focus or overwrite state!
			previewFetchCount = 0;
			let releaseAbortedFetch!: () => void;
			const abortedFetchGate = new Promise<void>((res) => {
				releaseAbortedFetch = res;
			});
			previewFetchHandler = async () => {
				await abortedFetchGate;
				return {
					ok: true,
					status: 200,
					text: async () => "",
					json: async () => ({
						ok: true,
						streamUrl: "https://cdn.test/should-never-play.mp3",
						proxyUrl: "",
						durationSec: 180,
					}),
				};
			};
			playQueue.push(async () => {
				throw new DOMException("unsupported", "NotSupportedError");
			});
			const abortedRecoveryP = pm.playOrToggle({
				data: {
					id: "qq:f07-abort",
					title: "F07 Mid-Fetch Abort",
					artist: "Artist",
					durationSec: 180,
					sharedAudioUrl: "https://cdn.test/direct-abort.mp3",
				},
				msgUid: "msg-f07-abort",
				chatServerUrl: "https://chat.test",
			});
			await Promise.resolve();
			await Promise.resolve();
			assert.equal(previewFetchCount, 1);
			// External room acquires focus mid-fetch
			const roomTokenMidFetch = coordinator.acquireFocus("chat-room");
			releaseAbortedFetch();
			await abortedRecoveryP;
			assert.equal(pm.isPlaying, false);
			assert.notEqual(audio.src, "https://cdn.test/should-never-play.mp3");
			assert.equal(roomTokenMidFetch.isCurrent(), true);
			roomTokenMidFetch.release();

			// Restore default immediate preview handler for remaining cases
			previewFetchHandler = async () => ({
				ok: true,
				status: 200,
				text: async () => "",
				json: async () => ({
					ok: true,
					streamUrl: "https://cdn.test/fallback-ok.mp3",
					proxyUrl: "https://cdn.test/fallback-proxy.mp3",
					durationSec: 180,
				}),
			});

			// Case 3 (NotAllowedError short-circuits immediately without fallback fetch or proxy switch):
			previewFetchCount = 0;
			playQueue.push(async () => {
				throw new DOMException("blocked", "NotAllowedError");
			});
			await pm.playOrToggle({
				data: {
					id: "qq:f07-3",
					title: "F07 Autoplay Blocked",
					artist: "Artist",
					durationSec: 180,
					sharedAudioUrl: "https://cdn.test/direct-blocked.mp3",
				},
				msgUid: "msg-f07-3",
				chatServerUrl: "https://chat.test",
			});
			assert.equal(previewFetchCount, 0);
			assert.equal(pm.isPlaying, false);
			assert.equal(coordinator.getActiveOwner(), null);

			// Case 4 (C-6 existingSrc resume race: onerror claims recovery BEFORE play() rejects -> catch MUST NOT fall through):
			// First load a track cleanly with backupProxy available via /api/music/preview
			previewFetchCount = 0;
			previewFetchHandler = async () => ({
				ok: true,
				status: 200,
				text: async () => "",
				json: async () => ({
					ok: true,
					streamUrl: "https://cdn.test/resume-direct.mp3",
					proxyUrl: "https://cdn.test/resume-proxy.mp3",
					durationSec: 180,
				}),
			});
			await pm.playOrToggle({
				data: {
					id: "qq:f07-4",
					title: "F07 Resume Race",
					artist: "Artist",
					durationSec: 180,
				},
				msgUid: "msg-f07-4",
				chatServerUrl: "https://chat.test",
			});
			assert.equal(previewFetchCount, 1);
			assert.equal(audio.src, "https://cdn.test/resume-direct.mp3");
			pm.pause(true);
			assert.equal(pm.isPlaying, false);

			// Resume existingSrc; onerror fires FIRST switching to resume-proxy.mp3, then original play() rejects!
			let rejectResumePlay!: (err: unknown) => void;
			playQueue.push(
				() =>
					new Promise<void>((_res, rej) => {
						rejectResumePlay = rej;
					}),
			);
			const resumeP = pm.playOrToggle({
				data: {
					id: "qq:f07-4",
					title: "F07 Resume Race",
					artist: "Artist",
					durationSec: 180,
				},
				msgUid: "msg-f07-4",
				chatServerUrl: "https://chat.test",
			});
			await Promise.resolve();
			const resumeErrP = audio.onerror?.();
			rejectResumePlay(new DOMException("aborted", "AbortError"));
			await Promise.all([resumeP, resumeErrP]);

			assert.equal(
				previewFetchCount,
				1,
				"existingSrc catch MUST NOT fall through to reload when onerror already claimed recovery",
			);
			assert.equal(audio.src, "https://cdn.test/resume-proxy.mp3");
			assert.equal(pm.isPlaying, true);
			assert.equal(audio.paused, false);
			assert.equal(coordinator.getActiveOwner()?.sourceId, "chat-private");

			// Case 4b (C-6 existingSrc Order B: play() rejects FIRST advancing attemptSeq, then stale resume onerror fires late -> ignored cleanly):
			pm.pause(true);
			let rejectResumePlayB!: (err: unknown) => void;
			playQueue.push(
				() =>
					new Promise<void>((_res, rej) => {
						rejectResumePlayB = rej;
					}),
			);
			const resumePB = pm.playOrToggle({
				data: {
					id: "qq:f07-4",
					title: "F07 Resume Race",
					artist: "Artist",
					durationSec: 180,
				},
				msgUid: "msg-f07-4",
				chatServerUrl: "https://chat.test",
			});
			await Promise.resolve();
			const staleResumeOnErrorB = audio.onerror;
			rejectResumePlayB(new DOMException("decode error", "NotSupportedError"));
			await resumePB;
			assert.equal(previewFetchCount, 2);
			assert.equal(pm.isPlaying, true);
			const pausesBeforeStaleResumeErrB = audio.pauseCalls;
			await staleResumeOnErrorB?.();
			assert.equal(
				previewFetchCount,
				2,
				"stale existingSrc onerror arriving after play().catch() reloaded MUST be ignored",
			);
			assert.equal(audio.pauseCalls, pausesBeforeStaleResumeErrB);
			assert.equal(pm.isPlaying, true);
		} finally {
			unregSite();
			for (const key of savedKeys) {
				if (saved[key] === undefined) delete g[key];
				else g[key] = saved[key];
			}
			if (savedNavigatorDesc) {
				Object.defineProperty(globalThis, "navigator", savedNavigatorDesc);
			} else {
				delete g.navigator;
			}
		}
	});
});

describe("Batch C2B-2: chatViewport input root scoping & keyboard data-chat-compact latching", () => {
	it("scopes isEditingChatInput strictly to #chat-page and #chat-modal-layer, rejecting site overlay & topbar inputs", () => {
		const g = globalThis as Record<string, unknown>;
		const saved = {
			HTMLElement: g.HTMLElement,
			HTMLInputElement: g.HTMLInputElement,
			HTMLTextAreaElement: g.HTMLTextAreaElement,
			HTMLSelectElement: g.HTMLSelectElement,
		};

		class FakeHTMLElement {
			isContentEditable = false;
			constructor(private readonly ancestorSelector: string | null) {}
			closest(selector: string): Element | null {
				if (!this.ancestorSelector) return null;
				const parts = selector.split(",").map((s) => s.trim());
				return parts.includes(this.ancestorSelector)
					? (this as unknown as Element)
					: null;
			}
		}
		class FakeHTMLInputElement extends FakeHTMLElement {
			constructor(
				ancestor: string | null,
				public type = "text",
			) {
				super(ancestor);
			}
		}
		class FakeHTMLTextAreaElement extends FakeHTMLElement {}
		class FakeHTMLSelectElement extends FakeHTMLElement {}

		try {
			g.HTMLElement = FakeHTMLElement;
			g.HTMLInputElement = FakeHTMLInputElement;
			g.HTMLTextAreaElement = FakeHTMLTextAreaElement;
			g.HTMLSelectElement = FakeHTMLSelectElement;

			// Inside #chat-page: text input, textarea, select, contenteditable -> true; checkbox/button -> false
			assert.equal(
				isEditingChatInput(
					new FakeHTMLInputElement("#chat-page", "text") as unknown as Element,
				),
				true,
			);
			assert.equal(
				isEditingChatInput(
					new FakeHTMLTextAreaElement("#chat-page") as unknown as Element,
				),
				true,
			);
			assert.equal(
				isEditingChatInput(
					new FakeHTMLSelectElement("#chat-page") as unknown as Element,
				),
				true,
			);
			const editableInChat = new FakeHTMLElement("#chat-page");
			editableInChat.isContentEditable = true;
			assert.equal(
				isEditingChatInput(editableInChat as unknown as Element),
				true,
			);
			assert.equal(
				isEditingChatInput(
					new FakeHTMLInputElement(
						"#chat-page",
						"checkbox",
					) as unknown as Element,
				),
				false,
			);

			// Inside #chat-modal-layer: input & textarea -> true
			assert.equal(
				isEditingChatInput(
					new FakeHTMLInputElement(
						"#chat-modal-layer",
						"search",
					) as unknown as Element,
				),
				true,
			);
			assert.equal(
				isEditingChatInput(
					new FakeHTMLTextAreaElement(
						"#chat-modal-layer",
					) as unknown as Element,
				),
				true,
			);

			// Outside chat workspace (#site-overlay-layer, #theme-chrome-top, external root) -> ALWAYS false
			assert.equal(
				isEditingChatInput(
					new FakeHTMLInputElement(
						"#site-overlay-layer",
						"search",
					) as unknown as Element,
				),
				false,
				"Site overlay search input must NEVER trigger chat keyboard viewport takeover",
			);
			assert.equal(
				isEditingChatInput(
					new FakeHTMLInputElement(
						"#theme-chrome-top",
						"text",
					) as unknown as Element,
				),
				false,
				"Topbar search input must NEVER trigger chat keyboard viewport takeover",
			);
			assert.equal(
				isEditingChatInput(
					new FakeHTMLInputElement(null, "text") as unknown as Element,
				),
				false,
				"External input outside chat roots must return false",
			);
			assert.equal(
				isEditingChatInput(
					new FakeHTMLTextAreaElement(
						"#site-overlay-layer",
					) as unknown as Element,
				),
				false,
			);
			assert.equal(isEditingChatInput(null), false);
		} finally {
			for (const [k, v] of Object.entries(saved)) {
				if (v === undefined) delete g[k];
				else g[k] = v;
			}
		}
	});

	it("latches data-chat-compact while data-chat-keyboard-open is present and resumes recomputation after keyboard dismissal", () => {
		const attrs = new Map<string, string>();
		const fakeRoot = {
			getAttribute: (name: string) => attrs.get(name) ?? null,
			hasAttribute: (name: string) => attrs.has(name),
			setAttribute: (name: string, val: string) => {
				attrs.set(name, val);
			},
			removeAttribute: (name: string) => {
				attrs.delete(name);
			},
		};

		// Start on tablet (non-compact)
		const latch = createChatCompactLatch(fakeRoot, false);
		assert.equal(latch.compact, false);
		assert.equal(attrs.get(CHAT_COMPACT_ATTR), "false");
		assert.equal(
			readChatCompactState(true, fakeRoot as unknown as Element),
			false,
		);

		// Keyboard opens -> attribute set; height shrinks <500px causing computedCompact=true -> MUST stay latched false
		attrs.set(CHAT_KEYBOARD_OPEN_ATTR, "");
		assert.equal(isChatKeyboardOpen(fakeRoot as unknown as Element), true);
		assert.equal(latch.sync(true), false);
		assert.equal(attrs.get(CHAT_COMPACT_ATTR), "false");

		// Keyboard closes -> attribute removed -> real viewport recomputes cleanly
		attrs.delete(CHAT_KEYBOARD_OPEN_ATTR);
		assert.equal(isChatKeyboardOpen(fakeRoot as unknown as Element), false);
		assert.equal(latch.sync(true), true);
		assert.equal(attrs.get(CHAT_COMPACT_ATTR), "true");

		// Keyboard opens while compact -> computedCompact=false must stay latched true
		attrs.set(CHAT_KEYBOARD_OPEN_ATTR, "");
		assert.equal(latch.sync(false), true);
		assert.equal(attrs.get(CHAT_COMPACT_ATTR), "true");

		// Cleanup removes data-chat-compact
		latch.reset();
		assert.equal(attrs.has(CHAT_COMPACT_ATTR), false);
	});

	it("runs installChatKeyboardViewport() end-to-end: ignores #site-overlay-layer search focus, releases takeover on cross-overlay focus jump, and avoids divergent data-chat-compact writes prior to Batch C3 CSS migration", () => {
		const g = globalThis as Record<string, unknown>;
		const savedKeys = [
			"window",
			"document",
			"Element",
			"HTMLElement",
			"HTMLInputElement",
			"HTMLTextAreaElement",
			"HTMLSelectElement",
			"getComputedStyle",
			"CustomEvent",
		] as const;
		const saved: Record<string, unknown> = {};
		for (const key of savedKeys) {
			saved[key] = g[key];
		}
		const savedNavigatorDesc = Object.getOwnPropertyDescriptor(
			globalThis,
			"navigator",
		);

		class FakeElement {
			constructor(protected readonly ancestor: string | null = null) {}
			closest(selector: string): Element | null {
				if (!this.ancestor) return null;
				const parts = selector.split(",").map((s) => s.trim());
				return parts.includes(this.ancestor)
					? (this as unknown as Element)
					: null;
			}
		}
		class FakeHTMLElement extends FakeElement {
			isContentEditable = false;
		}
		class FakeHTMLInputElement extends FakeHTMLElement {
			constructor(
				ancestor: string | null,
				public type = "text",
			) {
				super(ancestor);
			}
		}
		class FakeHTMLTextAreaElement extends FakeHTMLElement {}
		class FakeHTMLSelectElement extends FakeHTMLElement {}

		const rootAttrs = new Map<string, string>([["data-chat-page", "true"]]);
		const rootStyles = new Map<string, string>();
		const rootEl = {
			hasAttribute: (name: string) => rootAttrs.has(name),
			getAttribute: (name: string) => rootAttrs.get(name) ?? null,
			setAttribute: (name: string, val: string) => {
				rootAttrs.set(name, val);
			},
			removeAttribute: (name: string) => {
				rootAttrs.delete(name);
			},
			style: {
				setProperty: (k: string, v: string) => {
					rootStyles.set(k, v);
				},
				removeProperty: (k: string) => {
					rootStyles.delete(k);
				},
			},
		};

		const mqListeners = new Set<() => void>();
		let mobileMatches = false;
		const winListeners = new Map<string, Set<(ev?: unknown) => void>>();
		const docListeners = new Map<string, Set<(ev?: unknown) => void>>();
		const vvListeners = new Map<string, Set<() => void>>();

		const addListener = <T>(map: Map<string, Set<T>>, type: string, fn: T) => {
			let set = map.get(type);
			if (!set) {
				set = new Set();
				map.set(type, set);
			}
			set.add(fn);
		};
		const removeListener = <T>(
			map: Map<string, Set<T>>,
			type: string,
			fn: T,
		) => {
			map.get(type)?.delete(fn);
		};

		const visualViewport = {
			height: 700,
			offsetTop: 0,
			pageTop: 0,
			scale: 1,
			addEventListener: (type: string, fn: () => void) =>
				addListener(vvListeners, type, fn),
			removeEventListener: (type: string, fn: () => void) =>
				removeListener(vvListeners, type, fn),
		};

		const fakeDoc: {
			documentElement: typeof rootEl;
			activeElement: Element | null;
			getElementById: () => null;
			addEventListener: (type: string, fn: (ev?: unknown) => void) => void;
			removeEventListener: (type: string, fn: (ev?: unknown) => void) => void;
		} = {
			documentElement: rootEl,
			activeElement: null,
			getElementById: () => null,
			addEventListener: (type, fn) => addListener(docListeners, type, fn),
			removeEventListener: (type, fn) => removeListener(docListeners, type, fn),
		};

		const fakeWin = {
			innerHeight: 700,
			scrollY: 0,
			visualViewport,
			matchMedia: (query: string) => ({
				get matches(): boolean {
					return query === CHAT_MOBILE_MEDIA_QUERY ? mobileMatches : true;
				},
				addEventListener: (type: string, fn: () => void) => {
					if (query === CHAT_MOBILE_MEDIA_QUERY && type === "change") {
						mqListeners.add(fn);
					}
				},
				removeEventListener: (type: string, fn: () => void) => {
					if (query === CHAT_MOBILE_MEDIA_QUERY && type === "change") {
						mqListeners.delete(fn);
					}
				},
			}),
			addEventListener: (type: string, fn: (ev?: unknown) => void) =>
				addListener(winListeners, type, fn),
			removeEventListener: (type: string, fn: (ev?: unknown) => void) =>
				removeListener(winListeners, type, fn),
			dispatchEvent: () => true,
			scrollTo: () => {},
			setTimeout: () => 1,
			clearTimeout: () => {},
			requestAnimationFrame: () => 1,
			cancelAnimationFrame: () => {},
		};

		try {
			g.Element = FakeElement;
			g.HTMLElement = FakeHTMLElement;
			g.HTMLInputElement = FakeHTMLInputElement;
			g.HTMLTextAreaElement = FakeHTMLTextAreaElement;
			g.HTMLSelectElement = FakeHTMLSelectElement;
			g.window = fakeWin;
			g.document = fakeDoc;
			Object.defineProperty(globalThis, "navigator", {
				configurable: true,
				value: { maxTouchPoints: 5 },
			});
			g.getComputedStyle = () => ({ position: "static" });
			g.CustomEvent = class {
				constructor(
					public type: string,
					init?: { detail?: unknown },
				) {
					this.detail = init?.detail;
				}
				detail: unknown;
			};

			const cleanup = installChatKeyboardViewport();
			assert.equal(
				rootAttrs.has(CHAT_COMPACT_ATTR),
				false,
				"installChatKeyboardViewport must not write divergent data-chat-compact before Batch C3 migrates the 24 CSS media queries",
			);

			// 1. Focus site search input inside #site-overlay-layer & shrink visualViewport -> NO chat keyboard takeover!
			fakeDoc.activeElement = new FakeHTMLInputElement(
				"#site-overlay-layer",
				"search",
			) as unknown as Element;
			for (const fn of docListeners.get("focusin") ?? []) {
				fn({ type: "focusin" });
			}
			visualViewport.height = 380;
			for (const fn of vvListeners.get("resize") ?? []) fn();
			assert.equal(
				rootAttrs.has(CHAT_KEYBOARD_OPEN_ATTR),
				false,
				"Focusing #site-overlay-layer search input must NOT set data-chat-keyboard-open",
			);
			assert.equal(
				rootAttrs.has("data-chat-keyboard-overlay"),
				false,
				"Focusing #site-overlay-layer search input must NOT set data-chat-keyboard-overlay",
			);
			visualViewport.height = 700;
			for (const fn of vvListeners.get("resize") ?? []) fn();

			// 2. Focus chat composer inside #chat-page -> sets data-chat-keyboard-open without divergent data-chat-compact
			fakeDoc.activeElement = new FakeHTMLTextAreaElement(
				"#chat-page",
			) as unknown as Element;
			for (const fn of docListeners.get("focusin") ?? []) {
				fn({ type: "focusin" });
			}
			fakeWin.innerHeight = 380;
			visualViewport.height = 380;
			mobileMatches = true;
			for (const fn of mqListeners) fn();
			for (const fn of vvListeners.get("resize") ?? []) fn();
			assert.equal(rootAttrs.has(CHAT_KEYBOARD_OPEN_ATTR), true);
			assert.equal(rootAttrs.has(CHAT_COMPACT_ATTR), false);

			// 3. Keyboard closes & height restores -> data-chat-keyboard-open removed
			fakeDoc.activeElement = null;
			fakeWin.innerHeight = 700;
			visualViewport.height = 700;
			mobileMatches = false;
			for (const fn of docListeners.get("focusout") ?? []) {
				fn({ type: "focusout" });
			}
			for (const fn of vvListeners.get("resize") ?? []) fn();
			assert.equal(rootAttrs.has(CHAT_KEYBOARD_OPEN_ATTR), false);

			// 4. While chat overlay keyboard is active, jumping focus directly into #site-overlay-layer releases chat keyboard takeover
			fakeDoc.activeElement = new FakeHTMLTextAreaElement(
				"#chat-page",
			) as unknown as Element;
			visualViewport.height = 380;
			fakeWin.innerHeight = 700;
			for (const fn of docListeners.get("focusin") ?? []) {
				fn({ type: "focusin" });
			}
			for (const fn of vvListeners.get("resize") ?? []) fn();
			assert.equal(rootAttrs.has(CHAT_KEYBOARD_OPEN_ATTR), true);
			assert.equal(rootAttrs.has("data-chat-keyboard-overlay"), true);

			fakeDoc.activeElement = new FakeHTMLInputElement(
				"#site-overlay-layer",
				"search",
			) as unknown as Element;
			for (const fn of docListeners.get("focusin") ?? []) {
				fn({ type: "focusin" });
			}
			for (const fn of vvListeners.get("resize") ?? []) fn();
			assert.equal(
				rootAttrs.has(CHAT_KEYBOARD_OPEN_ATTR),
				false,
				"Moving focus into #site-overlay-layer must release chat keyboard takeover immediately",
			);
			assert.equal(rootAttrs.has("data-chat-keyboard-overlay"), false);

			cleanup();
			assert.equal(rootAttrs.has(CHAT_KEYBOARD_OPEN_ATTR), false);
		} finally {
			for (const key of savedKeys) {
				if (saved[key] === undefined) delete g[key];
				else g[key] = saved[key];
			}
			if (savedNavigatorDesc) {
				Object.defineProperty(globalThis, "navigator", savedNavigatorDesc);
			} else {
				delete g.navigator;
			}
		}
	});
});

describe("Batch C2B-2: chatEngine audio coordination & anti-split-brain layout boundaries", () => {
	it("uses pure pauseSiteMusic() on mount, cleans up room & private audio on both mock and normal unmount, guards empty room preview-stop, and keeps layout aligned with CSS media queries", () => {
		const src = readRepoFile(
			"src/components/pages/chat/stores/chatEngine.svelte.ts",
		);
		const code = stripComments(src);

		// Pure pause on entering /chat/ (never stop() site music)
		assert.equal(
			code.includes('import { pauseSiteMusic } from "@/core/audioCoordinator"'),
			true,
		);
		assert.equal(code.includes("pauseSiteMusic();"), true);

		// R-C01-B2B2-R2: handlePlaybackStatusChange must guard lx-chat-music-preview-stop with hasPlayableRoomTrack
		const playbackStatusStart = code.indexOf(
			"handlePlaybackStatusChange(status: MobilePlaybackStatus): void",
		);
		assert.ok(playbackStatusStart > 0);
		const playbackStatusEnd = code.indexOf(
			"const listenKey =",
			playbackStatusStart,
		);
		assert.ok(playbackStatusEnd > playbackStatusStart);
		const playbackStatusSlice = code.slice(
			playbackStatusStart,
			playbackStatusEnd,
		);
		assert.equal(
			playbackStatusSlice.includes("const hasPlayableRoomTrack = Boolean(") &&
				/listening\s*&&\s*hasPlayableRoomTrack/.test(playbackStatusSlice) &&
				playbackStatusSlice.includes(
					"this.lastListeningState = listening && hasPlayableRoomTrack;",
				),
			true,
			"handlePlaybackStatusChange must only dispatch lx-chat-music-preview-stop when hasPlayableRoomTrack is true",
		);

		// Unmount audio cleanup stops room listening + chatAudio + privateMusic in both mock & normal cleanup
		const cleanupHelperStart = code.indexOf(
			"private cleanupAudioOnUnmount(): void",
		);
		assert.ok(
			cleanupHelperStart > 0,
			"chatEngine must define cleanupAudioOnUnmount()",
		);
		const cleanupHelperSlice = code.slice(
			cleanupHelperStart,
			cleanupHelperStart + 360,
		);
		assert.equal(
			cleanupHelperSlice.includes(
				"this.music.musicPanelRef?.pauseListeningControl?.()",
			) && cleanupHelperSlice.includes("privateMusic.resetSessionState()"),
			true,
			"cleanupAudioOnUnmount must cleanly stop room radio (releasing room AudioFocusToken) and reset privateMusic",
		);
		const cleanupCallCount = (
			code.match(/this\.cleanupAudioOnUnmount\(\)/g) ?? []
		).length;
		assert.equal(
			cleanupCallCount >= 2,
			true,
			"both mock mode and normal mode unmount cleanups in chatEngine.mount() must invoke cleanupAudioOnUnmount()",
		);

		// P1-1 anti-split-brain: handleMobileLayoutChange stays 1:1 aligned with mobileLayoutQuery.matches (no JS-only keyboard latch diverging from 24 CSS media queries)
		const layoutChangeStart = code.indexOf(
			"const handleMobileLayoutChange = () =>",
		);
		const layoutChangeSlice = code.slice(
			layoutChangeStart,
			layoutChangeStart + 420,
		);
		assert.equal(
			layoutChangeSlice.includes("if (isChatKeyboardOpen()) return;"),
			false,
			"chatEngine must not latch JS isMobileLayout independently before Batch C3 migrates the 24 CSS media queries",
		);
		assert.equal(
			layoutChangeSlice.includes(
				"const nextMobile = mobileLayoutQuery.matches;",
			),
			true,
			"chatEngine layout listener must stay 1:1 aligned with CHAT_MOBILE_MEDIA_QUERY",
		);
	});
});

describe("R-C01-INT P0-1: Blocked localStorage SecurityError resilience across chat startup chain", () => {
	it("degrades with zero thrown exceptions under throwing globalThis.localStorage & window.localStorage getters across PrivateMusicController, format, auth, ChatRoomStore, and chatPush", async () => {
		const g = globalThis as Record<string, unknown>;
		const origLocalStorageDesc = Object.getOwnPropertyDescriptor(
			globalThis,
			"localStorage",
		);
		const origSessionStorageDesc = Object.getOwnPropertyDescriptor(
			globalThis,
			"sessionStorage",
		);
		const hadWindow = "window" in globalThis;
		const origWindow = g.window;
		const hadFetch = "fetch" in globalThis;
		const origFetch = g.fetch;

		const throwSecurityError = () => {
			throw new DOMException("blocked", "SecurityError");
		};
		const hostileWindow: Record<string, unknown> = {
			location: {
				href: "https://lengxiqwq.com/chat/",
				origin: "https://lengxiqwq.com",
				search: "",
			},
			addEventListener: () => {},
			removeEventListener: () => {},
			dispatchEvent: () => true,
		};
		Object.defineProperty(hostileWindow, "localStorage", {
			configurable: true,
			get: throwSecurityError,
		});
		Object.defineProperty(hostileWindow, "sessionStorage", {
			configurable: true,
			get: throwSecurityError,
		});

		try {
			g.window = hostileWindow;
			Object.defineProperty(globalThis, "localStorage", {
				configurable: true,
				get: throwSecurityError,
			});
			Object.defineProperty(globalThis, "sessionStorage", {
				configurable: true,
				get: throwSecurityError,
			});

			// 1. services/format.ts
			assert.equal(getSafeLocalStorage(), null);
			assert.equal(getSafeSessionStorage(), null);
			assert.equal(getOrCreateVisitorId(), "");

			// 2. services/auth.ts (all read/write/clear entry points)
			assert.equal(isWalineAutoLoginPaused(), false);
			assert.doesNotThrow(() => setWalineAutoLoginPaused(true));
			assert.equal(readStoredWalineToken(), "");
			assert.equal(readStoredGuestToken(), "");
			assert.deepEqual(readWalineCommentMeta(), {
				nickname: "",
				email: "",
				url: "",
			});
			assert.doesNotThrow(() =>
				persistWalineCommentMeta({ nickname: "a", email: "a@b.c", url: "" }),
			);
			assert.doesNotThrow(() =>
				persistGuestAuth("tok", { nickname: "a", email: "a@b.c", url: "" }),
			);
			assert.doesNotThrow(() => clearGuestAuth());
			const sampleUser = {
				userKey: "waline:1",
				authType: "waline" as const,
				name: "Tester",
				avatar: "",
				url: "",
				badge: "",
				badgeType: "accent" as const,
				isAdmin: false,
				status: "",
			};
			assert.doesNotThrow(() => persistStoredChatUser(sampleUser));
			assert.equal(readStoredChatUser(), null);
			assert.doesNotThrow(() => clearStoredChatUser());
			assert.equal(readInitialCachedUser(), null);
			assert.equal(resolveCurrentUserEmail(null), "");
			assert.deepEqual(readStoredGuestMeta(), {
				nickname: "",
				email: "",
				url: "",
			});
			assert.equal(resolveInitialAuth(), null);
			assert.doesNotThrow(() =>
				persistWalineAuth({ token: "t1", display_name: "Tester" }),
			);
			assert.doesNotThrow(() => syncChatUserToWalineStorage(sampleUser));
			assert.doesNotThrow(() => clearWalineAuth());

			// 3. chatPush.ts (read + write paths)
			assert.equal(readChatPushSettings(), null);
			assert.equal(
				await updateChatPushMode("https://chat.test", "waline:1", "all"),
				"missing",
			);
			await disableChatPush("https://chat.test");

			// 4. chatPrivateMusic.svelte.ts (module instantiation + constructor + reads/writes)
			const coordinator = createAudioFocusCoordinator();
			const privMod = loadCompiledSvelteTsModule(
				"src/components/pages/chat/chatPrivateMusic.svelte.ts",
				(specifier: string) => {
					switch (specifier) {
						case "svelte/internal/client":
							return svelteClient;
						case "@/core/audioCoordinator":
							return {
								acquireAudioFocus: coordinator.acquireFocus,
								registerAudioFocusSource: coordinator.registerSource,
							};
						case "./services/format":
							return { getSafeLocalStorage, sanitizeChatUrl };
						default:
							throw new Error(`Unexpected import: ${specifier}`);
					}
				},
			);
			const pm = privMod.privateMusic as {
				volume: number;
				isMuted: boolean;
				setVolume: (v: number) => void;
				toggleMute: () => void;
			};
			assert.equal(pm.volume, 0.8);
			assert.equal(pm.isMuted, false);
			assert.doesNotThrow(() => pm.setVolume(0.5));
			assert.doesNotThrow(() => pm.toggleMute());

			// 5. stores/chatRoomStore.svelte.ts (constructor + room/lastSeen/seenPins storage paths)
			const roomMod = loadCompiledSvelteTsModule(
				"src/components/pages/chat/stores/chatRoomStore.svelte.ts",
				(specifier: string) => {
					switch (specifier) {
						case "svelte/internal/client":
							return svelteClient;
						case "@/core/selectionStore":
							return { replaceCommittedPageUrl };
						case "../services/format":
							return {
								getSafeLocalStorage,
								isMentionedForUser: () => false,
							};
						case "../chatAppearance":
							return { isMusicNoticeMessage: () => false };
						case "../chatShareProtocol":
							return { parseLxShareCard: () => null };
						case "../chatTypes":
							return {
								RECENT_CHAT_WINDOW_MS: 86_400_000,
								RECENT_MUSIC_SHARE_WINDOW_MS: 86_400_000,
							};
						case "../services/identity":
							return { isExternalMatrixIdentity: () => false };
						case "../stickerLoader":
							return { buildStickerLookup: () => new Map() };
						default:
							throw new Error(
								`Unexpected import in ChatRoomStore: ${specifier}`,
							);
					}
				},
			);
			const ChatRoomStoreCtor = roomMod.ChatRoomStore as new () => {
				readStoredRoom: () => string;
				persistStoredRoom: (roomId: string) => void;
				readUserLastSeen: (roomId: string, userKey: string) => number;
				persistUserLastSeen: (
					roomId: string,
					userKey: string,
					ts: number,
				) => void;
				loadSeenPinnedForRoom: (roomId: string) => void;
				syncPinnedState: (roomId: string, uids: string[]) => void;
				markPinnedRead: (uids?: string[]) => void;
			};
			const store = new ChatRoomStoreCtor();
			assert.equal(store.readStoredRoom(), "");
			assert.doesNotThrow(() => store.persistStoredRoom("chat"));
			assert.equal(store.readUserLastSeen("chat", "waline:1"), 0);
			assert.doesNotThrow(() =>
				store.persistUserLastSeen("chat", "waline:1", Date.now()),
			);
			assert.doesNotThrow(() => store.loadSeenPinnedForRoom("chat"));
			assert.doesNotThrow(() => store.syncPinnedState("chat", ["m1"]));
			assert.doesNotThrow(() => store.markPinnedRead(["m1"]));

			// 6. aiAssistantAdminClient.ts (peekCachedAiAssistantIdentity + getCachedAiAssistantIdentity under blocked sessionStorage)
			assert.equal(
				peekCachedAiAssistantIdentity("https://chat-sec.test", "tok-sec-1"),
				null,
			);
			g.fetch = async () => ({
				ok: true,
				status: 200,
				json: async () => ({
					ok: true,
					available: true,
					botId: "@bot:matrix.lengxiqwq.com",
				}),
			});
			const acAvailable = new AbortController();
			const identityAvail = await getCachedAiAssistantIdentity(
				"https://chat-sec.test",
				"tok-sec-1",
				acAvailable.signal,
			);
			assert.equal(identityAvail.available, true);
			assert.equal(identityAvail.botId, "@bot:matrix.lengxiqwq.com");

			g.fetch = async () => ({
				ok: true,
				status: 200,
				json: async () => ({
					ok: true,
					available: false,
				}),
			});
			const acUnavailable = new AbortController();
			const identityUnavail = await getCachedAiAssistantIdentity(
				"https://chat-sec-empty.test",
				"tok-sec-2",
				acUnavailable.signal,
			);
			assert.equal(identityUnavail.available, false);

			// Static guard: none of the consumer files may touch bare localStorage/sessionStorage directly
			for (const rel of [
				"src/components/pages/chat/chatPrivateMusic.svelte.ts",
				"src/components/pages/chat/services/auth.ts",
				"src/components/pages/chat/stores/chatRoomStore.svelte.ts",
				"src/components/pages/chat/chatPush.ts",
			]) {
				const stripped = stripComments(readRepoFile(rel));
				assert.equal(
					/\blocalStorage\b/.test(stripped),
					false,
					`${rel} must not access bare localStorage directly; route through getSafeLocalStorage()`,
				);
			}
			const aiClientStripped = stripComments(
				readRepoFile("src/components/pages/chat/aiAssistantAdminClient.ts"),
			);
			assert.equal(
				/\b(?:sessionStorage|localStorage)\b/.test(aiClientStripped),
				false,
				"aiAssistantAdminClient.ts must not access bare sessionStorage/localStorage directly; route through getSafeSessionStorage()",
			);
		} finally {
			if (origLocalStorageDesc) {
				Object.defineProperty(globalThis, "localStorage", origLocalStorageDesc);
			} else {
				delete g.localStorage;
			}
			if (origSessionStorageDesc) {
				Object.defineProperty(
					globalThis,
					"sessionStorage",
					origSessionStorageDesc,
				);
			} else {
				delete g.sessionStorage;
			}
			if (hadWindow) {
				g.window = origWindow;
			} else {
				delete g.window;
			}
			if (hadFetch) {
				g.fetch = origFetch;
			} else {
				delete g.fetch;
			}
		}
	});
});

describe("Batch 2B-B (K07): Chat URL callers route through replaceCommittedPageUrl preserving Swup state", () => {
	it("routes chatRoomStore.syncRoomUrl, chatSession.clearTargetMessage, and auth.consumeUrlWalineToken through replaceCommittedPageUrl without wiping Swup history.state or resurrecting ?token=", async () => {
		const g = globalThis as Record<string, unknown>;
		const hadWindow = "window" in globalThis;
		const origWindow = g.window;
		const hadDoc = "document" in globalThis;
		const origDoc = g.document;
		const origLocalStorageDesc = Object.getOwnPropertyDescriptor(
			globalThis,
			"localStorage",
		);
		const hadFetch = "fetch" in globalThis;
		const origFetch = g.fetch;

		const createBrowserHistoryMock = (
			initialHref: string,
			initialState: unknown,
			options?: { realBrowserRuntime?: boolean },
		) => {
			let currentUrl = new URL(initialHref);
			let historyState: unknown = initialState;
			const replaceCalls: Array<{ state: unknown; url: string }> = [];
			const swupLocation = new URL(initialHref);
			Object.defineProperty(swupLocation, "url", {
				configurable: true,
				get() {
					return `${swupLocation.pathname}${swupLocation.search}`;
				},
			});
			const storageMap = new Map<string, string>();
			const mockStorage = {
				getItem: (k: string) => storageMap.get(k) ?? null,
				setItem: (k: string, v: string) => {
					storageMap.set(k, v);
				},
				removeItem: (k: string) => {
					storageMap.delete(k);
				},
			};

			const mockWin: Record<string, unknown> = {
				location: {
					get href() {
						return currentUrl.toString();
					},
					get origin() {
						return currentUrl.origin;
					},
					get pathname() {
						return currentUrl.pathname;
					},
					get search() {
						return currentUrl.search;
					},
					get hash() {
						return currentUrl.hash;
					},
				},
				history: {
					get state() {
						return historyState;
					},
					replaceState(state: unknown, _title: string, url?: string | URL) {
						historyState = state;
						if (url !== undefined) {
							currentUrl = new URL(String(url), currentUrl.origin);
						}
						replaceCalls.push({
							state,
							url: currentUrl.toString(),
						});
					},
				},
				swup: {
					location: swupLocation,
				},
				localStorage: mockStorage,
				dispatchEvent: () => true,
			};
			if (options?.realBrowserRuntime !== false) {
				mockWin.addEventListener = () => {};
				mockWin.removeEventListener = () => {};
			}
			const mockDoc = {
				documentElement: {},
			};
			return {
				mockWin,
				mockDoc,
				mockStorage,
				storageMap,
				replaceCalls,
				swupLocation,
				getCurrentUrl: () => currentUrl,
				getHistoryState: () => historyState,
			};
		};

		const roomMod = loadCompiledSvelteTsModule(
			"src/components/pages/chat/stores/chatRoomStore.svelte.ts",
			(specifier: string) => {
				switch (specifier) {
					case "svelte/internal/client":
						return svelteClient;
					case "@/core/selectionStore":
						return { replaceCommittedPageUrl };
					case "../services/format":
						return { getSafeLocalStorage, isMentionedForUser: () => false };
					case "../chatAppearance":
						return { isMusicNoticeMessage: () => false };
					case "../chatShareProtocol":
						return { parseLxShareCard: () => null };
					case "../chatTypes":
						return {
							RECENT_CHAT_WINDOW_MS: 86_400_000,
							RECENT_MUSIC_SHARE_WINDOW_MS: 86_400_000,
						};
					case "../services/identity":
						return { isExternalMatrixIdentity: () => false };
					case "../stickerLoader":
						return { buildStickerLookup: () => new Map() };
					default:
						throw new Error(`Unexpected import in ChatRoomStore: ${specifier}`);
				}
			},
		);
		const ChatRoomStoreCtor = roomMod.ChatRoomStore as new () => {
			syncRoomUrl: (roomId: string) => void;
		};

		const sessionMod = loadCompiledSvelteTsModule(
			"src/components/pages/chat/stores/chatSession.svelte.ts",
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
						return { getOrCreateVisitorId: () => "v-k07" };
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
		);
		const ChatSessionStoreCtor = sessionMod.ChatSessionStore as new () => {
			targetMessageUid: string;
			clearTargetMessage: () => void;
			dispose: () => void;
		};

		try {
			// Scenario A: Real browser runtime with Swup state -> consumeUrlWalineToken -> syncRoomUrl -> clearTargetMessage -> theme strip
			const initialHref =
				"https://lengxiqwq.com/chat/?room=chat&theme=classic-firefly&msg=msg-42&token=secret-oauth-99#bottom";
			const env = createBrowserHistoryMock(initialHref, {
				source: "swup",
				url: "/chat/?room=chat&theme=classic-firefly&msg=msg-42&token=secret-oauth-99#bottom",
				random: 0.42,
				index: 5,
				extra: "preserved",
			});
			g.window = env.mockWin;
			g.document = { documentElement: {} };
			Object.defineProperty(globalThis, "localStorage", {
				configurable: true,
				value: env.mockStorage,
			});
			g.fetch = async () => ({
				ok: true,
				status: 200,
				json: async () => ({ errno: 0, data: { objectId: "7" } }),
			});

			getSelectionCoordinator().resetForTests();
			setCommittedPathname(
				"/chat/?room=chat&theme=classic-firefly&msg=msg-42&token=secret-oauth-99",
			);

			// 1. auth.consumeUrlWalineToken strips ?token= via replaceCommittedPageUrl, preserving Swup state & syncing committedSearch/swup.location
			const tokenResult = await consumeUrlWalineToken("");
			assert.deepEqual(tokenResult, { token: "secret-oauth-99" });
			assert.equal(env.storageMap.get("TOKEN"), "secret-oauth-99");
			assert.equal(env.getCurrentUrl().searchParams.has("token"), false);
			assert.equal(
				env.getCurrentUrl().toString(),
				"https://lengxiqwq.com/chat/?room=chat&theme=classic-firefly&msg=msg-42#bottom",
			);
			const stateAfterToken = env.getHistoryState() as Record<string, unknown>;
			assert.equal(stateAfterToken?.source, "swup");
			assert.equal(stateAfterToken?.index, 5);
			assert.equal(stateAfterToken?.random, 0.42);
			assert.equal(stateAfterToken?.extra, "preserved");
			assert.equal(
				stateAfterToken?.url,
				"/chat/?room=chat&theme=classic-firefly&msg=msg-42#bottom",
			);
			assert.equal(getCommittedPathname(), "/chat/");
			assert.equal(
				getCommittedSearch(),
				"?room=chat&theme=classic-firefly&msg=msg-42",
			);
			assert.equal(
				env.swupLocation.toString(),
				"https://lengxiqwq.com/chat/?room=chat&theme=classic-firefly&msg=msg-42#bottom",
			);

			// 2. chatRoomStore.syncRoomUrl("interconnect") updates ?room= cleanly, preserves Swup state, never resurrects ?token=
			const roomStore = new ChatRoomStoreCtor();
			const callsBeforeSync = env.replaceCalls.length;
			roomStore.syncRoomUrl("interconnect");
			assert.equal(env.replaceCalls.length, callsBeforeSync + 1);
			assert.equal(
				env.getCurrentUrl().searchParams.get("room"),
				"interconnect",
			);
			assert.equal(env.getCurrentUrl().searchParams.has("token"), false);
			const stateAfterRoom = env.getHistoryState() as Record<string, unknown>;
			assert.equal(stateAfterRoom?.source, "swup");
			assert.equal(stateAfterRoom?.index, 5);
			assert.equal(stateAfterRoom?.extra, "preserved");
			assert.equal(
				stateAfterRoom?.url,
				"/chat/?room=interconnect&theme=classic-firefly&msg=msg-42#bottom",
			);
			assert.equal(
				getCommittedSearch(),
				"?room=interconnect&theme=classic-firefly&msg=msg-42",
			);
			assert.equal(
				env.swupLocation.toString(),
				"https://lengxiqwq.com/chat/?room=interconnect&theme=classic-firefly&msg=msg-42#bottom",
			);

			// Idempotent repeat syncRoomUrl("interconnect") must short-circuit with zero replaceState calls
			roomStore.syncRoomUrl("interconnect");
			assert.equal(env.replaceCalls.length, callsBeforeSync + 1);

			// 3. chatSession.clearTargetMessage() strips ?msg= via replaceCommittedPageUrl, preserving Swup state (NEVER {})
			const sessionStore = new ChatSessionStoreCtor();
			try {
				sessionStore.targetMessageUid = "msg-42";
				const callsBeforeClearMsg = env.replaceCalls.length;
				sessionStore.clearTargetMessage();
				assert.equal(sessionStore.targetMessageUid, "");
				assert.equal(env.replaceCalls.length, callsBeforeClearMsg + 1);
				assert.equal(env.getCurrentUrl().searchParams.has("msg"), false);
				assert.equal(env.getCurrentUrl().searchParams.has("token"), false);
				assert.equal(
					env.getCurrentUrl().searchParams.get("room"),
					"interconnect",
				);
				const stateAfterClearMsg = env.getHistoryState() as Record<
					string,
					unknown
				>;
				assert.equal(stateAfterClearMsg?.source, "swup");
				assert.equal(stateAfterClearMsg?.index, 5);
				assert.equal(stateAfterClearMsg?.extra, "preserved");
				assert.equal(
					stateAfterClearMsg?.url,
					"/chat/?room=interconnect&theme=classic-firefly#bottom",
				);
				assert.equal(
					getCommittedSearch(),
					"?room=interconnect&theme=classic-firefly",
				);

				// Repeat clearTargetMessage() when ?msg= is already absent must be a no-op
				sessionStore.clearTargetMessage();
				assert.equal(env.replaceCalls.length, callsBeforeClearMsg + 1);

				// 4. Subsequent theme switch stripping ?theme= succeeds because committedSearch stayed in sync (R04 K07 counterexample!)
				const strippedTheme = replaceCommittedPageUrl((u) => {
					u.searchParams.delete("theme");
				});
				assert.equal(strippedTheme, true);
				assert.equal(getCommittedUrl(), "/chat/?room=interconnect");
				assert.equal(
					(env.getHistoryState() as Record<string, unknown>)?.source,
					"swup",
				);
				assert.equal(
					(env.getHistoryState() as Record<string, unknown>)?.url,
					"/chat/?room=interconnect#bottom",
				);
				assert.equal(env.getCurrentUrl().searchParams.has("token"), false);

				// 5. During an uncommitted Swup visit window, chatRoomStore.syncRoomUrl and clearTargetMessage are strictly blocked
				markSwupVisitUncommitted(99);
				const callsBeforeBlocked = env.replaceCalls.length;
				roomStore.syncRoomUrl("chat");
				assert.equal(env.replaceCalls.length, callsBeforeBlocked);
				assert.equal(
					env.getCurrentUrl().searchParams.get("room"),
					"interconnect",
				);
				clearSwupVisitUncommitted(99);

				// 6. INT-P2-02: Off-chat routes MUST NOT have ?room= or ?msg= mutated if syncRoomUrl / clearTargetMessage is called late
				const nonChatEnv = createBrowserHistoryMock(
					"https://lengxiqwq.com/posts/hello/?msg=keep-me",
					{
						source: "swup",
						url: "/posts/hello/?msg=keep-me",
						index: 5,
					},
				);
				g.window = nonChatEnv.mockWin;
				g.document = nonChatEnv.mockDoc;
				setCommittedPathname("/posts/hello/?msg=keep-me");
				assert.ok(
					nonChatEnv.mockDoc &&
						typeof nonChatEnv.mockDoc.documentElement === "object",
					"mockDoc must expose a valid documentElement for real browser runtime",
				);
				sessionStore.targetMessageUid = "keep-me";
				roomStore.syncRoomUrl("interconnect");
				sessionStore.clearTargetMessage();
				assert.equal(sessionStore.targetMessageUid, "");
				assert.equal(
					nonChatEnv.replaceCalls.length,
					0,
					"INT-P2-02: syncRoomUrl & clearTargetMessage must be no-ops outside /chat route",
				);
				assert.equal(nonChatEnv.getCurrentUrl().pathname, "/posts/hello/");
				assert.equal(nonChatEnv.getCurrentUrl().search, "?msg=keep-me");

				// Falsifiability control (R05 §5): in the EXACT same active runtime & committed-route
				// state, direct replaceCommittedPageUrl MUST succeed, proving the 0 writes above were
				// enforced by the /chat route guard rather than an inert/broken test fixture.
				const directReplaceAllowed = replaceCommittedPageUrl((u) => {
					u.searchParams.delete("msg");
				});
				assert.equal(
					directReplaceAllowed,
					true,
					"Falsifiability control: replaceCommittedPageUrl must succeed in the active non-chat fixture",
				);
				assert.equal(nonChatEnv.replaceCalls.length, 1);
				assert.equal(nonChatEnv.getCurrentUrl().pathname, "/posts/hello/");
				assert.equal(nonChatEnv.getCurrentUrl().search, "");

				// In-memory unguarded counterexample: stripping the /chat route guard in memory only
				// MUST cause both syncRoomUrl and clearTargetMessage to mutate the non-chat URL.
				const stripChatRouteGuard = (src: string): string => {
					const replaced = src.replace(
						'if (normalizedPath !== "/chat") return;',
						"// [test-only in-memory counterexample: route guard stripped]",
					);
					assert.notEqual(
						replaced,
						src,
						"Expected production /chat route guard to exist before in-memory stripping",
					);
					return replaced;
				};
				const unguardedRoomMod = loadCompiledSvelteTsModule(
					"src/components/pages/chat/stores/chatRoomStore.svelte.ts",
					(specifier: string) => {
						switch (specifier) {
							case "svelte/internal/client":
								return svelteClient;
							case "@/core/selectionStore":
								return { replaceCommittedPageUrl };
							case "../services/format":
								return { getSafeLocalStorage, isMentionedForUser: () => false };
							case "../chatAppearance":
								return { isMusicNoticeMessage: () => false };
							case "../chatShareProtocol":
								return { parseLxShareCard: () => null };
							case "../chatTypes":
								return {
									RECENT_CHAT_WINDOW_MS: 86_400_000,
									RECENT_MUSIC_SHARE_WINDOW_MS: 86_400_000,
								};
							case "../services/identity":
								return { isExternalMatrixIdentity: () => false };
							case "../stickerLoader":
								return { buildStickerLookup: () => new Map() };
							default:
								throw new Error(
									`Unexpected import in unguarded ChatRoomStore: ${specifier}`,
								);
						}
					},
					stripChatRouteGuard,
				);
				const unguardedSessionMod = loadCompiledSvelteTsModule(
					"src/components/pages/chat/stores/chatSession.svelte.ts",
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
								return { getOrCreateVisitorId: () => "v-k07-unguarded" };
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
									`Unexpected import in unguarded ChatSessionStore: ${specifier}`,
								);
						}
					},
					stripChatRouteGuard,
				);
				const UnguardedRoomStoreCtor =
					unguardedRoomMod.ChatRoomStore as new () => {
						syncRoomUrl: (roomId: string) => void;
					};
				const UnguardedSessionStoreCtor =
					unguardedSessionMod.ChatSessionStore as new () => {
						targetMessageUid: string;
						clearTargetMessage: () => void;
						dispose: () => void;
					};
				const unguardedNonChatEnv = createBrowserHistoryMock(
					"https://lengxiqwq.com/posts/hello/?msg=keep-me",
					{
						source: "swup",
						url: "/posts/hello/?msg=keep-me",
						index: 5,
					},
				);
				g.window = unguardedNonChatEnv.mockWin;
				g.document = unguardedNonChatEnv.mockDoc;
				setCommittedPathname("/posts/hello/?msg=keep-me");
				const unguardedRoomStore = new UnguardedRoomStoreCtor();
				const unguardedSessionStore = new UnguardedSessionStoreCtor();
				try {
					unguardedRoomStore.syncRoomUrl("interconnect");
					unguardedSessionStore.clearTargetMessage();
					assert.equal(
						unguardedNonChatEnv.replaceCalls.length,
						2,
						"In-memory unguarded control: removing /chat route guard must expose both non-chat writes",
					);
					assert.equal(
						unguardedNonChatEnv.getCurrentUrl().searchParams.get("room"),
						"interconnect",
					);
					assert.equal(
						unguardedNonChatEnv.getCurrentUrl().searchParams.has("msg"),
						false,
					);
				} finally {
					unguardedSessionStore.dispose();
				}

				// 7. Positive control: /chat without trailing slash must still allow syncRoomUrl & clearTargetMessage
				const noSlashChatEnv = createBrowserHistoryMock(
					"https://lengxiqwq.com/chat?room=chat&msg=msg-noslash#top",
					{
						source: "swup",
						url: "/chat?room=chat&msg=msg-noslash#top",
						index: 6,
					},
				);
				g.window = noSlashChatEnv.mockWin;
				g.document = noSlashChatEnv.mockDoc;
				setCommittedPathname("/chat?room=chat&msg=msg-noslash");
				roomStore.syncRoomUrl("interconnect");
				assert.equal(noSlashChatEnv.replaceCalls.length, 1);
				assert.equal(noSlashChatEnv.getCurrentUrl().pathname, "/chat");
				assert.equal(
					noSlashChatEnv.getCurrentUrl().searchParams.get("room"),
					"interconnect",
				);
				assert.equal(
					noSlashChatEnv.getCurrentUrl().searchParams.get("msg"),
					"msg-noslash",
				);
				sessionStore.targetMessageUid = "msg-noslash";
				sessionStore.clearTargetMessage();
				assert.equal(sessionStore.targetMessageUid, "");
				assert.equal(noSlashChatEnv.replaceCalls.length, 2);
				assert.equal(
					noSlashChatEnv.getCurrentUrl().searchParams.has("msg"),
					false,
				);
				assert.equal(
					noSlashChatEnv.getCurrentUrl().searchParams.get("room"),
					"interconnect",
				);
				assert.equal(
					(noSlashChatEnv.getHistoryState() as Record<string, unknown>)?.url,
					"/chat?room=interconnect#top",
				);
			} finally {
				sessionStore.dispose();
			}

			// Scenario B: Non-standard test environment without window.addEventListener still strips ?token= safely while preserving Swup history.state (never null!)
			const fallbackEnv = createBrowserHistoryMock(
				"https://lengxiqwq.com/chat/?room=chat&token=fallback-tok#top",
				{
					source: "swup",
					url: "/chat/?room=chat&token=fallback-tok#top",
					index: 2,
				},
				{ realBrowserRuntime: false },
			);
			g.window = fallbackEnv.mockWin;
			delete g.document;
			const fallbackRes = await consumeUrlWalineToken("");
			assert.deepEqual(fallbackRes, { token: "fallback-tok" });
			assert.equal(
				fallbackEnv.getCurrentUrl().searchParams.has("token"),
				false,
			);
			assert.equal(
				fallbackEnv.getCurrentUrl().searchParams.get("room"),
				"chat",
			);
			const fallbackState = fallbackEnv.getHistoryState() as Record<
				string,
				unknown
			>;
			assert.equal(fallbackState?.source, "swup");
			assert.equal(fallbackState?.index, 2);
			assert.equal(fallbackState?.url, "/chat/?room=chat#top");
		} finally {
			if (hadWindow) g.window = origWindow;
			else delete g.window;
			if (hadDoc) g.document = origDoc;
			else delete g.document;
			if (origLocalStorageDesc) {
				Object.defineProperty(globalThis, "localStorage", origLocalStorageDesc);
			} else {
				delete g.localStorage;
			}
			if (hadFetch) g.fetch = origFetch;
			else delete g.fetch;
		}
	});
});
