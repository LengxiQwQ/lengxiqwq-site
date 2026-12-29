<script lang="ts">
import { onMount } from "svelte";
import MacaronIcon, { type MacaronIconName } from "./MacaronIcon.svelte";
import type { MusicBridgeSnapshot } from "./musicStore.svelte";
import { playZakkaSfx } from "./zakkaSfx";

interface Props {
	musicState: MusicBridgeSnapshot;
	onTogglePlay: () => void;
	onPrevTrack: () => void;
	onNextTrack: () => void;
	onCycleMode: () => void;
	onSeekMusic: (pct: number) => void;
	onSeekToTime: (seconds: number) => void;
	onSetVolume: (val: number) => void;
	onToggleMute: () => void;
	onSelectTrack: (idx: number) => void;
}

let {
	musicState,
	onTogglePlay,
	onPrevTrack,
	onNextTrack,
	onCycleMode,
	onSeekMusic,
	onSeekToTime,
	onSetVolume,
	onToggleMute,
	onSelectTrack,
}: Props = $props();

let lyricsOpen = $state(false);
let playlistOpen = $state(false);
let isDraggingProgress = $state(false);
let dragProgressPct = $state(0);
let isDraggingVolume = $state(false);
let isUserScrollingLyrics = false;
let userScrollTimer: ReturnType<typeof setTimeout> | null = null;
let lrcScrollEl: HTMLDivElement | null = $state(null);
let progressEl: HTMLDivElement | null = $state(null);
let volEl: HTMLDivElement | null = $state(null);

const currentTrack = $derived(
	musicState.playlist[musicState.currentIndex] ?? musicState.playlist[0],
);

const displayProgress = $derived(
	isDraggingProgress ? dragProgressPct : musicState.progress,
);

const displayCurrentTime = $derived.by(() => {
	if (!isDraggingProgress || !musicState.duration) {
		return musicState.currentTimeStr;
	}
	const sec = (dragProgressPct / 100) * musicState.duration;
	const m = Math.floor(sec / 60);
	const s = Math.floor(sec % 60);
	return `${m}:${s < 10 ? "0" : ""}${s}`;
});

const volumePct = $derived(
	musicState.isMuted ? 0 : Math.round(musicState.volume * 100),
);

const playModeIcon = $derived<MacaronIconName>(
	musicState.playMode === 1
		? "repeat-one"
		: musicState.playMode === 2
			? "shuffle"
			: "repeat",
);

const trackCounter = $derived(
	`${String(musicState.currentIndex + 1).padStart(2, "0")} / ${String(Math.max(1, musicState.playlist.length)).padStart(2, "0")}`,
);

const playModeLabel = $derived(
	musicState.playMode === 1
		? "单曲循环"
		: musicState.playMode === 2
			? "随机播放"
			: "列表循环",
);

function splitBilingualLine(text: string): { orig: string; trans: string } {
	const match = text.match(/^(.*?)\s*[(（](.+?)[)）]\s*$/);
	if (match?.[1] && match[2]) {
		return { orig: match[1].trim(), trans: match[2].trim() };
	}
	return { orig: text, trans: "" };
}

function toggleLyricsDrawer() {
	playZakkaSfx("paper");
	if (!lyricsOpen) {
		playlistOpen = false;
		lyricsOpen = true;
	} else {
		lyricsOpen = false;
	}
}

function togglePlaylistDrawer() {
	playZakkaSfx("paper");
	if (!playlistOpen) {
		lyricsOpen = false;
		playlistOpen = true;
	} else {
		playlistOpen = false;
	}
}

function handlePlayClick() {
	onTogglePlay();
}

$effect(() => {
	if (!musicState.isPlaying || typeof window === "undefined") return;
	const w = window as Window & { __fireflyHasAutoOpenedLyrics?: boolean };
	if (!w.__fireflyHasAutoOpenedLyrics) {
		w.__fireflyHasAutoOpenedLyrics = true;
		playlistOpen = false;
		lyricsOpen = true;
	}
});

$effect(() => {
	musicState.currentIndex;
	if (lrcScrollEl) {
		lrcScrollEl.scrollTop = 0;
	}
});

function calcPct(el: HTMLElement | null, clientX: number): number {
	if (!el) return 0;
	const rect = el.getBoundingClientRect();
	if (rect.width <= 0) return 0;
	return Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
}

function onProgressPointerDown(e: PointerEvent) {
	if (e.button !== 0 && e.pointerType === "mouse") return;
	if (!progressEl || musicState.duration <= 0) return;
	isDraggingProgress = true;
	dragProgressPct = calcPct(progressEl, e.clientX);
	try {
		progressEl.setPointerCapture(e.pointerId);
	} catch {}
}

function onProgressPointerMove(e: PointerEvent) {
	if (!isDraggingProgress || !progressEl) return;
	dragProgressPct = calcPct(progressEl, e.clientX);
}

function onProgressPointerUp(e: PointerEvent) {
	if (!isDraggingProgress) return;
	const pct = calcPct(progressEl, e.clientX);
	isDraggingProgress = false;
	try {
		if (progressEl?.hasPointerCapture(e.pointerId)) {
			progressEl.releasePointerCapture(e.pointerId);
		}
	} catch {}
	onSeekMusic(pct);
}

function onVolumePointerDown(e: PointerEvent) {
	if (e.button !== 0 && e.pointerType === "mouse") return;
	if (!volEl) return;
	isDraggingVolume = true;
	onSetVolume(calcPct(volEl, e.clientX) / 100);
	try {
		volEl.setPointerCapture(e.pointerId);
	} catch {}
}

function onVolumePointerMove(e: PointerEvent) {
	if (!isDraggingVolume || !volEl) return;
	onSetVolume(calcPct(volEl, e.clientX) / 100);
}

function onVolumePointerUp(e: PointerEvent) {
	if (!isDraggingVolume) return;
	isDraggingVolume = false;
	try {
		if (volEl?.hasPointerCapture(e.pointerId)) {
			volEl.releasePointerCapture(e.pointerId);
		}
	} catch {}
}

function handleLyricsUserScroll() {
	isUserScrollingLyrics = true;
	if (userScrollTimer) clearTimeout(userScrollTimer);
	userScrollTimer = setTimeout(() => {
		isUserScrollingLyrics = false;
	}, 2600);
}

$effect(() => {
	const idx = musicState.currentLrcIndex;
	const open = lyricsOpen;
	if (!open || idx < 0 || !lrcScrollEl || isUserScrollingLyrics) return;
	const activeEl = lrcScrollEl.querySelector<HTMLElement>(
		`[data-lrc-index="${idx}"]`,
	);
	if (!activeEl) return;
	const target =
		activeEl.offsetTop -
		lrcScrollEl.clientHeight / 2 +
		activeEl.offsetHeight / 2;
	lrcScrollEl.scrollTo({ top: Math.max(0, target), behavior: "smooth" });
});

onMount(() => {
	return () => {
		if (userScrollTimer) clearTimeout(userScrollTimer);
	};
});
</script>

{#if currentTrack}
	<section class="mj-music-card" aria-label="音乐播放器">
		<span class="mj-tape mj-tape-mint mj-music-tape" aria-hidden="true"></span>

		<!-- 顶栏：蕾丝薄荷糖霜音乐盒标头 + 手绘音符蝶结饰纹 + 歌词抽屉开关 -->
		<div class="mj-music-head">
			<div class="mj-cassette-head-title">
				<svg class="mj-music-bow" viewBox="0 0 22 14" width="18" height="12" aria-hidden="true">
					<path d="M11 7 C7 2.5, 2 3, 3 7 C2 11, 7 11.5, 11 7 Z" fill="var(--v01-ribbon-fill)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.25" stroke-linejoin="round" />
					<path d="M11 7 C15 2.5, 20 3, 19 7 C20 11, 15 11.5, 11 7 Z" fill="var(--v01-ribbon-fill)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.25" stroke-linejoin="round" />
					<circle cx="11" cy="7" r="2" fill="var(--v01-blossom-center)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.1" />
				</svg>
				<span class="mj-music-heading">糖纸音乐盒</span>
				<span class="mj-cassette-side-tag">SIDE A</span>
			</div>
			<button
				type="button"
				class="v01-lace-btn mj-lrc-toggle"
				class:is-open={lyricsOpen}
				aria-label={lyricsOpen ? "收起歌词" : "展开歌词"}
				aria-expanded={lyricsOpen}
				onclick={toggleLyricsDrawer}
			>
				<MacaronIcon name={lyricsOpen ? "lyrics" : "lyrics-off"} size={16} />
			</button>
		</div>

		<!-- 糖纸横线曲目标签区 -->
		<div class="mj-cassette-label">
			<div class="mj-music-title" title={currentTrack.name}>
				{musicState.error || currentTrack.name}
			</div>
			<div class="mj-music-artist-row">
				<span class="mj-music-artist" title={currentTrack.artist}>
					{currentTrack.artist}
				</span>
				<span class="mj-time-readout mj-tabular" aria-live="polite">
					{#if musicState.duration > 0 || isDraggingProgress}
						<span>{displayCurrentTime}</span>
						<span class="mj-time-slash">/</span>
						<span>{musicState.durationStr}</span>
					{:else}
						<span>{trackCounter}</span>
					{/if}
				</span>
			</div>
		</div>

		<!-- 蕾丝音乐盒唱片窗：双蕾丝小转轮 + 居中旋转唱片 -->
		<div class="mj-cassette-window">
			<span class="mj-tape-reel" class:is-spinning={musicState.isPlaying} aria-hidden="true">
				<svg viewBox="0 0 32 32" width="30" height="30">
					<circle cx="16" cy="16" r="13.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2.5 2.5" />
					<circle cx="16" cy="16" r="7.5" fill="none" stroke="currentColor" stroke-width="1.5" />
					<path d="M16 8.5v3.2M16 20.3v3.2M8.5 16h3.2M20.3 16h3.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
				</svg>
			</span>

			<div class="mj-vinyl-ring">
				<img
					src={currentTrack.cover}
					alt={`${currentTrack.name} - ${currentTrack.artist}`}
					class="mj-vinyl-cover"
					class:is-spinning={musicState.isPlaying}
					width="54"
					height="54"
					loading="lazy"
					decoding="async"
				/>
				<span class="mj-vinyl-hole" aria-hidden="true"></span>
			</div>

			<span class="mj-tape-reel" class:is-spinning={musicState.isPlaying} aria-hidden="true">
				<svg viewBox="0 0 32 32" width="30" height="30">
					<circle cx="16" cy="16" r="13.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2.5 2.5" />
					<circle cx="16" cy="16" r="7.5" fill="none" stroke="currentColor" stroke-width="1.5" />
					<path d="M16 8.5v3.2M16 20.3v3.2M8.5 16h3.2M20.3 16h3.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
				</svg>
			</span>
		</div>

		<!-- 进度条与音量行 -->
		<div class="mj-cassette-meters">
			<div class="mj-progress-row">
				<div
					bind:this={progressEl}
					class="mj-slider mj-progress-slider"
					class:is-dragging={isDraggingProgress}
					role="slider"
					tabindex="0"
					aria-label="播放进度"
					aria-valuemin={0}
					aria-valuemax={100}
					aria-valuenow={Math.round(displayProgress)}
					onpointerdown={onProgressPointerDown}
					onpointermove={onProgressPointerMove}
					onpointerup={onProgressPointerUp}
					onpointercancel={onProgressPointerUp}
					onkeydown={(e) => {
						if (e.key === "ArrowRight") {
							e.preventDefault();
							onSeekMusic(displayProgress + 5);
						} else if (e.key === "ArrowLeft") {
							e.preventDefault();
							onSeekMusic(displayProgress - 5);
						} else if (e.key === "Home") {
							e.preventDefault();
							onSeekMusic(0);
						} else if (e.key === "End") {
							e.preventDefault();
							onSeekMusic(100);
						}
					}}
				>
					<div class="mj-slider-fill" style={`width:${displayProgress}%`}></div>
					<div class="mj-slider-thumb" style={`left:${displayProgress}%`}></div>
				</div>
			</div>

			<div class="mj-vol-group">
				<button
					type="button"
					class="mj-vol-btn"
					aria-label={musicState.isMuted || volumePct === 0 ? "取消静音" : "静音"}
					onclick={onToggleMute}
				>
					<MacaronIcon
						name={musicState.isMuted || volumePct === 0 ? "volume-off" : "volume"}
						size={14}
					/>
				</button>
				<div
					bind:this={volEl}
					class="mj-slider mj-vol-slider"
					class:is-dragging={isDraggingVolume}
					role="slider"
					tabindex="0"
					aria-label="音量调节"
					aria-valuemin={0}
					aria-valuemax={100}
					aria-valuenow={volumePct}
					onpointerdown={onVolumePointerDown}
					onpointermove={onVolumePointerMove}
					onpointerup={onVolumePointerUp}
					onpointercancel={onVolumePointerUp}
					onkeydown={(e) => {
						if (e.key === "ArrowRight" || e.key === "ArrowUp") {
							e.preventDefault();
							onSetVolume(musicState.volume + 0.08);
						} else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
							e.preventDefault();
							onSetVolume(musicState.volume - 0.08);
						} else if (e.key === "Home") {
							e.preventDefault();
							onSetVolume(0);
						} else if (e.key === "End") {
							e.preventDefault();
							onSetVolume(1);
						}
					}}
				>
					<div class="mj-slider-fill" style={`width:${volumePct}%`}></div>
					<div class="mj-slider-thumb" style={`left:${volumePct}%`}></div>
				</div>
			</div>
		</div>

		<!-- 五键双层蕾丝虚线按键条 -->
		<div class="mj-controls-row">
			<button
				type="button"
				class="mj-ctrl-btn"
				class:is-active={musicState.playMode !== 0}
				aria-label={`播放模式：${playModeLabel}`}
				onclick={() => {
					playZakkaSfx("paper");
					onCycleMode();
				}}
			>
				<MacaronIcon name={playModeIcon} size={15} />
			</button>

			<button
				type="button"
				class="mj-ctrl-btn is-skip"
				aria-label="上一首"
				onclick={() => {
					playZakkaSfx("paper");
					onPrevTrack();
				}}
			>
				<MacaronIcon name="prev" size={17} />
			</button>

			<button
				type="button"
				class="v01-lace-btn mj-play-fab"
				class:is-playing={musicState.isPlaying}
				aria-label={musicState.isPlaying ? "暂停" : "播放"}
				onclick={handlePlayClick}
			>
				<MacaronIcon name={musicState.isPlaying ? "pause" : "play"} size={18} />
			</button>

			<button
				type="button"
				class="mj-ctrl-btn is-skip"
				aria-label="下一首"
				onclick={() => {
					playZakkaSfx("paper");
					onNextTrack();
				}}
			>
				<MacaronIcon name="next" size={17} />
			</button>

			<button
				type="button"
				class="mj-ctrl-btn"
				class:is-active={playlistOpen}
				aria-label={playlistOpen ? "收起播放列表" : "展开播放列表"}
				aria-expanded={playlistOpen}
				onclick={togglePlaylistDrawer}
			>
				<MacaronIcon name="list-music" size={16} />
			</button>
		</div>

		<!-- 透明无底色双语滚动歌词抽屉 -->
		<div class="mj-drawer-accordion" class:is-open={lyricsOpen}>
			<div class="mj-drawer-inner">
				<div class="mj-drawer-divider"></div>
				<div
					bind:this={lrcScrollEl}
					class="mj-lrc-viewport"
					role="listbox"
					aria-label="滚动歌词"
					onwheel={handleLyricsUserScroll}
					ontouchmove={handleLyricsUserScroll}
				>
					{#if musicState.lyricsStatus === "loading"}
						<div class="mj-lrc-placeholder">歌词加载中...</div>
					{:else if musicState.lyricsStatus === "failed"}
						<div class="mj-lrc-placeholder">歌词加载失败</div>
					{:else if musicState.lyrics.length === 0}
						<div class="mj-lrc-placeholder">暂无歌词</div>
					{:else}
						{#each musicState.lyrics as line, i (`${line.time}-${i}`)}
							{@const parts = splitBilingualLine(line.text)}
							<button
								type="button"
								class="mj-lrc-line"
								class:is-active={i === musicState.currentLrcIndex}
								data-lrc-index={i}
								role="option"
								aria-selected={i === musicState.currentLrcIndex}
								onclick={() => onSeekToTime(line.time)}
							>
								<span class="mj-lrc-orig">{parts.orig}</span>
								{#if parts.trans}
									<span class="mj-lrc-trans">{parts.trans}</span>
								{/if}
							</button>
						{/each}
					{/if}
				</div>
			</div>
		</div>

		<!-- 播放列表手风琴抽屉 -->
		<div class="mj-drawer-accordion" class:is-open={playlistOpen}>
			<div class="mj-drawer-inner">
				<div class="mj-drawer-divider"></div>
				<div class="mj-playlist-viewport" role="listbox" aria-label="播放列表">
					{#each musicState.playlist as song, i (song.url)}
						{@const isCurrent = i === musicState.currentIndex}
						<button
							type="button"
							class="mj-pl-item"
							class:is-current={isCurrent}
							role="option"
							aria-selected={isCurrent}
							onclick={() => onSelectTrack(i)}
						>
							<div class="mj-pl-cover-wrap">
								<img src={song.cover} alt={song.name} width="34" height="34" loading="lazy" decoding="async" />
								{#if isCurrent}
									<div class="mj-pl-overlay" aria-hidden="true">
										{#if musicState.isPlaying}
											<span class="mj-pl-eq"><i></i><i></i><i></i></span>
										{:else}
											<MacaronIcon name="play" size={13} />
										{/if}
									</div>
								{/if}
							</div>
							<div class="mj-pl-meta">
								<div class="mj-pl-title">{song.name}</div>
								<div class="mj-pl-artist">{song.artist}</div>
							</div>
						</button>
					{/each}
				</div>
			</div>
		</div>
	</section>
{/if}

<style>
	/* 清爽奶油音乐盒（非粉色主题卡：去掉强行双层虚线花边，回归干净文具盒边框） */
	.mj-music-card {
		position: relative;
		padding: 1.04rem 0.94rem 0.92rem;
		border-radius: 14px;
		border: 1px solid var(--mj-border);
		background-color: var(--mj-paper);
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
		box-shadow: var(--mj-shadow-paper);
	}

	.mj-music-card:hover {
		border-color: color-mix(in srgb, var(--mj-mint) 55%, var(--mj-border-strong));
	}

	.mj-music-tape {
		top: -10px;
		left: 50%;
		transform: translateX(-50%);
		width: 66px;
		height: 17px;
	}

	.mj-music-head {
		position: relative;
		z-index: 1;
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 0.62rem;
		padding-bottom: 0.44rem;
		border-bottom: 1px solid color-mix(in srgb, var(--mj-border) 82%, transparent);
	}

	.mj-cassette-head-title {
		display: inline-flex;
		align-items: center;
		gap: 0.38rem;
	}

	.mj-music-bow {
		display: block;
		flex-shrink: 0;
	}

	.mj-cassette-side-tag {
		padding: 0.06rem 0.36rem;
		border-radius: 999px;
		border: 1px dashed var(--mj-mint);
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe-mint);
		color: var(--mj-mint-ink);
		font-family: var(--mj-font-mono);
		font-size: 0.56rem;
		font-weight: 800;
		letter-spacing: 0.05em;
	}

	.mj-music-heading {
		font-family: var(--mj-font-display);
		font-size: 0.88rem;
		font-weight: 700;
		color: var(--mj-ink);
	}

	.mj-lrc-toggle {
		width: 1.92rem;
		height: 1.92rem;
		border-radius: 999px;
		color: var(--mj-ink-3);
	}

	/* 干净奶油磁带贴纸条 */
	.mj-cassette-label {
		position: relative;
		z-index: 1;
		padding: 0.42rem 0.6rem 0.38rem;
		margin-bottom: 0.58rem;
		border-radius: 9px;
		border: 1px solid color-mix(in srgb, var(--mj-border) 88%, transparent);
		background-color: color-mix(in srgb, var(--mj-paper-warm) 55%, var(--mj-paper));
		background-image: repeating-linear-gradient(
			to bottom,
			transparent 0,
			transparent 19px,
			var(--mj-grid-line) 19px,
			var(--mj-grid-line) 20px
		);
	}

	.mj-music-title {
		font-family: var(--mj-font-display);
		font-size: 0.9rem;
		font-weight: 700;
		color: var(--mj-ink);
		line-height: 20px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.mj-music-artist-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.45rem;
		line-height: 20px;
	}

	.mj-music-artist {
		font-size: 0.72rem;
		font-weight: 500;
		color: var(--mj-ink-3);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	/* 清爽卡带转轮观察窗 */
	.mj-cassette-window {
		position: relative;
		z-index: 1;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.45rem;
		padding: 0.48rem 0.72rem;
		margin-bottom: 0.56rem;
		border-radius: 12px;
		border: 1px solid color-mix(in srgb, var(--mj-mint) 36%, var(--mj-border));
		background-color: color-mix(in srgb, var(--mj-mint-tint) 58%, var(--mj-paper));
		box-shadow: inset 0 2px 5px rgba(72, 48, 36, 0.05);
	}

	.mj-tape-reel {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 32px;
		color: var(--mj-mint-ink);
		opacity: 0.72;
		flex-shrink: 0;
		animation: mjVinylSpin 4.2s linear infinite;
		animation-play-state: paused;
	}

	.mj-tape-reel.is-spinning {
		color: var(--mj-accent-ink);
		opacity: 1;
		animation-play-state: running;
	}

	.mj-vinyl-ring {
		position: relative;
		width: 56px;
		height: 56px;
		border-radius: 999px;
		padding: 3px;
		background: var(--mj-paper);
		border: 2px dotted var(--mj-accent);
		box-shadow: 0 0 0 2px var(--mj-paper), var(--mj-shadow-sm);
		flex-shrink: 0;
		overflow: hidden;
	}

	.mj-vinyl-cover {
		width: 100%;
		height: 100%;
		border-radius: 999px;
		object-fit: cover;
		display: block;
		border: 1px solid color-mix(in srgb, var(--mj-border-strong) 70%, transparent);
		animation: mjVinylSpin 12s linear infinite;
		animation-play-state: paused;
	}

	.mj-vinyl-cover.is-spinning {
		animation-play-state: running;
	}

	.mj-vinyl-hole {
		position: absolute;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		width: 10px;
		height: 10px;
		border-radius: 999px;
		background: var(--mj-paper);
		border: 1.5px dotted var(--mj-accent);
		pointer-events: none;
	}

	@keyframes mjVinylSpin {
		from { transform: rotate(0deg); }
		to { transform: rotate(360deg); }
	}

	.mj-time-readout {
		display: inline-flex;
		align-items: center;
		gap: 0.16rem;
		font-family: var(--mj-font-mono);
		font-size: 0.65rem;
		color: var(--mj-ink-3);
		flex-shrink: 0;
	}

	.mj-time-slash { opacity: 0.5; }

	.mj-cassette-meters {
		position: relative;
		z-index: 1;
		display: flex;
		align-items: center;
		gap: 0.55rem;
		margin-bottom: 0.56rem;
	}

	.mj-vol-group {
		display: inline-flex;
		align-items: center;
		gap: 0.24rem;
		flex-shrink: 0;
	}

	.mj-vol-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0.12rem;
		border: none;
		border-radius: 5px;
		background: transparent;
		color: var(--mj-ink-3);
		cursor: pointer;
		transition: color 0.15s ease;
	}

	.mj-vol-btn:hover { color: var(--mj-accent-ink); }

	.mj-slider {
		position: relative;
		height: 5px;
		border-radius: 999px;
		background: var(--mj-paper-inset);
		border: 1px dashed var(--v01-lace-inner);
		cursor: pointer;
		touch-action: none;
	}

	.mj-slider::before {
		content: "";
		position: absolute;
		top: -8px;
		bottom: -8px;
		left: 0;
		right: 0;
	}

	.mj-vol-slider { width: 48px; }

	.mj-progress-row {
		flex: 1;
		min-width: 0;
		padding: 0.1rem 0;
	}

	.mj-progress-slider {
		width: 100%;
		height: 6px;
	}

	.mj-slider-fill {
		position: absolute;
		left: 0;
		top: 0;
		bottom: 0;
		border-radius: 999px;
		background: var(--mj-accent);
		pointer-events: none;
	}

	.mj-slider-thumb {
		position: absolute;
		top: 50%;
		width: 12px;
		height: 12px;
		border-radius: 999px;
		background: var(--mj-accent);
		border: 2px solid var(--mj-paper);
		box-shadow: 0 1px 4px rgba(56, 38, 30, 0.26);
		transform: translate(-50%, -50%) scale(0);
		pointer-events: none;
		transition: transform 0.18s var(--v01-spring);
	}

	.mj-slider:hover .mj-slider-thumb,
	.mj-slider.is-dragging .mj-slider-thumb,
	.mj-slider:focus-visible .mj-slider-thumb {
		transform: translate(-50%, -50%) scale(1);
	}

	/* 五键蕾丝虚线琴键条 */
	.mj-controls-row {
		position: relative;
		z-index: 1;
		display: grid;
		grid-template-columns: 1fr 1fr 1.35fr 1fr 1fr;
		gap: 0.3rem;
		padding: 0.24rem;
		border-radius: 999px;
		border: 1px dashed var(--v01-lace-inner);
		background-color: color-mix(in srgb, var(--mj-paper-warm) 55%, var(--mj-paper));
		user-select: none;
	}

	.mj-ctrl-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		height: 2.08rem;
		border-radius: 999px;
		border: 1px dashed transparent;
		background: transparent;
		color: var(--mj-ink-3);
		cursor: pointer;
		transition:
			border-color 0.15s ease,
			border-style 0.15s ease,
			color 0.15s ease,
			transform 0.22s var(--v01-spring);
	}

	.mj-ctrl-btn.is-skip { color: var(--mj-ink-2); }

	.mj-ctrl-btn:hover,
	.mj-ctrl-btn.is-active {
		border-style: dotted;
		border-color: var(--mj-accent);
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe), var(--v01-sugar-dots-dense);
		background-size: auto, 10px 10px;
		color: var(--mj-accent-ink);
		transform: scale(1.06);
	}

	.mj-ctrl-btn:active { transform: scale(0.95); }

	.mj-play-fab {
		height: 2.08rem;
		border-radius: 999px;
		color: var(--mj-accent-ink);
	}

	.mj-play-fab.is-playing {
		border-style: dotted;
		border-color: var(--mj-accent);
		background-image: var(--v01-candy-stripe);
		box-shadow: 0 2px 5px rgba(84, 58, 42, 0.08);
	}

	/* 手风琴抽屉 */
	.mj-drawer-accordion {
		position: relative;
		z-index: 1;
		display: grid;
		grid-template-rows: 0fr;
		opacity: 0;
		transition: grid-template-rows 0.3s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.25s ease;
	}

	.mj-drawer-accordion.is-open {
		grid-template-rows: 1fr;
		opacity: 1;
	}

	.mj-drawer-inner {
		overflow: hidden;
		min-height: 0;
	}

	.mj-drawer-divider {
		margin: 0.65rem 0 0.45rem;
		border-top: 1px dotted var(--v01-lace-inner);
	}

	/* 纯净透明无底色无边框滚动歌词区 */
	.mj-lrc-viewport {
		height: 196px;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.48rem;
		padding: 4.75rem 0.35rem;
		text-align: center;
		position: relative;
		scroll-behavior: smooth;
		background: transparent;
		border: none;
		scrollbar-width: thin;
		mask-image: linear-gradient(
			to bottom,
			transparent 0%,
			black 18%,
			black 82%,
			transparent 100%
		);
		-webkit-mask-image: linear-gradient(
			to bottom,
			transparent 0%,
			black 18%,
			black 82%,
			transparent 100%
		);
	}

	.mj-lrc-placeholder {
		margin: auto 0;
		font-size: 0.8rem;
		color: var(--mj-ink-3);
	}

	.mj-lrc-line {
		width: 100%;
		border: none;
		background: transparent;
		padding: 0.2rem 0.25rem;
		border-radius: 6px;
		color: var(--mj-ink-3);
		font-size: 0.8rem;
		line-height: 1.45;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.14rem;
		cursor: pointer;
		transition: color 0.2s ease, transform 0.22s ease, opacity 0.2s ease;
	}

	.mj-lrc-line:hover { color: var(--mj-accent-ink); }

	.mj-lrc-line.is-active {
		color: var(--mj-accent-ink);
		font-size: 0.9rem;
		font-weight: 700;
		transform: scale(1.03);
	}

	.mj-lrc-trans {
		font-size: 0.72rem;
		font-weight: 500;
		opacity: 0.74;
	}

	.mj-lrc-line.is-active .mj-lrc-trans { opacity: 0.92; }

	/* 播放列表抽屉 */
	.mj-playlist-viewport {
		max-height: 212px;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		gap: 0.28rem;
		padding-right: 0.15rem;
	}

	.mj-pl-item {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		width: 100%;
		padding: 0.36rem 0.48rem;
		border-radius: 10px;
		border: 1px dashed transparent;
		background: transparent;
		text-align: left;
		cursor: pointer;
		transition: border-color 0.15s ease;
	}

	.mj-pl-item:hover {
		border-color: var(--v01-lace-inner);
		background-image: var(--v01-candy-stripe);
	}

	.mj-pl-item.is-current {
		border-style: dotted;
		border-color: var(--mj-accent);
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe), var(--v01-sugar-dots-dense);
		background-size: auto, 10px 10px;
	}

	.mj-pl-cover-wrap {
		position: relative;
		width: 34px;
		height: 34px;
		border-radius: 8px;
		overflow: hidden;
		border: 1px dashed var(--v01-lace-inner);
		flex-shrink: 0;
		background: var(--mj-paper-inset);
	}

	.mj-pl-cover-wrap img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}

	.mj-pl-overlay {
		position: absolute;
		inset: 0;
		background: rgba(34, 24, 30, 0.45);
		color: #fffdf9;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.mj-pl-eq {
		display: inline-flex;
		align-items: flex-end;
		gap: 2px;
		height: 12px;
	}

	.mj-pl-eq i {
		display: block;
		width: 2.5px;
		height: 100%;
		border-radius: 2px;
		background: #fffdf9;
		transform-origin: bottom;
		animation: mjEqBar 0.78s ease-in-out infinite;
	}

	.mj-pl-eq i:nth-child(2) { animation-delay: 0.18s; }
	.mj-pl-eq i:nth-child(3) { animation-delay: 0.34s; }

	.mj-pl-meta {
		flex: 1;
		min-width: 0;
	}

	.mj-pl-title {
		font-size: 0.8rem;
		font-weight: 700;
		color: var(--mj-ink);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.mj-pl-item.is-current .mj-pl-title { color: var(--mj-accent-ink); }

	.mj-pl-artist {
		font-size: 0.68rem;
		color: var(--mj-ink-3);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	@media (hover: none) {
		.mj-slider-thumb {
			transform: translate(-50%, -50%) scale(1);
		}
	}
</style>
