<script lang="ts">
import { onMount } from "svelte";
import type { MacaronFriendItem } from "../../macaron/types";
import { playZakkaSfx } from "../../macaron/zakkaSfx";
import { ATELIER_V01_FOOTER_PEEKERS, type FooterPeekCharacter } from "./assets";

interface Props {
	siteTitle: string;
	friends: MacaronFriendItem[];
}

let { siteTitle, friends: _friends }: Props = $props();

let activeCharId = $state<string | null>(null);
let activeGreeting = $state("");
let summonedAll = $state(false);
let bellSpeakCursor = $state(-1);
let waveAll = $state(false);
let bellRinging = $state(false);
let footerStageEl: HTMLDivElement | null = $state(null);
let waveTimer: ReturnType<typeof setTimeout> | null = null;
let bellTimer: ReturnType<typeof setTimeout> | null = null;

function dismissActive() {
	activeCharId = null;
}

onMount(() => {
	const onDocPointerDown = (e: PointerEvent) => {
		if (!activeCharId) return;
		const target = e.target as Node | null;
		if (footerStageEl && target && footerStageEl.contains(target)) {
			const el = target as HTMLElement;
			if (
				el.closest?.(".av01-peek-btn") ||
				el.closest?.(".av01-cream-bell") ||
				el.closest?.(".av01-peek-bubble")
			) {
				return;
			}
		}
		dismissActive();
	};
	const onDocKeyDown = (e: KeyboardEvent) => {
		if (e.key === "Escape" && activeCharId) {
			dismissActive();
		}
	};
	document.addEventListener("pointerdown", onDocPointerDown);
	document.addEventListener("keydown", onDocKeyDown);
	return () => {
		document.removeEventListener("pointerdown", onDocPointerDown);
		document.removeEventListener("keydown", onDocKeyDown);
		if (waveTimer) clearTimeout(waveTimer);
		if (bellTimer) clearTimeout(bellTimer);
	};
});

function pickTimeGreeting(char: FooterPeekCharacter): string {
	const hour = new Date().getHours();
	if (hour >= 5 && hour < 11) return char.morning;
	if (hour >= 11 && hour < 17) return char.afternoon;
	if (hour >= 17 && hour < 22) return char.evening;
	return char.night;
}

function handlePeekClick(char: FooterPeekCharacter, idx: number) {
	if (activeCharId === char.id) {
		dismissActive();
		playZakkaSfx("paper");
		return;
	}
	bellSpeakCursor = idx;
	activeCharId = char.id;
	activeGreeting = pickTimeGreeting(char);
	playZakkaSfx("sticker");
}

// 草莓奶油圆顶小按铃：首次按响全员蹦出并常驻保持露面，继续按铃则挨个轮流发言！
function pressStrawberryBell() {
	if (waveTimer) clearTimeout(waveTimer);
	if (bellTimer) clearTimeout(bellTimer);

	bellRinging = true;
	playZakkaSfx("chime");

	if (!summonedAll) {
		summonedAll = true;
		waveAll = true;
		bellSpeakCursor = 0;
		waveTimer = setTimeout(() => {
			waveAll = false;
		}, 980);
	} else {
		bellSpeakCursor = (bellSpeakCursor + 1) % ATELIER_V01_FOOTER_PEEKERS.length;
	}

	const speaker =
		ATELIER_V01_FOOTER_PEEKERS[bellSpeakCursor] ??
		ATELIER_V01_FOOTER_PEEKERS[0];
	activeCharId = speaker.id;
	activeGreeting = pickTimeGreeting(speaker);

	bellTimer = setTimeout(() => {
		bellRinging = false;
	}, 540);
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

<footer class="av01-footer-zone">
	<div class="av01-footer-stage" bind:this={footerStageEl}>
		<!-- 顶层气泡渲染层（z-index: 30，始终浮于不透明页脚卡片正上方，绝不被遮挡） -->
		<div class="av01-bubble-row" aria-live="polite">
			{#each ATELIER_V01_FOOTER_PEEKERS as char, idx (char.id)}
				<div
					class="av01-bubble-slot"
					class:is-edge-left={idx === 0}
					class:is-edge-right={idx === ATELIER_V01_FOOTER_PEEKERS.length - 1}
				>
					{#if activeCharId === char.id}
						<div class="av01-peek-bubble" role="status">
							<span class="av01-peek-speaker">
								<span>{char.name}</span>
								<small>{char.anime}</small>
							</span>
							<span>{activeGreeting}</span>
						</div>
					{/if}
				</div>
			{/each}
		</div>

		<!-- 核心图层：6 位探头角色藏在不透明页脚卡片后方（z-index: 2 < 页脚卡片 z-index: 8） -->
		<div
			class="av01-peeking-row"
			class:is-waving={waveAll}
			aria-label="藏在页脚卡片背后的 6 位探头角色"
		>
			{#each ATELIER_V01_FOOTER_PEEKERS as char, idx (char.id)}
				{@const isSpeaking = activeCharId === char.id}
				{@const isPopped = summonedAll || isSpeaking}
				<div class="av01-peek-slot" style={`--wave-delay:${idx * 75}ms`}>
					<button
						type="button"
						class="av01-peek-btn"
						class:is-popped={isPopped}
						class:is-speaking={isSpeaking}
						aria-label={`点击让${char.name}从页脚后面探头打招呼`}
						aria-expanded={isPopped}
						onclick={() => handlePeekClick(char, idx)}
					>
						<img
							src={char.src}
							alt={char.name}
							width="94"
							height="94"
							loading="lazy"
							decoding="async"
						/>
					</button>
				</div>
			{/each}
		</div>

		<!-- 草莓奶油圆顶桌沿小按铃（安放在不透明页脚卡片右前檐 z-index: 12） -->
		<div class="av01-bell-ledge">
			<button
				type="button"
				class="av01-cream-bell"
				class:is-ringing={bellRinging}
				aria-label="按一下草莓奶油圆顶小按铃，呼唤卡片背后全部角色探头"
				onclick={pressStrawberryBell}
			>
				<span class="av01-bell-tip" aria-hidden="true">叮铃~ 全员探头!</span>
				<svg class="av01-bell-svg" viewBox="0 0 56 44" width="52" height="40" aria-hidden="true">
					<!-- 铃声波纹 -->
					<g class="av01-bell-waves">
						<path d="M9 13c-2.5 2.4-3 5.2-2.2 7.8M5.4 10.5c-3 3.1-3.5 6.8-2.5 10.2" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" />
						<path d="M47 13c2.5 2.4 3 5.2 2.2 7.8M50.6 10.5c3 3.1 3.5 6.8 2.5 10.2" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" />
					</g>
					<!-- 顶部草莓蒂按钮杆 -->
					<g class="av01-bell-plunger">
						<line x1="28" y1="8" x2="28" y2="14" stroke="var(--av01-ribbon-stroke)" stroke-width="2.1" stroke-linecap="round" />
						<path d="M22.5 7.5 Q28 3.5 33.5 7.5 Q28 10 22.5 7.5 Z" fill="var(--av01-leaf-fill)" stroke="var(--av01-leaf-stroke)" stroke-width="1.35" stroke-linejoin="round" />
						<circle cx="28" cy="5.5" r="2.6" fill="var(--mj-accent)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.3" />
					</g>
					<!-- 草莓奶油圆顶钟罩 -->
					<path
						d="M12.5 30 C12.5 20.8 19.2 14.5 28 14.5 C36.8 14.5 43.5 20.8 43.5 30 Z"
						fill="var(--av01-ribbon-fill)"
						stroke="var(--av01-ribbon-stroke)"
						stroke-width="1.7"
						stroke-linejoin="round"
					/>
					<!-- 圆顶高光与小草莓籽 -->
					<path d="M18 24.5 A9.5 9.5 0 0 1 24.5 18.4" fill="none" stroke="var(--av01-paper)" stroke-width="1.9" stroke-linecap="round" />
					<circle cx="32.5" cy="21" r="1.15" fill="var(--av01-cream-gold)" />
					<circle cx="36.5" cy="25.2" r="1.15" fill="var(--av01-cream-gold)" />
					<circle cx="25.5" cy="24.5" r="1.15" fill="var(--av01-cream-gold)" />
					<!-- 奶油波浪花边底环 -->
					<path
						d="M11 30 Q14.5 33.2 18 30 Q21.5 33.2 25 30 Q28 33.2 31 30 Q34.5 33.2 38 30 Q41.5 33.2 45 30 L45 33.5 L11 33.5 Z"
						fill="var(--av01-paper)"
						stroke="var(--av01-ribbon-stroke)"
						stroke-width="1.4"
						stroke-linejoin="round"
					/>
					<!-- 奶油饼干底座 -->
					<rect x="8.5" y="33.5" width="39" height="5" rx="2.5" fill="var(--av01-cream-gold)" fill-opacity="0.72" stroke="var(--av01-brass-stroke)" stroke-width="1.5" />
				</svg>
			</button>
		</div>

		<!-- 不透明手账封底卡片（z-index: 8 > 探头角色层 z-index: 2，稳固遮住藏在背后的角色下身） -->
		<div class="mj-footer-card av01-footer-card">
			<span class="av01-footer-scallop" aria-hidden="true"></span>
			<span class="av01-footer-inner-stitch" aria-hidden="true"></span>

			<div class="av01-footer-top">
				<a href="/console/" class="av01-footer-brand">
					<span class="av01-footer-title">{siteTitle}</span>
					<span class="mj-seal-chip is-dashed av01-footer-seal">草莓糖纸封底</span>
					<span class="av01-footer-sep" aria-hidden="true">/</span>
					<strong class="av01-footer-owner">LengxiQwQ</strong>
				</a>

				<nav class="av01-footer-nav" aria-label="页脚快捷链接">
					{#each footerLinks as item (item.href)}
						<a href={item.href} class="av01-footer-link">
							<span>{item.label}</span>
						</a>
					{/each}
				</nav>
			</div>

			<div class="av01-footer-bottom">
				<div class="av01-colophon">
					<span>&copy; {currentYear} LengxiQwQ. All Rights Reserved.</span>
					<span class="av01-col-sep" aria-hidden="true">·</span>
					<a href="/rss.xml" target="_blank" rel="noopener noreferrer" class="av01-col-link">RSS</a>
					<span class="av01-col-sep" aria-hidden="true">·</span>
					<a href="/atom.xml" target="_blank" rel="noopener noreferrer" class="av01-col-link">Atom</a>
					<span class="av01-col-sep" aria-hidden="true">·</span>
					<a href="/sitemap-index.xml" target="_blank" rel="noopener noreferrer" class="av01-col-link">Sitemap</a>
				</div>

				<div class="av01-colophon is-right">
					<span>Powered by</span>
					<a href="https://astro.build" target="_blank" rel="noopener noreferrer" class="av01-col-link">Astro</a>
					<span aria-hidden="true">&amp;</span>
					<a href="https://github.com/CuteLeaf/Firefly" target="_blank" rel="noopener noreferrer" class="av01-col-link">Firefly</a>
					<span class="av01-col-sep" aria-hidden="true">·</span>
					<span class="av01-made-with">
						Customized &amp; Maintained with
						<svg class="av01-love-heart" viewBox="0 0 24 24" width="14" height="14" aria-label="爱心">
							<path
								d="M12 20.5s-7.8-4.9-7.8-10.6a4.5 4.5 0 0 1 7.8-3 4.5 4.5 0 0 1 7.8 3c0 5.7-7.8 10.6-7.8 10.6Z"
								fill="currentColor"
							/>
						</svg>
						by
						<a href="https://github.com/LengxiQwQ" target="_blank" rel="noopener noreferrer" class="av01-col-link">LengxiQwQ</a>
					</span>
				</div>
			</div>
		</div>
	</div>
</footer>

<style>
	/* 底部留出 5.8rem，确保底部预览切换浮条永不遮挡版权信息 */
	.av01-footer-zone {
		max-width: 1460px;
		margin: 3.1rem auto 0;
		padding: 0 1rem 5.8rem;
	}

	.av01-footer-stage {
		position: relative;
		isolation: isolate;
	}

	/* 顶层气泡层（z-index: 30，与下方探头位列严格对齐） */
	.av01-bubble-row {
		position: relative;
		z-index: 30;
		display: flex;
		align-items: flex-end;
		justify-content: center;
		gap: clamp(0.6rem, 2.3vw, 2.15rem);
		padding: 0 4.8rem 0 1rem;
		height: 0;
		pointer-events: none;
	}

	.av01-bubble-slot {
		position: relative;
		width: clamp(74px, 7vw, 94px);
		height: 0;
		display: flex;
		justify-content: center;
	}

	.av01-peek-bubble {
		position: absolute;
		bottom: 14px;
		left: 50%;
		transform: translateX(-50%);
		width: max-content;
		max-width: min(16.5rem, calc(100vw - 2rem));
		padding: 0.58rem 0.86rem;
		border-radius: 12px;
		border: 1.4px dashed var(--av01-stitch);
		background-color: var(--av01-paper);
		background-image: var(--av01-cotton-grain);
		color: var(--mj-ink);
		font-size: 0.78rem;
		line-height: 1.5;
		box-shadow: var(--av01-shadow-float);
		display: flex;
		flex-direction: column;
		gap: 0.16rem;
		pointer-events: auto;
		animation: av01FooterBubble 0.24s var(--av01-spring);
	}

	.av01-bubble-slot.is-edge-left .av01-peek-bubble {
		left: 0;
		transform: none;
		animation-name: av01FooterBubbleEdge;
	}

	.av01-bubble-slot.is-edge-left .av01-peek-bubble::after { left: 34px; }

	.av01-bubble-slot.is-edge-right .av01-peek-bubble {
		left: auto;
		right: 0;
		transform: none;
		animation-name: av01FooterBubbleEdge;
	}

	.av01-bubble-slot.is-edge-right .av01-peek-bubble::after { left: auto; right: 28px; }

	.av01-peek-bubble::after {
		content: "";
		position: absolute;
		top: 100%;
		left: 50%;
		width: 10px;
		height: 10px;
		background: var(--av01-paper);
		border-right: 1.3px dashed var(--av01-stitch);
		border-bottom: 1.3px dashed var(--av01-stitch);
		transform: translate(-50%, -50%) rotate(45deg);
	}

	.av01-peek-speaker {
		display: inline-flex;
		align-items: center;
		gap: 0.36rem;
		font-size: 0.72rem;
		font-weight: 700;
		color: var(--mj-accent-ink);
	}

	.av01-peek-speaker small {
		font-size: 0.62rem;
		font-weight: 600;
		color: var(--mj-ink-3);
	}

	@keyframes av01FooterBubble {
		from { opacity: 0; transform: translate(-50%, 8px) scale(0.92); }
		to { opacity: 1; transform: translate(-50%, 0) scale(1); }
	}

	@keyframes av01FooterBubbleEdge {
		from { opacity: 0; transform: translateY(8px) scale(0.92); }
		to { opacity: 1; transform: translateY(0) scale(1); }
	}

	/* =====================================================================
	   关键物理层叠：探头角色层 z-index: 2，严格位于不透明页脚卡片（z-index: 8）背后！
	   常态藏低至头顶微露（translateY(42%)），悬停好奇上探（22%），点击欢快弹起（-16px）！
	   ===================================================================== */
	.av01-peeking-row {
		position: relative;
		z-index: 2;
		display: flex;
		align-items: flex-end;
		justify-content: center;
		gap: clamp(0.6rem, 2.3vw, 2.15rem);
		padding: 0 4.8rem 0 1rem;
		margin-bottom: -34px;
	}

	.av01-peek-slot {
		position: relative;
		width: clamp(74px, 7vw, 94px);
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: flex-end;
	}

	.av01-peek-btn {
		border: none;
		background: transparent;
		padding: 0;
		cursor: pointer;
		/* 常态安静躲在页脚卡片背后，仅露出头顶/耳朵/提比/蝴蝶结约 28~32% */
		transform: translateY(42%);
		transition: transform 0.34s var(--av01-spring);
		will-change: transform;
	}

	.av01-peek-btn:hover,
	.av01-peek-btn:focus-visible {
		transform: translateY(22%);
	}

	/* 点击后从不透明页脚卡片背后欢快弹起，完整露出笑脸、小甜点与趴边小手！ */
	.av01-peek-btn.is-popped {
		transform: translateY(-12px) scale(1.02);
	}

	.av01-peek-btn.is-speaking {
		transform: translateY(-18px) scale(1.06);
	}

	.av01-peeking-row.is-waving .av01-peek-btn {
		transition-delay: var(--wave-delay, 0ms);
	}

	.av01-peek-btn img {
		display: block;
		width: clamp(74px, 7vw, 94px);
		height: auto;
		filter: var(--mj-sticker-shadow);
		user-select: none;
		-webkit-user-drag: none;
	}

	/* 草莓奶油圆顶小按铃：稳坐于页脚卡片右前檐（z-index: 12） */
	.av01-bell-ledge {
		position: absolute;
		right: clamp(1rem, 4vw, 3.2rem);
		top: 46px;
		z-index: 12;
		transform: translateY(-100%);
	}

	.av01-cream-bell {
		position: relative;
		border: none;
		background: transparent;
		padding: 2px;
		color: var(--mj-accent);
		cursor: pointer;
		transition: transform 0.24s var(--av01-spring);
	}

	.av01-cream-bell:hover { transform: scale(1.08); }
	.av01-cream-bell:active { transform: scale(0.95); }

	.av01-bell-svg {
		display: block;
		filter: var(--mj-sticker-shadow);
	}

	.av01-bell-plunger {
		transition: transform 0.14s ease;
		transform-origin: center bottom;
	}

	.av01-cream-bell:active .av01-bell-plunger,
	.av01-cream-bell.is-ringing .av01-bell-plunger {
		transform: translateY(3.4px);
	}

	.av01-bell-waves {
		opacity: 0;
		transform-origin: center;
		transition: opacity 0.16s ease;
	}

	.av01-cream-bell:hover .av01-bell-waves { opacity: 0.65; }

	.av01-cream-bell.is-ringing .av01-bell-waves {
		opacity: 1;
		animation: av01BellFlash 0.52s ease;
	}

	@keyframes av01BellFlash {
		0% { opacity: 0; transform: scale(0.86); }
		38% { opacity: 1; transform: scale(1.12); }
		100% { opacity: 0; transform: scale(1.22); }
	}

	.av01-bell-tip {
		position: absolute;
		bottom: calc(100% + 4px);
		left: 50%;
		transform: translate(-50%, 4px) scale(0.92);
		padding: 0.16rem 0.54rem;
		border-radius: 7px;
		border: 1.3px dashed var(--mj-accent);
		background-color: var(--av01-paper);
		color: var(--mj-accent-ink);
		font-family: var(--mj-font-display);
		font-size: 0.68rem;
		font-weight: 700;
		white-space: nowrap;
		box-shadow: var(--mj-shadow-sm);
		opacity: 0;
		pointer-events: none;
		transition: opacity 0.18s ease, transform 0.24s var(--av01-spring);
	}

	.av01-cream-bell:hover .av01-bell-tip,
	.av01-cream-bell:focus-visible .av01-bell-tip,
	.av01-cream-bell.is-ringing .av01-bell-tip {
		opacity: 1;
		transform: translate(-50%, 0) scale(1);
	}

	/* 不透明草莓蕾丝手账封底卡片（z-index: 8 > 探头层 z-index: 2） */
	.av01-footer-card {
		position: relative;
		z-index: 8;
		padding: 1.48rem 1.85rem 1.36rem;
		border-radius: 16px;
		border: 1px solid color-mix(in srgb, var(--av01-lace-stroke) 72%, var(--mj-border));
		background-color: var(--av01-paper);
		background-image: var(--av01-cotton-grain);
		background-size: 180px 180px;
		box-shadow: var(--av01-shadow-card);
	}

	.av01-footer-scallop {
		position: absolute;
		left: 16px;
		right: 16px;
		top: -9px;
		height: 10px;
		background-image: var(--av01-scallop-top);
		background-repeat: repeat-x;
		background-size: 24px 10px;
		pointer-events: none;
	}

	.av01-footer-inner-stitch {
		position: absolute;
		inset: 7px;
		border-radius: 10px;
		border: 1px dashed var(--av01-stitch-muted);
		pointer-events: none;
	}

	.av01-footer-top {
		position: relative;
		z-index: 2;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.85rem 1rem;
		padding-bottom: 0.96rem;
		border-bottom: 1px dashed var(--av01-stitch-muted);
	}

	.av01-footer-brand {
		display: inline-flex;
		align-items: center;
		gap: 0.48rem;
		color: var(--mj-ink);
		text-decoration: none;
		transition: color 0.16s ease;
	}

	.av01-footer-brand:hover { color: var(--mj-accent-ink); }

	.av01-footer-title {
		font-family: var(--mj-font-display);
		font-size: 1.06rem;
		font-weight: 700;
	}

	.av01-footer-seal {
		font-size: 0.64rem;
		padding: 0.06rem 0.42rem;
	}

	.av01-footer-sep { color: var(--mj-ink-3); }

	.av01-footer-owner {
		font-family: var(--mj-font-mono);
		font-size: 0.82rem;
		font-weight: 700;
		color: var(--mj-ink-2);
	}

	.av01-footer-nav {
		display: flex;
		flex-wrap: wrap;
		gap: 0.36rem 0.44rem;
	}

	.av01-footer-link {
		display: inline-flex;
		align-items: center;
		padding: 0.22rem 0.62rem;
		border-radius: 7px;
		border: 1px dashed transparent;
		font-size: 0.81rem;
		font-weight: 600;
		color: var(--mj-ink-2);
		text-decoration: none;
		transition: background-color 0.16s ease, border-color 0.16s ease, color 0.16s ease;
	}

	.av01-footer-link:hover,
	.av01-footer-link:focus-visible {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 76%, var(--av01-paper));
		border-color: color-mix(in srgb, var(--mj-accent) 44%, transparent);
		color: var(--mj-accent-ink);
	}

	.av01-footer-bottom {
		position: relative;
		z-index: 2;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 1.25rem;
		padding-top: 0.9rem;
		font-size: 0.78rem;
		color: var(--mj-ink-3);
	}

	.av01-colophon {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.22rem 0.42rem;
		line-height: 1.65;
	}

	.av01-colophon.is-right { justify-content: flex-end; }
	.av01-col-sep { opacity: 0.55; }

	.av01-col-link {
		color: var(--mj-accent-ink);
		font-weight: 600;
		text-decoration: none;
		border-bottom: 1px dashed transparent;
		transition: border-color 0.16s ease;
	}

	.av01-col-link:hover { border-bottom-color: currentColor; }

	.av01-made-with {
		display: inline-flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.3rem;
	}

	.av01-love-heart {
		display: inline-block;
		color: #e45b72;
		flex-shrink: 0;
		transition: transform 0.24s var(--av01-spring);
	}

	.av01-love-heart:hover { transform: scale(1.24); }

	@media (max-width: 1580px) {
		.av01-footer-bottom { padding-right: 2.6rem; }
	}

	@media (max-width: 680px) {
		.av01-footer-zone { padding: 0 0.65rem 6.4rem; }
		.av01-footer-bottom { padding-right: 0; }
		.av01-peeking-row,
		.av01-bubble-row {
			gap: 0.3rem;
			padding: 0 3.4rem 0 0.4rem;
		}
		.av01-peeking-row { margin-bottom: -26px; }
		.av01-peek-slot,
		.av01-bubble-slot { width: 64px; }
		.av01-peek-btn img { width: 64px; }
		.av01-peek-slot:nth-child(5),
		.av01-peek-slot:nth-child(6),
		.av01-bubble-slot:nth-child(5),
		.av01-bubble-slot:nth-child(6) { display: none; }
		.av01-bubble-slot { position: static; }
		.av01-bubble-slot.is-edge-left .av01-peek-bubble,
		.av01-bubble-slot.is-edge-right .av01-peek-bubble,
		.av01-peek-bubble {
			left: 50%;
			right: auto;
			transform: translateX(-50%);
			max-width: calc(100vw - 1.6rem);
			animation-name: av01FooterBubble;
		}
		.av01-peek-bubble::after { display: none; }
		.av01-bell-ledge { right: 0.6rem; top: 34px; }
		.av01-bell-svg { width: 42px; height: 33px; }
		.av01-footer-card { padding: 1.15rem 1.05rem 1.2rem; }
	}
</style>
