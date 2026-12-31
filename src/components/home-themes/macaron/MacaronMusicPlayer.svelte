<script lang="ts" module>
let hasAutoOpenedLyrics = false;
</script>

<script lang="ts">
import { onMount } from "svelte";
import { themeRuntime } from "../services/themeRuntime.svelte";
import SynthCassetteStage from "../skins/cyber-vapor/SynthCassetteStage.svelte";
import {
	getMacaronSkinConfig,
	getMacaronSkinCopyVariants,
	resolveMacaronPartVariant,
} from "../skins/macaronSkinRegistry.svelte";
import CassetteSodaStage from "../skins/ocean-soda/CassetteSodaStage.svelte";
import MusicBoxStage from "../skins/strawberry-lace/MusicBoxStage.svelte";
import MacaronIcon, { type MacaronIconName } from "./MacaronIcon.svelte";
import type { MusicBridgeSnapshot } from "./musicStore.svelte";
import type { MacaronTrack } from "./types";
import { playZakkaSfx } from "./zakkaSfx";

interface Props {
	musicState: MusicBridgeSnapshot;
	initialPlaylist?: MacaronTrack[];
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
	initialPlaylist = [],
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
let hydrated = $state(false);
let isDraggingProgress = $state(false);
let dragProgressPct = $state(0);
let isDraggingVolume = $state(false);
let isUserScrollingLyrics = false;
let userScrollTimer: ReturnType<typeof setTimeout> | null = null;
let lrcScrollEl: HTMLDivElement | null = $state(null);
let progressEl: HTMLDivElement | null = $state(null);
let volEl: HTMLDivElement | null = $state(null);

const skinCopyVariants = getMacaronSkinCopyVariants();
const effectivePlaylist = $derived(
	musicState.playlist.length > 0 ? musicState.playlist : initialPlaylist,
);

const currentTrack = $derived(
	effectivePlaylist[musicState.currentIndex] ?? effectivePlaylist[0],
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
	`${String(musicState.currentIndex + 1).padStart(2, "0")} / ${String(Math.max(1, effectivePlaylist.length)).padStart(2, "0")}`,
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
	if (!hasAutoOpenedLyrics) {
		hasAutoOpenedLyrics = true;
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

function onProgressPointerCancel(e: PointerEvent) {
	if (!isDraggingProgress) return;
	isDraggingProgress = false;
	try {
		if (progressEl?.hasPointerCapture(e.pointerId)) {
			progressEl.releasePointerCapture(e.pointerId);
		}
	} catch {}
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
	const reduced =
		typeof window !== "undefined" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches;
	lrcScrollEl.scrollTo({
		top: Math.max(0, target),
		behavior: reduced ? "instant" : "smooth",
	});
});

onMount(() => {
	hydrated = true;
	return () => {
		if (userScrollTimer) clearTimeout(userScrollTimer);
	};
});
</script>

{#if currentTrack}
	<section class="mj-music-card" aria-label="杂货铺音乐盒">
		<!-- 顶部标题栏 + 歌词开关（文案随皮肤首帧零闪烁切换） -->
		<div class="mj-music-lid">
			{#each skinCopyVariants as entry (entry.variant)}
				<span
					class="mj-music-heading"
					data-part-slot="skinCopy"
					data-part-variant={entry.variant}
				>
					{entry.variant === "default" &&
					hydrated &&
					resolveMacaronPartVariant(themeRuntime.skin, "skinCopy") === "default"
						? (getMacaronSkinConfig(themeRuntime.skin).musicHeading ?? "杂货铺音乐盒")
						: (entry.config.musicHeading ?? "杂货铺音乐盒")}
				</span>
			{/each}
			<button
				type="button"
				class="mj-lrc-toggle"
				class:is-open={lyricsOpen}
				aria-label={lyricsOpen ? "收起歌词" : "展开歌词"}
				aria-expanded={lyricsOpen}
				onclick={toggleLyricsDrawer}
			>
				<MacaronIcon name={lyricsOpen ? "lyrics" : "lyrics-off"} size={13} />
				<span>歌词</span>
			</button>
		</div>

		<div class="mj-music-inner">
			<div class="mj-skin-player-stage" data-part-slot="playerStage" data-part-variant="strawberry-lace">
				<MusicBoxStage
					{currentTrack}
					{musicState}
					{isDraggingProgress}
					{displayCurrentTime}
					{trackCounter}
					onTogglePlay={handlePlayClick}
				/>
			</div>
			<div class="mj-skin-player-stage" data-part-slot="playerStage" data-part-variant="ocean-soda">
				<CassetteSodaStage
					{currentTrack}
					{musicState}
					{isDraggingProgress}
					{displayCurrentTime}
					{trackCounter}
					onTogglePlay={handlePlayClick}
				/>
			</div>
			<div class="mj-skin-player-stage" data-part-slot="playerStage" data-part-variant="cyber-vapor">
				<SynthCassetteStage
					{currentTrack}
					{musicState}
					{isDraggingProgress}
					{displayCurrentTime}
					{trackCounter}
					onTogglePlay={handlePlayClick}
				/>
			</div>
			<div class="mj-skin-player-stage" data-part-slot="playerStage" data-part-variant="default">
				<!-- 奶油迷你黑胶唱机舞台：无外圈虚线、大封面细黑胶环、细黑胶色圆孔 + 精准落针唱臂 -->
				<div class="mj-stage-vinyl">
					<div class="mj-vinyl-unit">
						<div class="mj-vinyl-platter">
							<div class="mj-vinyl-grooves" class:is-spinning={musicState.isPlaying}>
								<div class="mj-vinyl-center-art">
									<img
										src={currentTrack.cover}
										alt={`${currentTrack.name} - ${currentTrack.artist}`}
										width="46"
										height="46"
										loading="lazy"
										decoding="async"
									/>
								</div>
								<span class="mj-vinyl-spindle" aria-hidden="true"></span>
							</div>
						</div>

						<!-- 唱臂轴心坐落于转盘右上角，暂停停靠盘缘外，播放精准压在细黑胶环上 -->
						<svg
							class="mj-vinyl-arm"
							class:is-playing={musicState.isPlaying}
							viewBox="0 0 38 62"
							width="34"
							height="56"
							aria-hidden="true"
						>
							<circle cx="27" cy="9" r="5" fill="var(--mj-paper)" stroke="var(--mj-border-strong)" stroke-width="1.35" />
							<circle cx="27" cy="9" r="2" fill="var(--mj-ink-3)" />
							<path d="M27 13.5 L23.5 39.5 L12.5 50.5" fill="none" stroke="var(--mj-ink-2)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" />
							<rect x="8.5" y="48.2" width="7.6" height="4.4" rx="1.4" transform="rotate(-44 12.2 50.4)" fill="var(--mj-accent)" stroke="var(--mj-accent-ink)" stroke-width="0.9" />
						</svg>
					</div>

					<div class="mj-track-plate">
						<div class="mj-music-title" title={currentTrack.name}>
							{musicState.error || currentTrack.name}
						</div>
						<div class="mj-music-artist" title={currentTrack.artist}>
							{currentTrack.artist}
						</div>
						<div class="mj-time-readout mj-tabular" aria-live="polite">
							{#if musicState.duration > 0 || isDraggingProgress}
								<span>{displayCurrentTime}</span>
								<span class="mj-time-slash">/</span>
								<span>{musicState.durationStr}</span>
							{:else}
								<span>{trackCounter}</span>
							{/if}
						</div>
					</div>
				</div>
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
						onpointercancel={onProgressPointerCancel}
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
							const baseVol = musicState.isMuted ? 0 : musicState.volume;
							if (e.key === "ArrowRight" || e.key === "ArrowUp") {
								e.preventDefault();
								onSetVolume(baseVol + 0.08);
							} else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
								e.preventDefault();
								onSetVolume(baseVol - 0.08);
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

			<!-- 舒展无外框的经典三段控制栏：[模式]   [上一首] (圆形播放键) [下一首]   [歌单] -->
			<div class="mj-controls-row">
				<button
					type="button"
					class="mj-ctrl-btn is-aux"
					class:is-active={musicState.playMode !== 0}
					aria-label={`播放模式：${playModeLabel}`}
					onclick={() => {
						playZakkaSfx("paper");
						onCycleMode();
					}}
				>
					<MacaronIcon name={playModeIcon} size={15} />
				</button>

				<div class="mj-transport-core">
					<button
						type="button"
						class="mj-ctrl-btn is-skip"
						aria-label="上一首"
						onclick={() => {
							playZakkaSfx("paper");
							onPrevTrack();
						}}
					>
						<MacaronIcon name="prev" size={16} />
					</button>

					<button
						type="button"
						class="mj-play-fab"
						class:is-playing={musicState.isPlaying}
						aria-label={musicState.isPlaying ? "暂停" : "播放"}
						onclick={handlePlayClick}
					>
						<MacaronIcon name={musicState.isPlaying ? "pause" : "play"} size={16} />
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
						<MacaronIcon name="next" size={16} />
					</button>
				</div>

				<button
					type="button"
					class="mj-ctrl-btn is-aux"
					class:is-active={playlistOpen}
					aria-label={playlistOpen ? "收起播放列表" : "展开播放列表"}
					aria-expanded={playlistOpen}
					onclick={togglePlaylistDrawer}
				>
					<MacaronIcon name="list-music" size={15} />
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
						tabindex="-1"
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
									onclick={() => {
										isUserScrollingLyrics = false;
										if (userScrollTimer) {
											clearTimeout(userScrollTimer);
											userScrollTimer = null;
										}
										onSeekToTime(line.time);
									}}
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
					<div class="mj-playlist-viewport" role="listbox" tabindex="-1" aria-label="播放列表">
						{#each effectivePlaylist as song, i (song.url)}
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
		</div>
	</section>
{/if}

<style>
	/* 温润象牙白 × 马卡龙迷你黑胶唱机外壳 */
	.mj-music-card {
		--mj-vinyl-dark: #382f35;
		--mj-vinyl-groove: #473c43;
		position: relative;
		border-radius: 15px;
		border: 1px solid var(--mj-border);
		background-color: var(--mj-paper);
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
		box-shadow: var(--mj-shadow-paper);
		overflow: hidden;
	}

	:global(html.dark) .mj-music-card {
		--mj-vinyl-dark: #211c23;
		--mj-vinyl-groove: #2f2832;
	}

	.mj-music-card:hover {
		border-color: color-mix(in srgb, var(--mj-accent) 46%, var(--mj-border-strong));
	}

	.mj-music-lid {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.54rem 0.84rem 0.5rem;
		background-color: color-mix(in srgb, var(--mj-paper-warm) 70%, var(--mj-paper));
		border-bottom: 1px dashed var(--mj-border);
	}

	.mj-music-heading {
		font-family: var(--mj-font-display);
		font-size: 0.86rem;
		font-weight: 700;
		color: var(--mj-ink);
	}

	/* 清爽圆角矩形歌词开关（呼应台历切页样式，干净易认） */
	.mj-lrc-toggle {
		display: inline-flex;
		align-items: center;
		gap: 0.24rem;
		height: 1.56rem;
		padding: 0 0.5rem;
		border-radius: 7px;
		border: 1px solid var(--mj-border);
		background: var(--mj-paper);
		color: var(--mj-ink-2);
		font-family: var(--mj-font-body);
		font-size: 0.69rem;
		font-weight: 600;
		line-height: 1;
		cursor: pointer;
		transition:
			border-color 0.16s ease,
			background-color 0.16s ease,
			color 0.16s ease,
			transform 0.18s var(--v01-ease);
	}

	.mj-lrc-toggle:hover {
		border-color: color-mix(in srgb, var(--mj-accent) 48%, var(--mj-border));
		background-color: color-mix(in srgb, var(--mj-accent-soft) 64%, var(--mj-paper));
		color: var(--mj-accent-ink);
	}

	.mj-lrc-toggle.is-open {
		border: 1px dashed color-mix(in srgb, var(--mj-accent) 62%, var(--mj-border-strong));
		background-color: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
	}

	.mj-lrc-toggle:active {
		transform: scale(0.95);
	}

	.mj-music-inner {
		padding: 0.72rem 0.84rem 0.76rem;
	}

	/* 奶油迷你黑胶唱机舞台 */
	.mj-stage-vinyl {
		position: relative;
		display: flex;
		align-items: center;
		gap: 0.54rem;
		padding: 0.54rem 0.64rem 0.54rem 0.52rem;
		margin-bottom: 0.62rem;
		border-radius: 12px;
		border: 1px solid color-mix(in srgb, var(--mj-mint) 30%, var(--mj-border));
		background-color: color-mix(in srgb, var(--mj-mint-tint) 56%, var(--mj-paper));
	}

	.mj-vinyl-unit {
		position: relative;
		width: 84px;
		height: 70px;
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: flex-start;
	}

	/* 干净简约唱盘托槽（去掉冗余外圈虚线） */
	.mj-vinyl-platter {
		width: 68px;
		height: 68px;
		border-radius: 999px;
		padding: 2px;
		background: var(--mj-paper);
		border: 1px solid color-mix(in srgb, var(--mj-border-strong) 72%, transparent);
		display: flex;
		align-items: center;
		justify-content: center;
	}

	/* 放大专辑封面（46px）并收窄外围黑胶纹路环，视觉更饱满通透 */
	.mj-vinyl-grooves {
		position: relative;
		width: 64px;
		height: 64px;
		border-radius: 999px;
		background: repeating-radial-gradient(
			circle at center,
			var(--mj-vinyl-dark) 0 1.8px,
			var(--mj-vinyl-groove) 1.8px 3.6px
		);
		display: flex;
		align-items: center;
		justify-content: center;
		box-shadow: 0 2px 6px rgba(56, 36, 30, 0.18);
		animation: mjSpinSlow 9.5s linear infinite;
		animation-play-state: paused;
	}

	.mj-vinyl-grooves.is-spinning {
		animation-play-state: running;
	}

	.mj-vinyl-center-art {
		width: 46px;
		height: 46px;
		border-radius: 999px;
		overflow: hidden;
		border: 1px solid rgba(255, 253, 248, 0.55);
	}

	.mj-vinyl-center-art img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}

	/* 精致细黑胶色轴心小孔（彻底去除粉色圆环） */
	.mj-vinyl-spindle {
		position: absolute;
		top: 50%;
		left: 50%;
		width: 7px;
		height: 7px;
		border-radius: 999px;
		background: var(--mj-paper);
		border: 1.25px solid var(--mj-vinyl-dark);
		transform: translate(-50%, -50%);
		pointer-events: none;
	}

	.mj-vinyl-arm {
		position: absolute;
		top: 1px;
		left: 51px;
		z-index: 4;
		transform-origin: 27px 9px;
		transform: rotate(-18deg);
		transition: transform 0.44s cubic-bezier(0.22, 1, 0.36, 1);
		pointer-events: none;
	}

	.mj-vinyl-arm.is-playing {
		transform: rotate(11deg);
	}

	.mj-track-plate {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}

	.mj-music-title {
		font-family: var(--mj-font-display);
		font-size: 0.85rem;
		font-weight: 700;
		color: var(--mj-ink);
		line-height: 1.32;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.mj-music-artist {
		font-size: 0.7rem;
		font-weight: 500;
		color: var(--mj-ink-3);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.mj-time-readout {
		display: inline-flex;
		align-items: center;
		gap: 0.14rem;
		margin-top: 0.08rem;
		font-family: var(--mj-font-mono);
		font-size: 0.64rem;
		font-weight: 600;
		color: var(--mj-mint-ink);
		flex-shrink: 0;
	}

	.mj-time-slash { opacity: 0.5; }

	@keyframes mjSpinSlow {
		from { transform: rotate(0deg); }
		to { transform: rotate(360deg); }
	}

	@keyframes mjEqBar {
		0%, 100% { height: 30%; }
		50% { height: 95%; }
	}

	/* 进度条与音量行 */
	.mj-cassette-meters {
		position: relative;
		z-index: 1;
		display: flex;
		align-items: center;
		gap: 0.55rem;
		margin-bottom: 0.52rem;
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
		border: 1px solid var(--mj-border);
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

	/* 舒展无外框的经典三段控制栏：去冗杂底盒、居中标准圆形播放键 */
	.mj-controls-row {
		position: relative;
		z-index: 1;
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.08rem 0.12rem 0;
		user-select: none;
	}

	.mj-transport-core {
		display: inline-flex;
		align-items: center;
		gap: 0.48rem;
	}

	.mj-ctrl-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.88rem;
		height: 1.88rem;
		border-radius: 8px;
		border: none;
		background: transparent;
		color: var(--mj-ink-3);
		box-shadow: none;
		cursor: pointer;
		transition:
			background-color 0.16s ease,
			color 0.16s ease,
			transform 0.18s var(--v01-ease);
	}

	.mj-ctrl-btn.is-skip {
		width: 1.96rem;
		height: 1.96rem;
		color: var(--mj-ink-2);
	}

	.mj-ctrl-btn:hover,
	.mj-ctrl-btn:focus-visible {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 72%, var(--mj-paper));
		color: var(--mj-accent-ink);
	}

	.mj-ctrl-btn.is-active {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 82%, var(--mj-paper));
		color: var(--mj-accent-ink);
	}

	.mj-ctrl-btn:active { transform: scale(0.92); }

	/* 标准圆形播放键：常态细虚线、悬停切换为清晰点线(dotted) */
	.mj-play-fab {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2.3rem;
		height: 2.3rem;
		border-radius: 999px;
		border: 1.5px dashed color-mix(in srgb, var(--mj-accent) 58%, var(--mj-border-strong));
		background-color: color-mix(in srgb, var(--mj-accent-soft) 76%, var(--mj-paper));
		color: var(--mj-accent-ink);
		cursor: pointer;
		transition:
			background-color 0.18s ease,
			border-color 0.18s ease,
			transform 0.18s var(--v01-ease);
	}

	.mj-play-fab:hover:not(:disabled),
	.mj-play-fab:focus-visible:not(:disabled) {
		border-style: dotted;
		border-width: 2px;
		border-color: var(--mj-accent);
		background-color: var(--mj-accent-soft);
		transform: scale(1.04);
	}

	.mj-play-fab:active {
		transform: scale(0.94);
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
		height: 148px;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.44rem;
		padding: 3.4rem 0.35rem;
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
	}

	.mj-lrc-trans {
		font-size: 0.72rem;
		font-weight: 500;
		opacity: 0.74;
	}

	.mj-lrc-line.is-active .mj-lrc-trans { opacity: 0.92; }

	/* 播放列表抽屉 */
	.mj-playlist-viewport {
		max-height: 168px;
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
		border: none;
		background: transparent;
		text-align: left;
		box-shadow: none;
		cursor: pointer;
		transition: background-color 0.18s ease;
	}

	.mj-pl-item:hover,
	.mj-pl-item:focus-visible,
	.mj-pl-item.is-current {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 72%, var(--mj-paper));
		box-shadow: none;
	}

	.mj-pl-cover-wrap {
		position: relative;
		width: 34px;
		height: 34px;
		border-radius: 8px;
		overflow: hidden;
		border: 1px solid var(--mj-border);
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