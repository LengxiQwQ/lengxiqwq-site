<script lang="ts">
import { onMount, type Snippet, untrack } from "svelte";
import { DARK_MODE, LIGHT_MODE } from "@/constants/constants";
import { setTheme } from "@/utils/setting-utils";
import MacaronFooter from "./MacaronFooter.svelte";
import MacaronIcon from "./MacaronIcon.svelte";
import MacaronLeftRail from "./MacaronLeftRail.svelte";
import MacaronNavbar from "./MacaronNavbar.svelte";
import MacaronRightRail from "./MacaronRightRail.svelte";
import MacaronSearchModal from "./MacaronSearchModal.svelte";
import { createMusicBridge } from "./musicStore.svelte";
import type {
	MacaronAccentKey,
	MacaronBaseShellData,
	MacaronShellLayout,
} from "./types";
import { VARIANT_ID } from "./variantAssets";
import {
	loadZakkaSfxEnabled,
	playZakkaSfx,
	setZakkaSfxEnabled,
} from "./zakkaSfx";

export interface MacaronShellContext {
	showToast: (msg: string) => void;
	openSearch: () => void;
	scrollToDesk: () => void;
	scrollToTop: () => void;
	readonly sfxEnabled: boolean;
	toggleSfx: () => void;
	readonly isDark: boolean;
	toggleDarkMode: () => void;
	readonly activeAccent: MacaronAccentKey;
	changeAccent: (accent: MacaronAccentKey) => void;
}

interface Props {
	data: MacaronBaseShellData;
	/** 桌面端布局模式：三栏（默认） / 左栏+主栏 / 主栏+右栏 / 单栏居中 */
	layout?: MacaronShellLayout;
	/** 当前路由路径（默认自动同步 window.location.pathname，用于导航栏高亮） */
	currentPath?: string;
	/** 是否展示底部互动店员页脚（默认 true） */
	showFooter?: boolean;
	/** 显示右下角和纸进度书签的滚动阈值（px）；缺省时有 Hero 为 55vh，无 Hero 为 260px */
	bookmarkThreshold?: number;
	/** 可选首屏 Hero 插槽（如首页 ZakkaGrandHero 或子页面手账扉页） */
	hero?: Snippet<[MacaronShellContext]>;
	/** 可选自定义左侧栏（省略时默认渲染 MacaronLeftRail） */
	leftRail?: Snippet<[MacaronShellContext]>;
	/** 主内容区 */
	children?: Snippet<[MacaronShellContext]>;
	/** 可选自定义右侧栏（省略时默认渲染 MacaronRightRail） */
	rightRail?: Snippet<[MacaronShellContext]>;
}

let {
	data,
	layout = "three-col",
	currentPath,
	showFooter = true,
	bookmarkThreshold,
	hero,
	leftRail,
	children,
	rightRail,
}: Props = $props();

let isDark = $state(false);
let sfxEnabled = $state(false);
let activeAccent = $state<MacaronAccentKey>("strawberry");
let searchOpen = $state(false);
let toastMessage = $state<string | null>(null);
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let runtimePath = $state("/");

// 右下角和纸进度书签状态
let showBookmark = $state(false);
let scrollPct = $state(0);

const music = createMusicBridge(untrack(() => data.playlist));

const showLeft = $derived(layout === "three-col" || layout === "two-col-left");
const showRight = $derived(
	layout === "three-col" || layout === "two-col-right",
);
const resolvedPath = $derived(currentPath ?? runtimePath);
const hasHero = $derived(Boolean(hero));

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

const shellContext: MacaronShellContext = {
	showToast,
	openSearch: () => {
		searchOpen = true;
	},
	scrollToDesk,
	scrollToTop,
	get sfxEnabled() {
		return sfxEnabled;
	},
	toggleSfx,
	get isDark() {
		return isDark;
	},
	toggleDarkMode,
	get activeAccent() {
		return activeAccent;
	},
	changeAccent: handleChangeAccent,
};

onMount(() => {
	document.documentElement.setAttribute("data-macaron-variant", VARIANT_ID);
	sfxEnabled = loadZakkaSfxEnabled();
	runtimePath = window.location.pathname || "/";

	const syncDark = () => {
		isDark = document.documentElement.classList.contains("dark");
	};
	syncDark();

	const syncPath = () => {
		runtimePath = window.location.pathname || "/";
	};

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
		cachedThreshold =
			bookmarkThreshold !== undefined
				? bookmarkThreshold
				: hasHero
					? window.innerHeight * 0.55
					: 260;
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
	document.addEventListener("swup:content:replace", syncPath);
	document.addEventListener("keydown", onGlobalKey);

	return () => {
		if (
			document.documentElement.getAttribute("data-macaron-variant") ===
			VARIANT_ID
		) {
			document.documentElement.removeAttribute("data-macaron-variant");
		}
		observer.disconnect();
		resizeObserver?.disconnect();
		if (scrollRaf) cancelAnimationFrame(scrollRaf);
		cleanupMusic();
		window.removeEventListener("scroll", onScroll);
		window.removeEventListener("resize", measureScrollBounds);
		window.removeEventListener("theme-change", syncDark);
		document.removeEventListener("swup:content:replace", syncPath);
		document.removeEventListener("keydown", onGlobalKey);
		if (toastTimer) clearTimeout(toastTimer);
	};
});
</script>

<div id="macaron-journal-root" class="mj-shell" data-macaron-variant={VARIANT_ID}>
	<!-- 1. 可选首屏 Hero 插槽（首页挂载 ZakkaGrandHero；子页面可省略或传自定义扉页） -->
	{#if hero}
		{@render hero(shellContext)}
	{/if}

	<!-- 2. 全站通栏蕾丝糖纸手账柜台导航栏 -->
	<MacaronNavbar
		siteTitle={data.siteTitle}
		siteLogo={data.siteLogo}
		navLinks={data.navLinks}
		siteSwitcher={data.siteSwitcher}
		currentPath={resolvedPath}
		{hasHero}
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

	<!-- 3. 杂货铺手账桌面 -->
	<main
		id="mj-zakka-desk"
		class={`mj-workspace layout-${layout}`}
	>
		{#if showLeft}
			<div class="mj-left-col">
				{#if leftRail}
					{@render leftRail(shellContext)}
				{:else}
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
				{/if}
			</div>
		{/if}

		<div class="mj-center-col">
			{#if children}
				{@render children(shellContext)}
			{/if}
		</div>

		{#if showRight}
			<div class="mj-right-col">
				{#if rightRail}
					{@render rightRail(shellContext)}
				{:else}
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
				{/if}
			</div>
		{/if}
	</main>

	<!-- 4. 6 只趴桌探头店员 + 甜点摇铃页脚 -->
	{#if showFooter}
		<MacaronFooter siteTitle={data.siteTitle} friends={data.friends} />
	{/if}

	<!-- 5. 右下角蕾丝糖纸进度书签（悬停严禁任何位移，保持原地稳固！） -->
	{#if showBookmark}
		<div class="mj-origami-bookmark" role="navigation" aria-label="手账快捷书签">
			<button
				type="button"
				class="mj-bm-btn is-top"
				aria-label={hasHero ? "回到顶部欣赏大壁纸" : "回到页面顶部"}
				title={hasHero ? "回到大壁纸" : "回到顶部"}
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
		posts={data.posts ?? []}
		projects={data.projects ?? []}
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

	.mj-workspace {
		max-width: 1460px;
		margin: 1.45rem auto 0;
		padding: 0 1.1rem;
		display: grid;
		gap: 1.4rem;
		align-items: stretch;
		scroll-margin-top: calc(var(--mj-nav-h) + 0.75rem);
	}

	.mj-workspace.layout-three-col {
		grid-template-columns: 280px minmax(0, 1fr) 280px;
	}

	.mj-workspace.layout-two-col-left {
		grid-template-columns: 280px minmax(0, 1fr);
	}

	.mj-workspace.layout-two-col-right {
		grid-template-columns: minmax(0, 1fr) 280px;
	}

	.mj-workspace.layout-single {
		max-width: 1080px;
		grid-template-columns: minmax(0, 1fr);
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

	/* 右下角蕾丝糖纸书签（悬停 0 位移、原地稳固） */
	.mj-origami-bookmark {
		position: fixed;
		right: 18px;
		bottom: 24px;
		z-index: 55;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.24rem;
		padding: 0.36rem 0.36rem 0.84rem;
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		border: 1.5px dashed var(--v01-lace-outer);
		border-radius: 11px 11px 3px 3px;
		box-shadow: var(--mj-shadow-float);
		clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 89%, 0 100%);
		animation: mjBookmarkIn 0.24s var(--mj-ease-paper);
		transition:
			border-color 0.2s ease,
			border-style 0.2s ease,
			box-shadow 0.2s ease,
			opacity 0.2s ease;
	}

	.mj-origami-bookmark::before {
		content: "";
		position: absolute;
		inset: 3px 3px 10px 3px;
		border: 1px dotted var(--v01-lace-inner);
		border-radius: 7px 7px 2px 2px;
		pointer-events: none;
	}

	@media (max-width: 1560px) {
		.mj-origami-bookmark {
			right: 0;
			bottom: 20px;
			padding: 0.32rem 0.16rem 0.38rem 0.24rem;
			border-right: none;
			border-radius: 10px 0 0 10px;
			clip-path: none;
			opacity: 0.92;
		}
		.mj-origami-bookmark::before {
			inset: 3px 0 3px 3px;
			border-right: none;
			border-radius: 7px 0 0 7px;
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
		border-style: dotted;
		border-color: var(--mj-accent);
	}

	@keyframes mjBookmarkIn {
		from {
			opacity: 0;
			transform: translateY(14px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}

	.mj-bm-btn {
		position: relative;
		z-index: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 2px;
		width: 2.3rem;
		padding: 0.32rem 0;
		border-radius: 8px;
		border: 1px dashed transparent;
		background: transparent;
		color: var(--mj-ink-2);
		text-decoration: none;
		cursor: pointer;
		transition: border-color 0.16s ease, color 0.16s ease;
	}

	.mj-bm-btn:hover {
		border-color: var(--mj-accent);
		background-image: var(--v01-candy-stripe);
		color: var(--mj-accent-ink);
	}

	.mj-bm-btn.is-tea:hover {
		border-color: var(--mj-mint);
		background-image: var(--v01-candy-stripe-mint);
		color: var(--mj-mint-ink);
	}

	.mj-bm-pct {
		font-family: var(--mj-font-mono);
		font-size: 0.58rem;
		font-weight: 700;
	}

	.mj-bm-line {
		width: 1.4rem;
		border-top: 1px dotted var(--v01-lace-outer);
	}

	.mj-toast {
		position: fixed;
		left: 50%;
		bottom: 1.65rem;
		transform: translateX(-50%);
		z-index: 160;
		padding: 0.58rem 1.18rem;
		border-radius: 999px;
		border: 1.5px dashed var(--mj-accent);
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		color: var(--mj-ink);
		font-size: 0.84rem;
		font-weight: 600;
		box-shadow:
			inset 0 0 0 2.5px var(--mj-paper),
			var(--mj-shadow-float);
		animation: mjToastUp 0.2s var(--mj-ease-paper);
	}

	@keyframes mjToastUp {
		from {
			opacity: 0;
			transform: translate(-50%, 8px);
		}
		to {
			opacity: 1;
			transform: translate(-50%, 0);
		}
	}

	@media (max-width: 1340px) {
		.mj-workspace {
			gap: 1.1rem;
		}
		.mj-workspace.layout-three-col {
			grid-template-columns: 260px minmax(0, 1fr) 260px;
		}
		.mj-workspace.layout-two-col-left {
			grid-template-columns: 260px minmax(0, 1fr);
		}
		.mj-workspace.layout-two-col-right {
			grid-template-columns: minmax(0, 1fr) 260px;
		}
	}

	@media (max-width: 1199px) {
		.mj-workspace.layout-three-col {
			grid-template-columns: 270px minmax(0, 1fr);
			gap: 1.2rem;
		}

		.mj-workspace.layout-three-col .mj-right-col {
			grid-column: 1 / -1;
		}

		.mj-workspace.layout-three-col .mj-right-col :global(.mj-right-rail) {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			align-items: start;
		}
	}

	@media (max-width: 959px) {
		.mj-workspace,
		.mj-workspace.layout-three-col,
		.mj-workspace.layout-two-col-left,
		.mj-workspace.layout-two-col-right,
		.mj-workspace.layout-single {
			grid-template-columns: minmax(0, 1fr);
			padding: 0 0.75rem;
			margin-top: 1.05rem;
			gap: 1.2rem;
		}

		.mj-center-col {
			order: 1;
		}
		.mj-left-col {
			order: 2;
		}
		.mj-right-col {
			order: 3;
		}

		.mj-workspace.layout-three-col .mj-right-col :global(.mj-right-rail) {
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
