<script lang="ts">
import type { PlayerStageSlotProps } from "../macaronSkinRegistry.svelte";

let {
	currentTrack,
	musicState,
	isDraggingProgress,
	displayCurrentTime,
	trackCounter,
	onTogglePlay,
}: PlayerStageSlotProps = $props();
</script>

<!-- 八音盒透视窗：金属音梳 + 蕾丝盘芯旋转封面 + 旋转黄铜发条钥匙 -->
<div class="av01-mbox-stage">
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
				loading="lazy"
				decoding="async"
			/>
			<span class="av01-disc-spindle" aria-hidden="true"></span>
		</div>
	</div>

	<button
		type="button"
		class="av01-wind-key"
		class:is-winding={musicState.isPlaying}
		aria-label={musicState.isPlaying ? "发条旋转中，点击暂停八音盒" : "拧动发条播放八音盒"}
		onclick={onTogglePlay}
	>
		<svg viewBox="0 0 38 42" width="36" height="40" fill="none">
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

<style>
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

	/* 热区按钮自身绝不旋转，仅对内部 svg 施加旋转与轻缩放，彻底消除发条边缘悬停抽搐 */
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
	}

	.av01-wind-key svg {
		display: block;
		pointer-events: none;
		transform-origin: 50% 45%;
		transition: transform 0.24s var(--av01-spring);
	}

	.av01-wind-key:hover svg {
		transform: rotate(22deg) scale(1.06);
	}

	.av01-wind-key:active svg {
		transform: scale(0.94);
	}

	.av01-wind-key.is-winding svg {
		animation: av01SpinSlow 4.8s linear infinite;
	}

	@keyframes av01SpinSlow {
		from { transform: rotate(0deg); }
		to { transform: rotate(360deg); }
	}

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
</style>