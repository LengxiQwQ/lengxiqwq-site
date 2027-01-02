import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import vm from "node:vm";
import {
	createAudioFocusCoordinator,
	GLOBAL_AUDIO_FOCUS_COORDINATOR_KEY,
	pauseSiteMusic,
} from "../../src/core/audioCoordinator";
import {
	createInertRefCounter,
	createScrollLockCoordinator,
	hasActiveBlockingModal,
	registerHostBlockingModalDetector,
} from "../../src/core/overlayCoordinator";
import {
	getNavigationDrawerHandler,
	getSiteActionHostAdapter,
	registerNavigationDrawerHandler,
	registerSiteActionHostAdapter,
	type SiteActionHostAdapter,
} from "../../src/core/siteActions";

const ROOT = process.cwd();

describe("Batch C2B-1: 3-Source AudioFocusCoordinator & Pure Pause Contract", () => {
	it("arbitrates focus across site-music, chat-room, and chat-private, pausing all other sources on acquire", () => {
		const paused: string[] = [];
		let mediaSessionRestored = 0;

		const coordinator = createAudioFocusCoordinator();
		const unregSite = coordinator.registerSource("site-music", {
			pause: () => paused.push("site-music"),
			restoreMediaSession: () => {
				mediaSessionRestored += 1;
			},
		});
		const unregRoom = coordinator.registerSource("chat-room", {
			pause: () => paused.push("chat-room"),
		});
		const unregPrivate = coordinator.registerSource("chat-private", {
			pause: () => paused.push("chat-private"),
		});

		const siteTok = coordinator.acquireFocus("site-music");
		assert.equal(siteTok.isCurrent(), true);
		assert.deepEqual(paused, ["chat-room", "chat-private"]);
		assert.equal(coordinator.isOwner("site-music", siteTok.epoch), true);

		paused.length = 0;
		const roomTok = coordinator.acquireFocus("chat-room");
		assert.equal(siteTok.isCurrent(), false);
		assert.equal(roomTok.isCurrent(), true);
		assert.deepEqual(paused, ["site-music", "chat-private"]);

		paused.length = 0;
		const privTok = coordinator.acquireFocus("chat-private");
		assert.equal(roomTok.isCurrent(), false);
		assert.equal(privTok.isCurrent(), true);
		assert.deepEqual(paused, ["site-music", "chat-room"]);

		// Late/stale release from roomTok MUST be a no-op and MUST NOT restore site MediaSession or evict chat-private
		assert.equal(roomTok.release(), false);
		assert.equal(privTok.isCurrent(), true);
		assert.equal(mediaSessionRestored, 0);

		// Active chat-private releases cleanly -> restores site-music MediaSession in paused state (no autoplay)
		assert.equal(privTok.release(), true);
		assert.equal(privTok.isCurrent(), false);
		assert.equal(coordinator.getActiveOwner(), null);
		assert.equal(mediaSessionRestored, 1);

		// Double release is idempotent no-op
		assert.equal(privTok.release(), false);
		assert.equal(mediaSessionRestored, 1);

		// Same-source double acquireFocus: stale token release MUST NOT evict newer token or restore MediaSession
		const roomTok1 = coordinator.acquireFocus("chat-room");
		const roomTok2 = coordinator.acquireFocus("chat-room");
		assert.equal(roomTok1.isCurrent(), false);
		assert.equal(roomTok2.isCurrent(), true);
		assert.equal(roomTok1.release(), false);
		assert.equal(roomTok2.isCurrent(), true);
		assert.equal(mediaSessionRestored, 1);
		assert.equal(roomTok2.release(), true);
		assert.equal(mediaSessionRestored, 2);

		// site-music releasing its own focus MUST NOT trigger restoreMediaSession
		const siteTok2 = coordinator.acquireFocus("site-music");
		assert.equal(siteTok2.release(), true);
		assert.equal(mediaSessionRestored, 2);

		unregSite();
		unregRoom();
		unregPrivate();
	});

	it("uses fallbackPauseSiteMusic / fallbackRestoreSiteMediaSession only when site-music participant is unregistered", () => {
		let fallbackPaused = 0;
		let fallbackRestored = 0;
		let registeredPaused = 0;
		const coordinator = createAudioFocusCoordinator({
			fallbackPauseSiteMusic: () => {
				fallbackPaused += 1;
			},
			fallbackRestoreSiteMediaSession: () => {
				fallbackRestored += 1;
			},
		});

		const roomTok = coordinator.acquireFocus("chat-room");
		assert.equal(fallbackPaused, 1);
		assert.equal(fallbackRestored, 0);

		assert.equal(roomTok.release(), true);
		assert.equal(fallbackRestored, 1);

		// Once site-music IS registered, acquiring chat-room MUST NOT double-fire fallbackPauseSiteMusic
		const unregSite = coordinator.registerSource("site-music", {
			pause: () => {
				registeredPaused += 1;
			},
		});
		const roomTok2 = coordinator.acquireFocus("chat-room");
		assert.equal(registeredPaused, 1);
		assert.equal(fallbackPaused, 1);
		roomTok2.release();
		unregSite();
	});

	it("enforces pure pause (preferring pause() over stop() to preserve playback progress) in audioCoordinator & MusicManager, restores MediaSession paused, and keeps desktop /chat/ .mj-music-btn synced", () => {
		// Runtime precedence test: when both pause() and stop() exist (real MusicManager), pauseSiteMusic MUST call pause() and NEVER stop()
		const g = globalThis as unknown as { window?: unknown };
		const prevWin = g.window;
		try {
			const invoked: string[] = [];
			g.window = {
				__fireflyMusic: {
					pause: () => {
						invoked.push("pause");
						return true;
					},
					stop: () => {
						invoked.push("stop");
						return true;
					},
				},
			};
			assert.equal(pauseSiteMusic(), true);
			assert.deepEqual(invoked, ["pause"]);

			// Fallback when pause() is absent: stop() -> togglePlay()
			invoked.length = 0;
			g.window = {
				__fireflyMusic: {
					stop: () => {
						invoked.push("stop");
						return true;
					},
				},
			};
			assert.equal(pauseSiteMusic(), true);
			assert.deepEqual(invoked, ["stop"]);

			invoked.length = 0;
			g.window = {
				__fireflyMusic: {
					getState: () => ({ isPlaying: true }),
					togglePlay: () => {
						invoked.push("togglePlay");
					},
				},
			};
			assert.equal(pauseSiteMusic(), true);
			assert.deepEqual(invoked, ["togglePlay"]);
		} finally {
			if (prevWin === undefined) delete g.window;
			else g.window = prevWin;
		}

		const managerSrc = fs.readFileSync(
			path.join(ROOT, "src/components/features/MusicManager.astro"),
			"utf8",
		);
		assert.equal(
			managerSrc.includes(
				Symbol.keyFor(GLOBAL_AUDIO_FOCUS_COORDINATOR_KEY) ?? "",
			),
			true,
			"MusicManager.astro must bridge shared AudioFocusCoordinator via Symbol.for key",
		);
		assert.equal(
			managerSrc.includes("function canControlMediaSession()"),
			true,
			"MusicManager.astro must guard MediaSession mutations against stealing chat audio focus",
		);
		assert.equal(
			managerSrc.includes("var trackVersion = 0;") &&
				managerSrc.includes("var playVersion = 0;") &&
				managerSrc.includes("var activePlayVersion = -1;") &&
				managerSrc.includes("var initPromise = null;"),
			true,
			"MusicManager.astro must separate trackVersion from playVersion, track activePlayVersion, and coalesce concurrent init()",
		);
		assert.equal(
			managerSrc.includes("if (activePlayVersion !== playVersion) return;"),
			true,
			"MusicManager.astro error handler must not retry/auto-skip after pause()/stop()",
		);
		assert.equal(
			managerSrc.includes("function pause()") &&
				managerSrc.includes("pause: pause,"),
			true,
			"MusicManager.astro must expose pure idempotent pause()",
		);
		assert.equal(
			managerSrc.includes("function restoreMediaSession()") &&
				managerSrc.includes("restoreMediaSession: restoreMediaSession,"),
			true,
			"MusicManager.astro must expose restoreMediaSession() without autoplaying",
		);
		const restoreBlock = managerSrc.slice(
			managerSrc.indexOf("function restoreMediaSession()"),
			managerSrc.indexOf("function tryPlayCurrentTrackUrl"),
		);
		assert.equal(
			restoreBlock.includes("audio.play("),
			false,
			"restoreMediaSession must NEVER auto-play audio",
		);

		const slotSrc = fs.readFileSync(
			path.join(ROOT, "src/components/home-themes/ThemeChromeSlot.svelte"),
			"utf8",
		);
		assert.equal(
			slotSrc.includes("manualMusicMountRelease"),
			false,
			"ThemeChromeSlot must not leak manualMusicMountRelease outside reactive $effect when switching back to Firefly",
		);
		const bridgeBlock = slotSrc.slice(
			slotSrc.indexOf("const shouldMountThemeMusicBridge"),
			slotSrc.indexOf("function handleTopbarToggleMusic"),
		);
		assert.ok(
			bridgeBlock.indexOf("audioEngineInitialized || manualMusicActivated") <
				bridgeBlock.indexOf('themeRuntime.scrollOwner === "workspace"'),
			"ThemeChromeSlot must track audio initialization reactively and keep music bridge synced on /chat/ while keeping cold /chat/ lazy",
		);
	});

	it("runs real MusicManager.astro inline state machine in vm: preserves error auto-skip across NotSupportedError, blocks queued stale play/pause under chat focus, and routes MediaSession actions through state machine", async () => {
		const rawAstro = fs.readFileSync(
			path.join(ROOT, "src/components/features/MusicManager.astro"),
			"utf8",
		);
		const scriptMatch = rawAstro.match(
			/<script is:inline[^>]*>([\s\S]*?)<\/script>/,
		);
		assert.ok(scriptMatch?.[1], "MusicManager inline script must exist");

		const audioListeners = new Map<string, Array<() => void>>();
		const mediaSessionHandlers = new Map<string, () => void>();
		const pendingTimers = new Map<number, () => void>();
		let nextTimerId = 1;
		let nextPlayRejection: Error | null = null;
		let chatPausedCount = 0;
		let srcAssignments: string[] = [];
		let metingFetchCount = 0;

		const fakeAudio = {
			crossOrigin: "",
			style: { display: "" },
			preload: "",
			_src: "",
			get src() {
				return this._src;
			},
			set src(val: string) {
				this._src = val;
				this.error = null;
				srcAssignments.push(val);
			},
			paused: true,
			muted: false,
			volume: 0.7,
			currentTime: 0,
			duration: 180,
			playbackRate: 1,
			error: null as null | { code: number },
			addEventListener(type: string, fn: () => void) {
				const list = audioListeners.get(type) ?? [];
				list.push(fn);
				audioListeners.set(type, list);
			},
			dispatch(type: string) {
				for (const fn of audioListeners.get(type) ?? []) {
					fn();
				}
			},
			play() {
				this.paused = false;
				if (nextPlayRejection) {
					const err = nextPlayRejection;
					nextPlayRejection = null;
					this.paused = true;
					return Promise.reject(err);
				}
				return Promise.resolve();
			},
			pause() {
				this.paused = true;
			},
		};

		const mediaSession = {
			metadata: null as unknown,
			playbackState: "none",
			setActionHandler(action: string, handler: () => void) {
				mediaSessionHandlers.set(action, handler);
			},
			setPositionState(_state?: unknown) {},
		};

		const coordinator = createAudioFocusCoordinator();
		const unregChat = coordinator.registerSource("chat-room", {
			pause: () => {
				chatPausedCount += 1;
			},
		});

		const managerConfigStr = JSON.stringify({
			siteTitle: "Test Site",
			mode: "meting",
			meting: {
				api: "https://meting.test/api?server=:server&type=:type&id=:id&r=:r",
				server: "netease",
				type: "playlist",
				id: "123",
				fallbackApis: [
					"https://fallback.test/api?server=:server&type=:type&id=:id",
				],
			},
			localPlaylist: [],
			volume: 0.7,
			playMode: "list",
			showLyrics: false,
			i18n: { noSongs: "none", error: "err" },
		});

		class FakeMediaMetadata {
			constructor(public init: unknown) {}
		}

		const sandboxWindow: Record<string, unknown> = {
			location: { href: "https://example.com/" },
			addEventListener: () => {},
			dispatchEvent: () => {},
			MediaMetadata: FakeMediaMetadata,
			__fireflyMusic: undefined,
		};
		const sandbox: Record<string, unknown> = {
			managerConfigStr,
			window: sandboxWindow,
			MediaMetadata: FakeMediaMetadata,
			fetch: async () => {
				metingFetchCount += 1;
				await Promise.resolve();
				return {
					ok: true,
					status: 200,
					json: async () => [
						{
							title: "Track A",
							author: "Artist 1",
							url: "https://meting.test/play?server=netease&id=1",
						},
						{
							title: "Track B",
							author: "Artist 2",
							url: "https://meting.test/play?server=netease&id=2",
						},
					],
				};
			},
			document: {
				createElement: () => fakeAudio,
				body: { appendChild: () => {} },
			},
			navigator: { mediaSession },
			CustomEvent: class {
				constructor(
					public type: string,
					public init?: unknown,
				) {}
			},
			URL,
			Symbol,
			Math,
			Date,
			Number,
			Boolean,
			JSON,
			Array,
			console: { warn: () => {}, error: () => {}, log: () => {} },
			setTimeout: (fn: () => void) => {
				const id = nextTimerId++;
				pendingTimers.set(id, fn);
				return id;
			},
			clearTimeout: (id: number) => {
				pendingTimers.delete(id);
			},
		};
		sandbox.globalThis = sandbox;
		(sandbox as Record<symbol, unknown>)[GLOBAL_AUDIO_FOCUS_COORDINATOR_KEY] =
			coordinator;

		vm.runInNewContext(scriptMatch[1], sandbox);
		const api = sandboxWindow.__fireflyMusic as {
			init: () => Promise<void>;
			togglePlay: () => void;
			pause: () => boolean;
			stop: () => boolean;
			cyclePlayMode: () => void;
			loadTrack: (idx: number, autoPlay?: boolean) => void;
			getState: () => {
				currentIndex: number;
				isPlaying: boolean;
				playMode: number;
			};
		};
		assert.ok(api, "MusicManager must expose window.__fireflyMusic");

		// Real async Meting concurrent init() coalescing: 2 concurrent calls share 1 fetch and both resolve ready
		await Promise.all([api.init(), api.init()]);
		assert.equal(metingFetchCount, 1);
		assert.equal(api.getState().currentIndex, 0);
		assert.ok(
			mediaSession.metadata instanceof FakeMediaMetadata,
			"MediaMetadata must actually populate in vm sandbox",
		);

		// Scenario 1 (P1-1 + fallback ++playVersion + P1-B single-repeat skip):
		// Switch to playMode === 1 (single-track repeat), load broken Track A with fallback URL
		api.cyclePlayMode();
		assert.equal(api.getState().playMode, 1);
		const notSupported = Object.assign(new Error("unsupported source"), {
			name: "NotSupportedError",
		});
		nextPlayRejection = notSupported;
		api.loadTrack(0, true);
		fakeAudio.error = { code: 4 };
		// Inject NotSupportedError BEFORE first error so the final fallback URL ALSO rejects with NotSupportedError!
		// This genuinely exercises isMediaSourcePlayError(e) === true (breaking it would reset activePlayVersion = -1 and fail this test).
		nextPlayRejection = notSupported;
		srcAssignments = [];
		fakeAudio.dispatch("error");
		assert.equal(
			srcAssignments.length,
			1,
			"first error must advance to fallback URL via ++playVersion",
		);
		assert.equal(srcAssignments[0]?.includes("fallback.test"), true);
		fakeAudio.error = { code: 4 };
		fakeAudio.dispatch("error");
		await Promise.resolve();
		await Promise.resolve();
		assert.equal(
			api.getState().isPlaying,
			false,
			"final fallback rejection must keep isPlaying === false",
		);
		assert.equal(
			pendingTimers.size,
			1,
			"2s auto-skip timer must survive NotSupportedError on final fallback",
		);
		const [skipTimerFn] = Array.from(pendingTimers.values());
		pendingTimers.clear();
		skipTimerFn?.();
		assert.equal(
			api.getState().currentIndex,
			1,
			"even in playMode===1 single-repeat, 2s broken-track skip MUST advance to Track B via playNext(false)",
		);

		// Scenario 1a (P2-1): Single-repeat 'ended' while audio.error is non-null MUST reload audio.src cleanly
		fakeAudio.error = { code: 4 };
		srcAssignments = [];
		fakeAudio.dispatch("ended");
		assert.equal(
			srcAssignments.length,
			1,
			"single-repeat playNext(true) with non-null audio.error MUST reload audio.src",
		);
		assert.equal(fakeAudio.error, null);

		// Scenario 1b (P1-A): Broken track -> pause() leaves audio.error non-null -> togglePlay() MUST reassign audio.src to reload instead of leaking focus
		api.loadTrack(0, true);
		fakeAudio.error = { code: 4 };
		api.pause();
		fakeAudio.error = { code: 4 };
		srcAssignments = [];
		api.togglePlay();
		assert.equal(
			srcAssignments.length,
			1,
			"togglePlay() with non-null audio.error MUST reload audio.src",
		);
		assert.equal(fakeAudio.error, null);
		assert.equal(fakeAudio.paused, false);

		// Scenario 1c: NotAllowedError (autoplay policy block) MUST release focus AND reset activePlayVersion = -1
		api.pause();
		const notAllowed = Object.assign(new Error("blocked"), {
			name: "NotAllowedError",
		});
		nextPlayRejection = notAllowed;
		api.togglePlay();
		await Promise.resolve();
		await Promise.resolve();
		assert.equal(
			coordinator.getActiveOwner(),
			null,
			"NotAllowedError must immediately release site-music focus",
		);
		pendingTimers.clear();
		fakeAudio.dispatch("error");
		assert.equal(
			pendingTimers.size,
			0,
			"error after NotAllowedError must see activePlayVersion === -1 and NOT schedule skip",
		);

		// Scenario 2 (New P1-2 & P1-1):
		// 2a: Playing audio receiving queued stale 'pause' while !fakeAudio.paused MUST stay playing
		api.togglePlay();
		await Promise.resolve();
		assert.equal(fakeAudio.paused, false);
		mediaSession.playbackState = "playing";
		fakeAudio.dispatch("pause");
		assert.equal(
			mediaSession.playbackState,
			"playing",
			"queued stale 'pause' while !audio.paused must be ignored",
		);
		api.pause();

		// 2b: Chat takes focus; queued stale 'play' (while audio.paused === true) and 'pause' MUST NOT reclaim focus or overwrite chat MediaSession
		const chatTok = coordinator.acquireFocus("chat-room");
		mediaSession.playbackState = "playing";
		mediaSession.metadata = { title: "Chat Room Song" };
		chatPausedCount = 0;
		assert.equal(fakeAudio.paused, true);
		fakeAudio.dispatch("play");
		assert.equal(
			chatPausedCount,
			0,
			"stale queued 'play' while paused MUST NOT reclaim focus and pause chat",
		);
		assert.equal(chatTok.isCurrent(), true);
		fakeAudio.dispatch("pause");
		assert.equal(
			mediaSession.playbackState,
			"playing",
			"queued blog 'pause' event MUST NOT overwrite chat MediaSession playbackState",
		);
		// MediaSession 'nexttrack' while chat owns focus MUST be blocked by canControlMediaSession()
		const prevIdxBeforeBlockedNext = api.getState().currentIndex;
		mediaSessionHandlers.get("nexttrack")?.();
		assert.equal(api.getState().currentIndex, prevIdxBeforeBlockedNext);
		chatTok.release();

		// Scenario 3 (New P1-3): MediaSession 'play', 'pause', and 'stop' handlers route through state machine
		const msPlay = mediaSessionHandlers.get("play");
		const msPause = mediaSessionHandlers.get("pause");
		const msStop = mediaSessionHandlers.get("stop");
		assert.ok(msPlay && msPause && msStop);
		msPlay();
		await Promise.resolve();
		assert.equal(coordinator.isOwner("site-music"), true);
		assert.equal(fakeAudio.paused, false);
		msPause();
		assert.equal(fakeAudio.paused, true);
		assert.equal(
			coordinator.getActiveOwner(),
			null,
			"MediaSession pause handler must release site-music focus via pause()",
		);
		msPlay();
		await Promise.resolve();
		fakeAudio.currentTime = 42;
		msStop();
		assert.equal(fakeAudio.paused, true);
		assert.equal(fakeAudio.currentTime, 0);
		assert.equal(coordinator.getActiveOwner(), null);
		assert.equal(mediaSession.playbackState, "none");

		unregChat();
	});

	it("Codex R02 D3: preserves normal ended progression (with & without coordinator) while blocking late ended, late error, and 2s errorSkipTimeout under chat focus", async () => {
		const rawAstro = fs.readFileSync(
			path.join(ROOT, "src/components/features/MusicManager.astro"),
			"utf8",
		);
		const scriptMatch = rawAstro.match(
			/<script is:inline[^>]*>([\s\S]*?)<\/script>/,
		);
		assert.ok(scriptMatch?.[1], "MusicManager inline script must exist");
		const inlineScript = scriptMatch[1];

		const bootMusicManagerVm = (withCoordinator: boolean) => {
			const audioListeners = new Map<string, Array<() => void>>();
			const pendingTimers = new Map<number, () => void>();
			const srcAssignments: string[] = [];
			const fmErrorEvents: unknown[] = [];
			let nextTimerId = 1;
			let nextPlayRejection: Error | null = null;
			let chatPausedCount = 0;
			let playCalls = 0;
			let positionStateCalls = 0;
			let actionHandlerCalls = 0;

			const fakeAudio = {
				crossOrigin: "",
				style: { display: "" },
				preload: "",
				_src: "",
				get src() {
					return this._src;
				},
				set src(val: string) {
					this._src = val;
					this.error = null;
					srcAssignments.push(val);
				},
				paused: true,
				muted: false,
				volume: 0.7,
				currentTime: 0,
				duration: 180,
				playbackRate: 1,
				error: null as null | { code: number },
				addEventListener(type: string, fn: () => void) {
					const list = audioListeners.get(type) ?? [];
					list.push(fn);
					audioListeners.set(type, list);
				},
				dispatch(type: string) {
					for (const fn of audioListeners.get(type) ?? []) {
						fn();
					}
				},
				play() {
					playCalls += 1;
					this.paused = false;
					if (nextPlayRejection) {
						const err = nextPlayRejection;
						nextPlayRejection = null;
						this.paused = true;
						return Promise.reject(err);
					}
					return Promise.resolve();
				},
				pause() {
					this.paused = true;
				},
			};

			const mediaSession = {
				metadata: null as unknown,
				playbackState: "none",
				setActionHandler(_action: string, _handler: () => void) {
					actionHandlerCalls += 1;
				},
				setPositionState(_state?: unknown) {
					positionStateCalls += 1;
				},
			};

			const coordinator = withCoordinator
				? createAudioFocusCoordinator()
				: null;
			const unregChat = coordinator
				? coordinator.registerSource("chat-room", {
						pause: () => {
							chatPausedCount += 1;
						},
					})
				: () => {};

			const managerConfigStr = JSON.stringify({
				siteTitle: "Test Site",
				mode: "meting",
				meting: {
					api: "https://meting.test/api?server=:server&type=:type&id=:id&r=:r",
					server: "netease",
					type: "playlist",
					id: "123",
					fallbackApis: [
						"https://fallback.test/api?server=:server&type=:type&id=:id",
					],
				},
				localPlaylist: [],
				volume: 0.7,
				playMode: "list",
				showLyrics: false,
				i18n: { noSongs: "none", error: "err" },
			});

			class FakeMediaMetadata {
				constructor(public init: unknown) {}
			}

			const sandboxWindow: Record<string, unknown> = {
				location: { href: "https://example.com/" },
				addEventListener: () => {},
				dispatchEvent: (ev: { type?: string; init?: unknown }) => {
					if (ev && ev.type === "fm:error") {
						fmErrorEvents.push(ev.init);
					}
				},
				MediaMetadata: FakeMediaMetadata,
				__fireflyMusic: undefined,
			};

			const sandbox: Record<string, unknown> = {
				managerConfigStr,
				window: sandboxWindow,
				MediaMetadata: FakeMediaMetadata,
				fetch: async () => ({
					ok: true,
					status: 200,
					json: async () => [
						{
							title: "Track A",
							author: "Artist 1",
							url: "https://meting.test/play?server=netease&id=1",
						},
						{
							title: "Track B",
							author: "Artist 2",
							url: "https://meting.test/play?server=netease&id=2",
						},
					],
				}),
				document: {
					createElement: () => fakeAudio,
					body: { appendChild: () => {} },
				},
				navigator: { mediaSession },
				CustomEvent: class {
					constructor(
						public type: string,
						public init?: unknown,
					) {}
				},
				URL,
				Symbol,
				Math,
				Date,
				Number,
				Boolean,
				JSON,
				Array,
				console: { warn: () => {}, error: () => {}, log: () => {} },
				setTimeout: (fn: () => void) => {
					const id = nextTimerId++;
					pendingTimers.set(id, fn);
					return id;
				},
				clearTimeout: (id: number) => {
					pendingTimers.delete(id);
				},
			};
			sandbox.globalThis = sandbox;
			if (coordinator) {
				(sandbox as Record<symbol, unknown>)[
					GLOBAL_AUDIO_FOCUS_COORDINATOR_KEY
				] = coordinator;
			}

			vm.runInNewContext(inlineScript, sandbox);
			const api = sandboxWindow.__fireflyMusic as {
				init: () => Promise<void>;
				togglePlay: () => void;
				pause: () => boolean;
				stop: () => boolean;
				cyclePlayMode: () => void;
				loadTrack: (idx: number, autoPlay?: boolean) => void;
				getState: () => {
					currentIndex: number;
					isPlaying: boolean;
					playMode: number;
				};
			};
			assert.ok(api, "MusicManager must expose window.__fireflyMusic");

			return {
				api,
				fakeAudio,
				mediaSession,
				coordinator,
				pendingTimers,
				srcAssignments,
				fmErrorEvents,
				setNextPlayRejection: (err: Error | null) => {
					nextPlayRejection = err;
				},
				getCounters: () => ({
					chatPausedCount,
					playCalls,
					positionStateCalls,
					actionHandlerCalls,
				}),
				resetCounters: () => {
					chatPausedCount = 0;
					playCalls = 0;
					positionStateCalls = 0;
					actionHandlerCalls = 0;
					srcAssignments.length = 0;
					fmErrorEvents.length = 0;
				},
				cleanup: unregChat,
			};
		};

		// Baseline 1: Normal natural 'ended' while site-music owns focus (list next + single repeat)
		{
			const h = bootMusicManagerVm(true);
			assert.ok(h.coordinator);
			await h.api.init();
			h.api.loadTrack(0, true);
			await Promise.resolve();
			assert.equal(h.coordinator.getActiveOwner()?.sourceId, "site-music");
			assert.equal(h.api.getState().currentIndex, 0);
			assert.equal(h.fakeAudio.paused, false);

			h.fakeAudio.dispatch("ended");
			await Promise.resolve();
			assert.equal(
				h.api.getState().currentIndex,
				1,
				"normal ended while site-music holds focus must advance to next track",
			);
			assert.equal(h.fakeAudio.paused, false);
			assert.equal(h.coordinator.getActiveOwner()?.sourceId, "site-music");

			// Single-track repeat (playMode === 1)
			h.api.cyclePlayMode();
			assert.equal(h.api.getState().playMode, 1);
			h.fakeAudio.currentTime = 179;
			h.fakeAudio.dispatch("ended");
			await Promise.resolve();
			assert.equal(
				h.api.getState().currentIndex,
				1,
				"normal ended in single-repeat mode must stay on current track",
			);
			assert.equal(h.fakeAudio.currentTime, 0);
			assert.equal(h.fakeAudio.paused, false);
			assert.equal(h.coordinator.getActiveOwner()?.sourceId, "site-music");
			h.cleanup();
		}

		// Baseline 2: Early startup without coordinator still advances normally on 'ended'
		{
			const h = bootMusicManagerVm(false);
			assert.equal(h.coordinator, null);
			await h.api.init();
			h.api.loadTrack(0, true);
			await Promise.resolve();
			assert.equal(h.api.getState().currentIndex, 0);

			h.fakeAudio.dispatch("ended");
			await Promise.resolve();
			assert.equal(
				h.api.getState().currentIndex,
				1,
				"coordinator-less early startup must still advance track on natural ended",
			);
			assert.equal(h.fakeAudio.paused, false);

			h.api.cyclePlayMode();
			assert.equal(h.api.getState().playMode, 1);
			h.fakeAudio.currentTime = 120;
			h.fakeAudio.dispatch("ended");
			await Promise.resolve();
			assert.equal(h.api.getState().currentIndex, 1);
			assert.equal(h.fakeAudio.currentTime, 0);
			assert.equal(h.fakeAudio.paused, false);

			// Paused site audio without coordinator still blocks late 'ended'
			h.api.pause();
			h.resetCounters();
			h.fakeAudio.dispatch("ended");
			assert.equal(h.api.getState().currentIndex, 1);
			assert.equal(h.fakeAudio.paused, true);
			assert.equal(h.getCounters().playCalls, 0);
			h.cleanup();
		}

		// Codex R02 D3 Counterexample 1:
		// Site plays track 0 -> pause -> chat-room acquires focus -> late 'ended' MUST NOT advance, resume, or touch chat MediaSession
		{
			const h = bootMusicManagerVm(true);
			assert.ok(h.coordinator);
			await h.api.init();
			h.api.loadTrack(0, true);
			await Promise.resolve();
			assert.equal(h.api.getState().currentIndex, 0);
			assert.equal(h.fakeAudio.paused, false);

			h.api.pause();
			assert.equal(h.fakeAudio.paused, true);
			assert.equal(h.coordinator.getActiveOwner(), null);

			const roomTok = h.coordinator.acquireFocus("chat-room");
			const chatMetadata = { title: "Chat Room Live Song", artist: "Room DJ" };
			h.mediaSession.playbackState = "playing";
			h.mediaSession.metadata = chatMetadata;
			h.resetCounters();

			h.fakeAudio.dispatch("ended");

			assert.equal(h.coordinator.getActiveOwner()?.sourceId, "chat-room");
			assert.equal(roomTok.isCurrent(), true);
			assert.equal(
				h.api.getState().currentIndex,
				0,
				"late ended under chat focus must NOT switch site track",
			);
			assert.equal(
				h.fakeAudio.paused,
				true,
				"late ended under chat focus must NOT resume site audio",
			);
			assert.equal(h.getCounters().playCalls, 0);
			assert.equal(h.getCounters().chatPausedCount, 0);
			assert.equal(h.srcAssignments.length, 0);
			assert.equal(h.mediaSession.playbackState, "playing");
			assert.equal(h.mediaSession.metadata, chatMetadata);
			assert.equal(h.getCounters().positionStateCalls, 0);
			assert.equal(h.getCounters().actionHandlerCalls, 0);

			// Unpaused focus-switch race: activePlayVersion === playVersion still holds, yet chat-room owns focus;
			// then even after chat releases, stale activeFocusToken.isCurrent() === false still blocks delayed 'ended'
			roomTok.release();
			h.api.loadTrack(0, true);
			await Promise.resolve();
			const roomTok2 = h.coordinator.acquireFocus("chat-room");
			h.fakeAudio.paused = true;
			const chatMetadata2 = { title: "Chat Race Track", artist: "Room DJ" };
			h.mediaSession.playbackState = "playing";
			h.mediaSession.metadata = chatMetadata2;
			h.resetCounters();

			h.fakeAudio.dispatch("ended");
			assert.equal(h.coordinator.getActiveOwner()?.sourceId, "chat-room");
			assert.equal(roomTok2.isCurrent(), true);
			assert.equal(h.api.getState().currentIndex, 0);
			assert.equal(h.fakeAudio.paused, true);
			assert.equal(h.getCounters().playCalls, 0);
			assert.equal(h.getCounters().chatPausedCount, 0);
			assert.equal(h.mediaSession.playbackState, "playing");
			assert.equal(h.mediaSession.metadata, chatMetadata2);

			roomTok2.release();
			h.resetCounters();
			h.fakeAudio.dispatch("ended");
			assert.equal(
				h.api.getState().currentIndex,
				0,
				"ended with invalidated activeFocusToken must NOT advance even after chat releases",
			);
			assert.equal(h.fakeAudio.paused, true);
			assert.equal(h.getCounters().playCalls, 0);
			assert.equal(h.coordinator.getActiveOwner(), null);
			h.cleanup();
		}

		// Codex R02 D3 Counterexample 2:
		// Site broken track enters 2s errorSkipTimeout -> chat-room acquires focus during 2s wait (without calling pause()) -> 2s callback MUST NOT steal focus via playNext(false)
		{
			const h = bootMusicManagerVm(true);
			assert.ok(h.coordinator);
			await h.api.init();
			const notSupported = Object.assign(new Error("unsupported source"), {
				name: "NotSupportedError",
			});
			h.setNextPlayRejection(notSupported);
			h.api.loadTrack(0, true);
			h.fakeAudio.error = { code: 4 };
			h.setNextPlayRejection(notSupported);
			h.fakeAudio.dispatch("error"); // try fallback URL
			h.fakeAudio.error = { code: 4 };
			h.fakeAudio.dispatch("error"); // exhaust fallback -> release token + arm 2s skip timeout
			await Promise.resolve();
			await Promise.resolve();

			assert.equal(h.pendingTimers.size, 1);
			assert.equal(h.coordinator.getActiveOwner(), null);
			assert.equal(h.api.getState().currentIndex, 0);
			assert.equal(h.fakeAudio.paused, true);

			// Chat takes focus during 2s window WITHOUT invoking site pause()
			const roomTok = h.coordinator.acquireFocus("chat-room");
			const chatMetadata = { title: "Chat During 2s Skip", artist: "Room DJ" };
			h.mediaSession.playbackState = "playing";
			h.mediaSession.metadata = chatMetadata;
			h.resetCounters();

			const [skipTimerFn] = Array.from(h.pendingTimers.values());
			h.pendingTimers.clear();
			skipTimerFn?.();

			assert.equal(h.coordinator.getActiveOwner()?.sourceId, "chat-room");
			assert.equal(roomTok.isCurrent(), true);
			assert.equal(
				h.api.getState().currentIndex,
				0,
				"2s errorSkipTimeout must NOT call playNext(false) when chat owns focus",
			);
			assert.equal(h.fakeAudio.paused, true);
			assert.equal(h.getCounters().playCalls, 0);
			assert.equal(h.getCounters().chatPausedCount, 0);
			assert.equal(h.srcAssignments.length, 0);
			assert.equal(h.mediaSession.playbackState, "playing");
			assert.equal(h.mediaSession.metadata, chatMetadata);
			assert.equal(h.getCounters().positionStateCalls, 0);
			assert.equal(h.getCounters().actionHandlerCalls, 0);
			roomTok.release();
			h.cleanup();
		}

		// Codex R02 D3 Counterexample 3:
		// Late 'error' while chat-room holds focus (both paused & unpaused focus-switch races) MUST NOT retry fallback URL, arm 2s skip timeout, or touch chat MediaSession
		{
			const h = bootMusicManagerVm(true);
			assert.ok(h.coordinator);
			await h.api.init();

			// 3a: Unpaused race (activePlayVersion === playVersion & fallback URL still available)
			h.api.loadTrack(0, true);
			await Promise.resolve();
			const roomTok = h.coordinator.acquireFocus("chat-room");
			h.fakeAudio.paused = true;
			const chatMetadata = { title: "Chat Error Shield", artist: "Room DJ" };
			h.mediaSession.playbackState = "playing";
			h.mediaSession.metadata = chatMetadata;
			h.pendingTimers.clear();
			h.resetCounters();

			h.fakeAudio.error = { code: 4 };
			h.fakeAudio.dispatch("error");

			assert.equal(
				h.srcAssignments.length,
				0,
				"late error under chat focus must NOT try fallback URL",
			);
			assert.equal(
				h.pendingTimers.size,
				0,
				"late error under chat focus must NOT schedule 2s skip timeout",
			);
			assert.equal(h.fmErrorEvents.length, 0);
			assert.equal(h.getCounters().playCalls, 0);
			assert.equal(h.coordinator.getActiveOwner()?.sourceId, "chat-room");
			assert.equal(roomTok.isCurrent(), true);
			assert.equal(h.getCounters().chatPausedCount, 0);
			assert.equal(h.api.getState().currentIndex, 0);
			assert.equal(h.fakeAudio.paused, true);
			assert.equal(h.mediaSession.playbackState, "playing");
			assert.equal(h.mediaSession.metadata, chatMetadata);
			assert.equal(h.getCounters().positionStateCalls, 0);
			assert.equal(h.getCounters().actionHandlerCalls, 0);

			// 3b: Even after chat releases without site pause(), invalidated activeFocusToken still blocks late 'error'
			roomTok.release();
			h.resetCounters();
			h.fakeAudio.error = { code: 4 };
			h.fakeAudio.dispatch("error");
			assert.equal(h.srcAssignments.length, 0);
			assert.equal(h.pendingTimers.size, 0);
			assert.equal(h.fmErrorEvents.length, 0);
			assert.equal(h.getCounters().playCalls, 0);
			assert.equal(h.coordinator.getActiveOwner(), null);

			// 3c: Site paused -> chat-room acquires focus -> late 'error' also blocked cleanly
			h.api.loadTrack(0, true);
			await Promise.resolve();
			h.api.pause();
			const roomTok2 = h.coordinator.acquireFocus("chat-room");
			const chatMetadata2 = { title: "Chat Paused Shield", artist: "Room DJ" };
			h.mediaSession.playbackState = "playing";
			h.mediaSession.metadata = chatMetadata2;
			h.pendingTimers.clear();
			h.resetCounters();

			h.fakeAudio.error = { code: 4 };
			h.fakeAudio.dispatch("error");

			assert.equal(h.srcAssignments.length, 0);
			assert.equal(h.pendingTimers.size, 0);
			assert.equal(h.fmErrorEvents.length, 0);
			assert.equal(h.getCounters().playCalls, 0);
			assert.equal(h.coordinator.getActiveOwner()?.sourceId, "chat-room");
			assert.equal(roomTok2.isCurrent(), true);
			assert.equal(h.getCounters().chatPausedCount, 0);
			assert.equal(h.api.getState().currentIndex, 0);
			assert.equal(h.fakeAudio.paused, true);
			assert.equal(h.mediaSession.playbackState, "playing");
			assert.equal(h.mediaSession.metadata, chatMetadata2);
			assert.equal(h.getCounters().positionStateCalls, 0);
			assert.equal(h.getCounters().actionHandlerCalls, 0);
			roomTok2.release();
			h.cleanup();
		}
	});
});

describe("Batch C2B-1: Independent Idempotent Overlay Handles, Drawer Handler & Escape/Ctrl+K Guards", () => {
	it("issues independent idempotent inert handles even for duplicate owner names", () => {
		const states: boolean[] = [];
		const counter = createInertRefCounter((inert) => states.push(inert));

		const h1 = counter.acquireHandle("chat-modal");
		const h2 = counter.acquireHandle("chat-modal");
		assert.notEqual(h1.id, h2.id);
		assert.equal(counter.count, 2);
		assert.deepEqual(states, [true]);

		// Releasing h1 twice MUST NOT decrement h2's lock
		assert.equal(h1.release(), true);
		assert.equal(h1.release(), false);
		assert.equal(h1.active, false);
		assert.equal(h2.active, true);
		assert.equal(counter.count, 1);
		assert.deepEqual(states, [true]);

		// Releasing h2 finally unlocks inert
		assert.equal(h2.release(), true);
		assert.equal(h2.active, false);
		assert.equal(counter.count, 0);
		assert.deepEqual(states, [true, false]);

		// Legacy manual acquire/release still cooperates cleanly with handles, including reset() + stale release + underflow guard
		counter.acquire();
		const h3 = counter.acquireHandle("nested");
		assert.equal(counter.count, 2);
		counter.reset();
		assert.equal(counter.count, 0);
		assert.equal(h3.active, false);
		assert.equal(h3.release(), false);
		counter.release(); // underflow guard
		assert.equal(counter.count, 0);
		const h4 = counter.acquireHandle("post-reset");
		assert.equal(counter.count, 1);
		assert.equal(h4.release(), true);
		assert.equal(counter.count, 0);
	});

	it("issues independent idempotent document scroll lock handles", () => {
		const lockedStates: boolean[] = [];
		const scrollCoord = createScrollLockCoordinator((locked) =>
			lockedStates.push(locked),
		);

		const drawerLock = scrollCoord.acquireHandle("nav-drawer");
		const searchLock = scrollCoord.acquireHandle("search-modal");
		assert.equal(scrollCoord.count, 2);
		assert.deepEqual(lockedStates, [true]);

		assert.equal(drawerLock.release(), true);
		assert.equal(drawerLock.release(), false);
		assert.equal(scrollCoord.count, 1);
		assert.deepEqual(lockedStates, [true]);

		assert.equal(searchLock.release(), true);
		assert.equal(scrollCoord.count, 0);
		assert.deepEqual(lockedStates, [true, false]);

		// Reset clears all active handles cleanly
		const hA = scrollCoord.acquireHandle("a");
		const hB = scrollCoord.acquireHandle("b");
		scrollCoord.reset();
		assert.equal(scrollCoord.count, 0);
		assert.equal(hA.active, false);
		assert.equal(hB.active, false);
		assert.equal(hA.release(), false);
	});

	it("detects active blocking modals (ChatModal / native dialog:modal / Fancybox) safely", () => {
		const makeDoc = (hits: Record<string, boolean>, throwModal = false) =>
			({
				querySelector(sel: string) {
					if (sel === "dialog:modal" && throwModal) {
						throw new Error("unsupported pseudo-class");
					}
					return hits[sel] ? ({} as Element) : null;
				},
			}) as unknown as Document;

		assert.equal(hasActiveBlockingModal(makeDoc({})), false);
		// R05 2C / E-7: pure core overlayCoordinator has ZERO built-in knowledge of #chat-modal-layer until host registers detector
		assert.equal(
			hasActiveBlockingModal(
				makeDoc({
					'#chat-modal-layer [role="dialog"], [data-chat-modal-open="true"], [data-chat-modal-active="true"], .fancybox__container': true,
				}),
			),
			false,
		);
		// Native web-platform dialog:modal / dialog[open] still work without host detector
		assert.equal(
			hasActiveBlockingModal(makeDoc({ "dialog:modal": true })),
			true,
		);
		assert.equal(
			hasActiveBlockingModal(makeDoc({ "dialog[open]": true }, true)),
			true,
		);

		// Register host detector -> chat modal & fancybox detected, and identity-checked unregister never clobbers newer detector
		const chatSelector =
			'#chat-modal-layer [role="dialog"], [data-chat-modal-open="true"], [data-chat-modal-active="true"], .fancybox__container';
		const unregFirst = registerHostBlockingModalDetector((doc) =>
			Boolean(doc.querySelector(chatSelector)),
		);
		assert.equal(
			hasActiveBlockingModal(makeDoc({ [chatSelector]: true })),
			true,
		);
		const unregSecond = registerHostBlockingModalDetector((doc) =>
			Boolean(doc.querySelector(chatSelector)),
		);
		unregFirst();
		assert.equal(
			hasActiveBlockingModal(makeDoc({ [chatSelector]: true })),
			true,
			"stale unregFirst must not clear newer host detector",
		);
		unregSecond();
		assert.equal(
			hasActiveBlockingModal(makeDoc({ [chatSelector]: true })),
			false,
		);
	});

	it("supports idempotent registerNavigationDrawerHandler registration/cleanup without resurrecting zombie handlers in real browser runtime, and enforces Ctrl+K and immersive Escape guards", () => {
		const fn1 = () => true;
		const fn2 = () => true;
		const unreg1 = registerNavigationDrawerHandler(fn1);
		assert.equal(getNavigationDrawerHandler(), fn1);
		const unreg2 = registerNavigationDrawerHandler(fn2);
		assert.equal(getNavigationDrawerHandler(), fn2);
		// Stale unreg1 must not clear newer handler registered by unreg2
		unreg1();
		assert.equal(getNavigationDrawerHandler(), fn2);
		unreg2();
		assert.equal(getNavigationDrawerHandler(), null);
		unreg2();

		// Simulated real browser runtime (window + document + addEventListener):
		// Keep a non-null local handler registered BEFORE entering browser mode so we genuinely verify zombie non-resurrection!
		const localSentinel = () => true;
		const unregLocalSentinel = registerNavigationDrawerHandler(localSentinel);
		const localAdapterSentinel = {
			getCurrentThemeId: () => "macaron-journal",
		} as unknown as SiteActionHostAdapter;
		const unregLocalAdapter =
			registerSiteActionHostAdapter(localAdapterSentinel);

		const g = globalThis as unknown as {
			window?: unknown;
			document?: unknown;
		};
		const prevWin = g.window;
		const prevDoc = g.document;
		try {
			g.window = { addEventListener: () => {} };
			g.document = { documentElement: {} };
			const browserFnA = () => true;
			const browserFnB = () => false;
			const unregA = registerNavigationDrawerHandler(browserFnA);
			assert.equal(getNavigationDrawerHandler(), browserFnA);
			const unregB = registerNavigationDrawerHandler(browserFnB);
			assert.equal(getNavigationDrawerHandler(), browserFnB);
			unregB();
			assert.equal(
				getNavigationDrawerHandler(),
				null,
				"unregistering active browser drawer handler must return null and NEVER resurrect non-null local handler",
			);
			unregA();

			const browserAdapter = {
				getCurrentThemeId: () => "classic-firefly",
			} as unknown as SiteActionHostAdapter;
			const unregBrowserAdapter = registerSiteActionHostAdapter(browserAdapter);
			assert.equal(getSiteActionHostAdapter(), browserAdapter);
			unregBrowserAdapter();
			assert.equal(
				getSiteActionHostAdapter(),
				null,
				"unregistering active browser host adapter must return null and NEVER resurrect non-null local adapter",
			);
		} finally {
			if (prevWin === undefined) delete g.window;
			else g.window = prevWin;
			if (prevDoc === undefined) delete g.document;
			else g.document = prevDoc;
			unregLocalSentinel();
			unregLocalAdapter();
		}

		const adapterSrc = fs.readFileSync(
			path.join(ROOT, "src/layouts/siteHostAdapter.ts"),
			"utf8",
		);
		assert.equal(
			adapterSrc.includes("export { registerNavigationDrawerHandler };"),
			true,
		);
		assert.equal(
			adapterSrc.includes(
				'toggleHostFloatingPanelById("nav-menu-panel", opts)',
			),
			true,
			"openNavigationDrawer must fall back smoothly to #nav-menu-panel when custom handler is absent or returns false",
		);
		assert.equal(
			adapterSrc.includes(
				"if (!siteOverlayState.searchOpen && hasActiveBlockingModal(document))",
			),
			false,
			"Ctrl+K must unconditionally yield whenever a blocking modal is active (not conditioned on !searchOpen)",
		);
		assert.equal(
			adapterSrc.includes("if (hasActiveBlockingModal(document))"),
			true,
			"Ctrl+K must unconditionally yield when ChatModal / dialog:modal / Fancybox is active",
		);

		const immersiveSrc = fs.readFileSync(
			path.join(ROOT, "src/utils/immersive-reading-utils.ts"),
			"utf8",
		);
		assert.equal(
			immersiveSrc.includes(
				'if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;',
			),
			true,
			"immersive-reading Escape listener must respect defaultPrevented and isComposing",
		);
		assert.equal(
			immersiveSrc.includes("if (hasActiveOverlayAboveImmersive()) return;"),
			true,
			"immersive-reading Escape listener must yield to higher active overlays/modals",
		);
		assert.equal(
			immersiveSrc.includes("HOME_THEME_CHANGE_EVENT"),
			false,
			"immersive-reading must NOT force-exit on theme family switch",
		);
		assert.equal(
			adapterSrc.includes(
				"registerHostBlockingModalDetector(detectHostBlockingModal);",
			),
			true,
			"R05 2C: siteHostAdapter must register detectHostBlockingModal with overlayCoordinator",
		);
	});

	it("R05 2C / E-7 + P2-5: siteOverlayState preserves pre-existing inline overflow (incl. !important and mock DOM fallback) across acquire, release, and resetDocumentScrollLocks", async () => {
		const overlayStateMod = await import(
			"../../src/core/siteOverlayState.svelte.ts"
		);
		const g = globalThis as Record<string, unknown>;
		const origDoc = g.document;
		const origWin = g.window;
		try {
			// 1. Full CSSStyleDeclaration API with pre-existing `overflow: clip !important`
			let overflowVal = "clip";
			let overflowPrio = "important";
			const cssStyle = {
				get overflow() {
					return overflowVal;
				},
				set overflow(v: string) {
					overflowVal = v;
					overflowPrio = "";
				},
				getPropertyValue: (prop: string) =>
					prop === "overflow" ? overflowVal : "",
				getPropertyPriority: (prop: string) =>
					prop === "overflow" ? overflowPrio : "",
				setProperty: (prop: string, val: string, prio = "") => {
					if (prop === "overflow") {
						overflowVal = val;
						overflowPrio = prio;
					}
				},
				removeProperty: (prop: string) => {
					if (prop === "overflow") {
						overflowVal = "";
						overflowPrio = "";
					}
					return "";
				},
			};
			delete g.window;
			g.document = { documentElement: { style: cssStyle } };

			// Reset when coordinator holds NO locks must NEVER wipe pre-existing inline overflow
			overlayStateMod.resetDocumentScrollLocks();
			assert.equal(overflowVal, "clip");
			assert.equal(overflowPrio, "important");

			// Acquire two overlapping locks -> sets hidden; release both -> restores exact `clip !important`
			const h1 = overlayStateMod.acquireDocumentScrollLockHandle("search");
			const h2 = overlayStateMod.acquireDocumentScrollLockHandle("chat-modal");
			assert.equal(overflowVal, "hidden");
			h1.release();
			assert.equal(overflowVal, "hidden");
			h2.release();
			assert.equal(overflowVal, "clip");
			assert.equal(overflowPrio, "important");

			// Acquire then resetDocumentScrollLocks -> ALSO restores exact `clip !important` (never clears to "")
			overlayStateMod.acquireDocumentScrollLockHandle("drawer");
			assert.equal(overflowVal, "hidden");
			overlayStateMod.resetDocumentScrollLocks();
			assert.equal(overflowVal, "clip");
			assert.equal(overflowPrio, "important");

			// 2. P2-5: Lightweight mock DOM without getPropertyValue / setProperty falls back cleanly to style.overflow
			const mockStyle = { overflow: "auto" };
			g.document = { documentElement: { style: mockStyle } };
			const hMock = overlayStateMod.acquireDocumentScrollLockHandle("mock");
			assert.equal(mockStyle.overflow, "hidden");
			hMock.release();
			assert.equal(mockStyle.overflow, "auto");

			// 3. R-C05-B2C P2-2: external `overflow: hidden !important` out-of-order release MUST NOT be overwritten or re-locked
			let extVal = "hidden";
			let extPrio = "important";
			let extX = "";
			let extXPrio = "";
			let extY = "";
			let extYPrio = "";
			const fullAxisStyle = {
				get overflow() {
					return extVal;
				},
				set overflow(v: string) {
					extVal = v;
					extPrio = "";
				},
				getPropertyValue: (prop: string) => {
					if (prop === "overflow") return extVal;
					if (prop === "overflow-x") return extX;
					if (prop === "overflow-y") return extY;
					return "";
				},
				getPropertyPriority: (prop: string) => {
					if (prop === "overflow") return extPrio;
					if (prop === "overflow-x") return extXPrio;
					if (prop === "overflow-y") return extYPrio;
					return "";
				},
				setProperty: (prop: string, val: string, prio = "") => {
					if (prop === "overflow") {
						extVal = val;
						extPrio = prio;
						extX = val;
						extXPrio = prio;
						extY = val;
						extYPrio = prio;
					} else if (prop === "overflow-x") {
						extX = val;
						extXPrio = prio;
						extVal = extX === extY && extXPrio === extYPrio ? extX : "";
						extPrio = extVal ? extXPrio : "";
					} else if (prop === "overflow-y") {
						extY = val;
						extYPrio = prio;
						extVal = extX === extY && extXPrio === extYPrio ? extX : "";
						extPrio = extVal ? extYPrio : "";
					}
				},
				removeProperty: (prop: string) => {
					if (prop === "overflow") {
						extVal = "";
						extPrio = "";
						extX = "";
						extXPrio = "";
						extY = "";
						extYPrio = "";
					}
					return "";
				},
			};
			g.document = { documentElement: { style: fullAxisStyle } };
			const hExt = overlayStateMod.acquireDocumentScrollLockHandle("search");
			assert.equal(extVal, "hidden");
			assert.equal(
				extPrio,
				"important",
				"P2-2: coordinator must not strip external !important when overflow is already hidden",
			);
			// External releases first while coordinator is still locked
			fullAxisStyle.removeProperty("overflow");
			assert.equal(extVal, "");
			// Coordinator releases second -> must NOT write hidden back!
			hExt.release();
			assert.equal(
				extVal,
				"",
				"P2-2: coordinator release must not permanently re-lock scroll after external release",
			);

			// Single-axis `overflow-x: hidden !important` (overflow shorthand is "") preserved across lock/release
			fullAxisStyle.setProperty("overflow-x", "hidden", "important");
			assert.equal(fullAxisStyle.getPropertyValue("overflow"), "");
			const hAxis = overlayStateMod.acquireDocumentScrollLockHandle("drawer");
			assert.equal(fullAxisStyle.getPropertyValue("overflow"), "hidden");
			hAxis.release();
			assert.equal(fullAxisStyle.getPropertyValue("overflow-x"), "hidden");
			assert.equal(
				fullAxisStyle.getPropertyPriority("overflow-x"),
				"important",
			);
			assert.equal(fullAxisStyle.getPropertyValue("overflow-y"), "");
		} finally {
			if (origDoc !== undefined) g.document = origDoc;
			else delete g.document;
			if (origWin !== undefined) g.window = origWin;
			else delete g.window;
		}
	});

	it("R-C05-B2C P1-1 & P2-1: hasActiveBlockingModal isolates throwing host detector and falls back to dialog:modal; registerHostBlockingModalDetector uses per-registration one-shot tokens", async () => {
		const { hasActiveBlockingModal, registerHostBlockingModalDetector } =
			await import("../../src/core/overlayCoordinator.ts");

		// P1-1: throwing detector must NOT throw and MUST still detect native dialog:modal / dialog[open]
		const unregThrow = registerHostBlockingModalDetector(() => {
			throw new Error("boom from detector");
		});
		try {
			const modalDoc = {
				querySelector: (sel: string) => (sel === "dialog:modal" ? {} : null),
			} as unknown as Document;
			assert.equal(
				hasActiveBlockingModal(modalDoc),
				true,
				"P1-1: throwing host detector must degrade safely to native dialog:modal check",
			);
			const fallbackDoc = {
				querySelector: (sel: string) => {
					if (sel === "dialog:modal") throw new Error("unsupported :modal");
					return sel === "dialog[open]" ? {} : null;
				},
			} as unknown as Document;
			assert.equal(hasActiveBlockingModal(fallbackDoc), true);
			const brokenDoc = {
				querySelector: () => {
					throw new Error("broken doc");
				},
			} as unknown as Document;
			assert.equal(hasActiveBlockingModal(brokenDoc), false);
		} finally {
			unregThrow();
		}

		// P2-1: double unregister and overlapping re-register with IDENTICAL function reference must NEVER wipe newer registration
		const singletonDetector = (doc: Document) =>
			Boolean(doc.querySelector("#chat-modal-layer"));
		const chatDoc = {
			querySelector: (sel: string) => (sel === "#chat-modal-layer" ? {} : null),
		} as unknown as Document;

		const u1 = registerHostBlockingModalDetector(singletonDetector);
		u1();
		const u2 = registerHostBlockingModalDetector(singletonDetector);
		u1(); // stale second call of u1 MUST be a no-op
		assert.equal(
			hasActiveBlockingModal(chatDoc),
			true,
			"P2-1: repeated call to already-cleaned unregister closure must not wipe re-registered detector",
		);
		const u3 = registerHostBlockingModalDetector(singletonDetector);
		u2(); // stale overlapping u2 MUST not wipe newer u3 even with same fn reference!
		assert.equal(
			hasActiveBlockingModal(chatDoc),
			true,
			"P2-1: stale overlapping unregister with identical fn reference must not wipe newer registration",
		);
		u3();
		assert.equal(hasActiveBlockingModal(chatDoc), false);
	});
});
