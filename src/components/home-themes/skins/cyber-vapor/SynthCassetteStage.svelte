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

<!-- 透明 Hi-Fi 双卷轴磁带机舞台：专辑宝石盒 + 冰川青/品红旋转双卷轴窗 + 霓虹双环播放键 -->
<div class="cv-cassette-deck" class:is-playing={musicState.isPlaying}>
	<!-- 顶部机身规格眉条：三色磁带条 + TYPE II + 动态均衡器脉冲 -->
	<div class="cv-deck-header" aria-hidden="true">
		<span class="cv-deck-brand">
			<span class="cv-deck-stripes">
				<i class="is-m"></i>
				<i class="is-v"></i>
				<i class="is-c"></i>
			</span>
			<span class="cv-deck-spec">CrO2 · HI-FI</span>
		</span>

		<span class="cv-eq-meter" class:is-live={musicState.isPlaying}>
			<i class="b1"></i>
			<i class="b2"></i>
			<i class="b3"></i>
			<i class="b4"></i>
			<i class="b5"></i>
		</span>
	</div>

	<!-- 主舱体：左封面宝石盒 · 中双轴透明磁带窗 · 右霓虹环控制键 -->
	<div class="cv-deck-body">
		<!-- 迷你 CD/磁带宝石盒封面 -->
		<div class="cv-jewel-case">
			<span class="cv-jewel-spine" aria-hidden="true"></span>
			<img
				src={currentTrack.cover}
				alt={`${currentTrack.name} - ${currentTrack.artist}`}
				width="46"
				height="46"
				loading="lazy"
				decoding="async"
			/>
		</div>

		<!-- 透明双卷轴磁带仓（冰川青左轮 + 品红右轮） -->
		<div class="cv-tape-window" aria-hidden="true">
			<svg viewBox="0 0 110 46" width="100%" height="46" fill="none">
				<!-- 透明仓外壳内衬 -->
				<rect
					x="1.5"
					y="2"
					width="107"
					height="42"
					rx="6"
					fill="var(--cv-deck-well)"
					stroke="var(--mj-border-strong)"
					stroke-width="1.3"
				/>

				<!-- 磁带桥接窗口与刻度 -->
				<rect
					x="34"
					y="12"
					width="42"
					height="22"
					rx="3"
					fill="var(--mj-paper)"
					stroke="var(--mj-border)"
					stroke-width="1.1"
				/>
				<path
					d="M36 27 H74"
					stroke="var(--cv-tape-ribbon)"
					stroke-width="3.2"
					stroke-linecap="round"
					opacity="0.72"
				/>
				<path
					d="M41 16 V19 M48 15 V19 M55 15 V20 M62 15 V19 M69 16 V19"
					stroke="var(--mj-ink-3)"
					stroke-width="1.1"
					stroke-linecap="round"
					opacity="0.58"
				/>

				<!-- 左侧冰川青卷带轮 -->
				<g class="cv-spool is-left" class:is-spinning={musicState.isPlaying}>
					<circle
						cx="22"
						cy="23"
						r="13.5"
						fill="var(--cv-cyan-soft)"
						stroke="var(--cv-cyan)"
						stroke-width="1.6"
					/>
					<circle
						cx="22"
						cy="23"
						r="8.2"
						fill="var(--mj-paper)"
						stroke="var(--cv-cyan)"
						stroke-width="1.4"
					/>
					<path
						d="M22 15.2 V18.6 M22 27.4 V30.8 M14.2 23 H17.6 M26.4 23 H29.8 M16.5 17.5 L18.9 19.9 M25.1 26.1 L27.5 28.5"
						stroke="var(--cv-cyan-ink)"
						stroke-width="1.5"
						stroke-linecap="round"
					/>
					<circle cx="22" cy="23" r="3" fill="var(--cv-deck-well)" stroke="var(--cv-cyan-ink)" stroke-width="1.3" />
				</g>

				<!-- 右侧霓虹品红卷带轮 -->
				<g class="cv-spool is-right" class:is-spinning={musicState.isPlaying}>
					<circle
						cx="88"
						cy="23"
						r="13.5"
						fill="var(--cv-magenta-soft)"
						stroke="var(--cv-magenta)"
						stroke-width="1.6"
					/>
					<circle
						cx="88"
						cy="23"
						r="8.2"
						fill="var(--mj-paper)"
						stroke="var(--cv-magenta)"
						stroke-width="1.4"
					/>
					<path
						d="M88 15.2 V18.6 M88 27.4 V30.8 M80.2 23 H83.6 M92.4 23 H95.8 M82.5 17.5 L84.9 19.9 M91.1 26.1 L93.5 28.5"
						stroke="var(--cv-magenta-ink)"
						stroke-width="1.5"
						stroke-linecap="round"
					/>
					<circle cx="88" cy="23" r="3" fill="var(--cv-deck-well)" stroke="var(--cv-magenta-ink)" stroke-width="1.3" />
				</g>
			</svg>
		</div>

		<!-- 可点击双色霓虹环播放/暂停开关 -->
		<button
			type="button"
			class="cv-neon-ring-btn"
			class:is-playing={musicState.isPlaying}
			aria-label={musicState.isPlaying ? "磁带运转中，点击暂停" : "启动 HI-FI 磁带播放"}
			onclick={onTogglePlay}
		>
			<svg class="cv-ring-frame" viewBox="0 0 38 38" width="38" height="38" fill="none" aria-hidden="true">
				<circle
					cx="19"
					cy="19"
					r="16.5"
					stroke="var(--cv-cyan)"
					stroke-width="1.6"
					stroke-dasharray="26 26"
					stroke-linecap="round"
				/>
				<circle
					cx="19"
					cy="19"
					r="16.5"
					stroke="var(--cv-magenta)"
					stroke-width="1.6"
					stroke-dasharray="26 26"
					stroke-dashoffset="26"
					stroke-linecap="round"
				/>
			</svg>
			<svg class="cv-ring-icon" viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
				{#if musicState.isPlaying}
					<rect x="3.5" y="3" width="3.2" height="10" rx="1" fill="currentColor" />
					<rect x="9.3" y="3" width="3.2" height="10" rx="1" fill="currentColor" />
				{:else}
					<path
						d="M4.5 3.1 L13 8 L4.5 12.9 Z"
						fill="currentColor"
						stroke="currentColor"
						stroke-width="1.2"
						stroke-linejoin="round"
					/>
				{/if}
			</svg>
		</button>
	</div>
</div>

<!-- VHS 侧脊风格曲目标签面板 -->
<div class="cv-vhs-spine-card">
	<span class="cv-spine-ribbon" aria-hidden="true">
		<i class="is-m"></i>
		<i class="is-v"></i>
		<i class="is-c"></i>
	</span>

	<div class="cv-spine-info">
		<div class="cv-track-title" title={currentTrack.name}>
			{musicState.error || currentTrack.name}
		</div>
		<div class="cv-track-sub">
			<span class="cv-track-artist" title={currentTrack.artist}>
				{currentTrack.artist}
			</span>
			<span class="cv-track-time mj-tabular" aria-live="polite">
				{#if musicState.duration > 0 || isDraggingProgress}
					<span>{displayCurrentTime}</span>
					<span class="cv-slash">/</span>
					<span>{musicState.durationStr}</span>
				{:else}
					<span>{trackCounter}</span>
				{/if}
			</span>
		</div>
	</div>
</div>

<style>
	.cv-cassette-deck {
		position: relative;
		padding: 0.44rem 0.52rem 0.52rem;
		margin-bottom: 0.56rem;
		border-radius: 9px;
		border: 1.5px solid var(--mj-border-strong);
		background-color: var(--cv-deck-bg);
		background-image: var(--cv-sleeve-grid);
		background-size: 16px 16px;
		transition: border-color 0.2s ease;
	}

	.cv-cassette-deck.is-playing {
		border-color: color-mix(in srgb, var(--cv-cyan) 64%, var(--cv-magenta));
	}

	.cv-deck-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 0.38rem;
		padding-bottom: 0.28rem;
		border-bottom: 1px dashed var(--mj-border);
	}

	.cv-deck-brand {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
	}

	.cv-deck-stripes {
		display: inline-flex;
		align-items: center;
		gap: 2px;
	}

	.cv-deck-stripes i {
		display: block;
		width: 8px;
		height: 3.5px;
		border-radius: 1px;
	}

	.cv-deck-stripes i.is-m {
		background-color: var(--cv-magenta);
	}
	.cv-deck-stripes i.is-v {
		background-color: var(--cv-violet);
	}
	.cv-deck-stripes i.is-c {
		background-color: var(--cv-cyan);
	}

	.cv-deck-spec {
		font-family: var(--mj-font-mono);
		font-size: 0.56rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		color: var(--mj-ink-3);
		line-height: 1;
	}

	/* 5 段动态均衡器脉冲条 */
	.cv-eq-meter {
		display: inline-flex;
		align-items: flex-end;
		gap: 2.5px;
		height: 11px;
	}

	.cv-eq-meter i {
		display: block;
		width: 2.5px;
		height: 100%;
		border-radius: 1px;
		transform-origin: bottom;
		transform: scaleY(0.28);
		transition: transform 0.2s ease;
	}

	.cv-eq-meter i.b1,
	.cv-eq-meter i.b5 {
		background-color: var(--cv-cyan);
	}

	.cv-eq-meter i.b2,
	.cv-eq-meter i.b4 {
		background-color: var(--cv-violet);
	}

	.cv-eq-meter i.b3 {
		background-color: var(--cv-magenta);
	}

	.cv-eq-meter.is-live i {
		animation: cvEqPulse 0.72s ease-in-out infinite;
	}

	.cv-eq-meter.is-live i.b1 {
		animation-duration: 0.68s;
		animation-delay: 0s;
	}
	.cv-eq-meter.is-live i.b2 {
		animation-duration: 0.56s;
		animation-delay: 0.14s;
	}
	.cv-eq-meter.is-live i.b3 {
		animation-duration: 0.64s;
		animation-delay: 0.26s;
	}
	.cv-eq-meter.is-live i.b4 {
		animation-duration: 0.58s;
		animation-delay: 0.08s;
	}
	.cv-eq-meter.is-live i.b5 {
		animation-duration: 0.74s;
		animation-delay: 0.2s;
	}

	@keyframes cvEqPulse {
		0%,
		100% {
			transform: scaleY(0.25);
		}
		50% {
			transform: scaleY(1);
		}
	}

	.cv-deck-body {
		display: flex;
		align-items: center;
		gap: 0.42rem;
	}

	/* 宝石盒封面缩略图 */
	.cv-jewel-case {
		position: relative;
		width: 48px;
		height: 46px;
		padding-left: 5px;
		border-radius: 5px;
		border: 1.35px solid var(--mj-border-strong);
		background-color: var(--mj-paper);
		overflow: hidden;
		flex-shrink: 0;
		box-shadow: 0 2px 5px rgba(34, 29, 59, 0.1);
	}

	.cv-jewel-spine {
		position: absolute;
		top: 0;
		bottom: 0;
		left: 0;
		width: 5px;
		background: linear-gradient(
			to bottom,
			var(--cv-magenta) 0 34%,
			var(--cv-violet) 34% 67%,
			var(--cv-cyan) 67% 100%
		);
		border-right: 1px solid var(--mj-border);
	}

	.cv-jewel-case img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}

	/* 透明双卷轴窗口 */
	.cv-tape-window {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.cv-spool {
		transform-origin: 22px 23px;
		animation: cvSpoolSpin 3.6s linear infinite;
		animation-play-state: paused;
	}

	.cv-spool.is-right {
		transform-origin: 88px 23px;
		animation-duration: 3.1s;
	}

	.cv-spool.is-spinning {
		animation-play-state: running;
	}

	@keyframes cvSpoolSpin {
		from {
			transform: rotate(0deg);
		}
		to {
			transform: rotate(360deg);
		}
	}

	/* 霓虹双色环播放按钮 */
	.cv-neon-ring-btn {
		position: relative;
		width: 38px;
		height: 38px;
		padding: 0;
		border: none;
		border-radius: 999px;
		background-color: var(--mj-paper);
		color: var(--cv-magenta-ink);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		cursor: pointer;
		transition:
			transform 0.2s var(--ui-ease, ease),
			background-color 0.18s ease,
			color 0.18s ease;
	}

	.cv-neon-ring-btn:hover,
	.cv-neon-ring-btn:focus-visible {
		background-color: var(--cv-magenta-soft);
		color: var(--cv-magenta-ink);
		transform: scale(1.06);
	}

	.cv-neon-ring-btn:active {
		transform: scale(0.94);
	}

	.cv-neon-ring-btn.is-playing {
		background-color: var(--cv-cyan-soft);
		color: var(--cv-cyan-ink);
	}

	.cv-ring-frame {
		position: absolute;
		inset: 0;
		pointer-events: none;
		animation: cvSpoolSpin 7s linear infinite;
		animation-play-state: paused;
	}

	.cv-neon-ring-btn.is-playing .cv-ring-frame {
		animation-play-state: running;
	}

	.cv-ring-icon {
		position: relative;
		z-index: 1;
	}

	/* VHS 侧脊风格曲目标签 */
	.cv-vhs-spine-card {
		display: flex;
		align-items: stretch;
		gap: 0.5rem;
		padding: 0.36rem 0.56rem 0.36rem 0.44rem;
		margin-bottom: 0.54rem;
		border-radius: 7px;
		border: 1px solid var(--mj-border);
		background-color: var(--mj-paper-warm);
	}

	.cv-spine-ribbon {
		display: flex;
		flex-direction: column;
		width: 4px;
		border-radius: 2px;
		overflow: hidden;
		flex-shrink: 0;
	}

	.cv-spine-ribbon i {
		flex: 1;
		display: block;
	}

	.cv-spine-ribbon i.is-m {
		background-color: var(--cv-magenta);
	}
	.cv-spine-ribbon i.is-v {
		background-color: var(--cv-violet);
	}
	.cv-spine-ribbon i.is-c {
		background-color: var(--cv-cyan);
	}

	.cv-spine-info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
	}

	.cv-track-title {
		font-family: var(--mj-font-display);
		font-size: 0.85rem;
		font-weight: 700;
		color: var(--mj-ink);
		line-height: 1.32;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.cv-track-sub {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.45rem;
		line-height: 1.3;
	}

	.cv-track-artist {
		font-size: 0.7rem;
		font-weight: 500;
		color: var(--mj-ink-3);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.cv-track-time {
		display: inline-flex;
		align-items: center;
		gap: 0.14rem;
		font-family: var(--mj-font-mono);
		font-size: 0.64rem;
		font-weight: 700;
		color: var(--cv-cyan-ink);
		flex-shrink: 0;
	}

	.cv-slash {
		opacity: 0.52;
	}

	@media (prefers-reduced-motion: reduce) {
		.cv-spool,
		.cv-ring-frame,
		.cv-eq-meter.is-live i {
			animation: none;
		}
	}
</style>