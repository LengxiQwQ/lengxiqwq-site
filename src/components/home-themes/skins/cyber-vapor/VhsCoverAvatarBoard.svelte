<script lang="ts">
import type { ProfileBoardSlotProps } from "../macaronSkinRegistry.svelte";

let {
	profile,
	avatarSecretActive,
	avatarBurstKey,
	onAvatarTap,
}: ProfileBoardSlotProps = $props();

const CONFETTI_PARTICLES = [
	{ bx: "-48px", by: "-34px", c: "var(--cv-magenta)", shape: "star" },
	{ bx: "48px", by: "-30px", c: "var(--cv-cyan)", shape: "diamond" },
	{ bx: "-40px", by: "26px", c: "var(--cv-violet)", shape: "diamond" },
	{ bx: "44px", by: "28px", c: "var(--cv-amber)", shape: "star" },
	{ bx: "0px", by: "-48px", c: "var(--cv-cyan)", shape: "star" },
	{ bx: "-22px", by: "-44px", c: "var(--cv-magenta)", shape: "dot" },
	{ bx: "24px", by: "-42px", c: "var(--cv-violet)", shape: "dot" },
] as const;
</script>

<!-- 1980s Tokyo City Pop VHS 音像店封套顶板：三色对角磁带彩条 + 细双色霓虹描边头像窗 -->
<div class="cv-vhs-sleeve">
	<!-- 左上角三道干净斜向彩带（品红 / 电紫 / 冰川青） -->
	<div class="cv-stripe-band is-top-left" aria-hidden="true">
		<span class="cv-stripe is-magenta"></span>
		<span class="cv-stripe is-violet"></span>
		<span class="cv-stripe is-cyan"></span>
	</div>

	<!-- 右下角呼应短斜纹彩带 -->
	<div class="cv-stripe-band is-bottom-right" aria-hidden="true">
		<span class="cv-stripe is-cyan"></span>
		<span class="cv-stripe is-violet"></span>
		<span class="cv-stripe is-magenta"></span>
	</div>

	<!-- 顶角印刷规格小标（纯平面复古音像封套排版） -->
	<div class="cv-sleeve-meta" aria-hidden="true">
		<span class="cv-meta-chip">
			<svg viewBox="0 0 18 10" width="15" height="9" fill="none">
				<path
					d="M1 7.5 L4.5 2.5 L8 7.5 L11.5 2.5 L15 7.5 L17 4.8"
					stroke="var(--cv-cyan)"
					stroke-width="1.5"
					stroke-linecap="round"
					stroke-linejoin="round"
				/>
			</svg>
			<span>HI-FI</span>
		</span>
		<span class="cv-meta-index">SIDE A · 90</span>
	</div>

	<!-- VHS 封面视窗：悬停时外框呈现平面的青/品红全息错位细描边 -->
	<div class="cv-cover-window" class:is-rewinding={avatarSecretActive}>
		<div class="cv-window-topstrip" aria-hidden="true">
			<span class="cv-strip-bars">
				<i class="is-m"></i>
				<i class="is-v"></i>
				<i class="is-c"></i>
			</span>
			<span class="cv-strip-code">STEREO</span>
		</div>

		<button
			type="button"
			class="cv-avatar-btn"
			class:is-bouncing={avatarSecretActive}
			aria-label="点击站长头像（连续点 5 次倒带彩蛋）"
			onclick={onAvatarTap}
		>
			<img
				src={profile.avatar}
				alt={profile.name}
				width="96"
				height="96"
				loading="lazy"
				decoding="async"
			/>
			<span class="cv-holo-hairline" aria-hidden="true"></span>
		</button>

		<div class="cv-window-foot" aria-hidden="true">
			<span class="cv-window-name">LengxiQwQ</span>
			<span class="cv-window-tag">VHS</span>
		</div>

		{#if avatarSecretActive}
			<div class="cv-secret-bubble" role="status">
				HI-FI STEREO · 磁带倒带完成 ♪
			</div>
			{#key avatarBurstKey}
				<div class="cv-avatar-confetti" aria-hidden="true">
					{#each CONFETTI_PARTICLES as p, idx (`${idx}-${p.bx}`)}
						<span
							class={`cv-particle is-${p.shape}`}
							style={`--bx:${p.bx}; --by:${p.by}; --pc:${p.c};`}
						></span>
					{/each}
				</div>
			{/key}
		{/if}
	</div>
</div>

<style>
	.cv-vhs-sleeve {
		position: relative;
		height: 118px;
		margin-bottom: 66px;
		padding-top: 24px;
		border-radius: 9px 9px 0 0;
		background-color: var(--cv-sleeve-bg);
		background-image: var(--cv-sleeve-grid);
		background-size: 20px 20px;
		border-bottom: 1.5px solid var(--mj-border-strong);
		overflow: visible;
	}

	/* 封套底缘双色细装饰轨 */
	.cv-vhs-sleeve::after {
		content: "";
		position: absolute;
		left: 0;
		right: 0;
		bottom: -2px;
		height: 2px;
		background: linear-gradient(
			90deg,
			var(--cv-magenta) 0 34%,
			var(--cv-violet) 34% 66%,
			var(--cv-cyan) 66% 100%
		);
		opacity: 0.78;
		pointer-events: none;
	}

	/* 三色对角彩带：干净硬边，贴合 1980s City Pop 音像封套印刷 */
	.cv-stripe-band {
		position: absolute;
		display: flex;
		flex-direction: column;
		gap: 3px;
		pointer-events: none;
		z-index: 2;
	}

	.cv-stripe-band.is-top-left {
		top: 12px;
		left: -14px;
		width: 82px;
		transform: rotate(-32deg);
		transform-origin: center;
		clip-path: inset(0 0 0 12px);
	}

	.cv-stripe-band.is-bottom-right {
		bottom: 10px;
		right: -12px;
		width: 68px;
		transform: rotate(-32deg);
		transform-origin: center;
		clip-path: inset(0 12px 0 0);
	}

	.cv-stripe {
		display: block;
		height: 4px;
		border-radius: 1px;
	}

	.cv-stripe.is-magenta {
		background-color: var(--cv-magenta);
	}
	.cv-stripe.is-violet {
		background-color: var(--cv-violet);
	}
	.cv-stripe.is-cyan {
		background-color: var(--cv-cyan);
	}

	/* 顶角封套印刷信息栏 */
	.cv-sleeve-meta {
		position: absolute;
		top: 8px;
		left: 10px;
		right: 10px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		z-index: 5;
		pointer-events: none;
		user-select: none;
	}

	.cv-meta-chip {
		display: inline-flex;
		align-items: center;
		gap: 0.24rem;
		padding: 0.08rem 0.36rem;
		border-radius: 4px;
		border: 1px solid color-mix(in srgb, var(--cv-cyan) 48%, var(--mj-border-strong));
		background-color: color-mix(in srgb, var(--mj-paper) 92%, transparent);
		color: var(--cv-cyan-ink);
		font-family: var(--mj-font-mono);
		font-size: 0.56rem;
		font-weight: 700;
		letter-spacing: 0.07em;
		line-height: 1.25;
	}

	.cv-meta-index {
		padding: 0.08rem 0.36rem;
		border-radius: 4px;
		border: 1px solid color-mix(in srgb, var(--cv-magenta) 44%, var(--mj-border-strong));
		background-color: color-mix(in srgb, var(--mj-paper) 92%, transparent);
		color: var(--cv-magenta-ink);
		font-family: var(--mj-font-mono);
		font-size: 0.56rem;
		font-weight: 700;
		letter-spacing: 0.06em;
		line-height: 1.25;
	}

	/* VHS 封面视窗卡片 */
	.cv-cover-window {
		position: relative;
		z-index: 12;
		width: 118px;
		margin: 4px auto 0;
		padding: 6px 8px 6px;
		border-radius: 7px;
		background-color: var(--mj-paper);
		border: 1.5px solid var(--mj-border-strong);
		box-shadow:
			0 2px 6px rgba(34, 29, 59, 0.08),
			0 10px 20px -10px rgba(34, 29, 59, 0.2);
		transition:
			border-color 0.22s ease,
			box-shadow 0.24s var(--ui-ease, ease);
	}

	/* 悬停时呈现干净的平面青/品红全息细边偏移，零模糊炫光 */
	.cv-cover-window:hover,
	.cv-cover-window:focus-within {
		border-color: var(--cv-magenta);
		box-shadow:
			-2px -2px 0 0 var(--cv-cyan),
			2px 2px 0 0 var(--cv-magenta),
			0 10px 22px -10px rgba(34, 29, 59, 0.24);
	}

	.cv-cover-window.is-rewinding {
		border-color: var(--cv-cyan);
		box-shadow:
			-2px 2px 0 0 var(--cv-magenta),
			2px -2px 0 0 var(--cv-cyan),
			0 10px 22px -10px rgba(34, 29, 59, 0.26);
	}

	.cv-window-topstrip {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 5px;
		user-select: none;
	}

	.cv-strip-bars {
		display: inline-flex;
		align-items: center;
		gap: 2.5px;
	}

	.cv-strip-bars i {
		display: block;
		width: 10px;
		height: 3px;
		border-radius: 1px;
	}

	.cv-strip-bars i.is-m {
		background-color: var(--cv-magenta);
	}
	.cv-strip-bars i.is-v {
		background-color: var(--cv-violet);
	}
	.cv-strip-bars i.is-c {
		background-color: var(--cv-cyan);
	}

	.cv-strip-code {
		font-family: var(--mj-font-mono);
		font-size: 0.52rem;
		font-weight: 700;
		letter-spacing: 0.09em;
		color: var(--mj-ink-3);
		line-height: 1;
	}

	.cv-avatar-btn {
		position: relative;
		display: block;
		width: 98px;
		height: 98px;
		margin: 0 auto;
		padding: 0;
		border: 1.5px solid var(--mj-border-strong);
		border-radius: 5px;
		overflow: hidden;
		cursor: pointer;
		background-color: var(--mj-paper-inset);
		transition:
			border-color 0.2s ease,
			transform 0.2s var(--ui-ease, ease);
	}

	.cv-avatar-btn:hover {
		border-color: var(--cv-cyan);
	}

	.cv-avatar-btn:hover img {
		transform: scale(1.05);
	}

	.cv-avatar-btn:active {
		transform: scale(0.96);
	}

	.cv-avatar-btn.is-bouncing {
		animation: cvRewindPulse 0.46s cubic-bezier(0.22, 1, 0.36, 1);
	}

	@keyframes cvRewindPulse {
		0% {
			transform: scale(1);
		}
		30% {
			transform: scale(0.93) rotate(-3deg);
		}
		65% {
			transform: scale(1.05) rotate(2deg);
		}
		100% {
			transform: scale(1) rotate(0deg);
		}
	}

	.cv-avatar-btn img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
		transition: transform 0.28s var(--ui-ease, ease);
	}

	/* 极克制的双色内框扫描细边，仅在悬停显现 */
	.cv-holo-hairline {
		position: absolute;
		inset: 3px;
		border-radius: 3px;
		border: 1px dashed var(--cv-cyan);
		opacity: 0;
		pointer-events: none;
		transition: opacity 0.22s ease;
	}

	.cv-cover-window:hover .cv-holo-hairline,
	.cv-avatar-btn:focus-visible .cv-holo-hairline {
		opacity: 0.72;
	}

	.cv-window-foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 4px;
		margin-top: 5px;
		user-select: none;
	}

	.cv-window-name {
		font-family: var(--mj-font-mono);
		font-size: 0.58rem;
		font-weight: 700;
		letter-spacing: 0.03em;
		color: var(--mj-ink-2);
		line-height: 1.2;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.cv-window-tag {
		padding: 0.04rem 0.24rem;
		border-radius: 3px;
		border: 1px solid color-mix(in srgb, var(--cv-magenta) 52%, transparent);
		background-color: var(--cv-magenta-soft);
		color: var(--cv-magenta-ink);
		font-family: var(--mj-font-mono);
		font-size: 0.5rem;
		font-weight: 800;
		letter-spacing: 0.06em;
		line-height: 1.25;
		flex-shrink: 0;
	}

	/* 彩蛋气泡 */
	.cv-secret-bubble {
		position: absolute;
		bottom: -14px;
		left: 50%;
		transform: translateX(-50%);
		white-space: nowrap;
		padding: 0.28rem 0.64rem;
		border-radius: 6px;
		border: 1.5px solid var(--cv-magenta);
		background-color: var(--mj-paper);
		color: var(--cv-magenta-ink);
		font-family: var(--mj-font-mono);
		font-size: 0.68rem;
		font-weight: 700;
		letter-spacing: 0.02em;
		box-shadow:
			-2px 2px 0 0 var(--cv-cyan),
			var(--mj-shadow-float);
		z-index: 26;
		pointer-events: none;
	}

	/* 品红 / 冰川青 / 电紫几何星光纸屑 */
	.cv-avatar-confetti {
		position: absolute;
		top: 46%;
		left: 50%;
		pointer-events: none;
		z-index: 24;
	}

	.cv-particle {
		position: absolute;
		width: 9px;
		height: 9px;
		background-color: var(--pc);
		animation: mjSparkleBurst 0.64s var(--ui-ease, ease) forwards;
	}

	.cv-particle.is-star {
		clip-path: polygon(
			50% 0%,
			64% 36%,
			100% 50%,
			64% 64%,
			50% 100%,
			36% 64%,
			0% 50%,
			36% 36%
		);
	}

	.cv-particle.is-diamond {
		width: 7px;
		height: 7px;
		clip-path: polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%);
	}

	.cv-particle.is-dot {
		width: 6px;
		height: 6px;
		border-radius: 999px;
	}

	@media (prefers-reduced-motion: reduce) {
		.cv-avatar-btn.is-bouncing,
		.cv-particle {
			animation: none;
		}
	}
</style>