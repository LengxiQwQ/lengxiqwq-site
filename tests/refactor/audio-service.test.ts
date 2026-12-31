import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	installSiteAudioServiceGlobal,
	siteAudioService,
} from "../../src/services/audioService";

describe("B4: Shared Site Audio Service Boundary", () => {
	it("safely degrades when browser audio engine is absent and wraps snapshot/commands cleanly when present", async () => {
		const prevWin = (globalThis as { window?: unknown }).window;
		try {
			delete (globalThis as { window?: unknown }).window;
			assert.equal(siteAudioService.isAvailable(), false);
			const emptySnap = siteAudioService.getSnapshot([
				{
					name: "Fallback Song",
					artist: "Tester",
					url: "/a.mp3",
					cover: "/a.webp",
				},
			]);
			assert.equal(emptySnap.playlist.length, 1);
			assert.equal(emptySnap.playlist[0]?.name, "Fallback Song");
			assert.equal(emptySnap.isPlaying, false);

			const calls: string[] = [];
			const listeners = new Map<string, Set<EventListener>>();
			const mockEngine = {
				init: async () => {
					calls.push("init");
				},
				getState: () => ({
					initialized: true,
					playlist: [
						{
							name: "Track 1",
							artist: "Artist A",
							url: "/1.mp3",
							pic: "/1.webp",
						},
					],
					currentIndex: 0,
					isPlaying: true,
					playMode: 1,
					volume: 0.65,
					isMuted: false,
					currentTime: 42,
					duration: 180,
					currentTimeStr: "0:42",
					durationStr: "3:00",
					progress: 23.3,
					lyrics: [{ time: 10, text: "hello" }],
					currentLrcIndex: 0,
					error: null,
				}),
				togglePlay: () => calls.push("togglePlay"),
				stop: () => {
					calls.push("stop");
					return true;
				},
				playNext: () => calls.push("playNext"),
				playPrev: () => calls.push("playPrev"),
				cyclePlayMode: () => calls.push("cyclePlayMode"),
				setVolume: (v: number) => calls.push(`setVolume:${v}`),
				toggleMute: () => calls.push("toggleMute"),
				seek: (f: number) => calls.push(`seek:${f}`),
				seekToTime: (s: number) => calls.push(`seekToTime:${s}`),
				playTrackByIndex: (i: number) => calls.push(`playTrack:${i}`),
				loadTrack: (i: number, auto: boolean) =>
					calls.push(`loadTrack:${i}:${auto}`),
			};

			const mockWin = {
				__fireflyMusic: mockEngine,
				addEventListener: (name: string, fn: EventListener) => {
					if (!listeners.has(name)) listeners.set(name, new Set());
					listeners.get(name)?.add(fn);
				},
				removeEventListener: (name: string, fn: EventListener) => {
					listeners.get(name)?.delete(fn);
				},
			};
			(globalThis as { window?: unknown }).window = mockWin;
			const prevDoc = (globalThis as { document?: unknown }).document;
			(globalThis as { document?: unknown }).document = {};

			try {
				assert.equal(siteAudioService.isAvailable(), true);
				const snap = siteAudioService.getSnapshot();
				assert.equal(snap.initialized, true);
				assert.equal(snap.playlist[0]?.name, "Track 1");
				assert.equal(snap.playlist[0]?.cover, "/1.webp");
				assert.equal(snap.isPlaying, true);
				assert.equal(snap.currentTime, 42);

				siteAudioService.togglePlay();
				siteAudioService.setVolume(1.5); // clamped to 1
				siteAudioService.seekFraction(0.5);
				siteAudioService.playTrackEnsure(0); // already playing index 0 -> no-op
				siteAudioService.playTrackEnsure(2); // switches to track 2
				assert.equal(siteAudioService.pauseSiteMusic(), true);

				assert.deepEqual(calls, [
					"togglePlay",
					"setVolume:1",
					"seek:0.5",
					"loadTrack:2:true",
					"stop",
				]);

				let seenPlayState: boolean | undefined;
				const unsub = siteAudioService.subscribe({
					onPlayState: (d) => {
						seenPlayState = d.isPlaying;
					},
				});
				for (const fn of listeners.get("fm:play-state") ?? []) {
					fn({ detail: { isPlaying: false } } as unknown as Event);
				}
				assert.equal(seenPlayState, false);
				unsub();
				assert.equal(listeners.get("fm:play-state")?.size ?? 0, 0);

				installSiteAudioServiceGlobal();
				assert.equal(
					(mockWin as { __lengxiAudioService?: unknown }).__lengxiAudioService,
					siteAudioService,
				);
			} finally {
				if (prevDoc === undefined) {
					delete (globalThis as { document?: unknown }).document;
				} else {
					(globalThis as { document?: unknown }).document = prevDoc;
				}
			}
		} finally {
			if (prevWin === undefined) {
				delete (globalThis as { window?: unknown }).window;
			} else {
				(globalThis as { window?: unknown }).window = prevWin;
			}
		}
	});
});
