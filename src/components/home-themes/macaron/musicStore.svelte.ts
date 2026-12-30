import type { MacaronTrack } from "./types";

interface FireflyTrack {
	name: string;
	artist: string;
	url: string;
	pic?: string;
	lrc?: string;
}

export interface FireflyLrcLine {
	time: number;
	text: string;
}

export type LyricsLoadStatus = "none" | "loading" | "loaded" | "failed";

interface FireflyMusicState {
	playlist: FireflyTrack[];
	currentIndex: number;
	track: FireflyTrack | null;
	isPlaying: boolean;
	playMode: number;
	volume: number;
	isMuted: boolean;
	currentTime: number;
	duration: number;
	progress: number;
	currentTimeStr: string;
	durationStr: string;
	lyrics: FireflyLrcLine[];
	currentLrcIndex: number;
	initialized: boolean;
	error: string | null;
}

interface FireflyMusicAPI {
	init: () => Promise<void>;
	getState: () => FireflyMusicState;
	togglePlay: () => void;
	playNext: () => void;
	playPrev: () => void;
	cyclePlayMode: () => void;
	setVolume: (val: number) => void;
	toggleMute: () => void;
	seek: (fraction: number) => void;
	seekToTime: (seconds: number) => void;
	playTrackByIndex: (idx: number) => void;
	loadTrack?: (idx: number, autoPlay?: boolean) => void;
}

type WindowWithMusic = Window & {
	__fireflyMusic?: FireflyMusicAPI;
};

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
	let state = $state<MusicBridgeSnapshot>({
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

	function formatTimeSec(sec: number): string {
		if (!sec || !Number.isFinite(sec) || sec < 0) return "0:00";
		const m = Math.floor(sec / 60);
		const s = Math.floor(sec % 60);
		return `${m}:${s < 10 ? "0" : ""}${s}`;
	}

	function getApi(): FireflyMusicAPI | undefined {
		if (typeof window === "undefined") return undefined;
		return (window as WindowWithMusic).__fireflyMusic;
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

	function syncFromApi(preserveLoadingLyrics = false) {
		const api = getApi();
		if (!api) return;
		const s = api.getState();
		if (s.playlist && s.playlist.length > 0) {
			state.playlist = s.playlist.map((item, i) => ({
				name: item.name,
				artist: item.artist,
				url: item.url,
				cover:
					item.pic || initialTracks[i]?.cover || "/assets/images/avatar.webp",
				lrc: item.lrc,
			}));
		}
		state.currentIndex = s.currentIndex ?? 0;
		state.isPlaying = Boolean(s.isPlaying);
		state.playMode = s.playMode ?? 0;
		state.volume = Number.isFinite(s.volume) ? s.volume : 0.7;
		state.isMuted = Boolean(s.isMuted);
		state.currentTime = Number.isFinite(s.currentTime) ? s.currentTime : 0;
		state.duration = Number.isFinite(s.duration) ? s.duration : 0;
		state.currentTimeStr = s.currentTimeStr || "0:00";
		state.durationStr = s.durationStr || "0:00";
		state.progress = Number.isFinite(s.progress) ? s.progress : 0;
		state.lyrics = s.lyrics || [];
		if (state.lyrics.length > 0) {
			state.lyricsStatus = "loaded";
		} else if (!preserveLoadingLyrics || state.lyricsStatus !== "loading") {
			const trackHasLrc = Boolean(state.playlist[state.currentIndex]?.lrc);
			state.lyricsStatus =
				preserveLoadingLyrics && trackHasLrc ? "loading" : "none";
		}
		state.currentLrcIndex =
			typeof s.currentLrcIndex === "number" ? s.currentLrcIndex : -1;
		state.ready = Boolean(s.initialized);
		state.error = s.error ?? null;
		updateCurrentLyricText();
	}

	function mount(): () => void {
		if (typeof window === "undefined") return () => {};

		const onInit = () => syncFromApi(true);

		const onTrack = (e: Event) => {
			const d = (e as CustomEvent<{ index?: number; track?: FireflyTrack }>)
				.detail;
			if (typeof d?.index === "number") {
				state.currentIndex = d.index;
			}
			state.progress = 0;
			state.currentTime = 0;
			state.currentTimeStr = "0:00";
			state.duration = 0;
			state.durationStr = "0:00";
			state.currentLrcIndex = -1;
			state.error = null;
			if (d?.track?.lrc && state.lyrics.length === 0) {
				state.lyricsStatus = "loading";
			}
			syncFromApi(true);
		};

		const onPlayState = (e: Event) => {
			const d = (e as CustomEvent<{ isPlaying?: boolean }>).detail;
			if (typeof d?.isPlaying === "boolean") {
				state.isPlaying = d.isPlaying;
			} else {
				syncFromApi();
			}
		};

		const onTime = (e: Event) => {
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
			if (typeof d?.duration === "number" && Number.isFinite(d.duration)) {
				state.duration = d.duration;
			}
			if (d?.durationStr) state.durationStr = d.durationStr;
			if (Date.now() < seekLockUntil) return;
			if (
				typeof d?.currentTime === "number" &&
				Number.isFinite(d.currentTime)
			) {
				state.currentTime = d.currentTime;
			}
			if (typeof d?.progress === "number" && Number.isFinite(d.progress)) {
				state.progress = d.progress;
			}
			if (d?.currentTimeStr) state.currentTimeStr = d.currentTimeStr;
			if (typeof d?.lrcIndex === "number") {
				state.currentLrcIndex = d.lrcIndex;
				updateCurrentLyricText();
			}
		};

		const onVolume = (e: Event) => {
			const d = (e as CustomEvent<{ volume?: number; isMuted?: boolean }>)
				.detail;
			if (typeof d?.volume === "number" && Number.isFinite(d.volume)) {
				state.volume = d.volume;
			}
			if (typeof d?.isMuted === "boolean") {
				state.isMuted = d.isMuted;
			}
		};

		const onMode = (e: Event) => {
			const d = (e as CustomEvent<{ playMode?: number }>).detail;
			if (typeof d?.playMode === "number") state.playMode = d.playMode;
		};

		const onLyrics = (e: Event) => {
			const d = (
				e as CustomEvent<{
					lyrics?: FireflyLrcLine[];
					status?: LyricsLoadStatus;
				}>
			).detail;
			state.lyrics = d?.lyrics || [];
			state.lyricsStatus =
				d?.status || (state.lyrics.length > 0 ? "loaded" : "none");
			state.currentLrcIndex = -1;
			updateCurrentLyricText();
		};

		const onLrcIndex = (e: Event) => {
			const d = (e as CustomEvent<{ index?: number }>).detail;
			const idx = typeof d?.index === "number" ? d.index : -1;
			state.currentLrcIndex = idx;
			updateCurrentLyricText();
		};

		const onError = (e: Event) => {
			const d = (e as CustomEvent<{ message?: string }>).detail;
			state.error = d?.message || "播放失败";
		};

		window.addEventListener("fm:init", onInit);
		window.addEventListener("fm:track", onTrack);
		window.addEventListener("fm:play-state", onPlayState);
		window.addEventListener("fm:time", onTime);
		window.addEventListener("fm:timeupdate", onTime);
		window.addEventListener("fm:volume", onVolume);
		window.addEventListener("fm:mode", onMode);
		window.addEventListener("fm:lyrics", onLyrics);
		window.addEventListener("fm:lrc-index", onLrcIndex);
		window.addEventListener("fm:error", onError);

		// 监听器注册完毕后再初始化或同步，避免错过 fm:lyrics 等早期事件
		const api = getApi();
		if (api) {
			if (!api.getState().initialized) {
				void api.init().then(() => syncFromApi(true));
			} else {
				syncFromApi(true);
			}
		}

		return () => {
			window.removeEventListener("fm:init", onInit);
			window.removeEventListener("fm:track", onTrack);
			window.removeEventListener("fm:play-state", onPlayState);
			window.removeEventListener("fm:time", onTime);
			window.removeEventListener("fm:timeupdate", onTime);
			window.removeEventListener("fm:volume", onVolume);
			window.removeEventListener("fm:mode", onMode);
			window.removeEventListener("fm:lyrics", onLyrics);
			window.removeEventListener("fm:lrc-index", onLrcIndex);
			window.removeEventListener("fm:error", onError);
		};
	}

	function ensureAndCall(fn: (api: FireflyMusicAPI) => void) {
		const api = getApi();
		if (!api) return;
		if (!api.getState().initialized) {
			void api.init().then(() => {
				syncFromApi();
				fn(api);
			});
			return;
		}
		fn(api);
	}

	return {
		get state() {
			return state;
		},
		mount,
		togglePlay() {
			ensureAndCall((api) => api.togglePlay());
		},
		playNext() {
			ensureAndCall((api) => api.playNext());
		},
		playPrev() {
			ensureAndCall((api) => api.playPrev());
		},
		cyclePlayMode() {
			ensureAndCall((api) => api.cyclePlayMode());
		},
		setVolume(val: number) {
			const clamped = Math.max(0, Math.min(1, val));
			state.volume = clamped;
			state.isMuted = false;
			ensureAndCall((api) => api.setVolume(clamped));
		},
		toggleMute() {
			ensureAndCall((api) => api.toggleMute());
		},
		seek(pct: number) {
			const api = getApi();
			const dur = api?.getState().duration ?? state.duration;
			// 音频尚未加载出有效时长时不制造假进度条
			if (!dur || !Number.isFinite(dur) || dur <= 0) return;
			const clamped = Math.max(0, Math.min(100, pct));
			const targetSec = (clamped / 100) * dur;
			seekLockUntil = Date.now() + 350;
			state.progress = clamped;
			state.currentTime = targetSec;
			state.currentTimeStr = formatTimeSec(targetSec);
			// 原版 MusicManager.seek 接收 0..1 比例而非 0..100
			ensureAndCall((a) => a.seek(clamped / 100));
		},
		seekToTime(seconds: number) {
			const api = getApi();
			const dur = api?.getState().duration ?? state.duration;
			if (!dur || !Number.isFinite(dur) || dur <= 0) {
				// 若尚未加载音频元数据，仅在未播放时启动播放，并监听 fm:time 在元数据就绪后跳到最新点击的歌词句
				ensureAndCall((a) => {
					const st = a.getState();
					if (!st.isPlaying) {
						a.togglePlay();
					}
					const onReady = () => {
						const readyDur = a.getState().duration;
						if (readyDur && readyDur > 0) {
							window.removeEventListener("fm:time", onReady);
							a.seekToTime(Math.max(0, Math.min(readyDur, seconds)));
						}
					};
					window.addEventListener("fm:time", onReady);
					setTimeout(
						() => window.removeEventListener("fm:time", onReady),
						6000,
					);
				});
				return;
			}
			const clampedSec = Math.max(0, Math.min(dur, seconds));
			seekLockUntil = Date.now() + 350;
			state.currentTime = clampedSec;
			state.currentTimeStr = formatTimeSec(clampedSec);
			state.progress = (clampedSec / dur) * 100;
			ensureAndCall((a) => a.seekToTime(clampedSec));
		},
		playTrack(index: number) {
			ensureAndCall((api) => api.playTrackByIndex(index));
		},
		playTrackEnsure(index: number) {
			ensureAndCall((api) => {
				const st = api.getState();
				// 若当前已在播放该曲目，保持播放不反向暂停
				if (st.currentIndex === index && st.isPlaying) {
					return;
				}
				if (typeof api.loadTrack === "function") {
					api.loadTrack(index, true);
				} else {
					api.playTrackByIndex(index);
				}
			});
		},
	};
}
