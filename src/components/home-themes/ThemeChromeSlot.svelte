<script lang="ts">
import { onMount, untrack } from "svelte";
import type { CommentConfig } from "@/types/commentConfig";
import "./skins/registerAllRetainedSkins";
import MacaronFooter from "./macaron/MacaronFooter.svelte";
import MacaronIcon from "./macaron/MacaronIcon.svelte";
import MacaronLeftRail from "./macaron/MacaronLeftRail.svelte";
import MacaronNavbar from "./macaron/MacaronNavbar.svelte";
import MacaronRightRail from "./macaron/MacaronRightRail.svelte";
import MacaronSearchModal from "./macaron/MacaronSearchModal.svelte";
import type {
	MacaronActivityEntry,
	MacaronAlbumPreview,
	MacaronAnnouncementData,
	MacaronDynamicItem,
	MacaronFriendItem,
	MacaronNavItem,
	MacaronProfileData,
	MacaronProfileLink,
	MacaronProject,
	MacaronSiteSwitcherItem,
	MacaronStatsData,
	MacaronTrack,
} from "./macaron/types";
import ZakkaGrandHero from "./macaron/ZakkaGrandHero.svelte";
import SiteStyleSwitcher from "./SiteStyleSwitcher.svelte";
import {
	ensureShellDataLoaded,
	shellDataStore,
} from "./services/shellDataStore.svelte";
import {
	changeThemeAccent,
	closeThemeSearch,
	getSharedMusicBridge,
	openThemeSearch,
	retainThemeEnvSync,
	retainThemeRuntime,
	scrollToThemeDesk,
	scrollToThemeTop,
	showThemeToast,
	themeRuntime,
	toggleThemeDarkMode,
	toggleThemeSfx,
} from "./services/themeRuntime.svelte";
import { getStoredHomeTheme } from "./state";

export interface HeroSlotData {
	siteTitle: string;
	subtitles: string[];
	avatar: string;
	ownerName: string;
	socialLinks: MacaronProfileLink[];
}

export interface TopSlotData {
	siteTitle: string;
	siteLogo: string;
	navLinks: MacaronNavItem[];
	siteSwitcher: MacaronSiteSwitcherItem[];
	initialPath: string;
	initialPinned: boolean;
	hasHero: boolean;
}

export interface LeftSlotData {
	profile: MacaronProfileData;
	announcement: MacaronAnnouncementData;
	activityMap: Record<string, MacaronActivityEntry>;
	playlist: MacaronTrack[];
}

export interface RightSlotData {
	dynamics: MacaronDynamicItem[];
	friends: MacaronFriendItem[];
	albums: MacaronAlbumPreview[];
	stats: MacaronStatsData;
	commentConfig: CommentConfig;
	authorName: string;
}

export interface BottomSlotData {
	siteTitle: string;
	projects?: MacaronProject[];
}

/**
 * Swup 外常驻主题壳层槽位（挂载于 MainGridLayout.astro 五大外围区域）
 *
 * 与原版「流萤」完全对标的首屏 SSR 同屏直出 + Swup 常驻热切架构：
 * - 非豁免页面：MainGridLayout 按槽位传入最小无重复切片 props，SSR 首帧同步输出完整 Hero、顶栏、左右侧栏与页脚（零客户端 fetch/import 瀑布流，五大区与正文同一帧呈现）；
 * - 豁免页面（如 /chat/、/console/）：deferOnExempt=true，SSR 输出 0 字节空壳与 0 图片请求；若用户通过 Swup 从聊天室软切回博客，自动由 /api/theme-shell.json 激活常驻外壳；
 * - 切页期间 Hero、顶栏、左右双侧栏与页脚 100% 永久挂载、零卸载、零闪烁、音乐不断音，仅 #swup-container 平滑替换；
 * - 切回原版流萤时（onMount 或主题切换后）立即释放监听器与隐藏外壳 DOM。
 */
interface Props {
	slot: "hero" | "top" | "left" | "right" | "bottom";
	deferOnExempt?: boolean;
	heroData?: HeroSlotData;
	topData?: TopSlotData;
	leftData?: LeftSlotData;
	rightData?: RightSlotData;
	bottomData?: BottomSlotData;
}

let {
	slot,
	deferOnExempt = false,
	heroData,
	topData,
	leftData,
	rightData,
	bottomData,
}: Props = $props();

let hydrated = $state(false);
let showBookmark = $state(false);
let scrollPct = $state(0);

// 桥接对象引用恒定，.state 本身是 Svelte 5 响应式对象（绝不在 SSR 期写入单例）
const music = getSharedMusicBridge();

const isPersistentChromeActive = $derived(
	themeRuntime.active && themeRuntime.family === "macaron",
);

/**
 * 严格保障 Svelte 5 SSR ⇄ Client hydrate() 首轮 DOM 100% 同构：
 * - 非豁免页：SSR 与 hydrate 首轮均保持 true（若用户选的是 classic-firefly，外层 .theme-chrome-only 已由 CSS display:none 隐藏；onMount 后 hydrated=true 立即卸载释放）；
 * - 豁免页（deferOnExempt）：SSR 与 hydrate 首轮均保持 false（空壳），仅当后续软导航进入适配页后才挂载。
 */
const shouldRenderSlot = $derived(
	hydrated ? isPersistentChromeActive : !deferOnExempt,
);

const storeData = $derived(shellDataStore.data);

const resolvedHero = $derived<HeroSlotData | null>(
	heroData ??
		(storeData
			? {
					siteTitle: storeData.siteTitle,
					subtitles: storeData.subtitles ?? [],
					avatar: storeData.profile.avatar,
					ownerName: storeData.profile.name,
					socialLinks: storeData.profile.links,
				}
			: null),
);

const resolvedTop = $derived<TopSlotData | null>(
	topData ??
		(storeData
			? {
					siteTitle: storeData.siteTitle,
					siteLogo: storeData.siteLogo,
					navLinks: storeData.navLinks,
					siteSwitcher: storeData.siteSwitcher,
					initialPath: themeRuntime.currentPath,
					initialPinned:
						!themeRuntime.isHome ||
						themeRuntime.layout === "single" ||
						themeRuntime.layout === "workspace",
					hasHero:
						themeRuntime.isHome &&
						themeRuntime.layout !== "single" &&
						themeRuntime.layout !== "workspace",
				}
			: null),
);

const resolvedLeft = $derived<LeftSlotData | null>(
	leftData ??
		(storeData
			? {
					profile: storeData.profile,
					announcement: storeData.announcement,
					activityMap: storeData.activityMap,
					playlist: storeData.playlist,
				}
			: null),
);

const resolvedRight = $derived<RightSlotData | null>(
	rightData ??
		(storeData
			? {
					dynamics: storeData.dynamics,
					friends: storeData.friends,
					albums: storeData.albums,
					stats: storeData.stats,
					commentConfig: storeData.commentConfig,
					authorName: storeData.profile.name,
				}
			: null),
);

const resolvedBottom = $derived<BottomSlotData | null>(
	bottomData ??
		(storeData
			? {
					siteTitle: storeData.siteTitle,
					projects: storeData.projects,
				}
			: null),
);

const hasCurrentSlotData = $derived(
	slot === "hero"
		? Boolean(resolvedHero)
		: slot === "top"
			? Boolean(resolvedTop)
			: slot === "left"
				? Boolean(resolvedLeft)
				: slot === "right"
					? Boolean(resolvedRight)
					: Boolean(resolvedBottom),
);

const activeNavPath = $derived(
	hydrated ? themeRuntime.currentPath : (topData?.initialPath ?? "/"),
);

const activeHasHero = $derived(
	hydrated
		? themeRuntime.isHome &&
				themeRuntime.layout !== "single" &&
				themeRuntime.layout !== "workspace"
		: (topData?.hasHero ?? true),
);

// 仅在客户端自定义主题真实激活态时挂载完整运行时（MutationObserver / MusicBridge / Ctrl+K）
$effect(() => {
	if (!hydrated || !isPersistentChromeActive) return;
	const playlistSeed = leftData?.playlist ?? storeData?.playlist ?? [];
	const release = untrack(() => retainThemeRuntime(playlistSeed));
	return () => {
		release();
	};
});

// 当从 /chat/ 等豁免空壳页软导航回博客时，按需一次性补齐外壳数据
$effect(() => {
	if (!hydrated || !isPersistentChromeActive || hasCurrentSlotData) return;
	untrack(() => {
		void ensureShellDataLoaded();
	});
});

$effect(() => {
	if (!hydrated || !isPersistentChromeActive || slot !== "bottom") {
		showBookmark = false;
		return;
	}
	if (typeof window === "undefined") return;

	let cachedMaxScroll = 1;
	let cachedThreshold = 260;
	let scrollRaf = 0;

	const syncScroll = () => {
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
		if (!scrollRaf) scrollRaf = requestAnimationFrame(syncScroll);
	};

	const measure = () => {
		cachedMaxScroll = Math.max(
			1,
			document.documentElement.scrollHeight - window.innerHeight,
		);
		const heroH = document.getElementById("theme-hero-top")?.offsetHeight ?? 0;
		cachedThreshold = heroH > 40 ? heroH + 260 : 260;
	};

	const onResize = () => {
		measure();
		onScroll();
	};

	const ro =
		typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null;
	ro?.observe(document.documentElement);
	measure();
	syncScroll();
	window.addEventListener("scroll", onScroll, { passive: true });
	window.addEventListener("resize", onResize, { passive: true });

	return () => {
		ro?.disconnect();
		if (scrollRaf) cancelAnimationFrame(scrollRaf);
		window.removeEventListener("scroll", onScroll);
		window.removeEventListener("resize", onResize);
	};
});

onMount(() => {
	const releaseEnv = retainThemeEnvSync();
	hydrated = true;

	// 在 /chat/ 等豁免页空闲时静默预热 /api/theme-shell.json（仅由 top 槽位发起 1 次），确保点击返回博客 0ms 瞬切
	if (
		deferOnExempt &&
		slot === "top" &&
		getStoredHomeTheme() !== "classic-firefly" &&
		!shellDataStore.data
	) {
		const scheduleIdle =
			window.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 600));
		scheduleIdle(() => {
			if (getStoredHomeTheme() !== "classic-firefly" && !shellDataStore.data) {
				void ensureShellDataLoaded();
			}
		});
	}

	return () => {
		releaseEnv();
	};
});
</script>

{#if shouldRenderSlot && hasCurrentSlotData}
	{#if slot === "hero" && resolvedHero}
		<ZakkaGrandHero
			siteTitle={resolvedHero.siteTitle}
			subtitles={resolvedHero.subtitles}
			avatar={resolvedHero.avatar}
			ownerName={resolvedHero.ownerName}
			socialLinks={resolvedHero.socialLinks}
			onCopyToast={showThemeToast}
			onScrollToDesk={scrollToThemeDesk}
		/>
	{:else if slot === "top" && resolvedTop}
		<MacaronNavbar
			siteTitle={resolvedTop.siteTitle}
			siteLogo={resolvedTop.siteLogo}
			navLinks={resolvedTop.navLinks}
			siteSwitcher={resolvedTop.siteSwitcher}
			currentPath={activeNavPath}
			hasHero={activeHasHero}
			initialPinned={resolvedTop.initialPinned}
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
	{:else if slot === "left" && resolvedLeft}
		<MacaronLeftRail
			profile={resolvedLeft.profile}
			announcement={resolvedLeft.announcement}
			activityMap={resolvedLeft.activityMap}
			musicState={music.state}
			initialPlaylist={resolvedLeft.playlist}
			onCopyToast={showThemeToast}
			onTogglePlay={() => music.togglePlay()}
			onPrevTrack={() => music.playPrev()}
			onNextTrack={() => music.playNext()}
			onCycleMode={() => music.cyclePlayMode()}
			onSeekMusic={(pct: number) => music.seek(pct)}
			onSeekToTime={(sec: number) => music.seekToTime(sec)}
			onSetVolume={(val: number) => music.setVolume(val)}
			onToggleMute={() => music.toggleMute()}
			onSelectTrack={(idx: number) => music.playTrack(idx)}
		/>
	{:else if slot === "right" && resolvedRight}
		<MacaronRightRail
			dynamics={resolvedRight.dynamics}
			friends={resolvedRight.friends}
			albums={resolvedRight.albums}
			stats={resolvedRight.stats}
			commentConfig={resolvedRight.commentConfig}
			authorName={resolvedRight.authorName}
			playlist={music.state.playlist}
			onSelectTrack={(idx: number) => music.playTrackEnsure(idx)}
			onToast={showThemeToast}
		/>
	{:else if slot === "bottom" && resolvedBottom}
		<MacaronFooter siteTitle={resolvedBottom.siteTitle} />

		{#if showBookmark}
			<div class="mj-persistent-bookmark" role="navigation" aria-label="手账快捷书签">
				<button
					type="button"
					class="mj-pbm-btn"
					aria-label="回到页面顶部"
					onclick={scrollToThemeTop}
				>
					<MacaronIcon name="arrow-up" size={14} />
					<span class="mj-pbm-pct mj-tabular">{scrollPct}%</span>
				</button>
				<span class="mj-pbm-line" aria-hidden="true"></span>
				<a href="/chat/" class="mj-pbm-btn is-tea" aria-label="去互联茶室">
					<MacaronIcon name="tea" size={14} />
				</a>
			</div>
		{/if}

		<MacaronSearchModal
			open={themeRuntime.searchOpen}
			posts={storeData?.posts ?? []}
			projects={resolvedBottom.projects ?? []}
			onClose={closeThemeSearch}
		/>

		{#if themeRuntime.toastMessage}
			<div class="mj-persistent-toast" role="status" aria-live="polite">
				{themeRuntime.toastMessage}
			</div>
		{/if}
	{/if}
{:else if hydrated && shouldRenderSlot && slot === "top" && shellDataStore.status === "error"}
	<!-- 从豁免页软切回博客且网络异常时的极简安全导航兜底 -->
	<header class="mj-fallback-topbar" aria-label="基础导航栏">
		<a href="/" class="mj-fallback-home">返回首页</a>
		<div class="mj-fallback-actions">
			<button
				type="button"
				class="ui-btn"
				data-variant="soft"
				data-size="xs"
				onclick={() => void ensureShellDataLoaded(true)}
			>
				重试加载顶栏
			</button>
			<SiteStyleSwitcher variant="macaron" placement="down" />
		</div>
	</header>
{/if}

<style>
	.mj-fallback-topbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		min-height: var(--mj-nav-h, 66px);
		padding: 0 1.25rem;
		background-color: var(--ui-panel-bg, var(--mj-paper));
		border-bottom: 1px solid var(--mj-border);
	}

	.mj-fallback-home {
		font-family: var(--mj-font-display);
		font-weight: 700;
		color: var(--mj-ink);
		text-decoration: none;
	}

	.mj-fallback-actions {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
	}

	.mj-persistent-bookmark {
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
	}

	.mj-pbm-btn {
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
		cursor: pointer;
		transition:
			background-color 0.18s ease,
			color 0.18s ease,
			transform 0.2s var(--mj-ease-pop, cubic-bezier(0.34, 1.38, 0.64, 1));
	}

	.mj-pbm-btn:hover {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 72%, var(--mj-paper));
		color: var(--mj-accent-ink);
		transform: scale(1.05);
	}

	.mj-pbm-btn.is-tea:hover {
		background-color: color-mix(in srgb, var(--mj-mint-soft) 72%, var(--mj-paper));
		color: var(--mj-mint-ink);
	}

	@media (max-width: 1560px) {
		.mj-persistent-bookmark {
			right: 0;
			bottom: 24px;
			padding: 0.32rem 0.2rem 0.38rem;
			border-right: none;
			border-radius: 10px 0 0 10px;
			clip-path: none;
		}

		.mj-pbm-btn {
			width: 1.9rem;
			padding: 0.28rem 0;
		}

		.mj-pbm-line {
			width: 1.15rem;
		}
	}

	.mj-pbm-pct {
		font-family: var(--mj-font-mono);
		font-size: 0.58rem;
		font-weight: 700;
	}

	.mj-pbm-line {
		width: 1.4rem;
		border-top: 1px solid var(--mj-border);
	}

	.mj-persistent-toast {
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
	}
</style>
