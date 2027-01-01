import { isRealBrowserRuntime } from "./selectionStore";

export type AudioSourceId = "site-music" | "chat-room" | "chat-private";

export interface SiteMusicControlApi {
	togglePlay?: () => void;
	pause?: () => boolean;
	stop?: () => boolean;
	restoreMediaSession?: () => void;
	playNext?: () => void;
	playPrev?: () => void;
	getState?: () => { isPlaying?: boolean };
}

export interface AudioFocusParticipant {
	pause: () => void;
	restoreMediaSession?: () => void;
}

export interface AudioFocusToken {
	readonly sourceId: AudioSourceId;
	readonly epoch: number;
	isCurrent: () => boolean;
	release: () => boolean;
}

export interface AudioFocusCoordinator {
	registerSource: (
		sourceId: AudioSourceId,
		participant: AudioFocusParticipant,
	) => () => void;
	acquireFocus: (sourceId: AudioSourceId) => AudioFocusToken;
	releaseFocus: (sourceId: AudioSourceId, epoch?: number) => boolean;
	isOwner: (sourceId: AudioSourceId, epoch?: number) => boolean;
	getActiveOwner: () => { sourceId: AudioSourceId; epoch: number } | null;
	resetForTests: () => void;
}

type WindowWithSiteMusic = Window & {
	__fireflyMusic?: SiteMusicControlApi;
};

export const GLOBAL_AUDIO_FOCUS_COORDINATOR_KEY: symbol = Symbol.for(
	"lengxi.audioFocusCoordinator.v1",
);

/** 获取当前文档唯一的博客音乐控制器（全站唯一 <audio>） */
export function getSiteMusicApi(): SiteMusicControlApi | null {
	if (typeof window === "undefined") return null;
	return (window as WindowWithSiteMusic).__fireflyMusic ?? null;
}

/**
 * 纯暂停博客音乐（优先调用 MusicManager.astro 暴露的纯 pause() 保留播放进度；
 * 仅在缺少 pause() 的旧版兼容桩上回退 stop()/togglePlay()）。
 */
export function pauseSiteMusic(): boolean {
	const api = getSiteMusicApi();
	if (!api) return false;
	if (typeof api.pause === "function") {
		return Boolean(api.pause());
	}
	if (typeof api.stop === "function") {
		return Boolean(api.stop());
	}
	if (typeof api.getState === "function" && api.getState()?.isPlaying) {
		api.togglePlay?.();
		return true;
	}
	return false;
}

export function toggleSiteMusic(): void {
	getSiteMusicApi()?.togglePlay?.();
}

/**
 * 纯三源音频焦点协调器工厂（零 DOM 依赖，可离线单测）：
 * - 统一仲裁 `"site-music"`、`"chat-room"`、`"chat-private"` 三路音源；
 * - 任意音源 `acquireFocus(sourceId)` 均递增单调 `epoch` 并暂停其他已登记音源；
 * - `releaseFocus(sourceId, epoch)` 严格校验持有者与世代，过期/非持有者迟到释放为安全空操作；
 * - 聊天音源合法释放后，仅以 paused 态归还博客 MediaSession 元数据与控制器，绝不自动播声。
 */
export function createAudioFocusCoordinator(deps?: {
	fallbackPauseSiteMusic?: () => void;
	fallbackRestoreSiteMediaSession?: () => void;
}): AudioFocusCoordinator {
	const participants = new Map<AudioSourceId, AudioFocusParticipant>();
	let activeOwner: { sourceId: AudioSourceId; epoch: number } | null = null;
	let nextEpoch = 0;

	const isOwner = (sourceId: AudioSourceId, epoch?: number): boolean => {
		if (!activeOwner || activeOwner.sourceId !== sourceId) return false;
		if (epoch !== undefined && activeOwner.epoch !== epoch) return false;
		return true;
	};

	const releaseFocus = (sourceId: AudioSourceId, epoch?: number): boolean => {
		if (!isOwner(sourceId, epoch)) return false;
		activeOwner = null;
		if (sourceId !== "site-music") {
			const siteParticipant = participants.get("site-music");
			if (siteParticipant?.restoreMediaSession) {
				try {
					siteParticipant.restoreMediaSession();
				} catch {}
			} else if (deps?.fallbackRestoreSiteMediaSession) {
				try {
					deps.fallbackRestoreSiteMediaSession();
				} catch {}
			}
		}
		return true;
	};

	return {
		registerSource(
			sourceId: AudioSourceId,
			participant: AudioFocusParticipant,
		): () => void {
			participants.set(sourceId, participant);
			let unregistered = false;
			return () => {
				if (unregistered) return;
				unregistered = true;
				if (participants.get(sourceId) === participant) {
					participants.delete(sourceId);
				}
			};
		},

		acquireFocus(sourceId: AudioSourceId): AudioFocusToken {
			const epoch = ++nextEpoch;
			activeOwner = { sourceId, epoch };

			let pausedSiteViaRegistry = false;
			for (const [id, participant] of participants.entries()) {
				if (id === sourceId) continue;
				if (id === "site-music") pausedSiteViaRegistry = true;
				try {
					participant.pause();
				} catch {}
			}

			if (
				sourceId !== "site-music" &&
				!pausedSiteViaRegistry &&
				deps?.fallbackPauseSiteMusic
			) {
				try {
					deps.fallbackPauseSiteMusic();
				} catch {}
			}

			let released = false;
			return {
				sourceId,
				epoch,
				isCurrent: () => !released && isOwner(sourceId, epoch),
				release: () => {
					if (released) return false;
					released = true;
					return releaseFocus(sourceId, epoch);
				},
			};
		},

		releaseFocus,
		isOwner,

		getActiveOwner(): { sourceId: AudioSourceId; epoch: number } | null {
			return activeOwner ? { ...activeOwner } : null;
		},

		resetForTests(): void {
			participants.clear();
			activeOwner = null;
			nextEpoch = 0;
		},
	};
}

let localCoordinator: AudioFocusCoordinator | null = null;

/** 获取全站唯一三源音频焦点协调器（浏览器端挂载于 globalThis[Symbol.for(...)] 跨岛共享） */
export function getAudioFocusCoordinator(): AudioFocusCoordinator {
	const createDefault = () =>
		createAudioFocusCoordinator({
			fallbackPauseSiteMusic: () => {
				pauseSiteMusic();
			},
			fallbackRestoreSiteMediaSession: () => {
				getSiteMusicApi()?.restoreMediaSession?.();
			},
		});

	if (isRealBrowserRuntime()) {
		const g = globalThis as unknown as Record<
			symbol,
			AudioFocusCoordinator | undefined
		>;
		if (!g[GLOBAL_AUDIO_FOCUS_COORDINATOR_KEY]) {
			g[GLOBAL_AUDIO_FOCUS_COORDINATOR_KEY] = createDefault();
		}
		return g[GLOBAL_AUDIO_FOCUS_COORDINATOR_KEY];
	}
	if (!localCoordinator) {
		localCoordinator = createDefault();
	}
	return localCoordinator;
}

export function registerAudioFocusSource(
	sourceId: AudioSourceId,
	participant: AudioFocusParticipant,
): () => void {
	return getAudioFocusCoordinator().registerSource(sourceId, participant);
}

export function acquireAudioFocus(sourceId: AudioSourceId): AudioFocusToken {
	return getAudioFocusCoordinator().acquireFocus(sourceId);
}

export function releaseAudioFocus(
	sourceId: AudioSourceId,
	epoch?: number,
): boolean {
	return getAudioFocusCoordinator().releaseFocus(sourceId, epoch);
}

export function isAudioFocusOwner(
	sourceId: AudioSourceId,
	epoch?: number,
): boolean {
	return getAudioFocusCoordinator().isOwner(sourceId, epoch);
}
