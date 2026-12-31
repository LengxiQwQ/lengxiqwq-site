<script lang="ts">
import { onMount, untrack } from "svelte";
import { getSiteCurrentYear } from "../services/calendarModel";
import { themeRuntime } from "../services/themeRuntime.svelte";
import NeonPulseBellSvg from "../skins/cyber-vapor/NeonPulseBellSvg.svelte";
import {
	getAllMacaronSkins,
	getMacaronSkinConfig,
	getMacaronSkinCopyVariants,
	resolveMacaronPartVariant,
} from "../skins/macaronSkinRegistry.svelte";
import RamuneBellSvg from "../skins/ocean-soda/RamuneBellSvg.svelte";
import StrawberryBellSvg from "../skins/strawberry-lace/StrawberryBellSvg.svelte";
import MacaronFooterSignature from "./MacaronFooterSignature.svelte";
import type { MacaronFriendItem } from "./types";
import { FOOTER_MASCOTS, type FooterMascotItem } from "./variantAssets";
import { playZakkaSfx } from "./zakkaSfx";

interface Props {
	siteTitle: string;
	friends?: MacaronFriendItem[];
}

let { siteTitle, friends: _friends = [] }: Props = $props();

const FOOTER_SLOT_COUNT = 6;
const skinCopyVariants = getMacaronSkinCopyVariants();
const defaultMascots: readonly FooterMascotItem[] = FOOTER_MASCOTS.slice(
	0,
	FOOTER_SLOT_COUNT,
);

const customMascotPools: Array<{
	variant: string;
	items: readonly FooterMascotItem[];
}> = [];
const seenMascotVariants = new Set<string>(["default"]);
for (const skin of getAllMacaronSkins()) {
	const variant = resolveMacaronPartVariant(skin.skinId, "footerMascots");
	if (seenMascotVariants.has(variant) || !skin.footerMascots?.length) continue;
	seenMascotVariants.add(variant);
	customMascotPools.push({
		variant,
		items: skin.footerMascots.slice(0, FOOTER_SLOT_COUNT),
	});
}

const mascotPools = [
	{ variant: "default", items: defaultMascots },
	...customMascotPools,
] as const;

let activeMascotId = $state<string | null>(null);
let activeGreeting = $state("");
let summonedAll = $state(false);
let bellSpeakCursor = $state(-1);
let bellRinging = $state(false);
let hydrated = $state(false);
let peekingRowEl: HTMLDivElement | null = $state(null);
let bellTimer: ReturnType<typeof setTimeout> | null = null;

function dismissBubble() {
	activeMascotId = null;
}

function getActiveMascotList(): readonly FooterMascotItem[] {
	const activeVariant = resolveMacaronPartVariant(
		themeRuntime.skin,
		"footerMascots",
	);
	const matched = mascotPools.find((pool) => pool.variant === activeVariant);
	return (
		matched?.items ??
		getMacaronSkinConfig(themeRuntime.skin).footerMascots?.slice(
			0,
			FOOTER_SLOT_COUNT,
		) ??
		defaultMascots
	);
}

let prevObservedSkin: string | null = null;

$effect(() => {
	const currentSkin = themeRuntime.skin;
	if (typeof window === "undefined") return;
	if (prevObservedSkin === null) {
		prevObservedSkin = currentSkin;
		return;
	}
	if (currentSkin !== prevObservedSkin) {
		prevObservedSkin = currentSkin;
		untrack(() => {
			summonedAll = false;
			activeMascotId = null;
			activeGreeting = "";
			bellSpeakCursor = -1;
		});
	}
});

onMount(() => {
	hydrated = true;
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

	const onSwupReplace = () => {
		dismissBubble();
	};

	document.addEventListener("pointerdown", onDocPointerDown);
	document.addEventListener("keydown", onDocKeyDown);
	document.addEventListener("swup:content:replace", onSwupReplace);

	return () => {
		document.removeEventListener("pointerdown", onDocPointerDown);
		document.removeEventListener("keydown", onDocKeyDown);
		document.removeEventListener("swup:content:replace", onSwupReplace);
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

function handleMascotClick(mascot: FooterMascotItem, idx: number) {
	if (activeMascotId === mascot.id) {
		activeMascotId = null;
		playZakkaSfx("paper");
		return;
	}
	bellSpeakCursor = idx;
	activeMascotId = mascot.id;
	activeGreeting = pickTimeGreeting(mascot);
	playZakkaSfx("sticker");
}

// 杂货铺桌沿小按铃：首次按铃全员从页脚背后跃起，把小手搭在卡片顶边上常驻露面；继续按铃挨个轮流发言！
function pressCounterBell() {
	const activeList = getActiveMascotList();
	if (activeList.length === 0) return;

	if (bellTimer) clearTimeout(bellTimer);
	bellRinging = false;
	playZakkaSfx("chime");
	requestAnimationFrame(() => {
		bellRinging = true;
	});

	const isCompact =
		typeof window !== "undefined" &&
		window.matchMedia("(max-width: 680px)").matches;
	const visibleCount = isCompact
		? Math.min(4, activeList.length)
		: activeList.length;

	if (!summonedAll) {
		summonedAll = true;
		bellSpeakCursor = 0;
	} else {
		bellSpeakCursor = (bellSpeakCursor + 1) % visibleCount;
	}

	const speaker = activeList[bellSpeakCursor] ?? activeList[0];
	activeMascotId = speaker.id;
	activeGreeting = pickTimeGreeting(speaker);

	bellTimer = setTimeout(() => {
		bellRinging = false;
	}, 520);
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

const currentYear = getSiteCurrentYear();
</script>

<footer class="mj-footer-zone">
	<!-- 常态躲在封底卡片【背后】(z-index: 2 < 8)；呼叫或点选后跃出跨过卡片顶边，将横线与卡片上沿精准对齐、小手搭在前缘(z-index: 10 > 8) -->
	<div
		bind:this={peekingRowEl}
		class="mj-peeking-row"
		class:is-summoned={summonedAll}
		aria-label="躲在页脚背后的 6 位探头小店员"
	>
		{#each mascotPools as pool (pool.variant)}
			<div
				class="mj-peek-group"
				data-part-slot="footerMascots"
				data-part-variant={pool.variant}
			>
				{#each pool.items as mascot, idx (mascot.id)}
					{@const isSpeaking = activeMascotId === mascot.id}
					{@const isPopped = summonedAll || isSpeaking}
					<div
						class="mj-peek-slot"
						style={`--wave-delay:${idx * 68}ms; --peek-edge-drop:${mascot.edgeOffsetPct}%`}
					>
						{#if isSpeaking}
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
							class:is-popped={isPopped}
							class:is-speaking={isSpeaking}
							aria-expanded={isPopped}
							aria-label={`点击让躲在页脚后的${mascot.name}探头打招呼`}
							onclick={() => handleMascotClick(mascot, idx)}
						>
							<img
								src={mascot.src}
								alt={mascot.name}
								width="104"
								height="96"
								loading="lazy"
								decoding="async"
							/>
						</button>
					</div>
				{/each}
			</div>
		{/each}

		<!-- 扁平哑光马卡龙杂货铺柜台小按铃（底座轻搭在封底卡片顶边之上） -->
		<div class="mj-counter-bell-slot">
			<button
				type="button"
				class="mj-counter-bell"
				class:is-ringing={bellRinging}
				aria-label={summonedAll ? "再按一下小按铃，让下一位店员发言" : "一键呼叫躲在页脚后的全部店员"}
				onclick={pressCounterBell}
			>
				<span class="mj-bell-tip" aria-hidden="true">{summonedAll ? "下一位~" : "呼叫店员"}</span>
				<span class="mj-bell-skin-wrap" data-part-slot="footerBell" data-part-variant="strawberry-lace">
					<StrawberryBellSvg />
				</span>
				<span class="mj-bell-skin-wrap" data-part-slot="footerBell" data-part-variant="ocean-soda">
					<RamuneBellSvg />
				</span>
				<span class="mj-bell-skin-wrap" data-part-slot="footerBell" data-part-variant="cyber-vapor">
					<NeonPulseBellSvg />
				</span>
				<span class="mj-bell-skin-wrap" data-part-slot="footerBell" data-part-variant="default">
					<svg class="mj-bell-svg" viewBox="0 0 48 35.5" width="46" height="34" aria-hidden="true">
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
				</span>
			</button>
		</div>
	</div>

	<!-- 统一手缝虚线杂货铺手账封底卡片（外层无堆叠上下文包装，确保 C2 右上角骑边主题邮戳不被 cyber-vapor 的 overflow:hidden 裁切） -->
	<div class="mj-footer-card-wrap">
		<div class="mj-footer-corner-seal">
			{#each skinCopyVariants as entry (entry.variant)}
				<span
					class="mj-seal-chip is-dashed mj-footer-seal"
					data-part-slot="skinCopy"
					data-part-variant={entry.variant}
				>
					{entry.variant === "default" &&
					hydrated &&
					resolveMacaronPartVariant(themeRuntime.skin, "skinCopy") === "default"
						? (getMacaronSkinConfig(themeRuntime.skin).footerSealLabel ?? "手账封底")
						: (entry.config.footerSealLabel ?? "手账封底")}
				</span>
			{/each}
		</div>

		<div class="mj-card mj-footer-card">
			<div class="mj-footer-top">
				<div class="mj-footer-brand-group">
					<a href="/console/" class="mj-footer-brand-link">
						<span class="mj-footer-title">{siteTitle}</span>
					</a>
					<span class="mj-footer-sep" aria-hidden="true">/</span>
					<MacaronFooterSignature />
				</div>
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
	</div>
</footer>

<style>
	.mj-footer-zone {
		max-width: 1460px;
		margin: 4.2rem auto 0;
		padding: 0 1rem 2.4rem;
		position: relative;
		z-index: 20;
		isolation: isolate;
	}

	/*
	 * 底部基准线 y = 0 严格齐平 .mj-footer-card 顶边：
	 * - 未呼出时角色按钮 z-index: 2 藏于卡片(z-index: 8)之后，向下缩进露出头顶/发饰；
	 * - 呼出后先在卡片后方跃起越过顶边，在最高点切至 z-index: 10 并轻落回 --peek-edge-drop，
	 *   使贴纸底部的桌沿横线与卡片上沿 1:1 对齐，小手与道具自然搭在卡片前缘之上！
	 */
	.mj-peeking-row {
		display: flex;
		align-items: flex-end;
		justify-content: center;
		gap: clamp(0.45rem, 2vw, 1.85rem);
		min-height: clamp(78px, 7.6vw, 102px);
		padding: 0 1rem;
		margin-bottom: 0;
		position: relative;
		z-index: auto;
	}

	.mj-peek-group {
		display: contents;
	}

	.mj-bell-skin-wrap {
		display: block;
		line-height: 0;
	}

	.mj-peek-slot {
		position: relative;
		z-index: auto;
		display: flex;
		flex-direction: column;
		align-items: center;
	}

	/* 按钮热区保持在固定落位，未呼出态的探头位移仅作用于内部 img，杜绝底边悬停抽搐 */
	.mj-peek-btn {
		position: relative;
		z-index: 2;
		border: none;
		background: transparent;
		padding: 0;
		line-height: 0;
		cursor: pointer;
	}

	.mj-peek-btn:not(.is-popped) img {
		transform: translateY(46%);
	}

	.mj-peek-btn:not(.is-popped):hover img,
	.mj-peek-btn:not(.is-popped):focus-visible img {
		transform: translateY(34%) scale(1.03);
	}

	/* 呼出或单点后：从卡片后方跃出、越过顶边切换至前层(z-index:10)，让贴纸横线对齐卡片顶边、小手搭在前缘 */
	.mj-peek-btn.is-popped {
		z-index: 10;
		transform: translateY(var(--peek-edge-drop, 6%));
		animation: mjMascotClimbOut 0.56s cubic-bezier(0.22, 1, 0.36, 1) both;
	}

	.mj-peeking-row.is-summoned .mj-peek-btn.is-popped {
		animation-delay: var(--wave-delay, 0ms);
	}

	.mj-peek-btn.is-speaking {
		z-index: 11;
	}

	@keyframes mjMascotClimbOut {
		0% {
			transform: translateY(46%) scale(0.97);
			z-index: 2;
		}
		48% {
			transform: translateY(-10px) scale(1.03);
			z-index: 2;
		}
		50% {
			transform: translateY(-10px) scale(1.03);
			z-index: 10;
		}
		78% {
			transform: translateY(calc(var(--peek-edge-drop, 6%) + 2px)) scale(1.01, 0.985);
			z-index: 10;
		}
		100% {
			transform: translateY(var(--peek-edge-drop, 6%)) scale(1);
			z-index: 10;
		}
	}

	/*
	 * 统一各角色头部与道具的视觉体量（避免横幅款过矮、竖幅款过高），
	 * 发言态与悬停微抬放在 img 层，与按钮层的攀爬 keyframes 彻底解耦零冲突
	 */
	.mj-peek-btn img {
		display: block;
		height: clamp(76px, 7.4vw, 98px);
		width: auto;
		max-width: clamp(92px, 8.8vw, 118px);
		object-fit: contain;
		filter: var(--mj-sticker-shadow);
		user-select: none;
		-webkit-user-drag: none;
		transform-origin: center bottom;
		transition: transform 0.24s cubic-bezier(0.22, 1.3, 0.36, 1);
	}

	.mj-peek-btn.is-popped:hover img,
	.mj-peek-btn.is-popped:focus-visible img {
		transform: scale(1.045);
	}

	.mj-peek-btn.is-speaking img {
		transform: rotate(-1.5deg) scale(1.06);
	}

	@media (prefers-reduced-motion: reduce) {
		.mj-peek-btn.is-popped {
			animation: none;
			transform: translateY(var(--peek-edge-drop, 6%));
			z-index: 10;
		}
		.mj-peek-btn,
		.mj-peek-btn img {
			transition: none;
		}
	}

	/* 扁平哑光柜台小按铃：严格消除行内基线降部间隙，底座按皮肤 --mj-bell-seat-mb 稳稳坐落在封底卡顶边之上 */
	.mj-counter-bell-slot {
		position: relative;
		z-index: 12;
		display: flex;
		align-items: flex-end;
		margin-left: 0.25rem;
		margin-bottom: var(--mj-bell-seat-mb, -2px);
	}

	.mj-counter-bell {
		--mj-bell-dome: var(--v01-bell-dome, #fce3eb);
		--mj-bell-rim: var(--v01-bell-rim, #e489a4);
		--mj-bell-base: var(--v01-bell-base, #e7c89b);
		--mj-bell-stroke: var(--v01-bell-stroke, #7a4b58);
		--mj-bell-shine: var(--v01-bell-shine, #fffdf9);
		position: relative;
		display: inline-flex;
		align-items: flex-end;
		justify-content: center;
		border: none;
		background: transparent;
		padding: 2px 2px 0;
		color: var(--mj-accent);
		cursor: pointer;
		transform-origin: center bottom;
		transition: transform 0.24s var(--mj-ease-pop, cubic-bezier(0.34, 1.38, 0.64, 1));
	}

	.mj-counter-bell:hover { transform: scale(1.08); }
	.mj-counter-bell:active { transform: scale(0.95); }

	.mj-counter-bell :global(.mj-bell-svg) {
		display: block;
		filter: var(--mj-sticker-shadow);
	}

	.mj-counter-bell :global(.mj-bell-plunger) {
		transition: transform 0.14s cubic-bezier(0.16, 1, 0.3, 1);
		transform-origin: center bottom;
	}

	.mj-counter-bell:hover :global(.mj-bell-plunger) { transform: translateY(-1px); }

	.mj-counter-bell:active :global(.mj-bell-plunger),
	.mj-counter-bell.is-ringing :global(.mj-bell-plunger) {
		transform: translateY(3.2px);
	}

	.mj-counter-bell :global(.mj-bell-waves) {
		opacity: 0;
		transform-origin: center;
		transition: opacity 0.16s ease;
	}

	.mj-counter-bell:hover :global(.mj-bell-waves) { opacity: 0.62; }

	.mj-counter-bell.is-ringing :global(.mj-bell-waves) {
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
		bottom: calc(100% + 4px);
		left: 50%;
		transform: translate(-50%, 4px) scale(0.92);
		padding: 0.2rem 0.54rem;
		border-radius: 6px;
		border: 1.25px dashed var(--mj-accent);
		background-color: var(--mj-paper);
		color: var(--mj-accent-ink);
		font-family: var(--mj-font-display);
		font-size: 0.72rem;
		font-weight: 700;
		line-height: 1.35;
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
		bottom: calc(100% + 16px);
		left: 50%;
		transform: translateX(-50%);
		width: max-content;
		max-width: min(16rem, calc(100vw - 2rem));
		padding: 0.56rem 0.84rem;
		border-radius: 11px;
		border: 1px solid var(--mj-border-strong);
		background-color: var(--mj-paper);
		color: var(--mj-ink);
		font-size: 0.78rem;
		line-height: 1.48;
		box-shadow: var(--mj-shadow-float);
		display: flex;
		flex-direction: column;
		gap: 0.18rem;
		z-index: 30;
		animation: mjBubblePop 0.22s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-peek-group > .mj-peek-slot:first-child .mj-peek-bubble {
		left: 0;
		transform: none;
		animation-name: mjBubblePopEdge;
	}

	.mj-peek-group > .mj-peek-slot:first-child .mj-peek-bubble::after { left: 50px; }

	.mj-peek-group > .mj-peek-slot:nth-of-type(6) .mj-peek-bubble {
		left: auto;
		right: 0;
		transform: none;
		animation-name: mjBubblePopEdge;
	}

	.mj-peek-group > .mj-peek-slot:nth-of-type(6) .mj-peek-bubble::after { left: auto; right: 50px; }

	@keyframes mjBubblePopEdge {
		from { opacity: 0; transform: translateY(6px) scale(0.94); }
		to { opacity: 1; transform: translateY(0) scale(1); }
	}

	.mj-peek-bubble::after {
		content: "";
		position: absolute;
		top: 100%;
		left: 50%;
		width: 8px;
		height: 8px;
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

	/* 外层定位容器不创建堆叠上下文（z-index: auto），让探头店员(z:2/10)与封底卡(z:8)继续精准交错，同时承载右上角骑边主题邮戳 */
	.mj-footer-card-wrap {
		position: relative;
		z-index: auto;
	}

	/* C2 · 封底卡片右上角骑边主题邮戳（不挤占文字行、不被 cyber-vapor overflow:hidden 裁切） */
	.mj-footer-corner-seal {
		position: absolute;
		top: 0;
		right: 1.55rem;
		transform: translateY(-50%);
		z-index: 9;
		display: inline-flex;
		align-items: center;
		pointer-events: none;
	}

	/* 清爽哑光杂货铺手账封底卡片（不透明层 z-index: 8 稳稳遮挡后方缩藏的角色，呼出后店员跃至 z-index: 10 把小手搭在顶边上） */
	.mj-footer-card {
		position: relative;
		z-index: 8;
		padding: 1.32rem 1.8rem 1.24rem;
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
		padding-bottom: 1.05rem;
		border-bottom: 1px solid var(--mj-border);
	}

	.mj-footer-brand-group {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		line-height: 1.25;
	}

	.mj-footer-brand-link {
		display: inline-flex;
		align-items: center;
		color: var(--mj-ink);
		text-decoration: none;
		transition: color 0.16s ease;
	}

	.mj-footer-brand-link:hover { color: var(--mj-accent-ink); }

	.mj-footer-seal {
		font-size: 0.66rem;
		padding: 0.1rem 0.5rem;
		background-color: var(--mj-paper);
		box-shadow: 0 1px 4px color-mix(in srgb, var(--mj-ink) 7%, transparent);
	}

	.mj-footer-title {
		font-family: var(--mj-font-display);
		font-size: 1.06rem;
		font-weight: 700;
	}

	.mj-footer-sep {
		color: var(--mj-ink-3);
		font-size: 0.9rem;
		opacity: 0.68;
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

	@media (max-width: 880px) {
		/* 窄平板与手机端将封底印章挪到左上角，彻底避免与右侧按铃撞车 */
		.mj-footer-corner-seal {
			left: 1rem;
			right: auto;
		}
		.mj-peeking-row {
			gap: clamp(0.22rem, 1.2vw, 0.85rem);
			padding: 0 0.45rem;
		}
	}

	@media (max-width: 680px) {
		.mj-footer-zone { padding: 0 0.65rem 2.6rem; }
		.mj-footer-bottom { padding-right: 0; }
		.mj-peeking-row {
			gap: 0.18rem;
			padding: 0 0.25rem;
			min-height: 64px;
			margin-bottom: 0;
		}
		.mj-peek-btn img {
			height: 60px;
			max-width: 72px;
		}
		.mj-peek-slot { position: static; }
		.mj-peek-group > .mj-peek-slot:first-child .mj-peek-bubble,
		.mj-peek-group > .mj-peek-slot:nth-of-type(6) .mj-peek-bubble,
		.mj-peek-bubble {
			left: 50%;
			right: auto;
			transform: translateX(-50%);
			max-width: calc(100vw - 1.6rem);
			animation-name: mjBubblePop;
		}
		.mj-peek-bubble::after { display: none; }
		.mj-peek-group > .mj-peek-slot:nth-child(5),
		.mj-peek-group > .mj-peek-slot:nth-child(6) { display: none; }
		.mj-counter-bell-slot {
			margin-left: 0.12rem;
			margin-bottom: var(--mj-bell-seat-mb, -2px);
		}
		.mj-counter-bell :global(.mj-bell-svg) { width: 38px; height: 28px; }
		.mj-footer-card { padding: 1.15rem 1.05rem 1.2rem; }
	}
</style>