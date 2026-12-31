import {
	type SiteAudioLyricLine,
	type SiteAudioLyricsStatus,
	siteAudioService,
} from "@/services/audioService";
import type { MacaronTrack } from "./types";

export type FireflyLrcLine = SiteAudioLyricLine;
export type LyricsLoadStatus = SiteAudioLyricsStatus;

export interface MusicBridgeSnapshot {
	playlist: MacaronTrack[];
	currentIndex: number;
	isPlaying: boolean;
	playMode: number; // 0: list, 1: one, 2: random
	volume: number; // 0..1
	isMuted: boolean;
	currentTime: number;
	duration: number;
	currentTimeStr: string;
	durationStr: string;
	progress: number; // 0..100
	lyrics: FireflyLrcLine[];
	lyricsStatus: LyricsLoadStatus;
	currentLrcIndex: number;
	currentLyric: string;
	ready: boolean;
	error: string | null;
}

export interface MusicBridge {
	readonly state: MusicBridgeSnapshot;
	mount: () => () => void;
	togglePlay: () => void;
	playNext: () => void;
	playPrev: () => void;
	cyclePlayMode: () => void;
	setVolume: (val: number) => void;
	toggleMute: () => void;
	seek: (pct: number) => void;
	seekToTime: (seconds: number) => void;
	playTrack: (index: number) => void;
	playTrackEnsure: (index: number) => void;
}

export function createMusicBridge(initialTracks: MacaronTrack[]): MusicBridge {
	const state = $state<MusicBridgeSnapshot>({
		playlist: initialTracks,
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
		lyricsStatus: "none",
		currentLrcIndex: -1,
		currentLyric: "",
		ready: false,
		error: null,
	});

	let seekLockUntil = 0;
	let pendingSeekUnsub: (() => void) | null = null;
	let pendingSeekTimer: ReturnType<typeof setTimeout> | null = null;

	function clearPendingSeek() {
		if (pendingSeekUnsub) {
			pendingSeekUnsub();
			pendingSeekUnsub = null;
		}
		if (pendingSeekTimer) {
			clearTimeout(pendingSeekTimer);
			pendingSeekTimer = null;
		}
	}

	function formatTimeSec(sec: number): string {
		if (!sec || !Number.isFinite(sec) || sec < 0) return "0:00";
		const m = Math.floor(sec / 60);
		const s = Math.floor(sec % 60);
		return `${m}:${s < 10 ? "0" : ""}${s}`;
	}

	function updateCurrentLyricText() {
		if (state.currentLrcIndex >= 0 && state.lyrics[state.currentLrcIndex]) {
			state.currentLyric = state.lyrics[state.currentLrcIndex].text;
		} else if (state.lyrics.length > 0) {
			state.currentLyric = state.lyrics[0].text;
		} else {
			state.currentLyric = "";
		}
	}

	function syncFromService(preserveLoadingLyrics = false) {
		if (!siteAudioService.isAvailable()) return;
		const s = siteAudioService.getSnapshot(initialTracks);
		if (s.playlist.length > 0) {
			state.playlist = s.playlist;
		}
		state.currentIndex = s.currentIndex;
		state.isPlaying = s.isPlaying;
		state.playMode = s.playMode;
		state.volume = s.volume;
		state.isMuted = s.isMuted;
		state.currentTime = s.currentTime;
		state.duration = s.duration;
		state.currentTimeStr = s.currentTimeStr;
		state.durationStr = s.durationStr;
		state.progress = s.progress;
		state.lyrics = s.lyrics;
		if (state.lyrics.length > 0) {
			state.lyricsStatus = "loaded";
		} else if (!preserveLoadingLyrics || state.lyricsStatus !== "loading") {
			const trackHasLrc = Boolean(state.playlist[state.currentIndex]?.lrc);
			state.lyricsStatus =
				preserveLoadingLyrics && trackHasLrc ? "loading" : "none";
		}
		state.currentLrcIndex = s.currentLrcIndex;
		state.ready = s.initialized;
		state.error = s.error;
		updateCurrentLyricText();
	}

	function mount(): () => void {
		if (typeof window === "undefined") return () => {};

		const unsubscribe = siteAudioService.subscribe({
			onInit() {
				syncFromService(true);
			},
			onTrack(d) {
				if (typeof d.index === "number") {
					state.currentIndex = d.index;
				}
				state.progress = 0;
				state.currentTime = 0;
				state.currentTimeStr = "0:00";
				state.duration = 0;
				state.durationStr = "0:00";
				state.currentLrcIndex = -1;
				state.error = null;
				if ((d.hasLyrics || d.track?.lrc) && state.lyrics.length === 0) {
					state.lyricsStatus = "loading";
				}
				syncFromService(true);
			},
			onPlayState(d) {
				if (typeof d.isPlaying === "boolean") {
					state.isPlaying = d.isPlaying;
				} else {
					syncFromService();
				}
			},
			onTime(d) {
				if (typeof d.duration === "number" && Number.isFinite(d.duration)) {
					state.duration = d.duration;
				}
				if (d.durationStr) state.durationStr = d.durationStr;
				if (Date.now() < seekLockUntil) return;
				if (
					typeof d.currentTime === "number" &&
					Number.isFinite(d.currentTime)
				) {
					state.currentTime = d.currentTime;
				}
				if (typeof d.progress === "number" && Number.isFinite(d.progress)) {
					state.progress = d.progress;
				}
				if (d.currentTimeStr) state.currentTimeStr = d.currentTimeStr;
				if (typeof d.lrcIndex === "number") {
					state.currentLrcIndex = d.lrcIndex;
					updateCurrentLyricText();
				}
			},
			onVolume(d) {
				if (typeof d.volume === "number" && Number.isFinite(d.volume)) {
					state.volume = d.volume;
				}
				if (typeof d.isMuted === "boolean") {
					state.isMuted = d.isMuted;
				}
			},
			onMode(d) {
				if (typeof d.playMode === "number") state.playMode = d.playMode;
			},
			onLyrics(d) {
				state.lyrics = d.lyrics || [];
				state.lyricsStatus =
					d.status || (state.lyrics.length > 0 ? "loaded" : "none");
				state.currentLrcIndex = -1;
				updateCurrentLyricText();
			},
			onLrcIndex(d) {
				const idx = typeof d.index === "number" ? d.index : -1;
				state.currentLrcIndex = idx;
				updateCurrentLyricText();
			},
			onError(d) {
				state.error = d.message || "播放失败";
			},
		});

		// 订阅注册完毕后再初始化或同步，避免错过早期歌词事件
		if (siteAudioService.isAvailable()) {
			const snap = siteAudioService.getSnapshot(initialTracks);
			if (!snap.initialized) {
				void siteAudioService.ensureInitialized().then(() => {
					syncFromService(true);
				});
			} else {
				syncFromService(true);
			}
		}

		return () => {
			clearPendingSeek();
			unsubscribe();
		};
	}

	return {
		get state() {
			return state;
		},
		mount,
		togglePlay() {
			siteAudioService.togglePlay();
		},
		playNext() {
			siteAudioService.playNext();
		},
		playPrev() {
			siteAudioService.playPrev();
		},
		cyclePlayMode() {
			siteAudioService.cyclePlayMode();
		},
		setVolume(val: number) {
			const clamped = Math.max(0, Math.min(1, val));
			state.volume = clamped;
			state.isMuted = false;
			siteAudioService.setVolume(clamped);
		},
		toggleMute() {
			siteAudioService.toggleMute();
		},
		seek(pct: number) {
			const snap = siteAudioService.getSnapshot(initialTracks);
			const dur = snap.duration || state.duration;
			// 音频尚未加载出有效时长时不制造假进度条
			if (!dur || !Number.isFinite(dur) || dur <= 0) return;
			const clamped = Math.max(0, Math.min(100, pct));
			const targetSec = (clamped / 100) * dur;
			seekLockUntil = Date.now() + 350;
			state.progress = clamped;
			state.currentTime = targetSec;
			state.currentTimeStr = formatTimeSec(targetSec);
			siteAudioService.seekFraction(clamped / 100);
		},
		seekToTime(seconds: number) {
			const snap = siteAudioService.getSnapshot(initialTracks);
			const dur = snap.duration || state.duration;
			if (!dur || !Number.isFinite(dur) || dur <= 0) {
				// 若尚未加载音频元数据，仅在未播放时启动播放，并经 siteAudioService 监听时长就绪后跳至目标歌词时间
				clearPendingSeek();
				void siteAudioService.ensureInitialized().then((ok) => {
					if (!ok) return;
					syncFromService();
					const current = siteAudioService.getSnapshot(initialTracks);
					if (!current.isPlaying) {
						siteAudioService.togglePlay();
					}
					pendingSeekUnsub = siteAudioService.subscribe({
						onTime(d) {
							const readyDur =
								d.duration ||
								siteAudioService.getSnapshot(initialTracks).duration;
							if (readyDur && Number.isFinite(readyDur) && readyDur > 0) {
								clearPendingSeek();
								siteAudioService.seekToTime(
									Math.max(0, Math.min(readyDur, seconds)),
								);
							}
						},
					});
					pendingSeekTimer = setTimeout(clearPendingSeek, 6000);
				});
				return;
			}
			const clampedSec = Math.max(0, Math.min(dur, seconds));
			seekLockUntil = Date.now() + 350;
			state.currentTime = clampedSec;
			state.currentTimeStr = formatTimeSec(clampedSec);
			state.progress = (clampedSec / dur) * 100;
			siteAudioService.seekToTime(clampedSec);
		},
		playTrack(index: number) {
			siteAudioService.playTrackByIndex(index);
		},
		playTrackEnsure(index: number) {
			siteAudioService.playTrackEnsure(index);
		},
	};
}
