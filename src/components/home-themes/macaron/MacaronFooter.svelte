<script lang="ts">
import { onMount } from "svelte";
import MacaronIcon from "./MacaronIcon.svelte";
import type { MacaronFriendItem } from "./types";
import { FOOTER_MASCOTS, type FooterMascotItem } from "./variantAssets";
import { playZakkaSfx } from "./zakkaSfx";

interface Props {
	siteTitle: string;
	friends: MacaronFriendItem[];
}

let { siteTitle, friends: _friends }: Props = $props();

let activeMascotId = $state<string | null>(null);
let activeGreeting = $state("");
let waveAll = $state(false);
let bellRinging = $state(false);
let peekingRowEl: HTMLDivElement | null = $state(null);
let bubbleTimer: ReturnType<typeof setTimeout> | null = null;
let waveTimer: ReturnType<typeof setTimeout> | null = null;
let bellTimer: ReturnType<typeof setTimeout> | null = null;

function dismissBubble() {
	if (bubbleTimer) {
		clearTimeout(bubbleTimer);
		bubbleTimer = null;
	}
	activeMascotId = null;
}

onMount(() => {
	const onDocPointerDown = (e: PointerEvent) => {
		if (!activeMascotId) return;
		const target = e.target as Node | null;
		if (peekingRowEl && target && peekingRowEl.contains(target)) return;
		dismissBubble();
	};
	const onDocKeyDown = (e: KeyboardEvent) => {
		if (e.key === "Escape" && activeMascotId) {
			dismissBubble();
		}
	};
	document.addEventListener("pointerdown", onDocPointerDown);
	document.addEventListener("keydown", onDocKeyDown);
	return () => {
		document.removeEventListener("pointerdown", onDocPointerDown);
		document.removeEventListener("keydown", onDocKeyDown);
		if (bubbleTimer) clearTimeout(bubbleTimer);
		if (waveTimer) clearTimeout(waveTimer);
		if (bellTimer) clearTimeout(bellTimer);
	};
});

function pickTimeGreeting(mascot: FooterMascotItem): string {
	const hour = new Date().getHours();
	if (hour >= 5 && hour < 11) return mascot.morning;
	if (hour >= 11 && hour < 17) return mascot.afternoon;
	if (hour >= 17 && hour < 22) return mascot.evening;
	return mascot.night;
}

function handleMascotClick(mascot: FooterMascotItem) {
	if (bubbleTimer) clearTimeout(bubbleTimer);
	activeMascotId = mascot.id;
	activeGreeting = pickTimeGreeting(mascot);
	playZakkaSfx("sticker");
	bubbleTimer = setTimeout(() => {
		activeMascotId = null;
	}, 4200);
}

// 唱片店录音室黄铜小按铃：按一下响起清脆铃声，6 位探头店员依次致意
function pressCounterBell() {
	if (waveTimer) clearTimeout(waveTimer);
	if (bubbleTimer) clearTimeout(bubbleTimer);
	if (bellTimer) clearTimeout(bellTimer);

	bellRinging = true;
	waveAll = true;
	playZakkaSfx("chime");
	const hostMascot = FOOTER_MASCOTS[1] ?? FOOTER_MASCOTS[0];
	activeMascotId = hostMascot.id;
	activeGreeting = "叮~ 谢谢逛完冷汐的杂货铺，下次再来喝茶翻手账呀 OωO";

	bellTimer = setTimeout(() => {
		bellRinging = false;
	}, 520);
	waveTimer = setTimeout(() => {
		waveAll = false;
	}, 1450);
	bubbleTimer = setTimeout(() => {
		activeMascotId = null;
	}, 3800);
}

const footerLinks = [
	{ label: "互联茶室", href: "/chat/" },
	{ label: "开源项目", href: "/projects/" },
	{ label: "文章归档", href: "/archive/" },
	{ label: "日常动态", href: "/dynamic/" },
	{ label: "友情链接", href: "/friends/" },
	{ label: "留言板", href: "/guestbook/" },
	{ label: "关于冷汐", href: "/about/" },
];

const currentYear = new Date().getFullYear();
</script>

<footer class="mj-footer-zone">
	<!-- 趴在杂货铺手账封底上边缘的 6 位探头小店员 + 桌沿马卡龙按铃 -->
	<div
		bind:this={peekingRowEl}
		class="mj-peeking-row"
		class:is-waving={waveAll}
		aria-label="桌边探头小店员"
	>
		{#each FOOTER_MASCOTS as mascot, idx (mascot.id)}
			<div class="mj-peek-slot" style={`--wave-delay:${idx * 85}ms`}>
				{#if activeMascotId === mascot.id}
					<div class="mj-peek-bubble" role="status">
						<span class="mj-peek-speaker">
							{mascot.name}
							<small>{mascot.anime}</small>
						</span>
						<span>{activeGreeting}</span>
					</div>
				{/if}
				<button
					type="button"
					class="mj-peek-btn"
					class:is-talking={activeMascotId === mascot.id}
					aria-label={`和${mascot.name}打招呼`}
					onclick={() => handleMascotClick(mascot)}
				>
					<img src={mascot.src} alt={mascot.name} width="84" height="76" loading="lazy" decoding="async" />
				</button>
			</div>
		{/each}

		<!-- 扁平哑光马卡龙杂货铺柜台小按铃 -->
		<div class="mj-counter-bell-slot">
			<button
				type="button"
				class="mj-counter-bell"
				class:is-ringing={bellRinging}
				aria-label="按一下杂货铺桌沿小按铃，和探头店员打招呼"
				onclick={pressCounterBell}
			>
				<span class="mj-bell-tip" aria-hidden="true">叮~</span>
				<svg class="mj-bell-svg" viewBox="0 0 48 38" width="46" height="36" aria-hidden="true">
					<g class="mj-bell-waves">
						<path d="M8.5 11.5c-2.2 2.2-2.6 4.8-2 7.2M5.2 9.2c-2.6 2.8-3 6.2-2.2 9.4" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" />
						<path d="M39.5 11.5c2.2 2.2 2.6 4.8 2 7.2M42.8 9.2c2.6 2.8 3 6.2 2.2 9.4" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" />
					</g>
					<g class="mj-bell-plunger">
						<line x1="24" y1="7" x2="24" y2="12.5" stroke="var(--mj-bell-stroke)" stroke-width="2" stroke-linecap="round" />
						<rect x="18" y="4.2" width="12" height="3.8" rx="1.9" fill="var(--mj-accent)" stroke="var(--mj-bell-stroke)" stroke-width="1.5" />
					</g>
					<path
						d="M10.5 27c0-7.6 6-13 13.5-13s13.5 5.4 13.5 13Z"
						fill="var(--mj-bell-dome)"
						stroke="var(--mj-bell-stroke)"
						stroke-width="1.7"
						stroke-linejoin="round"
					/>
					<path
						d="M16.2 21.8a8.2 8.2 0 0 1 5.6-4.7"
						fill="none"
						stroke="var(--mj-bell-shine)"
						stroke-width="1.8"
						stroke-linecap="round"
					/>
					<rect x="8.5" y="27" width="31" height="3.2" rx="1.4" fill="var(--mj-bell-rim)" stroke="var(--mj-bell-stroke)" stroke-width="1.5" />
					<rect x="6" y="30.2" width="36" height="4" rx="2" fill="var(--mj-bell-base)" stroke="var(--mj-bell-stroke)" stroke-width="1.5" />
				</svg>
			</button>
		</div>
	</div>

	<!-- 统一手缝虚线杂货铺手账封底卡片 -->
	<div class="mj-card mj-footer-card">
		<div class="mj-footer-top">
			<a href="/console/" class="mj-footer-brand-link">
				<span class="mj-footer-title">{siteTitle}</span>
				<span class="mj-seal-chip is-dashed mj-footer-seal">手账封底</span>
				<span class="mj-footer-sep" aria-hidden="true">/</span>
				<strong class="mj-footer-owner">LengxiQwQ</strong>
			</a>
			<nav class="mj-footer-nav" aria-label="页脚快捷链接">
				{#each footerLinks as item (item.href)}
					<a href={item.href} class="mj-footer-link">
						<span>{item.label}</span>
					</a>
				{/each}
			</nav>
		</div>

		<!-- 底部左右对称版权与致谢信息 -->
		<div class="mj-footer-bottom">
			<div class="mj-colophon-group">
				<span>&copy; {currentYear} LengxiQwQ. All Rights Reserved.</span>
				<span class="mj-col-sep" aria-hidden="true">·</span>
				<a href="/rss.xml" target="_blank" rel="noopener noreferrer" class="mj-col-link">RSS</a>
				<span class="mj-col-sep" aria-hidden="true">·</span>
				<a href="/atom.xml" target="_blank" rel="noopener noreferrer" class="mj-col-link">Atom</a>
				<span class="mj-col-sep" aria-hidden="true">·</span>
				<a href="/sitemap-index.xml" target="_blank" rel="noopener noreferrer" class="mj-col-link">Sitemap</a>
			</div>

			<div class="mj-colophon-group is-right">
				<span>Powered by</span>
				<a href="https://astro.build" target="_blank" rel="noopener noreferrer" class="mj-col-link">Astro</a>
				<span aria-hidden="true">&amp;</span>
				<a href="https://github.com/CuteLeaf/Firefly" target="_blank" rel="noopener noreferrer" class="mj-col-link">Firefly</a>
				<span class="mj-col-sep" aria-hidden="true">·</span>
				<span class="mj-made-with">
					Customized &amp; Maintained with
					<svg class="mj-love-heart" viewBox="0 0 24 24" width="14" height="14" aria-label="爱心">
						<path
							d="M12 20.5s-7.8-4.9-7.8-10.6a4.5 4.5 0 0 1 7.8-3 4.5 4.5 0 0 1 7.8 3c0 5.7-7.8 10.6-7.8 10.6Z"
							fill="currentColor"
						/>
					</svg>
					by
					<a href="https://github.com/LengxiQwQ" target="_blank" rel="noopener noreferrer" class="mj-col-link">LengxiQwQ</a>
				</span>
			</div>
		</div>
	</div>
</footer>

<style>
	.mj-footer-zone {
		max-width: 1460px;
		margin: 2.5rem auto 0;
		padding: 0 1rem 2.4rem;
	}

	.mj-peeking-row {
		display: flex;
		align-items: flex-end;
		justify-content: center;
		gap: clamp(0.45rem, 2.1vw, 2rem);
		padding: 0 1rem;
		margin-bottom: -14px;
		position: relative;
		z-index: 8;
	}

	.mj-peek-slot {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
	}

	.mj-peek-btn {
		border: none;
		background: transparent;
		padding: 0;
		cursor: pointer;
		transform: translateY(4px);
		transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-peek-btn:hover,
	.mj-peek-btn.is-talking {
		transform: translateY(-10px) rotate(-2deg);
	}

	.mj-peeking-row.is-waving .mj-peek-btn {
		animation: mjMascotWave 0.68s cubic-bezier(0.22, 1, 0.36, 1) var(--wave-delay, 0ms);
	}

	@keyframes mjMascotWave {
		0%, 100% { transform: translateY(4px) rotate(0deg); }
		42% { transform: translateY(-15px) rotate(-4deg) scale(1.04); }
		72% { transform: translateY(-5px) rotate(2deg); }
	}

	.mj-peek-btn img {
		display: block;
		width: clamp(64px, 6.4vw, 86px);
		height: auto;
		filter: var(--mj-sticker-shadow);
		user-select: none;
		-webkit-user-drag: none;
	}

	/* 扁平哑光马卡龙杂货铺桌沿小按铃 */
	.mj-counter-bell-slot {
		position: relative;
		display: flex;
		align-items: flex-end;
		margin-left: 0.25rem;
		margin-bottom: 10px;
	}

	.mj-counter-bell {
		--mj-bell-dome: var(--v01-bell-dome, #fce3eb);
		--mj-bell-rim: var(--v01-bell-rim, #e489a4);
		--mj-bell-base: var(--v01-bell-base, #e7c89b);
		--mj-bell-stroke: var(--v01-bell-stroke, #7a4b58);
		--mj-bell-shine: var(--v01-bell-shine, #fffdf9);
		position: relative;
		border: none;
		background: transparent;
		padding: 2px;
		color: var(--mj-accent);
		cursor: pointer;
		transition: transform 0.26s var(--v01-ease, cubic-bezier(0.22, 1, 0.36, 1));
	}

	.mj-counter-bell:hover { transform: scale(1.08); }
	.mj-counter-bell:active { transform: scale(0.95); }

	.mj-bell-svg {
		display: block;
		filter: var(--mj-sticker-shadow);
	}

	.mj-bell-plunger {
		transition: transform 0.14s cubic-bezier(0.16, 1, 0.3, 1);
		transform-origin: center bottom;
	}

	.mj-counter-bell:hover .mj-bell-plunger { transform: translateY(-1px); }

	.mj-counter-bell:active .mj-bell-plunger,
	.mj-counter-bell.is-ringing .mj-bell-plunger {
		transform: translateY(3.2px);
	}

	.mj-bell-waves {
		opacity: 0;
		transform-origin: center;
		transition: opacity 0.16s ease;
	}

	.mj-counter-bell:hover .mj-bell-waves { opacity: 0.62; }

	.mj-counter-bell.is-ringing .mj-bell-waves {
		opacity: 1;
		animation: mjBellWaveFlash 0.5s ease;
	}

	@keyframes mjBellWaveFlash {
		0% { opacity: 0; transform: scale(0.86); }
		35% { opacity: 1; transform: scale(1.1); }
		100% { opacity: 0; transform: scale(1.2); }
	}

	.mj-bell-tip {
		position: absolute;
		bottom: calc(100% + 2px);
		left: 50%;
		transform: translate(-50%, 4px) scale(0.92);
		padding: 0.14rem 0.48rem;
		border-radius: 6px;
		border: 1.25px dashed var(--mj-accent);
		background-color: var(--mj-paper);
		color: var(--mj-accent-ink);
		font-family: var(--mj-font-display);
		font-size: 0.68rem;
		font-weight: 700;
		white-space: nowrap;
		box-shadow: var(--mj-shadow-sm);
		opacity: 0;
		pointer-events: none;
		transition: opacity 0.16s ease, transform 0.22s var(--v01-spring, cubic-bezier(0.16, 1, 0.3, 1));
	}

	.mj-counter-bell:hover .mj-bell-tip,
	.mj-counter-bell:focus-visible .mj-bell-tip,
	.mj-counter-bell.is-ringing .mj-bell-tip {
		opacity: 1;
		transform: translate(-50%, 0) scale(1);
	}

	.mj-peek-bubble {
		position: absolute;
		bottom: calc(100% + 10px);
		left: 50%;
		transform: translateX(-50%);
		width: max-content;
		max-width: min(16rem, calc(100vw - 2rem));
		padding: 0.56rem 0.82rem;
		border-radius: 10px;
		border: 1px solid var(--mj-border-strong);
		background-color: var(--mj-paper);
		color: var(--mj-ink);
		font-size: 0.78rem;
		line-height: 1.48;
		box-shadow: var(--mj-shadow-float);
		display: flex;
		flex-direction: column;
		gap: 0.18rem;
		z-index: 25;
		animation: mjBubblePop 0.22s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-peek-slot:first-child .mj-peek-bubble {
		left: 0;
		transform: none;
		animation-name: mjBubblePopEdge;
	}

	.mj-peek-slot:first-child .mj-peek-bubble::after { left: 34px; }

	.mj-peek-slot:nth-of-type(6) .mj-peek-bubble {
		left: auto;
		right: 0;
		transform: none;
		animation-name: mjBubblePopEdge;
	}

	.mj-peek-slot:nth-of-type(6) .mj-peek-bubble::after { left: auto; right: 26px; }

	@keyframes mjBubblePopEdge {
		from { opacity: 0; transform: translateY(6px) scale(0.94); }
		to { opacity: 1; transform: translateY(0) scale(1); }
	}

	.mj-peek-bubble::after {
		content: "";
		position: absolute;
		top: 100%;
		left: 50%;
		width: 10px;
		height: 10px;
		background: var(--mj-paper);
		border-right: 1px solid var(--mj-border-strong);
		border-bottom: 1px solid var(--mj-border-strong);
		transform: translate(-50%, -50%) rotate(45deg);
	}

	.mj-peek-speaker {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		font-size: 0.71rem;
		font-weight: 700;
		color: var(--mj-accent-ink);
	}

	.mj-peek-speaker small { font-size: 0.62rem; font-weight: 600; color: var(--mj-ink-3); }

	@keyframes mjBubblePop {
		from { opacity: 0; transform: translate(-50%, 6px) scale(0.94); }
		to { opacity: 1; transform: translate(-50%, 0) scale(1); }
	}

	/* 清爽哑光杂货铺手账封底卡片（外框干净实线，虚线留给导航按钮与红印章） */
	.mj-footer-card {
		position: relative;
		z-index: 5;
		padding: 1.38rem 1.8rem 1.3rem;
		border-radius: 14px;
		border: 1px solid var(--mj-border);
		background-color: var(--mj-paper);
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
		box-shadow: var(--mj-shadow-paper);
	}

	.mj-footer-top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.85rem 1rem;
		padding-bottom: 0.96rem;
		border-bottom: 1px solid var(--mj-border);
	}

	.mj-footer-brand-link {
		display: inline-flex;
		align-items: center;
		gap: 0.46rem;
		color: var(--mj-ink);
		text-decoration: none;
		transition: color 0.16s ease;
	}

	.mj-footer-brand-link:hover { color: var(--mj-accent-ink); }

	.mj-footer-seal {
		font-size: 0.64rem;
		padding: 0.06rem 0.4rem;
	}

	.mj-footer-title {
		font-family: var(--mj-font-display);
		font-size: 1.06rem;
		font-weight: 700;
	}

	.mj-footer-sep { color: var(--mj-ink-3); }

	.mj-footer-owner {
		font-family: var(--mj-font-mono);
		font-size: 0.82rem;
		font-weight: 700;
		color: var(--mj-ink-2);
	}

	.mj-footer-nav {
		display: flex;
		flex-wrap: wrap;
		gap: 0.38rem 0.48rem;
	}

	/* 清爽无虚线圆角矩形页脚文字导航链接 */
	.mj-footer-link {
		display: inline-flex;
		align-items: center;
		gap: 0.26rem;
		padding: 0.22rem 0.6rem;
		border-radius: 7px;
		border: none;
		background-color: transparent;
		font-size: 0.81rem;
		font-weight: 600;
		color: var(--mj-ink-2);
		text-decoration: none;
		box-shadow: none;
		transition:
			color 0.18s ease,
			background-color 0.18s ease,
			transform 0.22s var(--v01-ease, cubic-bezier(0.22, 1, 0.36, 1));
	}

	.mj-footer-link:hover,
	.mj-footer-link:focus-visible {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 74%, var(--mj-paper));
		color: var(--mj-accent-ink);
		transform: scale(1.025);
		box-shadow: none;
	}

	.mj-footer-link:active {
		transform: scale(0.97);
	}

	.mj-footer-bottom {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 1.25rem;
		padding-top: 0.9rem;
		font-size: 0.78rem;
		color: var(--mj-ink-3);
	}

	.mj-colophon-group {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.22rem 0.42rem;
		line-height: 1.65;
	}

	.mj-colophon-group.is-right { justify-content: flex-end; }

	@media (max-width: 1580px) {
		.mj-footer-bottom { padding-right: 2.6rem; }
	}

	.mj-col-sep { opacity: 0.55; }

	.mj-col-link {
		color: var(--mj-accent-ink);
		font-weight: 600;
		text-decoration: none;
		border-bottom: 1px dashed transparent;
		transition: border-color 0.16s ease;
	}

	.mj-col-link:hover { border-bottom-color: currentColor; }

	.mj-made-with {
		display: inline-flex;
		align-items: center;
		flex-wrap: wrap;
		justify-content: center;
		gap: 0.3rem;
	}

	.mj-love-heart {
		display: inline-block;
		color: #e45b72;
		flex-shrink: 0;
		transition: transform 0.25s cubic-bezier(0.16, 1, 0.3, 1);
	}

	.mj-love-heart:hover { transform: scale(1.24); }

	@media (max-width: 680px) {
		.mj-footer-zone { padding: 0 0.65rem 6.2rem; }
		.mj-footer-bottom { padding-right: 0; }
		.mj-peeking-row { gap: 0.2rem; margin-bottom: -10px; }
		.mj-peek-slot { position: static; }
		.mj-peek-slot:first-child .mj-peek-bubble,
		.mj-peek-slot:nth-of-type(6) .mj-peek-bubble,
		.mj-peek-bubble {
			left: 50%;
			right: auto;
			transform: translateX(-50%);
			max-width: calc(100vw - 1.6rem);
			animation-name: mjBubblePop;
		}
		.mj-peek-bubble::after { display: none; }
		.mj-peek-slot:nth-child(5),
		.mj-peek-slot:nth-child(6) { display: none; }
		.mj-counter-bell-slot { margin-bottom: 6px; }
		.mj-bell-svg { width: 38px; height: 30px; }
		.mj-footer-card { padding: 1.05rem 1.05rem 1.2rem; }
		.mj-liner-rpm,
		.mj-footer-notch { display: none; }
	}
</style>
