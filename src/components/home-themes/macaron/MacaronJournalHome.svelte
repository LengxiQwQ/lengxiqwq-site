<script lang="ts">
import { onMount } from "svelte";
import { DARK_MODE, LIGHT_MODE } from "@/constants/constants";
import { setTheme } from "@/utils/setting-utils";
import MacaronCenterFeed from "./MacaronCenterFeed.svelte";
import MacaronFooter from "./MacaronFooter.svelte";
import MacaronIcon from "./MacaronIcon.svelte";
import MacaronLeftRail from "./MacaronLeftRail.svelte";
import MacaronNavbar from "./MacaronNavbar.svelte";
import MacaronRightRail from "./MacaronRightRail.svelte";
import MacaronSearchModal from "./MacaronSearchModal.svelte";
import { createMusicBridge } from "./musicStore.svelte";
import type { MacaronAccentKey, MacaronHomeData } from "./types";
import ZakkaGrandHero from "./ZakkaGrandHero.svelte";
import {
	loadZakkaSfxEnabled,
	playZakkaSfx,
	setZakkaSfxEnabled,
} from "./zakkaSfx";

interface Props {
	data: MacaronHomeData;
}

let { data }: Props = $props();

let isDark = $state(false);
let sfxEnabled = $state(false);
let activeAccent = $state<MacaronAccentKey>("strawberry");
let selectedCategory = $state<string | null>(null);
let selectedTag = $state<string | null>(null);
let searchOpen = $state(false);
let toastMessage = $state<string | null>(null);
let toastTimer: ReturnType<typeof setTimeout> | null = null;

// 右下角和纸进度书签状态
let showBookmark = $state(false);
let scrollPct = $state(0);

const music = createMusicBridge(data.playlist);

function showToast(msg: string) {
	if (toastTimer) clearTimeout(toastTimer);
	toastMessage = msg;
	toastTimer = setTimeout(() => {
		toastMessage = null;
	}, 2900);
}

function toggleDarkMode() {
	const nextDark = !isDark;
	isDark = nextDark;
	setTheme(nextDark ? DARK_MODE : LIGHT_MODE);
}

function toggleSfx() {
	const next = !sfxEnabled;
	sfxEnabled = next;
	setZakkaSfxEnabled(next);
	showToast(next ? "轻音效已开启 ♪" : "已静音");
}

function handleChangeAccent(accent: MacaronAccentKey) {
	activeAccent = accent;
	if (typeof document !== "undefined") {
		document.documentElement.setAttribute("data-macaron-accent", accent);
	}
	try {
		localStorage.setItem("lengxi-macaron-accent", accent);
	} catch {}
}

function scrollToDesk() {
	playZakkaSfx("paper");
	const desk = document.getElementById("mj-zakka-desk");
	if (desk) {
		desk.scrollIntoView({ behavior: "smooth", block: "start" });
	}
}

function scrollToTop() {
	playZakkaSfx("chime");
	window.scrollTo({ top: 0, behavior: "smooth" });
}

function handleSelectCategory(cat: string | null) {
	selectedCategory = cat;
	if (cat !== null) {
		const el = document.getElementById("mj-articles-anchor");
		if (el) {
			el.scrollIntoView({ behavior: "smooth", block: "start" });
		}
	}
}

function handleSelectTag(tag: string | null) {
	selectedTag = tag;
	if (tag !== null) {
		const el = document.getElementById("mj-articles-anchor");
		if (el) {
			el.scrollIntoView({ behavior: "smooth", block: "start" });
		}
	}
}

onMount(() => {
	sfxEnabled = loadZakkaSfxEnabled();

	const syncDark = () => {
		isDark = document.documentElement.classList.contains("dark");
	};
	syncDark();

	const savedAccent = document.documentElement.getAttribute(
		"data-macaron-accent",
	);
	if (
		savedAccent === "strawberry" ||
		savedAccent === "mint" ||
		savedAccent === "sky" ||
		savedAccent === "lavender" ||
		savedAccent === "lemon"
	) {
		activeAccent = savedAccent;
	}

	const observer = new MutationObserver(syncDark);
	observer.observe(document.documentElement, {
		attributes: true,
		attributeFilter: ["class"],
	});

	// 缓存页面总可滚高度（严禁在 scroll 回调内同步读取 scrollHeight 触发布局回流）
	let cachedMaxScroll = 1;
	let cachedThreshold = 420;
	let scrollRaf = 0;

	const measureScrollBounds = () => {
		cachedMaxScroll = Math.max(
			1,
			document.documentElement.scrollHeight - window.innerHeight,
		);
		cachedThreshold = window.innerHeight * 0.55;
	};

	const syncScrollState = () => {
		scrollRaf = 0;
		const y = window.scrollY;
		const nextShow = y > cachedThreshold;
		if (nextShow !== showBookmark) showBookmark = nextShow;
		const nextPct = Math.min(
			100,
			Math.max(0, Math.round((y / cachedMaxScroll) * 100)),
		);
		if (nextPct !== scrollPct) scrollPct = nextPct;
	};

	const onScroll = () => {
		if (!scrollRaf) {
			scrollRaf = requestAnimationFrame(syncScrollState);
		}
	};

	const resizeObserver =
		typeof ResizeObserver !== "undefined"
			? new ResizeObserver(measureScrollBounds)
			: null;
	resizeObserver?.observe(document.documentElement);

	const onGlobalKey = (e: KeyboardEvent) => {
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
			if (!document.documentElement.hasAttribute("data-home-theme-active")) {
				return;
			}
			e.preventDefault();
			searchOpen = !searchOpen;
		}
	};

	measureScrollBounds();
	syncScrollState();
	const cleanupMusic = music.mount();
	window.addEventListener("scroll", onScroll, { passive: true });
	window.addEventListener("resize", measureScrollBounds, { passive: true });
	window.addEventListener("theme-change", syncDark);
	document.addEventListener("keydown", onGlobalKey);

	return () => {
		observer.disconnect();
		resizeObserver?.disconnect();
		if (scrollRaf) cancelAnimationFrame(scrollRaf);
		cleanupMusic();
		window.removeEventListener("scroll", onScroll);
		window.removeEventListener("resize", measureScrollBounds);
		window.removeEventListener("theme-change", syncDark);
		document.removeEventListener("keydown", onGlobalKey);
		if (toastTimer) clearTimeout(toastTimer);
	};
});
</script>

<div id="macaron-journal-root" class="mj-shell">
	<!-- 全局轻量 SVG 手工纸微毛边滤镜（仅作用于静态纸卡底面伪元素，不糊文字图片；勿用 display:none 以免滤镜失效） -->
	<svg class="mj-svg-defs" width="0" height="0" aria-hidden="true" focusable="false">
		<defs>
			<filter id="mj-paper-edge" x="-4%" y="-4%" width="108%" height="108%">
				<feTurbulence type="fractalNoise" baseFrequency="0.038" numOctaves="2" seed="7" result="noise" />
				<feDisplacementMap in="SourceGraphic" in2="noise" scale="2.5" xChannelSelector="R" yChannelSelector="G" />
			</filter>
		</defs>
	</svg>

	<!-- 1. 首屏全宽高清大壁纸 Hero（实体手账毛边扉页 + 垂挂斜纹彩色书签丝带 + 可拖拽贴纸） -->
	<ZakkaGrandHero
		siteTitle={data.siteTitle}
		subtitles={data.subtitles}
		avatar={data.profile.avatar}
		ownerName={data.profile.name}
		socialLinks={data.profile.links}
		{sfxEnabled}
		onToggleSfx={toggleSfx}
		onCopyToast={showToast}
		onScrollToDesk={scrollToDesk}
	/>

	<!-- 2. 首屏停靠底边、向下滚动无缝置顶的手账柜台导航栏 -->
	<MacaronNavbar
		siteTitle={data.siteTitle}
		siteLogo={data.siteLogo}
		navLinks={data.navLinks}
		siteSwitcher={data.siteSwitcher}
		{isDark}
		isPlayingMusic={music.state.isPlaying}
		{sfxEnabled}
		{activeAccent}
		onOpenSearch={() => (searchOpen = true)}
		onToggleMusic={() => music.togglePlay()}
		onToggleDark={toggleDarkMode}
		onToggleSfx={toggleSfx}
		onChangeAccent={handleChangeAccent}
	/>

	<!-- 3. 杂货铺三栏手账桌面（左侧实物文具 · 中间货架与手账内页 · 右侧小发票与便签墙） -->
	<main id="mj-zakka-desk" class="mj-workspace">
		<div class="mj-left-col">
			<MacaronLeftRail
				profile={data.profile}
				announcement={data.announcement}
				activityMap={data.activityMap}
				musicState={music.state}
				onCopyToast={showToast}
				onTogglePlay={() => music.togglePlay()}
				onPrevTrack={() => music.playPrev()}
				onNextTrack={() => music.playNext()}
				onCycleMode={() => music.cyclePlayMode()}
				onSeekMusic={(pct) => music.seek(pct)}
				onSeekToTime={(sec) => music.seekToTime(sec)}
				onSetVolume={(val) => music.setVolume(val)}
				onToggleMute={() => music.toggleMute()}
				onSelectTrack={(idx) => music.playTrack(idx)}
			/>
		</div>

		<div class="mj-center-col">
			<MacaronCenterFeed
				projects={data.projects}
				posts={data.posts}
				categories={data.categories}
				{selectedCategory}
				{selectedTag}
				initialPage={data.initialPage}
				onSelectCategory={handleSelectCategory}
				onSelectTag={handleSelectTag}
				onOpenSearch={() => (searchOpen = true)}
			/>
		</div>

		<div class="mj-right-col">
			<MacaronRightRail
				dynamics={data.dynamics}
				friends={data.friends}
				albums={data.albums}
				stats={data.stats}
				commentConfig={data.commentConfig}
				authorName={data.profile.name}
				playlist={music.state.playlist}
				onSelectTrack={(idx) => music.playTrackEnsure(idx)}
				onToast={showToast}
			/>
		</div>
	</main>

	<!-- 4. 6 只趴桌探头店员 + 摇铃齐探头页脚 -->
	<MacaronFooter siteTitle={data.siteTitle} friends={data.friends} />

	<!-- 5. 右下角和纸折纸阅读进度书签（滚过 Hero 后优雅滑出） -->
	{#if showBookmark}
		<div class="mj-origami-bookmark" role="navigation" aria-label="手账快捷书签">
			<button
				type="button"
				class="mj-bm-btn"
				aria-label="回到顶部欣赏大壁纸"
				title="回到大壁纸"
				onclick={scrollToTop}
			>
				<MacaronIcon name="arrow-up" size={14} />
				<span class="mj-bm-pct mj-tabular">{scrollPct}%</span>
			</button>
			<span class="mj-bm-line" aria-hidden="true"></span>
			<a href="/chat/" class="mj-bm-btn is-tea" aria-label="去互联茶室" title="去茶室">
				<MacaronIcon name="tea" size={14} />
			</a>
		</div>
	{/if}

	<!-- 全站搜索手账弹窗 -->
	<MacaronSearchModal
		open={searchOpen}
		posts={data.posts}
		projects={data.projects}
		onClose={() => (searchOpen = false)}
	/>

	<!-- 杂货铺彩蛋与操作提示条 -->
	{#if toastMessage}
		<div class="mj-toast" role="status" aria-live="polite">
			{toastMessage}
		</div>
	{/if}
</div>

<style>
	.mj-shell {
		min-height: 100vh;
		position: relative;
	}

	.mj-svg-defs {
		position: fixed;
		width: 0;
		height: 0;
		overflow: hidden;
		pointer-events: none;
		opacity: 0;
	}

	.mj-workspace {
		max-width: 1460px;
		margin: 1.45rem auto 0;
		padding: 0 1.1rem;
		display: grid;
		grid-template-columns: 280px minmax(0, 1fr) 280px;
		gap: 1.4rem;
		align-items: stretch;
		scroll-margin-top: calc(var(--mj-nav-h) + 0.75rem);
	}

	.mj-left-col,
	.mj-center-col,
	.mj-right-col {
		min-width: 0;
		contain: style;
	}

	.mj-center-col,
	.mj-right-col {
		align-self: start;
	}

	/* 右下角和纸折纸书签（宽屏立式悬浮；<=1560px 自动收拢为贴右边框轻巧侧耳，不遮挡右侧栏内容） */
	.mj-origami-bookmark {
		position: fixed;
		right: 18px;
		bottom: 24px;
		z-index: 55;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.25rem;
		padding: 0.42rem 0.34rem 0.75rem;
		background: var(--mj-paper);
		border: 1.5px solid var(--mj-border-strong);
		border-radius: 10px 10px 3px 3px;
		box-shadow: var(--mj-shadow-float);
		clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 89%, 0 100%);
		animation: mjBookmarkIn 0.24s cubic-bezier(0.22, 1, 0.36, 1);
		transition:
			transform 0.22s cubic-bezier(0.22, 1, 0.36, 1),
			border-color 0.2s ease,
			opacity 0.2s ease;
	}

	@media (max-width: 1560px) {
		.mj-origami-bookmark {
			right: 0;
			bottom: 20px;
			padding: 0.32rem 0.16rem 0.38rem 0.22rem;
			border-right: none;
			border-radius: 10px 0 0 10px;
			clip-path: none;
			opacity: 0.86;
		}
		.mj-origami-bookmark:hover {
			opacity: 1;
		}
		.mj-origami-bookmark .mj-bm-btn {
			width: 1.85rem;
			padding: 0.24rem 0;
		}
		.mj-origami-bookmark .mj-bm-pct {
			font-size: 0.54rem;
		}
	}

	.mj-origami-bookmark:hover {
		transform: translateY(-3px);
		border-color: var(--mj-accent);
	}

	.mj-bm-btn :global(svg) {
		transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-bm-btn:hover :global(svg) {
		transform: translateY(-2px);
	}

	@keyframes mjBookmarkIn {
		from { opacity: 0; transform: translateY(14px); }
		to { opacity: 1; transform: translateY(0); }
	}

	.mj-bm-btn {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 2px;
		width: 2.3rem;
		padding: 0.32rem 0;
		border-radius: 7px;
		border: none;
		background: transparent;
		color: var(--mj-ink-2);
		text-decoration: none;
		cursor: pointer;
		transition: background-color 0.15s ease, color 0.15s ease;
	}

	.mj-bm-btn:hover {
		background: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
	}

	.mj-bm-btn.is-tea:hover {
		background: var(--mj-mint-soft);
		color: var(--mj-mint-ink);
	}

	.mj-bm-pct {
		font-family: var(--mj-font-mono);
		font-size: 0.58rem;
		font-weight: 700;
	}

	.mj-bm-line {
		width: 1.4rem;
		border-top: 1px dashed var(--mj-border-strong);
	}

	.mj-toast {
		position: fixed;
		left: 50%;
		bottom: 1.65rem;
		transform: translateX(-50%);
		z-index: 160;
		padding: 0.58rem 1.15rem;
		border-radius: 10px;
		border: 1.5px dashed var(--mj-accent);
		background: var(--mj-paper);
		color: var(--mj-ink);
		font-size: 0.84rem;
		font-weight: 600;
		box-shadow: var(--mj-shadow-float);
		animation: mjToastUp 0.2s cubic-bezier(0.22, 1, 0.36, 1);
	}

	@keyframes mjToastUp {
		from { opacity: 0; transform: translate(-50%, 8px); }
		to { opacity: 1; transform: translate(-50%, 0); }
	}

	@media (max-width: 1340px) {
		.mj-workspace {
			grid-template-columns: 260px minmax(0, 1fr) 260px;
			gap: 1.1rem;
		}
	}

	@media (max-width: 1199px) {
		.mj-workspace {
			grid-template-columns: 270px minmax(0, 1fr);
			gap: 1.2rem;
		}

		.mj-right-col {
			grid-column: 1 / -1;
		}

		.mj-right-col :global(.mj-right-rail) {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			align-items: start;
		}
	}

	@media (max-width: 959px) {
		.mj-workspace {
			grid-template-columns: minmax(0, 1fr);
			padding: 0 0.75rem;
			margin-top: 1.05rem;
			gap: 1.2rem;
		}

		.mj-center-col { order: 1; }
		.mj-left-col { order: 2; }
		.mj-right-col { order: 3; }

		.mj-right-col :global(.mj-right-rail) {
			display: flex;
			flex-direction: column;
			align-items: stretch;
		}

		.mj-origami-bookmark {
			right: 0;
			bottom: 14px;
		}
	}
</style>
