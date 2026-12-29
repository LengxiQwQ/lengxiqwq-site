<script lang="ts">
import { onMount } from "svelte";
import MacaronIcon, {
	type MacaronIconName,
} from "../../macaron/MacaronIcon.svelte";
import type { MusicBridgeSnapshot } from "../../macaron/musicStore.svelte";
import { playZakkaSfx } from "../../macaron/zakkaSfx";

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
	<section class="av01-music-box" class:is-playing={musicState.isPlaying} aria-label="草莓蕾丝八音盒">
		<!-- 顶部和纸糖纸胶带 -->
		<span class="mj-tape mj-tape-mint av01-mbox-tape" aria-hidden="true"></span>

		<!-- 八音盒顶檐：蕾丝花边 + 蝴蝶结标题 + 歌词开关 -->
		<div class="av01-mbox-valance">
			<div class="av01-mbox-head-title">
				<svg class="av01-mbox-bow" viewBox="0 0 24 14" width="20" height="12" aria-hidden="true">
					<path d="M12 7 C8 2, 2.5 2.8, 3.5 7 C2.5 11.2, 8 12, 12 7 Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.3" stroke-linejoin="round" />
					<path d="M12 7 C16 2, 21.5 2.8, 20.5 7 C21.5 11.2, 16 12, 12 7 Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.3" stroke-linejoin="round" />
					<circle cx="12" cy="7" r="2.1" fill="var(--av01-cream-gold)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.1" />
				</svg>
				<span class="av01-mbox-heading">草莓蕾丝八音盒</span>
			</div>
			<button
				type="button"
				class="av01-soft-btn is-ghost av01-lrc-btn"
				class:is-open={lyricsOpen}
				aria-label={lyricsOpen ? "收起歌词" : "展开歌词"}
				aria-expanded={lyricsOpen}
				onclick={toggleLyricsDrawer}
			>
				<MacaronIcon name={lyricsOpen ? "lyrics" : "lyrics-off"} size={16} />
			</button>
		</div>

		<!-- 八音盒透视窗：左侧精致音梳 + 中央蕾丝盘芯旋转封面 + 右侧旋转黄铜发条钥匙 -->
		<div class="av01-mbox-stage">
			<!-- 左侧金属音梳纹饰 -->
			<div class="av01-comb" class:is-vibrating={musicState.isPlaying} aria-hidden="true">
				<svg viewBox="0 0 34 52" width="32" height="48" fill="none">
					<rect x="2" y="5" width="7" height="42" rx="3" fill="var(--av01-paper)" stroke="var(--av01-brass-stroke)" stroke-width="1.35" />
					<line x1="9" y1="11" x2="31" y2="11" stroke="var(--av01-brass)" stroke-width="2" stroke-linecap="round" />
					<line x1="9" y1="17.5" x2="28" y2="17.5" stroke="var(--av01-brass)" stroke-width="2" stroke-linecap="round" />
					<line x1="9" y1="24" x2="25" y2="24" stroke="var(--av01-brass)" stroke-width="2" stroke-linecap="round" />
					<line x1="9" y1="30.5" x2="22" y2="30.5" stroke="var(--av01-brass)" stroke-width="2" stroke-linecap="round" />
					<line x1="9" y1="37" x2="19" y2="37" stroke="var(--av01-brass)" stroke-width="2" stroke-linecap="round" />
					<line x1="9" y1="43" x2="16" y2="43" stroke="var(--av01-brass)" stroke-width="2" stroke-linecap="round" />
					<circle cx="5.5" cy="11" r="1.3" fill="var(--av01-ribbon-stroke)" />
					<circle cx="5.5" cy="41" r="1.3" fill="var(--av01-ribbon-stroke)" />
				</svg>
			</div>

			<!-- 中央蕾丝盘芯封面 -->
			<div class="av01-doily-disc">
				<span class="av01-doily-halo" class:is-spinning={musicState.isPlaying} aria-hidden="true"></span>
				<div class="av01-disc-frame">
					<img
						src={currentTrack.cover}
						alt={`${currentTrack.name} - ${currentTrack.artist}`}
						class="av01-disc-cover"
						class:is-spinning={musicState.isPlaying}
						width="60"
						height="60"
						loading="eager"
						decoding="async"
					/>
					<span class="av01-disc-spindle" aria-hidden="true"></span>
				</div>
			</div>

			<!-- 右侧发条钥匙（播放时优雅旋转，点击可切播放/暂停） -->
			<button
				type="button"
				class="av01-wind-key"
				class:is-winding={musicState.isPlaying}
				aria-label={musicState.isPlaying ? "发条旋转中，点击暂停八音盒" : "拧动发条播放八音盒"}
				title={musicState.isPlaying ? "暂停音乐" : "拧动发条播放"}
				onclick={onTogglePlay}
			>
				<svg viewBox="0 0 38 42" width="36" height="40" fill="none">
					<!-- 蝶形发条双翼 -->
					<path
						d="M19 19 C15 9, 4 8.5, 5.5 16.5 C6.8 23, 14 22.5, 19 19 Z"
						fill="var(--av01-cream-gold)"
						fill-opacity="0.45"
						stroke="var(--av01-brass-stroke)"
						stroke-width="1.5"
						stroke-linejoin="round"
					/>
					<path
						d="M19 19 C23 9, 34 8.5, 32.5 16.5 C31.2 23, 24 22.5, 19 19 Z"
						fill="var(--av01-cream-gold)"
						fill-opacity="0.45"
						stroke="var(--av01-brass-stroke)"
						stroke-width="1.5"
						stroke-linejoin="round"
					/>
					<rect x="17" y="21" width="4" height="14" rx="2" fill="var(--av01-cream-gold)" stroke="var(--av01-brass-stroke)" stroke-width="1.4" />
					<circle cx="19" cy="19" r="3.4" fill="var(--av01-paper)" stroke="var(--av01-brass-stroke)" stroke-width="1.5" />
					<circle cx="19" cy="19" r="1.2" fill="var(--av01-ribbon-stroke)" />
				</svg>
			</button>
		</div>

		<!-- 横线糖纸曲目标签 -->
		<div class="av01-track-card">
			<div class="av01-track-title" title={currentTrack.name}>
				{musicState.error || currentTrack.name}
			</div>
			<div class="av01-track-sub">
				<span class="av01-track-artist" title={currentTrack.artist}>
					{currentTrack.artist}
				</span>
				<span class="av01-track-time mj-tabular" aria-live="polite">
					{#if musicState.duration > 0 || isDraggingProgress}
						<span>{displayCurrentTime}</span>
						<span class="av01-slash">/</span>
						<span>{musicState.durationStr}</span>
					{:else}
						<span>{trackCounter}</span>
					{/if}
				</span>
			</div>
		</div>

		<!-- 丝带针脚进度条 + 音量条 -->
		<div class="av01-meters">
			<div class="av01-progress-wrap">
				<div
					bind:this={progressEl}
					class="mj-slider av01-ribbon-slider av01-progress-slider"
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
					<div class="av01-ribbon-fill" style={`width:${displayProgress}%`}></div>
					<div class="av01-ribbon-bead" style={`left:${displayProgress}%`}></div>
				</div>
			</div>

			<div class="av01-vol-wrap">
				<button
					type="button"
					class="av01-vol-btn"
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
					class="mj-slider av01-ribbon-slider av01-vol-slider"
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
					<div class="av01-ribbon-fill" style={`width:${volumePct}%`}></div>
					<div class="av01-ribbon-bead" style={`left:${volumePct}%`}></div>
				</div>
			</div>
		</div>

		<!-- 五键蕾丝八音盒控制条 -->
		<div class="av01-controls">
			<button
				type="button"
				class="av01-ctrl-btn"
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
				class="av01-ctrl-btn"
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
				class="av01-lace-btn av01-play-medallion"
				class:is-playing={musicState.isPlaying}
				aria-label={musicState.isPlaying ? "暂停" : "播放"}
				onclick={onTogglePlay}
			>
				<MacaronIcon name={musicState.isPlaying ? "pause" : "play"} size={18} />
			</button>

			<button
				type="button"
				class="av01-ctrl-btn"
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
				class="av01-ctrl-btn"
				class:is-active={playlistOpen}
				aria-label={playlistOpen ? "收起播放列表" : "展开播放列表"}
				aria-expanded={playlistOpen}
				onclick={togglePlaylistDrawer}
			>
				<MacaronIcon name="list-music" size={16} />
			</button>
		</div>

		<!-- 透明无底色双语滚动歌词抽屉 -->
		<div class="av01-accordion" class:is-open={lyricsOpen}>
			<div class="av01-accordion-inner">
				<div class="av01-accordion-rule"></div>
				<div
					bind:this={lrcScrollEl}
					class="av01-lrc-viewport"
					role="listbox"
					tabindex="-1"
					aria-label="滚动歌词"
					onwheel={handleLyricsUserScroll}
					ontouchmove={handleLyricsUserScroll}
				>
					{#if musicState.lyricsStatus === "loading"}
						<div class="av01-lrc-placeholder">歌词加载中...</div>
					{:else if musicState.lyricsStatus === "failed"}
						<div class="av01-lrc-placeholder">歌词加载失败</div>
					{:else if musicState.lyrics.length === 0}
						<div class="av01-lrc-placeholder">暂无歌词</div>
					{:else}
						{#each musicState.lyrics as line, i (`${line.time}-${i}`)}
							{@const parts = splitBilingualLine(line.text)}
							<button
								type="button"
								class="av01-lrc-line"
								class:is-active={i === musicState.currentLrcIndex}
								data-lrc-index={i}
								role="option"
								aria-selected={i === musicState.currentLrcIndex}
								onclick={() => onSeekToTime(line.time)}
							>
								<span class="av01-lrc-orig">{parts.orig}</span>
								{#if parts.trans}
									<span class="av01-lrc-trans">{parts.trans}</span>
								{/if}
							</button>
						{/each}
					{/if}
				</div>
			</div>
		</div>

		<!-- 播放列表抽屉 -->
		<div class="av01-accordion" class:is-open={playlistOpen}>
			<div class="av01-accordion-inner">
				<div class="av01-accordion-rule"></div>
				<div class="av01-playlist-viewport" role="listbox" tabindex="-1" aria-label="播放列表">
					{#each musicState.playlist as song, i (song.url)}
						{@const isCurrent = i === musicState.currentIndex}
						<button
							type="button"
							class="av01-pl-item"
							class:is-current={isCurrent}
							role="option"
							aria-selected={isCurrent}
							onclick={() => onSelectTrack(i)}
						>
							<div class="av01-pl-cover">
								<img src={song.cover} alt={song.name} width="34" height="34" loading="lazy" decoding="async" />
								{#if isCurrent}
									<div class="av01-pl-overlay" aria-hidden="true">
										{#if musicState.isPlaying}
											<span class="av01-pl-eq"><i></i><i></i><i></i></span>
										{:else}
											<MacaronIcon name="play" size={13} />
										{/if}
									</div>
								{/if}
							</div>
							<div class="av01-pl-meta">
								<div class="av01-pl-title">{song.name}</div>
								<div class="av01-pl-artist">{song.artist}</div>
							</div>
						</button>
					{/each}
				</div>
			</div>
		</div>
	</section>
{/if}

<style>
	.av01-music-box {
		position: relative;
		padding: 1.04rem 0.94rem 0.92rem;
		border-radius: 15px;
		border: 1px solid color-mix(in srgb, var(--av01-lace-stroke) 70%, var(--mj-border));
		background-color: var(--av01-paper);
		background-image: var(--av01-cotton-grain);
		background-size: 180px 180px;
		box-shadow: var(--av01-shadow-card);
		transition: border-color 0.22s ease, box-shadow 0.24s ease;
	}

	.av01-music-box:hover {
		border-color: var(--mj-accent);
		box-shadow: var(--av01-shadow-hover);
	}

	.av01-mbox-tape {
		top: -10px;
		left: 50%;
		transform: translateX(-50%);
		width: 68px;
		height: 17px;
	}

	.av01-mbox-valance {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding-bottom: 0.46rem;
		margin-bottom: 0.62rem;
		border-bottom: 1.25px dashed var(--av01-stitch-muted);
	}

	.av01-mbox-head-title {
		display: inline-flex;
		align-items: center;
		gap: 0.36rem;
	}

	.av01-mbox-bow {
		display: block;
		flex-shrink: 0;
	}

	.av01-mbox-heading {
		font-family: var(--mj-font-display);
		font-size: 0.88rem;
		font-weight: 700;
		color: var(--mj-ink);
	}

	.av01-lrc-btn {
		width: 1.9rem;
		height: 1.9rem;
		border-radius: 999px;
		color: var(--mj-ink-3);
	}

	/* 八音盒核心机械与蕾丝窗 */
	.av01-mbox-stage {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.35rem;
		padding: 0.56rem 0.64rem;
		margin-bottom: 0.62rem;
		border-radius: 13px;
		border: 1.25px dashed color-mix(in srgb, var(--av01-ribbon-stroke) 48%, var(--mj-border));
		background-color: color-mix(in srgb, var(--av01-paper-blush) 82%, var(--av01-paper));
		background-image: var(--av01-gingham-strawberry);
		background-size: 18px 18px;
		box-shadow: inset 0 2px 6px rgba(108, 62, 74, 0.05);
	}

	.av01-comb {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		opacity: 0.88;
	}

	.av01-comb.is-vibrating {
		animation: av01CombHum 1.8s ease-in-out infinite;
	}

	@keyframes av01CombHum {
		0%, 100% { transform: translateY(0); }
		50% { transform: translateY(-1.2px); }
	}

	.av01-doily-disc {
		position: relative;
		width: 72px;
		height: 72px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
	}

	.av01-doily-halo {
		position: absolute;
		inset: 0;
		border-radius: 999px;
		border: 2px dashed var(--av01-ribbon-stroke);
		background-color: var(--av01-paper);
		box-shadow: 0 3px 10px -4px rgba(108, 62, 74, 0.2);
		animation: av01SpinSlow 16s linear infinite;
		animation-play-state: paused;
	}

	.av01-doily-halo.is-spinning {
		animation-play-state: running;
	}

	.av01-disc-frame {
		position: relative;
		z-index: 2;
		width: 60px;
		height: 60px;
		border-radius: 999px;
		overflow: hidden;
		border: 2px solid var(--av01-paper);
		box-shadow: 0 0 0 1px var(--mj-border-strong);
	}

	.av01-disc-cover {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
		animation: av01SpinSlow 11s linear infinite;
		animation-play-state: paused;
	}

	.av01-disc-cover.is-spinning {
		animation-play-state: running;
	}

	.av01-disc-spindle {
		position: absolute;
		top: 50%;
		left: 50%;
		width: 11px;
		height: 11px;
		border-radius: 999px;
		transform: translate(-50%, -50%);
		background: var(--av01-paper);
		border: 2px solid var(--av01-brass-stroke);
		box-shadow: 0 1px 2px rgba(64, 38, 46, 0.25);
	}

	/* 旋转黄铜发条钥匙 */
	.av01-wind-key {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 38px;
		height: 42px;
		padding: 0;
		border: none;
		background: transparent;
		cursor: pointer;
		flex-shrink: 0;
		transform-origin: 50% 45%;
		transition: transform 0.24s var(--av01-spring);
	}

	.av01-wind-key:hover {
		transform: rotate(22deg) scale(1.06);
	}

	.av01-wind-key.is-winding {
		animation: av01SpinSlow 4.8s linear infinite;
	}

	@keyframes av01SpinSlow {
		from { transform: rotate(0deg); }
		to { transform: rotate(360deg); }
	}

	/* 横线曲目卡 */
	.av01-track-card {
		padding: 0.42rem 0.62rem 0.38rem;
		margin-bottom: 0.56rem;
		border-radius: 9px;
		border: 1px solid var(--mj-border);
		background-color: color-mix(in srgb, var(--av01-paper-cream) 64%, var(--av01-paper));
		background-image: repeating-linear-gradient(
			to bottom,
			transparent 0,
			transparent 19px,
			var(--mj-grid-line) 19px,
			var(--mj-grid-line) 20px
		);
	}

	.av01-track-title {
		font-family: var(--mj-font-display);
		font-size: 0.89rem;
		font-weight: 700;
		color: var(--mj-ink);
		line-height: 20px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.av01-track-sub {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.45rem;
		line-height: 20px;
	}

	.av01-track-artist {
		font-size: 0.72rem;
		font-weight: 500;
		color: var(--mj-ink-3);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.av01-track-time {
		display: inline-flex;
		align-items: center;
		gap: 0.14rem;
		font-family: var(--mj-font-mono);
		font-size: 0.65rem;
		color: var(--mj-ink-3);
		flex-shrink: 0;
	}

	.av01-slash { opacity: 0.5; }

	/* 丝带进度与音量条 */
	.av01-meters {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		margin-bottom: 0.6rem;
	}

	.av01-progress-wrap {
		flex: 1;
		min-width: 0;
		padding: 0.12rem 0;
	}

	.av01-ribbon-slider {
		position: relative;
		height: 7px;
		border-radius: 999px;
		background-color: var(--av01-paper-inset);
		border: 1px dashed color-mix(in srgb, var(--av01-stitch) 72%, var(--mj-border));
		cursor: pointer;
		touch-action: none;
	}

	.av01-ribbon-slider::before {
		content: "";
		position: absolute;
		top: -8px;
		bottom: -8px;
		left: 0;
		right: 0;
	}

	.av01-vol-slider {
		width: 48px;
		height: 6px;
	}

	.av01-ribbon-fill {
		position: absolute;
		left: 0;
		top: 0;
		bottom: 0;
		border-radius: 999px;
		background-color: var(--mj-accent);
		background-image: var(--mj-tape-stripes);
		pointer-events: none;
	}

	.av01-ribbon-bead {
		position: absolute;
		top: 50%;
		width: 13px;
		height: 13px;
		border-radius: 999px;
		background-color: var(--av01-paper);
		border: 2.5px solid var(--mj-accent);
		box-shadow: 0 1px 4px rgba(84, 42, 54, 0.24);
		transform: translate(-50%, -50%) scale(0.86);
		pointer-events: none;
		transition: transform 0.18s var(--av01-spring);
	}

	.av01-ribbon-slider:hover .av01-ribbon-bead,
	.av01-ribbon-slider.is-dragging .av01-ribbon-bead,
	.av01-ribbon-slider:focus-visible .av01-ribbon-bead {
		transform: translate(-50%, -50%) scale(1.12);
	}

	.av01-vol-wrap {
		display: inline-flex;
		align-items: center;
		gap: 0.24rem;
		flex-shrink: 0;
	}

	.av01-vol-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0.12rem;
		border: none;
		border-radius: 5px;
		background: transparent;
		color: var(--mj-ink-3);
		cursor: pointer;
	}

	.av01-vol-btn:hover { color: var(--mj-accent-ink); }

	/* 控制键 */
	.av01-controls {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.25rem;
	}

	.av01-ctrl-btn {
		width: 2rem;
		height: 2rem;
		border-radius: 999px;
		border: 1px dashed transparent;
		background: transparent;
		color: var(--mj-ink-2);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		transition: background-color 0.16s ease, border-color 0.16s ease, color 0.16s ease;
	}

	.av01-ctrl-btn:hover,
	.av01-ctrl-btn.is-active {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 72%, var(--av01-paper));
		border-color: color-mix(in srgb, var(--mj-accent) 44%, transparent);
		color: var(--mj-accent-ink);
	}

	.av01-play-medallion {
		width: 2.65rem;
		height: 2.65rem;
		border-radius: 999px;
		background-color: color-mix(in srgb, var(--mj-accent-soft) 66%, var(--av01-paper));
		color: var(--mj-accent-ink);
	}

	/* 抽屉折叠：歌词纯净透明无底色 */
	.av01-accordion {
		display: grid;
		grid-template-rows: 0fr;
		transition: grid-template-rows 0.28s var(--av01-ease);
	}

	.av01-accordion.is-open {
		grid-template-rows: 1fr;
	}

	.av01-accordion-inner {
		overflow: hidden;
	}

	.av01-accordion-rule {
		margin: 0.65rem 0 0.5rem;
		border-top: 1px dashed var(--av01-stitch-muted);
	}

	.av01-lrc-viewport {
		max-height: 9.8rem;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		gap: 0.28rem;
		padding: 0.25rem 0.15rem;
		background: transparent;
		scrollbar-width: thin;
	}

	.av01-lrc-placeholder {
		text-align: center;
		padding: 1.4rem 0.5rem;
		font-size: 0.76rem;
		color: var(--mj-ink-3);
	}

	.av01-lrc-line {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.08rem;
		padding: 0.24rem 0.35rem;
		border: none;
		background: transparent;
		color: var(--mj-ink-3);
		text-align: center;
		cursor: pointer;
		transition: color 0.18s ease, opacity 0.18s ease;
	}

	.av01-lrc-line:hover {
		color: var(--mj-ink-2);
	}

	.av01-lrc-line.is-active {
		color: var(--mj-accent-ink);
		font-weight: 700;
	}

	.av01-lrc-orig {
		font-size: 0.77rem;
		line-height: 1.42;
	}

	.av01-lrc-trans {
		font-size: 0.69rem;
		line-height: 1.35;
		opacity: 0.84;
	}

	.av01-playlist-viewport {
		max-height: 11.2rem;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		gap: 0.24rem;
		padding: 0.1rem 0.1rem 0.15rem;
		scrollbar-width: thin;
	}

	.av01-pl-item {
		display: flex;
		align-items: center;
		gap: 0.52rem;
		width: 100%;
		padding: 0.34rem 0.44rem;
		border-radius: 8px;
		border: 1px dashed transparent;
		background: transparent;
		color: var(--mj-ink);
		text-align: left;
		cursor: pointer;
		transition: background-color 0.16s ease, border-color 0.16s ease;
	}

	.av01-pl-item:hover,
	.av01-pl-item.is-current {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 68%, var(--av01-paper));
		border-color: color-mix(in srgb, var(--mj-accent) 40%, transparent);
	}

	.av01-pl-cover {
		position: relative;
		width: 34px;
		height: 34px;
		border-radius: 6px;
		overflow: hidden;
		flex-shrink: 0;
		border: 1px solid var(--mj-border);
	}

	.av01-pl-cover img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}

	.av01-pl-overlay {
		position: absolute;
		inset: 0;
		background: rgba(52, 28, 38, 0.45);
		color: #fffdf9;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.av01-pl-eq {
		display: inline-flex;
		align-items: flex-end;
		gap: 2px;
		height: 12px;
	}

	.av01-pl-eq i {
		width: 2.5px;
		height: 100%;
		border-radius: 2px;
		background: currentColor;
		animation: mjEqBar 0.7s ease-in-out infinite;
	}

	.av01-pl-eq i:nth-child(2) { animation-delay: 0.16s; }
	.av01-pl-eq i:nth-child(3) { animation-delay: 0.32s; }

	.av01-pl-meta {
		min-width: 0;
		flex: 1;
	}

	.av01-pl-title {
		font-size: 0.77rem;
		font-weight: 700;
		color: var(--mj-ink);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.av01-pl-item.is-current .av01-pl-title {
		color: var(--mj-accent-ink);
	}

	.av01-pl-artist {
		font-size: 0.67rem;
		color: var(--mj-ink-3);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
</style>
