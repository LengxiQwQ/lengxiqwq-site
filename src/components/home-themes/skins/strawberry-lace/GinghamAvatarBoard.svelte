<script lang="ts">
import { themeRuntime } from "../../services/themeRuntime.svelte";
import type { ProfileBoardSlotProps } from "../macaronSkinRegistry.svelte";

let {
	profile,
	avatarSecretActive,
	avatarBurstKey,
	onAvatarTap,
}: ProfileBoardSlotProps = $props();

let avatarSwinging = $state(false);

$effect(() => {
	void themeRuntime.skin;
	avatarSwinging = false;
});

function triggerAvatarSwing() {
	if (avatarSwinging) return;
	if (
		typeof window !== "undefined" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	) {
		return;
	}
	avatarSwinging = true;
}
</script>

<!-- 草莓奶油格纹布面钉板 + 缎带蝴蝶结扣 + 心形穿线孔拍立得头像 -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="av01-gingham-pinboard" onmouseenter={triggerAvatarSwing}>
	<span class="mj-tape mj-tape-lemon av01-board-tape is-left" aria-hidden="true"></span>
	<span class="mj-tape mj-tape-mint av01-board-tape is-right" aria-hidden="true"></span>

	<span class="av01-satin-clasp" aria-hidden="true">
		<svg viewBox="0 0 42 22" width="38" height="20">
			<path d="M21 11 C14 3.5, 4.5 4.8, 6.2 11 C4.5 17.2, 14 18.5, 21 11 Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.5" stroke-linejoin="round" />
			<path d="M21 11 C28 3.5, 37.5 4.8, 35.8 11 C37.5 17.2, 28 18.5, 21 11 Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.5" stroke-linejoin="round" />
			<path d="M18.5 13.5 L14.5 20.5 M23.5 13.5 L27.5 20.5" stroke="var(--av01-ribbon-stroke)" stroke-width="1.4" stroke-linecap="round" />
			<circle cx="21" cy="11" r="3.1" fill="var(--av01-cream-gold)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.4" />
		</svg>
	</span>

	<div
		class="av01-pendulum"
		class:is-swinging={avatarSwinging}
		onanimationend={(e) => {
			if (e.target === e.currentTarget) {
				avatarSwinging = false;
			}
		}}
	>
		<svg class="av01-pendulum-strings" viewBox="0 0 124 30" aria-hidden="true">
			<path d="M 62 2 L 22 28 M 62 2 L 102 28" class="av01-twine-base" fill="none" />
			<path d="M 62 2 L 22 28 M 62 2 L 102 28" class="av01-twine-stripe" fill="none" />
		</svg>

		<div class="av01-polaroid-frame">
			<svg class="av01-heart-eyelet is-l" viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
				<path d="M6 10.2S1.8 7.5 1.8 4.4A2.3 2.3 0 0 1 6 3a2.3 2.3 0 0 1 4.2 1.4C10.2 7.5 6 10.2 6 10.2Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.2" />
			</svg>
			<svg class="av01-heart-eyelet is-r" viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
				<path d="M6 10.2S1.8 7.5 1.8 4.4A2.3 2.3 0 0 1 6 3a2.3 2.3 0 0 1 4.2 1.4C10.2 7.5 6 10.2 6 10.2Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.2" />
			</svg>

			<button
				type="button"
				class="av01-photo-btn"
				class:is-bouncing={avatarSecretActive}
				aria-label="点击站长头像（连续点 5 次有彩蛋）"
				onclick={onAvatarTap}
			>
				<img src={profile.avatar} alt={profile.name} width="96" height="96" loading="lazy" decoding="async" />
			</button>

			<span class="av01-polaroid-caption" aria-hidden="true">LengxiQwQ</span>

			{#if avatarSecretActive}
				<div class="av01-secret-bubble" role="status">
					被你点出小笼包彩蛋啦 OωO
				</div>
				{#key avatarBurstKey}
					<div class="av01-avatar-confetti" aria-hidden="true">
						{#each [
							{ bx: "-46px", by: "-34px", c: "#DF7B97" },
							{ bx: "48px", by: "-30px", c: "#63B496" },
							{ bx: "-38px", by: "26px", c: "#E7C055" },
							{ bx: "42px", by: "28px", c: "#6EAADC" },
							{ bx: "0px", by: "-48px", c: "#A690DC" },
						] as p}
							<span style={`--bx:${p.bx}; --by:${p.by}; background:${p.c};`}></span>
						{/each}
					</div>
				{/key}
			{/if}
		</div>
	</div>

	<span class="av01-pinboard-lace" aria-hidden="true"></span>
</div>

<style>
	.av01-gingham-pinboard {
		position: relative;
		padding: 13px 0 0;
		height: 114px;
		margin-bottom: 62px;
		border-radius: 14px 14px 0 0;
		background-color: var(--av01-paper-blush);
		background-image: var(--av01-gingham-strawberry);
		background-size: 18px 18px;
		border-bottom: 1px dashed var(--av01-stitch-muted);
	}

	.av01-pinboard-lace {
		position: absolute;
		left: 0;
		right: 0;
		bottom: -9px;
		height: 9px;
		background-image: var(--av01-scallop-bottom);
		background-repeat: repeat-x;
		background-size: 20px 9px;
		pointer-events: none;
		z-index: 2;
	}

	.av01-board-tape {
		width: 42px;
		height: 13px;
		opacity: 0.9;
	}
	.av01-board-tape.is-left { top: 8px; left: 8px; transform: rotate(-22deg); }
	.av01-board-tape.is-right { top: 10px; right: 8px; transform: rotate(19deg); }

	.av01-satin-clasp {
		position: absolute;
		top: 5px;
		left: 50%;
		transform: translateX(-50%);
		display: inline-flex;
		z-index: 16;
		pointer-events: none;
	}

	.av01-pendulum {
		position: relative;
		z-index: 12;
		width: 124px;
		margin: 0 auto;
		transform-origin: 50% 2px;
		will-change: transform;
	}

	.av01-pendulum.is-swinging {
		animation: av01PendulumSwing 1.05s cubic-bezier(0.25, 0.46, 0.45, 0.94) 1;
	}

	@keyframes av01PendulumSwing {
		0% { transform: rotate(0deg); }
		20% { transform: rotate(4.4deg); }
		44% { transform: rotate(-3.2deg); }
		66% { transform: rotate(1.7deg); }
		85% { transform: rotate(-0.7deg); }
		100% { transform: rotate(0deg); }
	}

	.av01-pendulum-strings {
		display: block;
		width: 124px;
		height: 30px;
		margin: 0 auto -7px;
		position: relative;
		z-index: 14;
		pointer-events: none;
		overflow: visible;
	}

	.av01-twine-base {
		stroke: var(--av01-ribbon-stroke);
		stroke-width: 1.9;
		stroke-linecap: round;
	}

	.av01-twine-stripe {
		stroke: var(--av01-paper);
		stroke-width: 1;
		stroke-dasharray: 2.5 3.5;
		stroke-linecap: round;
	}

	.av01-polaroid-frame {
		position: relative;
		z-index: 12;
		width: 114px;
		margin: 0 auto;
		padding: 10px 8px 7px;
		background-color: var(--av01-paper);
		border: 1.3px dashed color-mix(in srgb, var(--av01-ribbon-stroke) 64%, var(--mj-border-strong));
		border-radius: 10px;
		box-shadow:
			0 2px 5px rgba(108, 62, 74, 0.1),
			0 9px 18px -8px rgba(108, 62, 74, 0.22);
	}

	.av01-heart-eyelet {
		position: absolute;
		top: 2px;
		z-index: 15;
		pointer-events: none;
	}
	.av01-heart-eyelet.is-l { left: 13px; }
	.av01-heart-eyelet.is-r { right: 13px; }

	.av01-photo-btn {
		display: block;
		width: 96px;
		height: 96px;
		padding: 0;
		border: 1px solid var(--mj-border);
		border-radius: 6px;
		overflow: hidden;
		cursor: pointer;
		background: var(--av01-paper-inset);
		transition: transform 0.2s var(--av01-spring);
	}

	.av01-photo-btn:hover img { transform: scale(1.06); }
	.av01-photo-btn:active { transform: scale(0.95); }
	.av01-photo-btn.is-bouncing { animation: mjOmikujiShake 0.48s ease; }

	.av01-photo-btn img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
		transition: transform 0.32s var(--av01-ease);
	}

	.av01-polaroid-caption {
		display: block;
		margin-top: 4px;
		font-family: var(--mj-font-mono);
		font-size: 0.6rem;
		font-weight: 600;
		letter-spacing: 0.04em;
		color: var(--mj-ink-3);
		line-height: 1.25;
		user-select: none;
	}

	.av01-secret-bubble {
		position: absolute;
		bottom: -10px;
		left: 50%;
		transform: translateX(-50%);
		white-space: nowrap;
		padding: 0.3rem 0.66rem;
		border-radius: 8px;
		border: 1.5px dashed var(--mj-accent);
		background-color: color-mix(in srgb, var(--mj-accent-soft) 72%, var(--av01-paper));
		color: var(--mj-accent-ink);
		font-size: 0.72rem;
		font-weight: 700;
		box-shadow: var(--av01-shadow-float);
		z-index: 24;
		pointer-events: none;
	}

	.av01-avatar-confetti {
		position: absolute;
		top: 45%;
		left: 50%;
		pointer-events: none;
		z-index: 22;
	}

	.av01-avatar-confetti span {
		position: absolute;
		width: 8px;
		height: 8px;
		border-radius: 999px;
		animation: mjSparkleBurst 0.62s var(--av01-ease) forwards;
	}
</style>