<script lang="ts">
import { themeRuntime } from "../../services/themeRuntime.svelte";
import type { ProfileBoardSlotProps } from "../macaronSkinRegistry.svelte";

let {
	profile,
	avatarSecretActive,
	avatarBurstKey,
	onAvatarTap,
}: ProfileBoardSlotProps = $props();

let portholeBobbing = $state(false);
let localPopKey = $state(0);

$effect(() => {
	void themeRuntime.skin;
	portholeBobbing = false;
});

const CONFETTI_PIECES = [
	{ bx: "-50px", by: "-36px", c: "#3294d1", shape: "bubble" },
	{ bx: "48px", by: "-32px", c: "#eab434", shape: "diamond" },
	{ bx: "-42px", by: "24px", c: "#48b5a3", shape: "bubble" },
	{ bx: "44px", by: "26px", c: "#ea7575", shape: "diamond" },
	{ bx: "0px", by: "-52px", c: "#75c4f4", shape: "bubble" },
	{ bx: "-22px", by: "-44px", c: "#f3cb65", shape: "diamond" },
	{ bx: "24px", by: "-42px", c: "#48b5a3", shape: "bubble" },
] as const;

function triggerPortholeBob() {
	if (portholeBobbing) return;
	if (
		typeof window !== "undefined" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	) {
		return;
	}
	portholeBobbing = true;
}

function handlePortholeTap() {
	localPopKey += 1;
	onAvatarTap();
}
</script>

<!-- 冲绳海边遮阳棚条纹顶板 + 陶瓷黄铜舷窗头像框 + 悬停上升 SVG 汽水气泡 -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="os-porthole-board" onmouseenter={triggerPortholeBob}>
	<!-- 遮阳棚条纹背景与海浪棚檐 -->
	<div class="os-awning-canopy" aria-hidden="true">
		<span class="mj-tape mj-tape-sky os-board-tape is-left"></span>
		<span class="mj-tape mj-tape-lemon os-board-tape is-right"></span>

		<!-- 顶部扁平哑光海鸥与晴空微饰 -->
		<svg class="os-awning-gulls" viewBox="0 0 180 28" aria-hidden="true">
			<path
				d="M20 15 Q24 10.5 28 14 Q32 10.5 36 15"
				fill="none"
				stroke="var(--os-ramune)"
				stroke-width="1.5"
				stroke-linecap="round"
				stroke-linejoin="round"
				opacity="0.58"
			/>
			<path
				d="M144 13 Q147.5 9.2 151 12.2 Q154.5 9.2 158 13"
				fill="none"
				stroke="var(--os-seafoam)"
				stroke-width="1.4"
				stroke-linecap="round"
				stroke-linejoin="round"
				opacity="0.6"
			/>
			<circle cx="136" cy="20" r="1.4" fill="var(--os-citrus)" opacity="0.68" />
			<circle cx="44" cy="21" r="1.3" fill="var(--os-ramune)" opacity="0.45" />
		</svg>
	</div>

	<!-- 遮阳棚底缘扇贝波浪檐条 -->
	<svg
		class="os-awning-valance"
		viewBox="0 0 240 12"
		preserveAspectRatio="none"
		aria-hidden="true"
	>
		<path
			d="M0 0 L240 0 L240 4.5 Q225 11.5 210 4.5 Q195 11.5 180 4.5 Q165 11.5 150 4.5 Q135 11.5 120 4.5 Q105 11.5 90 4.5 Q75 11.5 60 4.5 Q45 11.5 30 4.5 Q15 11.5 0 4.5 Z"
			fill="var(--os-awning-base)"
			stroke="var(--os-shell-stroke)"
			stroke-opacity="0.46"
			stroke-width="1.2"
		/>
	</svg>

	<!-- 左右漂浮 SVG 汽水气泡（悬停时轻盈上浮） -->
	<svg class="os-float-bubbles is-left" viewBox="0 0 48 104" width="46" height="98" aria-hidden="true">
		<g class="os-bubble b-1">
			<circle cx="18" cy="76" r="7" fill="var(--os-ramune-soft)" stroke="var(--os-ramune)" stroke-width="1.5" />
			<path d="M14.8 73.2 A4.2 4.2 0 0 1 18.8 70.8" fill="none" stroke="var(--mj-paper)" stroke-width="1.5" stroke-linecap="round" />
		</g>
		<g class="os-bubble b-2">
			<circle cx="33" cy="52" r="4.6" fill="var(--os-seafoam-soft)" stroke="var(--os-seafoam)" stroke-width="1.45" />
			<circle cx="31.5" cy="50.5" r="1" fill="var(--mj-paper)" />
		</g>
		<g class="os-bubble b-3">
			<circle cx="16" cy="30" r="3.2" fill="var(--os-citrus-soft)" stroke="var(--os-citrus)" stroke-width="1.4" />
		</g>
	</svg>

	<svg class="os-float-bubbles is-right" viewBox="0 0 48 104" width="46" height="98" aria-hidden="true">
		<g class="os-bubble b-4">
			<circle cx="30" cy="72" r="6.4" fill="var(--os-ramune-soft)" stroke="var(--os-ramune)" stroke-width="1.5" />
			<path d="M27.2 69.5 A3.8 3.8 0 0 1 30.8 67.4" fill="none" stroke="var(--mj-paper)" stroke-width="1.5" stroke-linecap="round" />
		</g>
		<g class="os-bubble b-5">
			<circle cx="15" cy="46" r="4.2" fill="var(--os-citrus-soft)" stroke="var(--os-citrus)" stroke-width="1.45" />
			<circle cx="13.8" cy="44.8" r="0.9" fill="var(--mj-paper)" />
		</g>
		<g class="os-bubble b-6">
			<circle cx="31" cy="24" r="3" fill="var(--os-seafoam-soft)" stroke="var(--os-seafoam)" stroke-width="1.4" />
		</g>
	</svg>

	<!-- 船舱陶瓷黄铜舷窗头像框 -->
	<div
		class="os-porthole-anchor"
		class:is-bobbing={portholeBobbing}
		onanimationend={(e) => {
			if (e.target === e.currentTarget) {
				portholeBobbing = false;
			}
		}}
	>
		<!-- 顶部玻璃珠吊环挂扣 -->
		<svg class="os-porthole-hinge" viewBox="0 0 44 18" width="44" height="18" aria-hidden="true">
			<rect x="13" y="4" width="18" height="7" rx="3.5" fill="var(--os-brass)" stroke="var(--os-brass-stroke)" stroke-width="1.5" />
			<circle cx="22" cy="7.5" r="2.2" fill="var(--os-marble-fill)" stroke="var(--os-bottle-stroke)" stroke-width="1.2" />
		</svg>

		<div class="os-porthole-ring">
			<!-- 扁平哑光船舱舷窗外环与 6 枚黄铜铆钉 + 侧扣 -->
			<svg class="os-porthole-bezel" viewBox="0 0 132 132" width="126" height="126" aria-hidden="true">
				<circle
					cx="66"
					cy="66"
					r="59"
					fill="var(--os-ceramic)"
					stroke="var(--os-brass-stroke)"
					stroke-width="1.75"
				/>
				<circle
					cx="66"
					cy="66"
					r="53.5"
					fill="none"
					stroke="var(--os-ramune)"
					stroke-opacity="0.45"
					stroke-width="1.35"
					stroke-dasharray="4 3.5"
				/>
				<!-- 6 枚黄铜铆钉 -->
				<circle cx="66" cy="9.5" r="2.4" fill="var(--os-brass)" stroke="var(--os-brass-stroke)" stroke-width="1.2" />
				<circle cx="114.8" cy="37.8" r="2.4" fill="var(--os-brass)" stroke="var(--os-brass-stroke)" stroke-width="1.2" />
				<circle cx="114.8" cy="94.2" r="2.4" fill="var(--os-brass)" stroke="var(--os-brass-stroke)" stroke-width="1.2" />
				<circle cx="66" cy="122.5" r="2.4" fill="var(--os-brass)" stroke="var(--os-brass-stroke)" stroke-width="1.2" />
				<circle cx="17.2" cy="94.2" r="2.4" fill="var(--os-brass)" stroke="var(--os-brass-stroke)" stroke-width="1.2" />
				<circle cx="17.2" cy="37.8" r="2.4" fill="var(--os-brass)" stroke="var(--os-brass-stroke)" stroke-width="1.2" />
				<!-- 右侧船舱旋转锁扣 -->
				<rect x="122" y="61" width="7" height="10" rx="2.5" fill="var(--os-brass)" stroke="var(--os-brass-stroke)" stroke-width="1.35" />
				<!-- 左侧轻薄玻璃珠高光弧 -->
				<path
					d="M27 42 A44 44 0 0 1 45 25"
					fill="none"
					stroke="var(--mj-paper)"
					stroke-width="2"
					stroke-linecap="round"
					opacity="0.88"
				/>
			</svg>

			<button
				type="button"
				class="os-porthole-btn"
				class:is-bouncing={avatarSecretActive}
				aria-label="点击舷窗里的站长头像（连续点 5 次弹出玻璃珠汽水彩蛋）"
				onclick={handlePortholeTap}
			>
				<img
					src={profile.avatar}
					alt={profile.name}
					width="92"
					height="92"
					loading="lazy"
					decoding="async"
				/>
			</button>

			<!-- 每次轻点弹出的微气泡回馈 -->
			{#if localPopKey > 0}
				{#key localPopKey}
					<span class="os-tap-fizz" aria-hidden="true">
						<i></i><i></i><i></i>
					</span>
				{/key}
			{/if}

			{#if avatarSecretActive}
				<div class="os-secret-bubble" role="status">
					啵！玻璃珠掉进汽水里啦 ~
				</div>
				{#key avatarBurstKey}
					<div class="os-avatar-confetti" aria-hidden="true">
						{#each CONFETTI_PIECES as p (p.bx + p.by)}
							<span
								class:is-diamond={p.shape === "diamond"}
								style={`--bx:${p.bx}; --by:${p.by}; background:${p.c};`}
							></span>
						{/each}
					</div>
				{/key}
			{/if}
		</div>

		<span class="os-porthole-plate" aria-hidden="true">
			<span class="os-plate-dot"></span>
			<span>LengxiQwQ</span>
			<span class="os-plate-dot"></span>
		</span>
	</div>
</div>

<style>
	.os-porthole-board {
		position: relative;
		padding: 12px 0 0;
		height: 114px;
		margin-bottom: 62px;
		border-radius: 14px 14px 0 0;
		background-color: var(--os-awning-base);
		background-image: repeating-linear-gradient(
			90deg,
			var(--os-awning-stripe) 0 14px,
			transparent 14px 28px
		);
		border-bottom: 1px dashed color-mix(in srgb, var(--os-ramune) 42%, var(--mj-border));
	}

	.os-awning-canopy {
		position: absolute;
		inset: 0;
		border-radius: 14px 14px 0 0;
		overflow: hidden;
		pointer-events: none;
	}

	.os-board-tape {
		width: 40px;
		height: 12px;
		opacity: 0.88;
	}
	.os-board-tape.is-left {
		top: 8px;
		left: 8px;
		transform: rotate(-20deg);
	}
	.os-board-tape.is-right {
		top: 9px;
		right: 8px;
		transform: rotate(19deg);
	}

	.os-awning-gulls {
		position: absolute;
		top: 4px;
		left: 50%;
		transform: translateX(-50%);
		width: 180px;
		height: 28px;
		pointer-events: none;
	}

	.os-awning-valance {
		position: absolute;
		left: 0;
		right: 0;
		bottom: -10px;
		width: 100%;
		height: 11px;
		display: block;
		pointer-events: none;
		z-index: 2;
	}

	/* 悬停缓缓上升的汽水气泡 */
	.os-float-bubbles {
		position: absolute;
		top: 28px;
		z-index: 6;
		pointer-events: none;
		overflow: visible;
	}
	.os-float-bubbles.is-left {
		left: 8px;
	}
	.os-float-bubbles.is-right {
		right: 8px;
	}

	.os-bubble {
		opacity: 0.72;
		transform-origin: center;
		transition: transform 0.55s var(--os-ease), opacity 0.4s ease;
	}

	.os-porthole-board:hover .os-bubble {
		opacity: 1;
		animation: osBubbleDrift 2.2s var(--os-ease) infinite;
	}
	.os-porthole-board:hover .b-2 {
		animation-delay: 0.28s;
	}
	.os-porthole-board:hover .b-3 {
		animation-delay: 0.56s;
	}
	.os-porthole-board:hover .b-4 {
		animation-delay: 0.16s;
	}
	.os-porthole-board:hover .b-5 {
		animation-delay: 0.44s;
	}
	.os-porthole-board:hover .b-6 {
		animation-delay: 0.72s;
	}

	@keyframes osBubbleDrift {
		0% {
			transform: translateY(0) scale(1);
			opacity: 0.75;
		}
		55% {
			transform: translateY(-11px) scale(1.06);
			opacity: 1;
		}
		100% {
			transform: translateY(-18px) scale(0.92);
			opacity: 0.25;
		}
	}

	.os-porthole-anchor {
		position: relative;
		z-index: 12;
		width: 132px;
		margin: 6px auto 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		transform-origin: 50% 8px;
	}

	.os-porthole-anchor.is-bobbing {
		animation: osPortholeBob 1.1s cubic-bezier(0.25, 0.46, 0.45, 0.94) 1;
	}

	@keyframes osPortholeBob {
		0% {
			transform: translateY(0) rotate(0deg);
		}
		24% {
			transform: translateY(-3px) rotate(-2.2deg);
		}
		52% {
			transform: translateY(1px) rotate(1.8deg);
		}
		78% {
			transform: translateY(-1px) rotate(-0.7deg);
		}
		100% {
			transform: translateY(0) rotate(0deg);
		}
	}

	.os-porthole-hinge {
		display: block;
		margin-bottom: -10px;
		position: relative;
		z-index: 14;
		pointer-events: none;
	}

	.os-porthole-ring {
		position: relative;
		width: 126px;
		height: 126px;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.os-porthole-bezel {
		position: absolute;
		inset: 0;
		width: 126px;
		height: 126px;
		pointer-events: none;
		filter: drop-shadow(0 6px 14px rgba(25, 68, 102, 0.16));
		z-index: 2;
	}

	.os-porthole-btn {
		position: relative;
		z-index: 4;
		display: block;
		width: 92px;
		height: 92px;
		padding: 0;
		border-radius: 999px;
		border: 2px solid var(--os-ramune);
		overflow: hidden;
		cursor: pointer;
		background: var(--mj-paper-inset);
		transition: transform 0.22s var(--os-spring), border-color 0.18s ease;
	}

	.os-porthole-btn:hover {
		border-color: var(--os-seafoam);
	}

	.os-porthole-btn:hover img {
		transform: scale(1.06);
	}

	.os-porthole-btn:active {
		transform: scale(0.94);
	}

	.os-porthole-btn.is-bouncing {
		animation: mjOmikujiShake 0.48s ease;
	}

	.os-porthole-btn img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
		transition: transform 0.32s var(--os-ease);
	}

	.os-porthole-plate {
		position: relative;
		z-index: 15;
		display: inline-flex;
		align-items: center;
		gap: 0.28rem;
		margin-top: -7px;
		padding: 0.12rem 0.54rem;
		border-radius: 999px;
		border: 1.25px solid var(--os-brass-stroke);
		background-color: var(--mj-paper);
		color: var(--mj-ink-2);
		font-family: var(--mj-font-mono);
		font-size: 0.59rem;
		font-weight: 700;
		letter-spacing: 0.05em;
		line-height: 1.25;
		box-shadow: var(--mj-shadow-sm);
		user-select: none;
	}

	.os-plate-dot {
		width: 4px;
		height: 4px;
		border-radius: 999px;
		background: var(--os-ramune);
	}

	/* 轻点舷窗微气泡回馈 */
	.os-tap-fizz {
		position: absolute;
		top: 12px;
		left: 50%;
		pointer-events: none;
		z-index: 18;
	}

	.os-tap-fizz i {
		position: absolute;
		width: 6px;
		height: 6px;
		border-radius: 999px;
		border: 1.4px solid var(--os-ramune);
		background: var(--os-ramune-soft);
		animation: osTapFizzPop 0.54s var(--os-ease) forwards;
	}

	.os-tap-fizz i:nth-child(1) {
		--fx: -18px;
		--fy: -20px;
	}
	.os-tap-fizz i:nth-child(2) {
		--fx: 16px;
		--fy: -24px;
		border-color: var(--os-seafoam);
		background: var(--os-seafoam-soft);
	}
	.os-tap-fizz i:nth-child(3) {
		--fx: 2px;
		--fy: -28px;
		border-color: var(--os-citrus);
		background: var(--os-citrus-soft);
	}

	@keyframes osTapFizzPop {
		0% {
			opacity: 0.95;
			transform: translate(0, 0) scale(0.5);
		}
		100% {
			opacity: 0;
			transform: translate(var(--fx, 0px), var(--fy, -22px)) scale(1.25);
		}
	}

	.os-secret-bubble {
		position: absolute;
		bottom: -14px;
		left: 50%;
		transform: translateX(-50%);
		white-space: nowrap;
		padding: 0.32rem 0.72rem;
		border-radius: 11px;
		border: 1.5px dashed var(--os-ramune);
		background-color: color-mix(in srgb, var(--os-ramune-soft) 84%, var(--mj-paper));
		color: var(--os-ramune-ink);
		font-size: 0.72rem;
		font-weight: 700;
		box-shadow: var(--mj-shadow-float);
		z-index: 26;
		pointer-events: none;
	}

	.os-avatar-confetti {
		position: absolute;
		top: 46%;
		left: 50%;
		pointer-events: none;
		z-index: 24;
	}

	.os-avatar-confetti span {
		position: absolute;
		width: 8px;
		height: 8px;
		border-radius: 999px;
		animation: mjSparkleBurst 0.66s var(--os-ease) forwards;
	}

	.os-avatar-confetti span.is-diamond {
		border-radius: 2px;
	}

	@media (prefers-reduced-motion: reduce) {
		.os-porthole-board:hover .os-bubble,
		.os-porthole-anchor.is-bobbing,
		.os-tap-fizz i {
			animation: none !important;
		}
	}
</style>