<script lang="ts">
import { onMount } from "svelte";
import MacaronIcon from "./MacaronIcon.svelte";
import type { MacaronFriendItem } from "./types";
import { playZakkaSfx } from "./zakkaSfx";

interface Props {
	siteTitle: string;
	friends: MacaronFriendItem[];
}

let { siteTitle, friends }: Props = $props();

interface PeekingMascot {
	id: string;
	name: string;
	src: string;
	morning: string;
	afternoon: string;
	evening: string;
	night: string;
}

const PEEK_MASCOTS: PeekingMascot[] = [
	{
		id: "peek-pink",
		name: "草莓双马尾",
		src: "/assets/decor/stickers/peek-pink.webp",
		morning: "早安！今天也要顺顺利利呀~",
		afternoon: "下午茶时间到，来块草莓蛋糕吗？",
		evening: "傍晚的晚霞很温柔，辛苦一天啦！",
		night: "已经很晚咯，看完这篇就早点盖被子睡吧~",
	},
	{
		id: "peek-mint",
		name: "薄荷苏打",
		src: "/assets/decor/stickers/peek-mint.webp",
		morning: "清爽的早晨，最适合来一口冰薄荷汽水！",
		afternoon: "茶室点歌台刚换了新歌单，去听听看 ♪",
		evening: "忙完一天啦，去茶室和大家聊聊天吧~",
		night: "深夜戴着耳机听鎖那的歌，超级治愈。",
	},
	{
		id: "peek-blonde",
		name: "奶油店员",
		src: "/assets/decor/stickers/peek-blonde.webp",
		morning: "欢迎光临冷汐的杂货铺~",
		afternoon: "Live Photo Box 和 Playlist Out 都在项目页里哦~",
		evening: "今天也多谢来逛，明天见！",
		night: "留了一盏暖黄色小台灯给你照亮页面。",
	},
	{
		id: "peek-cat",
		name: "招财猫耳",
		src: "/assets/decor/stickers/peek-cat.webp",
		morning: "喵呜~ 伸个懒腰，发现你来逛杂货铺啦！",
		afternoon: "阳光晒在桌沿上暖烘烘的，摸摸猫头吗？",
		evening: "今天也攒了好多好玩的文章和灵感喵~",
		night: "夜猫子小队集合！不过不许熬太晚喵。",
	},
	{
		id: "peek-lavender",
		name: "芋泥小巫",
		src: "/assets/decor/stickers/peek-lavender.webp",
		morning: "翻开新的一页，祝你今天写代码零报错~",
		afternoon: "上面的幸运签筒抽过没？会推荐 BGM 哦！",
		evening: "把今天的心事折成便利贴夹进书页里吧。",
		night: "星星出来了，施一个一夜好眠的小魔法。",
	},
	{
		id: "peek-brown",
		name: "可可学妹",
		src: "/assets/decor/stickers/peek-brown.webp",
		morning: "热可可泡好啦，慢慢看文章不用着急~",
		afternoon: "点下面的 RSS 或留言板就能和站长常联系！",
		evening: "临走前要不要去留言板留张小纸条呀？",
		night: "晚安好梦，下次再顺路来坐坐哦！",
	},
];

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

function pickTimeGreeting(mascot: PeekingMascot): string {
	const hour = new Date().getHours();
	if (hour >= 5 && hour < 11) return mascot.morning;
	if (hour >= 11 && hour < 17) return mascot.afternoon;
	if (hour >= 17 && hour < 22) return mascot.evening;
	return mascot.night;
}

function handleMascotClick(mascot: PeekingMascot) {
	if (bubbleTimer) clearTimeout(bubbleTimer);
	activeMascotId = mascot.id;
	activeGreeting = pickTimeGreeting(mascot);
	playZakkaSfx("sticker");
	bubbleTimer = setTimeout(() => {
		activeMascotId = null;
	}, 4200);
}

// 柜台桌沿小按铃：按一下发出柔和叮铃声，旁边 6 只小贴纸依次轻轻探头挥手
function pressCounterBell() {
	if (waveTimer) clearTimeout(waveTimer);
	if (bubbleTimer) clearTimeout(bubbleTimer);
	if (bellTimer) clearTimeout(bellTimer);

	bellRinging = true;
	waveAll = true;
	playZakkaSfx("chime");
	activeMascotId = "peek-blonde";
	activeGreeting = "叮~ 谢谢你逛到底部，下次再来玩呀 OωO";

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

const featuredFriends = $derived(friends.slice(0, 6));
const currentYear = new Date().getFullYear();
</script>

<footer class="mj-footer-zone">
	<!-- 趴在页脚纸卡上边缘的 6 只探头贴纸 + 紧挨在柜台边缘的小按铃 -->
	<div
		bind:this={peekingRowEl}
		class="mj-peeking-row"
		class:is-waving={waveAll}
		aria-label="桌边探头小贴纸"
	>
		{#each PEEK_MASCOTS as mascot, idx (mascot.id)}
			<div class="mj-peek-slot" style={`--wave-delay:${idx * 85}ms`}>
				{#if activeMascotId === mascot.id}
					<div class="mj-peek-bubble" role="status">
						<span class="mj-peek-speaker">{mascot.name}</span>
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

		<!-- 放在桌沿的扁平插画风柜台小按铃（按一下旁边的贴纸会依次探头） -->
		<div class="mj-counter-bell-slot">
			<button
				type="button"
				class="mj-counter-bell"
				class:is-ringing={bellRinging}
				aria-label="按一下桌边小铃铛，和探头贴纸打招呼"
				onclick={pressCounterBell}
			>
				<span class="mj-bell-tip" aria-hidden="true">叮~</span>
				<svg class="mj-bell-svg" viewBox="0 0 44 36" width="42" height="34" aria-hidden="true">
					<!-- 声音涟漪线（按下时闪出） -->
					<g class="mj-bell-waves">
						<path d="M9 11c-2 2-2.5 4.5-2 7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
						<path d="M35 11c2 2 2.5 4.5 2 7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
					</g>
					<!-- 顶部小按柄（按压回弹） -->
					<g class="mj-bell-plunger">
						<line x1="22" y1="7" x2="22" y2="12" stroke="var(--mj-bell-stroke)" stroke-width="2" stroke-linecap="round" />
						<rect x="17" y="4.5" width="10" height="3.5" rx="1.75" fill="var(--mj-accent)" stroke="var(--mj-bell-stroke)" stroke-width="1.5" />
					</g>
					<!-- 奶油黄圆顶钟罩（亮暗双模式实色扁平哑光） -->
					<path
						d="M10 27a12 12 0 0 1 24 0Z"
						fill="var(--mj-bell-dome)"
						stroke="var(--mj-bell-stroke)"
						stroke-width="1.7"
						stroke-linejoin="round"
					/>
					<path
						d="M15 21.5a7.5 7.5 0 0 1 5-4.8"
						fill="none"
						stroke="var(--mj-bell-shine)"
						stroke-width="1.8"
						stroke-linecap="round"
					/>
					<!-- 底座 -->
					<rect x="7" y="27" width="30" height="4.5" rx="2.2" fill="var(--mj-bell-base)" stroke="var(--mj-bell-stroke)" stroke-width="1.6" />
				</svg>
			</button>
		</div>
	</div>

	<div class="mj-card mj-card-stitched mj-footer-card">
		<div class="mj-footer-top">
			<a href="/console/" class="mj-footer-brand-link">
				<span class="mj-footer-title">{siteTitle}</span>
				<span class="mj-footer-sep" aria-hidden="true">·</span>
				<strong class="mj-footer-owner">LengxiQwQ</strong>
			</a>
			<nav class="mj-footer-nav" aria-label="页脚快捷链接">
				{#each footerLinks as item (item.href)}
					<a href={item.href} class="mj-footer-link">{item.label}</a>
				{/each}
			</nav>
		</div>

		{#if featuredFriends.length > 0}
			<div class="mj-footer-friends">
				<span class="mj-footer-friends-label">
					<MacaronIcon name="heart" size={13} />
					<span>常逛友邻</span>
				</span>
				<div class="mj-footer-friends-list">
					{#each featuredFriends as f (f.siteurl)}
						<a href={f.siteurl} target="_blank" rel="noopener noreferrer" class="mj-friend-pill">
							{f.title}
						</a>
					{/each}
					<a href="/friends/" class="mj-friend-pill is-more">全部友链 →</a>
				</div>
			</div>
		{/if}

		<!-- 底部左右两侧布局：完整保留原版版权/订阅源与 Powered by Astro & Firefly / Made with 爱心 -->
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
		margin-bottom: -15px;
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
		width: clamp(62px, 6.2vw, 84px);
		height: auto;
		filter: var(--mj-sticker-shadow);
		user-select: none;
		-webkit-user-drag: none;
	}

	/* 柜台桌沿小按铃（紧挨探头贴纸，直观不突兀） */
	.mj-counter-bell-slot {
		position: relative;
		display: flex;
		align-items: flex-end;
		margin-left: 0.2rem;
		margin-bottom: 11px;
	}

	.mj-counter-bell {
		--mj-bell-dome: #fde9aa;
		--mj-bell-base: #e7d5bc;
		--mj-bell-stroke: #4c3d38;
		--mj-bell-shine: #fffdf8;
		position: relative;
		border: none;
		background: transparent;
		padding: 2px;
		color: var(--mj-accent);
		cursor: pointer;
		transition: transform 0.22s cubic-bezier(0.34, 1.56, 0.64, 1);
	}

	:global(html.dark) .mj-counter-bell {
		--mj-bell-dome: #d7b767;
		--mj-bell-base: #4c3f56;
		--mj-bell-stroke: #201926;
		--mj-bell-shine: #f7e9bc;
	}

	.mj-counter-bell:hover {
		transform: translateY(-2px) scale(1.06);
	}

	.mj-counter-bell:active {
		transform: translateY(1px) scale(0.96);
	}

	.mj-bell-svg {
		display: block;
		filter: var(--mj-sticker-shadow);
	}

	.mj-bell-plunger {
		transition: transform 0.14s cubic-bezier(0.34, 1.56, 0.64, 1);
		transform-origin: center bottom;
	}

	.mj-counter-bell:hover .mj-bell-plunger {
		transform: translateY(-1px);
	}

	.mj-counter-bell:active .mj-bell-plunger,
	.mj-counter-bell.is-ringing .mj-bell-plunger {
		transform: translateY(3.2px);
	}

	.mj-bell-waves {
		opacity: 0;
		transform-origin: center;
		transition: opacity 0.16s ease;
	}

	.mj-counter-bell:hover .mj-bell-waves {
		opacity: 0.55;
	}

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
		padding: 0.14rem 0.44rem;
		border-radius: 999px;
		border: 1px solid var(--mj-border-strong);
		background: var(--mj-paper);
		color: var(--mj-accent-ink);
		font-family: var(--mj-font-display);
		font-size: 0.68rem;
		font-weight: 700;
		white-space: nowrap;
		box-shadow: var(--mj-shadow-sm);
		opacity: 0;
		pointer-events: none;
		transition: opacity 0.16s ease, transform 0.22s cubic-bezier(0.34, 1.56, 0.64, 1);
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
		max-width: min(15.5rem, calc(100vw - 2rem));
		padding: 0.55rem 0.8rem;
		border-radius: 14px;
		border: 1.5px solid var(--mj-border-strong);
		background: var(--mj-paper);
		color: var(--mj-ink);
		font-size: 0.78rem;
		line-height: 1.48;
		box-shadow: var(--mj-shadow-float);
		display: flex;
		flex-direction: column;
		gap: 0.16rem;
		z-index: 25;
		animation: mjBubblePop 0.22s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-peek-slot:first-child .mj-peek-bubble {
		left: 0;
		transform: none;
		animation-name: mjBubblePopEdge;
	}

	.mj-peek-slot:first-child .mj-peek-bubble::after {
		left: 34px;
	}

	.mj-peek-slot:nth-of-type(6) .mj-peek-bubble {
		left: auto;
		right: 0;
		transform: none;
		animation-name: mjBubblePopEdge;
	}

	.mj-peek-slot:nth-of-type(6) .mj-peek-bubble::after {
		left: auto;
		right: 26px;
	}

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
		border-right: 1.5px solid var(--mj-border-strong);
		border-bottom: 1.5px solid var(--mj-border-strong);
		transform: translate(-50%, -50%) rotate(45deg);
	}

	.mj-peek-speaker {
		font-size: 0.7rem;
		font-weight: 700;
		color: var(--mj-accent-ink);
	}

	@keyframes mjBubblePop {
		from { opacity: 0; transform: translate(-50%, 6px) scale(0.94); }
		to { opacity: 1; transform: translate(-50%, 0) scale(1); }
	}

	.mj-footer-card {
		position: relative;
		z-index: 5;
		padding: 1.5rem 1.75rem 1.4rem;
	}

	.mj-footer-top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.85rem 1rem;
		padding-bottom: 0.95rem;
		border-bottom: 1px dashed var(--mj-border);
	}

	.mj-footer-brand-link {
		display: inline-flex;
		align-items: baseline;
		gap: 0.42rem;
		color: var(--mj-ink);
		text-decoration: none;
		transition: color 0.16s ease;
	}

	.mj-footer-brand-link:hover {
		color: var(--mj-accent-ink);
	}

	.mj-footer-title {
		font-family: var(--mj-font-display);
		font-size: 1.04rem;
		font-weight: 700;
	}

	.mj-footer-sep {
		color: var(--mj-ink-3);
	}

	.mj-footer-owner {
		font-family: var(--mj-font-mono);
		font-size: 0.84rem;
		font-weight: 700;
		color: var(--mj-ink-2);
	}

	.mj-footer-nav {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem 0.72rem;
	}

	.mj-footer-link {
		--fl-tilt: -1.4deg;
		--fl-bg: var(--mj-accent-soft);
		position: relative;
		z-index: 1;
		padding: 0.18rem 0.38rem;
		font-size: 0.83rem;
		font-weight: 600;
		color: var(--mj-ink-2);
		text-decoration: none;
		transition: color 0.16s ease;
	}

	.mj-footer-link:nth-child(2n) {
		--fl-tilt: 1.2deg;
		--fl-bg: var(--mj-mint-soft);
	}

	.mj-footer-link:nth-child(3n) {
		--fl-tilt: -1deg;
		--fl-bg: var(--mj-lemon-soft);
	}

	.mj-footer-link::before {
		content: "";
		position: absolute;
		left: 0.04rem;
		right: 0.04rem;
		top: 52%;
		height: 1.2rem;
		border-radius: 9px 4px 10px 5px / 5px 9px 4px 9px;
		background: var(--fl-bg);
		z-index: -1;
		transform-origin: left center;
		transform: translateY(-50%) rotate(var(--fl-tilt)) scaleX(0);
		opacity: 0;
		transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.15s ease;
	}

	.mj-footer-link:hover {
		color: var(--mj-ink);
	}

	.mj-footer-link:hover::before {
		transform: translateY(-50%) rotate(var(--fl-tilt)) scaleX(1);
		opacity: 1;
	}

	.mj-footer-friends {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.55rem 0.75rem;
		padding: 0.85rem 0;
		border-bottom: 1px dashed var(--mj-border);
	}

	.mj-footer-friends-label {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		font-size: 0.76rem;
		font-weight: 700;
		color: var(--mj-pink-ink);
	}

	.mj-footer-friends-list {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}

	.mj-friend-pill {
		padding: 0.22rem 0.6rem;
		border-radius: 6px;
		border: 1px solid var(--mj-border);
		background: var(--mj-paper-warm);
		color: var(--mj-ink-2);
		font-size: 0.75rem;
		font-weight: 500;
		text-decoration: none;
		transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
	}

	.mj-friend-pill:hover {
		border-color: var(--mj-accent);
		background: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
	}

	.mj-friend-pill.is-more {
		background: var(--mj-mint-soft);
		color: var(--mj-mint-ink);
		border-color: transparent;
		font-weight: 600;
	}

	/* 原版页脚版权与 Made with 爱心信息区（左右两侧对称分布） */
	.mj-footer-bottom {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 1.25rem;
		padding-top: 0.92rem;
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

	.mj-colophon-group.is-right {
		justify-content: flex-end;
	}

	@media (max-width: 1580px) {
		.mj-footer-bottom {
			padding-right: 2.6rem;
		}
	}

	.mj-col-sep {
		opacity: 0.55;
	}

	.mj-col-link {
		color: var(--mj-accent-ink);
		font-weight: 600;
		text-decoration: none;
		border-bottom: 1px dashed transparent;
		transition: border-color 0.16s ease, opacity 0.16s ease;
	}

	.mj-col-link:hover {
		border-bottom-color: currentColor;
	}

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
		transition: transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);
	}

	.mj-made-with:hover .mj-love-heart {
		transform: scale(1.24);
	}

	@media (max-width: 680px) {
		.mj-footer-zone {
			padding: 0 0.65rem 6.2rem;
		}
		.mj-footer-bottom {
			padding-right: 0;
		}
		.mj-peeking-row {
			gap: 0.2rem;
			margin-bottom: -10px;
		}
		.mj-peek-slot {
			position: static;
		}
		.mj-peek-slot:first-child .mj-peek-bubble,
		.mj-peek-slot:nth-of-type(6) .mj-peek-bubble,
		.mj-peek-bubble {
			left: 50%;
			right: auto;
			transform: translateX(-50%);
			max-width: calc(100vw - 1.6rem);
			animation-name: mjBubblePop;
		}
		.mj-peek-bubble::after {
			display: none;
		}
		.mj-peek-slot:nth-child(5),
		.mj-peek-slot:nth-child(6) {
			display: none;
		}
		.mj-counter-bell-slot {
			margin-bottom: 6px;
		}
		.mj-bell-svg {
			width: 34px;
			height: 28px;
		}
		.mj-footer-card {
			padding: 1.2rem 1.1rem;
		}
	}
</style>
