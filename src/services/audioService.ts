import {
	type AudioFocusCoordinator,
	type AudioFocusParticipant,
	type AudioFocusToken,
	type AudioSourceId,
	acquireAudioFocus,
	createAudioFocusCoordinator,
	getAudioFocusCoordinator,
	getSiteMusicApi,
	isAudioFocusOwner,
	pauseSiteMusic,
	registerAudioFocusSource,
	releaseAudioFocus,
	type SiteMusicControlApi,
	toggleSiteMusic,
} from "@/core/audioCoordinator";
import { isRealBrowserRuntime } from "@/core/selectionStore";

export type {
	AudioFocusCoordinator,
	AudioFocusParticipant,
	AudioFocusToken,
	AudioSourceId,
	SiteMusicControlApi,
};
export {
	acquireAudioFocus,
	createAudioFocusCoordinator,
	getAudioFocusCoordinator,
	getSiteMusicApi,
	isAudioFocusOwner,
	pauseSiteMusic,
	registerAudioFocusSource,
	releaseAudioFocus,
	toggleSiteMusic,
};

export interface SiteAudioTrack {
	name: string;
	artist: string;
	url: string;
	cover: string;
	lrc?: string;
}

export interface SiteAudioLyricLine {
	time: number;
	text: string;
}

export type SiteAudioLyricsStatus = "none" | "loading" | "loaded" | "failed";

export interface SiteAudioSnapshot {
	playlist: SiteAudioTrack[];
	currentIndex: number;
	isPlaying: boolean;
	playMode: number;
	volume: number;
	isMuted: boolean;
	currentTime: number;
	duration: number;
	currentTimeStr: string;
	durationStr: string;
	progress: number;
	lyrics: SiteAudioLyricLine[];
	currentLrcIndex: number;
	initialized: boolean;
	error: string | null;
}

export interface SiteAudioEventHandlers {
	onInit?: () => void;
	onTrack?: (detail: {
		index?: number;
		hasLyrics?: boolean;
		autoPlay?: boolean;
		track?: SiteAudioTrack | null;
	}) => void;
	onPlayState?: (detail: { isPlaying?: boolean }) => void;
	onTime?: (detail: {
		currentTime?: number;
		duration?: number;
		progress?: number;
		currentTimeStr?: string;
		durationStr?: string;
		lrcIndex?: number;
	}) => void;
	onVolume?: (detail: { volume?: number; isMuted?: boolean }) => void;
	onMode?: (detail: { playMode?: number }) => void;
	onLyrics?: (detail: {
		lyrics?: SiteAudioLyricLine[];
		status?: SiteAudioLyricsStatus;
	}) => void;
	onLrcIndex?: (detail: { index?: number }) => void;
	onError?: (detail: { message?: string }) => void;
}

interface RawFireflyTrack {
	name: string;
	artist: string;
	url: string;
	pic?: string;
	lrc?: string;
}

interface RawFireflyState {
	playlist?: RawFireflyTrack[];
	currentIndex?: number;
	track?: RawFireflyTrack | null;
	isPlaying?: boolean;
	playMode?: number;
	volume?: number;
	isMuted?: boolean;
	currentTime?: number;
	duration?: number;
	progress?: number;
	currentTimeStr?: string;
	durationStr?: string;
	lyrics?: SiteAudioLyricLine[];
	currentLrcIndex?: number;
	initialized?: boolean;
	error?: string | null;
}

interface RawFireflyMusicEngine extends SiteMusicControlApi {
	init?: () => Promise<void>;
	getState?: () => RawFireflyState;
	cyclePlayMode?: () => void;
	setVolume?: (val: number) => void;
	toggleMute?: () => void;
	seek?: (fraction: number) => void;
	seekToTime?: (seconds: number) => void;
	playTrackByIndex?: (idx: number) => void;
	loadTrack?: (idx: number, autoPlay?: boolean) => void;
}

export interface SiteAudioService {
	isAvailable: () => boolean;
	init: () => Promise<void>;
	ensureInitialized: () => Promise<boolean>;
	getState: () => RawFireflyState;
	getSnapshot: (
		fallbackTracks?: readonly SiteAudioTrack[],
	) => SiteAudioSnapshot;
	subscribe: (handlers: SiteAudioEventHandlers) => () => void;
	togglePlay: () => void;
	pause: () => boolean;
	stop: () => boolean;
	pauseSiteMusic: () => boolean;
	restoreMediaSession: () => void;
	playNext: () => void;
	playPrev: () => void;
	cyclePlayMode: () => void;
	setVolume: (val: number) => void;
	toggleMute: () => void;
	seek: (fraction: number) => void;
	seekFraction: (fraction: number) => void;
	seekToTime: (seconds: number) => void;
	playTrackByIndex: (index: number) => void;
	loadTrack: (index: number, autoPlay?: boolean) => void;
	playTrackEnsure: (index: number) => void;
}

function getRawEngine(): RawFireflyMusicEngine | null {
	return getSiteMusicApi() as RawFireflyMusicEngine | null;
}

function emptySnapshot(
	fallbackTracks: readonly SiteAudioTrack[] = [],
): SiteAudioSnapshot {
	return {
		playlist: [...fallbackTracks],
		currentIndex: 0,
		isPlaying: false,
		playMode: 0,
		volume: 0.7,
		isMuted: false,
		currentTime: 0,
		duration: 0,
		currentTimeStr: "0:00",
		durationStr: "0:00",
		progress: 0,
		lyrics: [],
		currentLrcIndex: -1,
		initialized: false,
		error: null,
	};
}

function ensureEngineThen(fn: (engine: RawFireflyMusicEngine) => void): void {
	const engine = getRawEngine();
	if (!engine) return;
	const state = engine.getState?.();
	if (state && !state.initialized && typeof engine.init === "function") {
		void engine.init().then(() => {
			fn(engine);
		});
		return;
	}
	fn(engine);
}

/**
 * 全站公共音频服务边界（收口 `MusicManager.astro` 单例 `<audio>` 引擎的订阅、快照与命令）：
 * - 供手账 `musicStore.svelte.ts`、流萤 `MusicPlayerView.astro` 与聊天互斥协调共同消费；
 * - 家族与业务层不再直接耦合 `window.__fireflyMusic` 与原始 `fm:*` 事件细节。
 */
export const siteAudioService: SiteAudioService = {
	isAvailable(): boolean {
		return getRawEngine() !== null;
	},

	async init(): Promise<void> {
		const engine = getRawEngine();
		if (!engine?.init) return;
		await engine.init();
	},

	async ensureInitialized(): Promise<boolean> {
		const engine = getRawEngine();
		if (!engine) return false;
		if (
			!engine.getState?.()?.initialized &&
			typeof engine.init === "function"
		) {
			await engine.init();
		}
		return Boolean(engine.getState?.()?.initialized);
	},

	getState(): RawFireflyState {
		return getRawEngine()?.getState?.() ?? { initialized: false };
	},

	getSnapshot(
		fallbackTracks: readonly SiteAudioTrack[] = [],
	): SiteAudioSnapshot {
		const engine = getRawEngine();
		if (!engine?.getState) {
			return emptySnapshot(fallbackTracks);
		}
		const s = engine.getState();
		const playlist: SiteAudioTrack[] =
			s.playlist && s.playlist.length > 0
				? s.playlist.map((item, i) => ({
						name: item.name,
						artist: item.artist,
						url: item.url,
						cover:
							item.pic ||
							fallbackTracks[i]?.cover ||
							"/assets/images/avatar.webp",
						lrc: item.lrc,
					}))
				: [...fallbackTracks];

		return {
			playlist,
			currentIndex: s.currentIndex ?? 0,
			isPlaying: Boolean(s.isPlaying),
			playMode: s.playMode ?? 0,
			volume:
				typeof s.volume === "number" && Number.isFinite(s.volume)
					? s.volume
					: 0.7,
			isMuted: Boolean(s.isMuted),
			currentTime:
				typeof s.currentTime === "number" && Number.isFinite(s.currentTime)
					? s.currentTime
					: 0,
			duration:
				typeof s.duration === "number" && Number.isFinite(s.duration)
					? s.duration
					: 0,
			currentTimeStr: s.currentTimeStr || "0:00",
			durationStr: s.durationStr || "0:00",
			progress:
				typeof s.progress === "number" && Number.isFinite(s.progress)
					? s.progress
					: 0,
			lyrics: s.lyrics || [],
			currentLrcIndex:
				typeof s.currentLrcIndex === "number" ? s.currentLrcIndex : -1,
			initialized: Boolean(s.initialized),
			error: s.error ?? null,
		};
	},

	subscribe(handlers: SiteAudioEventHandlers): () => void {
		if (!isRealBrowserRuntime()) return () => {};

		const cleanups: Array<() => void> = [];
		const bind = (eventName: string, listener: EventListener) => {
			window.addEventListener(eventName, listener);
			cleanups.push(() => window.removeEventListener(eventName, listener));
		};

		if (handlers.onInit) {
			bind("fm:init", () => handlers.onInit?.());
		}
		if (handlers.onTrack) {
			bind("fm:track", (e: Event) => {
				const d = (
					e as CustomEvent<{
						index?: number;
						autoPlay?: boolean;
						track?: RawFireflyTrack;
					}>
				).detail;
				handlers.onTrack?.({
					index: d?.index,
					hasLyrics: Boolean(d?.track?.lrc),
					autoPlay: d?.autoPlay,
					track: d?.track
						? {
								name: d.track.name,
								artist: d.track.artist,
								url: d.track.url,
								cover: d.track.pic || "/assets/images/avatar.webp",
								lrc: d.track.lrc,
							}
						: null,
				});
			});
		}
		if (handlers.onPlayState) {
			bind("fm:play-state", (e: Event) => {
				const d = (e as CustomEvent<{ isPlaying?: boolean }>).detail;
				handlers.onPlayState?.({ isPlaying: d?.isPlaying });
			});
		}
		if (handlers.onTime) {
			const onTimeListener: EventListener = (e: Event) => {
				const d = (
					e as CustomEvent<{
						currentTime?: number;
						duration?: number;
						progress?: number;
						currentTimeStr?: string;
						durationStr?: string;
						lrcIndex?: number;
					}>
				).detail;
				handlers.onTime?.(d ?? {});
			};
			bind("fm:time", onTimeListener);
			bind("fm:timeupdate", onTimeListener);
		}
		if (handlers.onVolume) {
			bind("fm:volume", (e: Event) => {
				const d = (e as CustomEvent<{ volume?: number; isMuted?: boolean }>)
					.detail;
				handlers.onVolume?.(d ?? {});
			});
		}
		if (handlers.onMode) {
			bind("fm:mode", (e: Event) => {
				const d = (e as CustomEvent<{ playMode?: number }>).detail;
				handlers.onMode?.(d ?? {});
			});
		}
		if (handlers.onLyrics) {
			bind("fm:lyrics", (e: Event) => {
				const d = (
					e as CustomEvent<{
						lyrics?: SiteAudioLyricLine[];
						status?: SiteAudioLyricsStatus;
					}>
				).detail;
				handlers.onLyrics?.(d ?? {});
			});
		}
		if (handlers.onLrcIndex) {
			bind("fm:lrc-index", (e: Event) => {
				const d = (e as CustomEvent<{ index?: number }>).detail;
				handlers.onLrcIndex?.(d ?? {});
			});
		}
		if (handlers.onError) {
			bind("fm:error", (e: Event) => {
				const d = (e as CustomEvent<{ message?: string }>).detail;
				handlers.onError?.(d ?? {});
			});
		}

		return () => {
			for (const off of cleanups) off();
		};
	},

	togglePlay(): void {
		ensureEngineThen((e) => e.togglePlay?.());
	},

	pause(): boolean {
		return pauseSiteMusic();
	},

	stop(): boolean {
		const engine = getRawEngine();
		if (engine?.stop) {
			return Boolean(engine.stop());
		}
		return pauseSiteMusic();
	},

	pauseSiteMusic,

	restoreMediaSession(): void {
		getRawEngine()?.restoreMediaSession?.();
	},

	playNext(): void {
		ensureEngineThen((e) => e.playNext?.());
	},

	playPrev(): void {
		ensureEngineThen((e) => e.playPrev?.());
	},

	cyclePlayMode(): void {
		ensureEngineThen((e) => e.cyclePlayMode?.());
	},

	setVolume(val: number): void {
		const clamped = Math.max(0, Math.min(1, val));
		ensureEngineThen((e) => e.setVolume?.(clamped));
	},

	toggleMute(): void {
		ensureEngineThen((e) => e.toggleMute?.());
	},

	seek(fraction: number): void {
		const clamped = Math.max(0, Math.min(1, fraction));
		ensureEngineThen((e) => e.seek?.(clamped));
	},

	seekFraction(fraction: number): void {
		this.seek(fraction);
	},

	seekToTime(seconds: number): void {
		const safeSec = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
		ensureEngineThen((e) => e.seekToTime?.(safeSec));
	},

	playTrackByIndex(index: number): void {
		ensureEngineThen((e) => e.playTrackByIndex?.(index));
	},

	loadTrack(index: number, autoPlay = true): void {
		ensureEngineThen((e) => {
			if (typeof e.loadTrack === "function") {
				e.loadTrack(index, autoPlay);
			} else {
				e.playTrackByIndex?.(index);
			}
		});
	},

	playTrackEnsure(index: number): void {
		ensureEngineThen((e) => {
			const st = e.getState?.();
			if (st && st.currentIndex === index && st.isPlaying) {
				return;
			}
			if (typeof e.loadTrack === "function") {
				e.loadTrack(index, true);
			} else {
				e.playTrackByIndex?.(index);
			}
		});
	},
};

const GLOBAL_SITE_AUDIO_FOCUS_REGISTERED_KEY = Symbol.for(
	"lengxi.siteAudioFocusRegistered.v1",
);

/** 将公共音频服务挂载至浏览器全局，并在三源音频焦点协调器登记 "site-music" 参与者 */
export function installSiteAudioServiceGlobal(): void {
	if (!isRealBrowserRuntime()) return;
	(
		window as Window & { __lengxiAudioService?: SiteAudioService }
	).__lengxiAudioService = siteAudioService;
	const g = globalThis as unknown as Record<symbol, boolean | undefined>;
	if (!g[GLOBAL_SITE_AUDIO_FOCUS_REGISTERED_KEY]) {
		g[GLOBAL_SITE_AUDIO_FOCUS_REGISTERED_KEY] = true;
		registerAudioFocusSource("site-music", {
			pause: () => {
				pauseSiteMusic();
			},
			restoreMediaSession: () => {
				getRawEngine()?.restoreMediaSession?.();
			},
		});
	}
}
