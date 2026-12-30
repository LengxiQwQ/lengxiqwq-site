<script lang="ts">
import { onMount, type Snippet, untrack } from "svelte";
import { hydrateShellData } from "../services/shellDataStore.svelte";
import {
	changeThemeAccent,
	closeThemeSearch,
	getSharedMusicBridge,
	openThemeSearch,
	retainThemeRuntime,
	scrollToThemeDesk,
	scrollToThemeTop,
	showThemeToast,
	themeRuntime,
	toggleThemeDarkMode,
	toggleThemeSfx,
} from "../services/themeRuntime.svelte";
import MacaronFooter from "./MacaronFooter.svelte";
import MacaronIcon from "./MacaronIcon.svelte";
import MacaronLeftRail from "./MacaronLeftRail.svelte";
import MacaronNavbar from "./MacaronNavbar.svelte";
import MacaronRightRail from "./MacaronRightRail.svelte";
import MacaronSearchModal from "./MacaronSearchModal.svelte";
import type {
	MacaronAccentKey,
	MacaronBaseShellData,
	MacaronShellLayout,
} from "./types";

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

// 右下角和纸进度书签状态
let showBookmark = $state(false);
let scrollPct = $state(0);

// 使用全站共享音乐桥接 + 将客户端外壳数据注水至 shellDataStore 供后续子页零请求复用
const music = getSharedMusicBridge();
hydrateShellData(untrack(() => data));

const showLeft = $derived(layout === "three-col" || layout === "two-col-left");
const showRight = $derived(
	layout === "three-col" || layout === "two-col-right",
);
const resolvedPath = $derived(currentPath ?? themeRuntime.currentPath);
const hasHero = $derived(Boolean(hero));

const shellContext: MacaronShellContext = {
	showToast: showThemeToast,
	openSearch: openThemeSearch,
	scrollToDesk: scrollToThemeDesk,
	scrollToTop: scrollToThemeTop,
	get sfxEnabled() {
		return themeRuntime.sfxEnabled;
	},
	toggleSfx: toggleThemeSfx,
	get isDark() {
		return themeRuntime.isDark;
	},
	toggleDarkMode: toggleThemeDarkMode,
	get activeAccent() {
		return themeRuntime.activeAccent;
	},
	changeAccent: changeThemeAccent,
};

onMount(() => {
	const releaseRuntime = retainThemeRuntime(data.playlist);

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

	measureScrollBounds();
	syncScrollState();
	window.addEventListener("scroll", onScroll, { passive: true });
	window.addEventListener("resize", measureScrollBounds, { passive: true });

	return () => {
		releaseRuntime();
		resizeObserver?.disconnect();
		if (scrollRaf) cancelAnimationFrame(scrollRaf);
		window.removeEventListener("scroll", onScroll);
		window.removeEventListener("resize", measureScrollBounds);
	};
});
</script>

<div
	id="macaron-journal-root"
	class="mj-shell"
	data-theme-family="macaron"
	data-theme-skin={themeRuntime.skin}
>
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
		isDark={themeRuntime.isDark}
		isPlayingMusic={music.state.isPlaying}
		sfxEnabled={themeRuntime.sfxEnabled}
		activeAccent={themeRuntime.activeAccent}
		onOpenSearch={openThemeSearch}
		onToggleMusic={() => music.togglePlay()}
		onToggleDark={toggleThemeDarkMode}
		onToggleSfx={toggleThemeSfx}
		onChangeAccent={changeThemeAccent}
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
						onCopyToast={showThemeToast}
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
						onToast={showThemeToast}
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
				onclick={scrollToThemeTop}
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
		open={themeRuntime.searchOpen}
		posts={data.posts ?? []}
		projects={data.projects ?? []}
		onClose={closeThemeSearch}
	/>

	<!-- 杂货铺彩蛋与操作提示条 -->
	{#if themeRuntime.toastMessage}
		<div class="mj-toast" role="status" aria-live="polite">
			{themeRuntime.toastMessage}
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

	/* 右下角清爽哑光进度书签（悬停 0 位移、原地稳固，虚线仅留给内部按键悬停） */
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
		background-color: var(--ui-panel-bg, var(--mj-paper));
		background-image: var(--ui-paper-grain, none);
		background-size: 180px 180px;
		border: 1px solid var(--mj-border-strong);
		border-radius: 11px 11px 3px 3px;
		box-shadow: var(--mj-shadow-float);
		clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 89%, 0 100%);
		animation: mjBookmarkIn 0.24s var(--mj-ease-paper);
		transition:
			border-color 0.2s ease,
			box-shadow 0.2s ease,
			opacity 0.2s ease;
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
		border: none;
		background: transparent;
		color: var(--mj-ink-2);
		text-decoration: none;
		box-shadow: none;
		cursor: pointer;
		transition: background-color 0.18s ease, color 0.18s ease, transform 0.22s var(--ui-ease, var(--mj-ease-paper));
	}

	.mj-bm-btn:hover,
	.mj-bm-btn:focus-visible {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 72%, var(--mj-paper));
		color: var(--mj-accent-ink);
		transform: scale(1.03);
		box-shadow: none;
	}

	.mj-bm-btn.is-tea:hover,
	.mj-bm-btn.is-tea:focus-visible {
		background-color: color-mix(in srgb, var(--mj-mint-soft) 72%, var(--mj-paper));
		color: var(--mj-mint-ink);
	}

	.mj-bm-btn:active {
		transform: scale(0.96);
	}

	.mj-bm-pct {
		font-family: var(--mj-font-mono);
		font-size: 0.58rem;
		font-weight: 700;
	}

	.mj-bm-line {
		width: 1.4rem;
		border-top: 1px solid var(--mj-border);
	}

	.mj-toast {
		position: fixed;
		left: 50%;
		bottom: 1.65rem;
		transform: translateX(-50%);
		z-index: 160;
		padding: 0.56rem 1.08rem;
		border-radius: 10px;
		border: 1px solid var(--mj-border-strong);
		background-color: var(--ui-panel-bg, var(--mj-paper));
		background-image: var(--ui-paper-grain, none);
		background-size: 180px 180px;
		color: var(--mj-ink);
		font-size: 0.84rem;
		font-weight: 600;
		box-shadow: var(--mj-shadow-float);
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