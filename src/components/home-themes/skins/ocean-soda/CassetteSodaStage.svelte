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

<!-- 90 年代半透明晴空蓝便携磁带随身听舞台：双转盘卷轴 + 旋转海玻封面章 + 气泡拨杆键 -->
<div class="os-walkman-stage" class:is-playing={musicState.isPlaying}>
	<!-- 外壳四角固定小螺丝 -->
	<span class="os-screw is-tl" aria-hidden="true"></span>
	<span class="os-screw is-tr" aria-hidden="true"></span>
	<span class="os-screw is-bl" aria-hidden="true"></span>
	<span class="os-screw is-br" aria-hidden="true"></span>

	<!-- 半透明磁带观察窗：左卷轴 + 旋转专辑圆章 + 右卷轴 -->
	<div class="os-cassette-window">
		<!-- 磁带底线与两枚海盐装饰微气泡 -->
		<svg class="os-tape-bridge" viewBox="0 0 180 60" aria-hidden="true">
			<path
				d="M28 49 L152 49"
				stroke="var(--os-reel-tape)"
				stroke-opacity="0.34"
				stroke-width="2"
				stroke-linecap="round"
			/>
			<circle cx="14" cy="13" r="2.2" fill="none" stroke="var(--os-ramune)" stroke-opacity="0.48" stroke-width="1.2" />
			<circle cx="166" cy="15" r="1.6" fill="var(--os-seafoam)" fill-opacity="0.52" />
		</svg>

		<!-- 左磁带卷轴 -->
		<div class="os-reel-wrap" aria-hidden="true">
			<svg
				class="os-tape-reel"
				class:is-spinning={musicState.isPlaying}
				viewBox="0 0 38 38"
				width="34"
				height="34"
				fill="none"
			>
				<circle cx="19" cy="19" r="16.5" fill="var(--os-reel-tape)" fill-opacity="0.16" stroke="var(--os-shell-stroke)" stroke-width="1.4" />
				<circle cx="19" cy="19" r="11.5" fill="var(--os-reel-fill)" stroke="var(--os-shell-stroke)" stroke-width="1.35" />
				<circle cx="19" cy="19" r="4.8" fill="var(--os-ramune-soft)" stroke="var(--os-ramune)" stroke-width="1.4" />
				<!-- 6 齿磁带轴齿 -->
				<line x1="19" y1="7.5" x2="19" y2="12.5" stroke="var(--os-ramune)" stroke-width="1.6" stroke-linecap="round" />
				<line x1="19" y1="25.5" x2="19" y2="30.5" stroke="var(--os-ramune)" stroke-width="1.6" stroke-linecap="round" />
				<line x1="9" y1="13.2" x2="13.3" y2="15.8" stroke="var(--os-ramune)" stroke-width="1.6" stroke-linecap="round" />
				<line x1="24.7" y1="22.2" x2="29" y2="24.8" stroke="var(--os-ramune)" stroke-width="1.6" stroke-linecap="round" />
				<line x1="29" y1="13.2" x2="24.7" y2="15.8" stroke="var(--os-ramune)" stroke-width="1.6" stroke-linecap="round" />
				<line x1="13.3" y1="22.2" x2="9" y2="24.8" stroke="var(--os-ramune)" stroke-width="1.6" stroke-linecap="round" />
			</svg>
		</div>

		<!-- 中央旋转海玻专辑圆章 -->
		<div class="os-medallion-wrap">
			<span class="os-medallion-halo" class:is-spinning={musicState.isPlaying} aria-hidden="true"></span>
			<div class="os-medallion-frame">
				<img
					src={currentTrack.cover}
					alt={`${currentTrack.name} - ${currentTrack.artist}`}
					class="os-medallion-cover"
					class:is-spinning={musicState.isPlaying}
					width="54"
					height="54"
					loading="lazy"
					decoding="async"
				/>
				<span class="os-medallion-marble" aria-hidden="true"></span>
			</div>
		</div>

		<!-- 右磁带卷轴 -->
		<div class="os-reel-wrap" aria-hidden="true">
			<svg
				class="os-tape-reel is-right"
				class:is-spinning={musicState.isPlaying}
				viewBox="0 0 38 38"
				width="34"
				height="34"
				fill="none"
			>
				<circle cx="19" cy="19" r="16.5" fill="var(--os-reel-tape)" fill-opacity="0.22" stroke="var(--os-shell-stroke)" stroke-width="1.4" />
				<circle cx="19" cy="19" r="11.5" fill="var(--os-reel-fill)" stroke="var(--os-shell-stroke)" stroke-width="1.35" />
				<circle cx="19" cy="19" r="4.8" fill="var(--os-seafoam-soft)" stroke="var(--os-seafoam)" stroke-width="1.4" />
				<line x1="19" y1="7.5" x2="19" y2="12.5" stroke="var(--os-seafoam)" stroke-width="1.6" stroke-linecap="round" />
				<line x1="19" y1="25.5" x2="19" y2="30.5" stroke="var(--os-seafoam)" stroke-width="1.6" stroke-linecap="round" />
				<line x1="9" y1="13.2" x2="13.3" y2="15.8" stroke="var(--os-seafoam)" stroke-width="1.6" stroke-linecap="round" />
				<line x1="24.7" y1="22.2" x2="29" y2="24.8" stroke="var(--os-seafoam)" stroke-width="1.6" stroke-linecap="round" />
				<line x1="29" y1="13.2" x2="24.7" y2="15.8" stroke="var(--os-seafoam)" stroke-width="1.6" stroke-linecap="round" />
				<line x1="13.3" y1="22.2" x2="9" y2="24.8" stroke="var(--os-seafoam)" stroke-width="1.6" stroke-linecap="round" />
			</svg>
		</div>
	</div>

	<!-- 随身听下沿操控件：SIDE A 刻印 + 音浪条 + 可点击气泡播放/暂停拨杆 -->
	<div class="os-walkman-deck-bar">
		<div class="os-deck-stamp">
			<span class="os-side-chip">SIDE A</span>
			<span class="os-fizz-eq" class:is-playing={musicState.isPlaying} aria-hidden="true">
				<i></i><i></i><i></i>
			</span>
		</div>

		<button
			type="button"
			class="os-soda-lever"
			class:is-engaged={musicState.isPlaying}
			aria-pressed={musicState.isPlaying}
			aria-label={musicState.isPlaying ? "磁带播放中，拨动暂停汽水随身听" : "拨动海盐拨杆播放汽水随身听"}
			onclick={onTogglePlay}
		>
			<span class="os-lever-track" aria-hidden="true">
				<span class="os-lever-nub"></span>
			</span>
			<svg class="os-lever-icon" viewBox="0 0 14 14" width="12" height="12" fill="none" aria-hidden="true">
				{#if musicState.isPlaying}
					<rect x="3" y="2.6" width="2.8" height="8.8" rx="1.1" fill="currentColor" />
					<rect x="8.2" y="2.6" width="2.8" height="8.8" rx="1.1" fill="currentColor" />
				{:else}
					<path
						d="M4 2.8 L11.2 7 L4 11.2 Z"
						fill="currentColor"
						stroke="currentColor"
						stroke-width="1.1"
						stroke-linejoin="round"
					/>
				{/if}
			</svg>
			<span class="os-lever-label">{musicState.isPlaying ? "播放中" : "播放"}</span>
		</button>
	</div>
</div>

<!-- 清爽海边磁带索引标签条（曲名 / 歌手 / 计时） -->
<div class="os-label-strip">
	<span class="os-strip-rail" aria-hidden="true"></span>
	<div class="os-strip-content">
		<div class="os-track-title" title={currentTrack.name}>
			{musicState.error || currentTrack.name}
		</div>
		<div class="os-track-sub">
			<span class="os-track-artist" title={currentTrack.artist}>
				{currentTrack.artist}
			</span>
			<span class="os-track-time mj-tabular" aria-live="polite">
				{#if musicState.duration > 0 || isDraggingProgress}
					<span>{displayCurrentTime}</span>
					<span class="os-slash">/</span>
					<span>{musicState.durationStr}</span>
				{:else}
					<span>{trackCounter}</span>
				{/if}
			</span>
		</div>
	</div>
</div>

<style>
	.os-walkman-stage {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 0.44rem;
		padding: 0.54rem 0.58rem 0.48rem;
		margin-bottom: 0.58rem;
		border-radius: 13px;
		border: 1.5px solid color-mix(in srgb, var(--os-shell-stroke) 68%, var(--mj-border));
		background-color: var(--os-shell-tint);
		box-shadow:
			inset 0 1px 0 color-mix(in srgb, var(--mj-paper) 72%, transparent),
			0 2px 6px rgba(25, 68, 102, 0.06);
	}

	.os-screw {
		position: absolute;
		width: 4.5px;
		height: 4.5px;
		border-radius: 999px;
		background: color-mix(in srgb, var(--os-shell-stroke) 45%, var(--mj-paper));
		border: 1px solid color-mix(in srgb, var(--os-shell-stroke) 70%, transparent);
		pointer-events: none;
	}
	.os-screw.is-tl {
		top: 5px;
		left: 5px;
	}
	.os-screw.is-tr {
		top: 5px;
		right: 5px;
	}
	.os-screw.is-bl {
		bottom: 5px;
		left: 5px;
	}
	.os-screw.is-br {
		bottom: 5px;
		right: 5px;
	}

	.os-cassette-window {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.28rem;
		padding: 0.4rem 0.5rem;
		border-radius: 10px;
		border: 1.25px dashed color-mix(in srgb, var(--os-ramune) 52%, var(--mj-border));
		background-color: var(--os-shell-window);
	}

	.os-tape-bridge {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
		z-index: 1;
	}

	.os-reel-wrap {
		position: relative;
		z-index: 2;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
	}

	.os-tape-reel {
		display: block;
		animation: osSpinReel 5.2s linear infinite;
		animation-play-state: paused;
	}

	.os-tape-reel.is-right {
		animation-duration: 6.4s;
	}

	.os-tape-reel.is-spinning {
		animation-play-state: running;
	}

	.os-medallion-wrap {
		position: relative;
		z-index: 3;
		width: 62px;
		height: 62px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
	}

	.os-medallion-halo {
		position: absolute;
		inset: 0;
		border-radius: 999px;
		border: 1.6px dashed var(--os-ramune);
		background-color: var(--mj-paper);
		animation: osSpinReel 18s linear infinite reverse;
		animation-play-state: paused;
	}

	.os-medallion-halo.is-spinning {
		animation-play-state: running;
	}

	.os-medallion-frame {
		position: relative;
		z-index: 2;
		width: 52px;
		height: 52px;
		border-radius: 999px;
		overflow: hidden;
		border: 2px solid var(--mj-paper);
		box-shadow: 0 0 0 1.25px var(--os-shell-stroke);
	}

	.os-medallion-cover {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
		animation: osSpinReel 11s linear infinite;
		animation-play-state: paused;
	}

	.os-medallion-cover.is-spinning {
		animation-play-state: running;
	}

	.os-medallion-marble {
		position: absolute;
		top: 50%;
		left: 50%;
		width: 10px;
		height: 10px;
		border-radius: 999px;
		transform: translate(-50%, -50%);
		background: var(--os-ramune-soft);
		border: 2px solid var(--os-bottle-stroke);
	}

	@keyframes osSpinReel {
		from {
			transform: rotate(0deg);
		}
		to {
			transform: rotate(360deg);
		}
	}

	.os-walkman-deck-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.4rem;
		padding: 0 0.14rem;
	}

	.os-deck-stamp {
		display: inline-flex;
		align-items: center;
		gap: 0.36rem;
	}

	.os-side-chip {
		padding: 0.08rem 0.38rem;
		border-radius: 6px;
		border: 1px solid color-mix(in srgb, var(--os-ramune) 48%, var(--mj-border));
		background-color: var(--mj-paper);
		color: var(--os-ramune-ink);
		font-family: var(--mj-font-mono);
		font-size: 0.59rem;
		font-weight: 700;
		letter-spacing: 0.05em;
		line-height: 1.3;
	}

	.os-fizz-eq {
		display: inline-flex;
		align-items: flex-end;
		gap: 2px;
		height: 11px;
	}

	.os-fizz-eq i {
		display: block;
		width: 2.5px;
		height: 100%;
		border-radius: 999px;
		background: var(--os-seafoam);
		transform: scaleY(0.32);
		transform-origin: center bottom;
		opacity: 0.55;
	}

	.os-fizz-eq.is-playing i {
		opacity: 1;
		animation: mjEqBar 0.78s ease-in-out infinite;
	}
	.os-fizz-eq.is-playing i:nth-child(2) {
		background: var(--os-ramune);
		animation-delay: 0.18s;
	}
	.os-fizz-eq.is-playing i:nth-child(3) {
		background: var(--os-citrus);
		animation-delay: 0.34s;
	}

	/* 可点击海盐汽水播放/暂停拨杆按钮 */
	.os-soda-lever {
		display: inline-flex;
		align-items: center;
		gap: 0.28rem;
		height: 1.66rem;
		padding: 0 0.5rem 0 0.34rem;
		border-radius: 11px;
		border: 1.4px dashed color-mix(in srgb, var(--os-ramune) 64%, var(--mj-border-strong));
		background-color: var(--mj-paper);
		color: var(--os-ramune-ink);
		font-family: var(--mj-font-display);
		font-size: 0.68rem;
		font-weight: 700;
		line-height: 1;
		cursor: pointer;
		transition:
			transform 0.18s var(--os-spring),
			background-color 0.16s ease,
			border-color 0.16s ease,
			box-shadow 0.2s ease;
	}

	.os-soda-lever:hover {
		border-color: var(--os-ramune);
		background-color: color-mix(in srgb, var(--os-ramune-soft) 80%, var(--mj-paper));
		box-shadow: 0 0 0 2.5px color-mix(in srgb, var(--os-ramune) 22%, transparent);
		transform: scale(1.03);
	}

	.os-soda-lever:active {
		transform: scale(0.95);
	}

	.os-soda-lever.is-engaged {
		border-style: solid;
		border-color: var(--os-seafoam);
		background-color: color-mix(in srgb, var(--os-seafoam-soft) 84%, var(--mj-paper));
		color: var(--mj-mint-ink);
	}

	.os-lever-track {
		position: relative;
		display: inline-flex;
		align-items: center;
		width: 18px;
		height: 10px;
		padding: 1.5px;
		border-radius: 999px;
		background-color: color-mix(in srgb, var(--os-ramune) 22%, var(--mj-paper-inset));
		border: 1px solid color-mix(in srgb, var(--os-ramune) 52%, var(--mj-border));
	}

	.os-lever-nub {
		display: block;
		width: 6px;
		height: 6px;
		border-radius: 999px;
		background-color: var(--os-ramune);
		transform: translateX(0);
		transition: transform 0.2s var(--os-spring), background-color 0.18s ease;
	}

	.os-soda-lever.is-engaged .os-lever-nub {
		transform: translateX(7px);
		background-color: var(--os-seafoam);
	}

	.os-lever-icon {
		flex-shrink: 0;
	}

	/* 海边磁带索引标签条 */
	.os-label-strip {
		position: relative;
		display: flex;
		align-items: stretch;
		overflow: hidden;
		margin-bottom: 0.56rem;
		border-radius: 10px;
		border: 1px solid var(--mj-border);
		background-color: color-mix(in srgb, var(--mj-paper-warm) 56%, var(--mj-paper));
		background-image: repeating-linear-gradient(
			to bottom,
			transparent 0,
			transparent 19px,
			var(--mj-grid-line) 19px,
			var(--mj-grid-line) 20px
		);
	}

	.os-strip-rail {
		width: 5px;
		flex-shrink: 0;
		background: linear-gradient(
			to bottom,
			var(--os-ramune) 0 54%,
			var(--os-seafoam) 54% 82%,
			var(--os-citrus) 82% 100%
		);
	}

	.os-strip-content {
		flex: 1;
		min-width: 0;
		padding: 0.38rem 0.6rem 0.36rem;
	}

	.os-track-title {
		font-family: var(--mj-font-display);
		font-size: 0.88rem;
		font-weight: 700;
		color: var(--mj-ink);
		line-height: 20px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.os-track-sub {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.45rem;
		line-height: 20px;
	}

	.os-track-artist {
		font-size: 0.72rem;
		font-weight: 500;
		color: var(--mj-ink-3);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.os-track-time {
		display: inline-flex;
		align-items: center;
		gap: 0.14rem;
		font-family: var(--mj-font-mono);
		font-size: 0.65rem;
		color: var(--mj-ink-3);
		flex-shrink: 0;
	}

	.os-slash {
		opacity: 0.55;
	}

	@media (prefers-reduced-motion: reduce) {
		.os-tape-reel,
		.os-medallion-halo,
		.os-medallion-cover,
		.os-fizz-eq.is-playing i {
			animation: none !important;
		}
	}
</style>