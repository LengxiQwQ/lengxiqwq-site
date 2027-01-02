<script lang="ts">
import { type Component, onMount, untrack } from "svelte";
import { siteActions } from "@/core/siteActions";
import { siteAudioService } from "@/services/audioService";
import type {
	FamilyChromeSlotProps,
	PageHeroMeta,
	SiteActivityEntry,
	SiteAlbumPreview,
	SiteAnnouncementData,
	SiteDynamicItem,
	SiteFriendItem,
	SiteInfoData,
	SiteNavItem,
	SiteProfileData,
	SiteProfileLink,
	SiteProject,
	SiteStatsData,
	SiteSwitcherItem,
	SiteTrack,
} from "@/themes/contracts";
import type { CommentConfig } from "@/types/commentConfig";
import GenericPersistentChrome from "./GenericPersistentChrome.svelte";
import MacaronFooter from "./macaron/MacaronFooter.svelte";
import MacaronIcon from "./macaron/MacaronIcon.svelte";
import MacaronLeftRail from "./macaron/MacaronLeftRail.svelte";
import MacaronNavbar from "./macaron/MacaronNavbar.svelte";
import MacaronRightRail from "./macaron/MacaronRightRail.svelte";
import ZakkaGrandHero from "./macaron/ZakkaGrandHero.svelte";
import {
	getCachedFamilyChromeSlot,
	getHomeThemeMeta,
	hasDeclaredFamilyChromeSlot,
	loadFamilyChromeSlot,
} from "./registry";
import SiteStyleSwitcher from "./SiteStyleSwitcher.svelte";
import {
	ensureShellDataLoaded,
	shellDataStore,
} from "./services/shellDataStore.svelte";
import {
	changeThemeAccent,
	getSharedMusicBridge,
	retainThemeEnvSync,
	retainThemeMusicBridge,
	retainThemeRuntime,
	scrollToThemeDesk,
	scrollToThemeTop,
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
	socialLinks: SiteProfileLink[];
	initialPath?: string;
	initialIsCompact?: boolean;
	initialPageMeta?: PageHeroMeta | null;
}

export interface TopSlotData {
	siteTitle: string;
	siteLogo: string;
	navLinks: SiteNavItem[];
	siteSwitcher: SiteSwitcherItem[];
	initialPath: string;
	initialPinned: boolean;
	hasHero: boolean;
}

export interface LeftSlotData {
	profile: SiteProfileData;
	announcement: SiteAnnouncementData;
	activityMap: Record<string, SiteActivityEntry>;
	playlist: SiteTrack[];
}

export interface RightSlotData {
	dynamics: SiteDynamicItem[];
	friends: SiteFriendItem[];
	albums: SiteAlbumPreview[];
	stats: SiteStatsData;
	siteInfo?: SiteInfoData;
	commentConfig: CommentConfig;
	authorName: string;
}

export interface BottomSlotData {
	siteTitle: string;
	projects?: SiteProject[];
}

/**
 * 通用常驻外壳槽位宿主（挂载于 MainGridLayout.astro 五大外围区域）：
 * - 直接消费家族呈现裁决结果 `themeRuntime.chromeHost` 与 `themeRuntime.regions`，不再维护任何硬编码家族白名单；
 * - 改动任意家族定义的 `resolvePresentation` 即可真实决定对应槽位挂载与卸载；
 * - 默认常驻家族（macaron）走静态导入保障首帧 SSR 同构；任意其他常驻家族按需通过单一静态组装表加载适配器，缺省自动回退通用常驻壳组件。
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
let loadedChromeAdapter = $state.raw<Component<FamilyChromeSlotProps> | null>(
	null,
);
let loadedChromeFamily = $state<string | null>(null);
let adapterFailedFamily = $state<string | null>(null);
let adapterRequestSeq = 0;

// 桥接对象引用恒定，.state 本身是 Svelte 5 响应式对象（绝不在 SSR 期写入单例）
const music = getSharedMusicBridge();

const isPersistentChromeActive = $derived(
	themeRuntime.active && themeRuntime.chromeHost === "persistent-slots",
);

const isSlotEnabledByFamily = $derived.by(() => {
	const r = themeRuntime.regions;
	if (!r) return true;
	if (slot === "hero") return r.hero;
	if (slot === "top") return r.topbar;
	if (slot === "left") return r.leftRail;
	if (slot === "right") return r.rightRail;
	return r.footer;
});

const usesBuiltInMacaronSlot = $derived(
	!hydrated || themeRuntime.family === "macaron",
);

/**
 * 严格保障 Svelte 5 SSR ⇄ Client hydrate() 首轮 DOM 100% 同构：
 * - 非豁免页：SSR 与 hydrate 首轮均保持 true（由首帧脚本 + shell-critical.css [data-region-*] 第 0 字节控制显隐）；
 * - 客户端激活后严格依据 `isPersistentChromeActive && isSlotEnabledByFamily` 实时挂载/卸载。
 */
const shouldRenderSlot = $derived(
	hydrated ? isPersistentChromeActive && isSlotEnabledByFamily : !deferOnExempt,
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
					initialPath: themeRuntime.currentPath,
					initialIsCompact: !themeRuntime.isHome,
					initialPageMeta: themeRuntime.pageHeroMeta,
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
					initialPinned: !themeRuntime.regions.hero,
					hasHero: themeRuntime.regions.hero,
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
					siteInfo: storeData.siteInfo,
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

const activeHeroPath = $derived(
	hydrated ? themeRuntime.currentPath : (resolvedHero?.initialPath ?? "/"),
);

const activeHeroCompact = $derived(
	hydrated ? !themeRuntime.isHome : Boolean(resolvedHero?.initialIsCompact),
);

const activeHeroPageMeta = $derived<PageHeroMeta | null>(
	hydrated
		? themeRuntime.pageHeroMeta
		: (resolvedHero?.initialPageMeta ?? null),
);

const activeHasHero = $derived(
	hydrated ? themeRuntime.regions.hero : (topData?.hasHero ?? true),
);

const genericChromeSiteTitle = $derived(
	resolvedTop?.siteTitle ??
		resolvedBottom?.siteTitle ??
		storeData?.siteTitle ??
		"",
);

const genericChromeNavLinks = $derived(
	resolvedTop?.navLinks ?? storeData?.navLinks ?? [],
);

const genericChromeProfile = $derived(
	resolvedLeft?.profile ?? storeData?.profile ?? null,
);

const genericChromeStats = $derived(
	resolvedRight?.stats ?? storeData?.stats ?? null,
);

const resolvedCustomChromeAdapter = $derived.by(() => {
	if (!hydrated || usesBuiltInMacaronSlot) return null;
	const familyId = themeRuntime.family;
	const cached = getCachedFamilyChromeSlot(familyId);
	if (cached) return cached;
	return loadedChromeFamily === familyId ? loadedChromeAdapter : null;
});

const isWaitingCustomChromeAdapter = $derived(
	hydrated &&
		!usesBuiltInMacaronSlot &&
		!resolvedCustomChromeAdapter &&
		hasDeclaredFamilyChromeSlot(themeRuntime.family) &&
		adapterFailedFamily !== themeRuntime.family,
);

// 非默认常驻家族按需加载其声明的槽位适配器（已预热则由 $derived 同步命中，彻底避免同微任务瞬态挂载兜底壳）
$effect(() => {
	if (
		!hydrated ||
		!isPersistentChromeActive ||
		!isSlotEnabledByFamily ||
		usesBuiltInMacaronSlot
	) {
		return;
	}
	const familyId = themeRuntime.family;
	if (getCachedFamilyChromeSlot(familyId)) {
		return;
	}
	if (!hasDeclaredFamilyChromeSlot(familyId)) {
		return;
	}
	const reqId = ++adapterRequestSeq;
	void loadFamilyChromeSlot(familyId).then((loaded) => {
		if (reqId !== adapterRequestSeq) return;
		if (loaded) {
			loadedChromeAdapter = loaded;
			loadedChromeFamily = familyId;
			adapterFailedFamily = null;
		} else {
			adapterFailedFamily = familyId;
		}
	});
});

let manualMusicActivated = $state(false);
let audioEngineInitialized = $state(false);

const shouldMountThemeMusicBridge = $derived.by(() => {
	if (!hydrated || !isPersistentChromeActive) return false;
	// 音乐引擎已初始化或用户主动点开音乐按钮时，即使处于 /chat/ 工作区也维持轻量事件订阅（受 isPersistentChromeActive 管控，切流萤自动释锁），
	// 而冷启动直达 /chat/ 仍保持 0 抢跑初始化与 0 歌词请求。
	if (audioEngineInitialized || manualMusicActivated || music.state.ready) {
		return true;
	}
	if (themeRuntime.scrollOwner === "workspace") return false;
	if (themeRuntime.regions.leftRail) return true;
	return false;
});

function handleTopbarToggleMusic() {
	manualMusicActivated = true;
	music.togglePlay();
}

// 仅在客户端常驻外壳真实激活态时挂载暗色与动效运行时（不强制初始化站内音乐）
$effect(() => {
	if (!hydrated || !isPersistentChromeActive) return;
	const playlistSeed = leftData?.playlist ?? storeData?.playlist ?? [];
	const release = untrack(() => retainThemeRuntime(playlistSeed));
	return () => {
		release();
	};
});

// 站内音乐桥接仅在非工作区且启用左栏（或音乐引擎已初始化）时自动挂载，避免 /chat/ 与 /404/ 冷启动抢跑歌词请求
$effect(() => {
	if (!shouldMountThemeMusicBridge) return;
	const playlistSeed = leftData?.playlist ?? storeData?.playlist ?? [];
	const release = untrack(() => retainThemeMusicBridge(playlistSeed));
	return () => {
		release();
	};
});

// 仅当当前路由真正启用该槽位且尚未获得数据时，才按需单次拉取 /api/theme-shell.json（保护 B5 路由切片冷启动 0 冗余请求）
$effect(() => {
	if (
		!hydrated ||
		!isPersistentChromeActive ||
		!isSlotEnabledByFamily ||
		hasCurrentSlotData
	) {
		return;
	}
	untrack(() => {
		void ensureShellDataLoaded();
	});
});

$effect(() => {
	if (
		!hydrated ||
		!isPersistentChromeActive ||
		!usesBuiltInMacaronSlot ||
		!isSlotEnabledByFamily ||
		slot !== "bottom"
	) {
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
	window.addEventListener("mj:hero-flip-settled", onResize);
	document.addEventListener("swup:content:replace", onResize);

	return () => {
		ro?.disconnect();
		if (scrollRaf) cancelAnimationFrame(scrollRaf);
		window.removeEventListener("scroll", onScroll);
		window.removeEventListener("resize", onResize);
		window.removeEventListener("mj:hero-flip-settled", onResize);
		document.removeEventListener("swup:content:replace", onResize);
	};
});

onMount(() => {
	const releaseEnv = retainThemeEnvSync();
	audioEngineInitialized = Boolean(siteAudioService.getState().initialized);
	const onMusicInit = () => {
		audioEngineInitialized = true;
	};
	window.addEventListener("fm:init", onMusicInit);
	hydrated = true;

	// 在豁免页空闲时静默预热 /api/theme-shell.json（仅由 top 槽位发起 1 次）
	if (
		deferOnExempt &&
		slot === "top" &&
		getHomeThemeMeta(getStoredHomeTheme()).chromeHost === "persistent-slots" &&
		!shellDataStore.data
	) {
		const scheduleIdle =
			window.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 600));
		scheduleIdle(() => {
			if (
				getHomeThemeMeta(getStoredHomeTheme()).chromeHost ===
					"persistent-slots" &&
				!shellDataStore.data
			) {
				void ensureShellDataLoaded();
			}
		});
	}

	return () => {
		window.removeEventListener("fm:init", onMusicInit);
		releaseEnv();
	};
});
</script>

{#if shouldRenderSlot && hasCurrentSlotData}
	{#if !usesBuiltInMacaronSlot}
		{#if resolvedCustomChromeAdapter}
			{@const ActiveAdapter = resolvedCustomChromeAdapter}
			<ActiveAdapter
				{slot}
				siteTitle={genericChromeSiteTitle}
				navLinks={genericChromeNavLinks}
				currentPath={activeNavPath}
				isDark={themeRuntime.isDark}
				onToggleDark={toggleThemeDarkMode}
				shellData={storeData}
				profile={genericChromeProfile}
				stats={genericChromeStats}
			/>
		{:else if !isWaitingCustomChromeAdapter}
			<GenericPersistentChrome
				{slot}
				siteTitle={genericChromeSiteTitle}
				navLinks={genericChromeNavLinks}
				currentPath={activeNavPath}
				isDark={themeRuntime.isDark}
				onToggleDark={toggleThemeDarkMode}
				shellData={storeData}
				profile={genericChromeProfile}
				stats={genericChromeStats}
			/>
		{/if}
	{:else if slot === "hero" && resolvedHero}
		<ZakkaGrandHero
			siteTitle={resolvedHero.siteTitle}
			subtitles={resolvedHero.subtitles}
			avatar={resolvedHero.avatar}
			ownerName={resolvedHero.ownerName}
			socialLinks={resolvedHero.socialLinks}
			initialPath={activeHeroPath}
			initialIsCompact={activeHeroCompact}
			initialPageMeta={activeHeroPageMeta}
			onCopyToast={siteActions.showToast}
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
			onOpenSearch={() => siteActions.openSearch()}
			onToggleMusic={handleTopbarToggleMusic}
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
			onCopyToast={siteActions.showToast}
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
			siteInfo={resolvedRight.siteInfo}
			commentConfig={resolvedRight.commentConfig}
			authorName={resolvedRight.authorName}
			playlist={music.state.playlist}
			onSelectTrack={(idx: number) => music.playTrackEnsure(idx)}
			onToast={siteActions.showToast}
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
			color 0.18s ease;
	}

	.mj-pbm-btn:hover {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 72%, var(--mj-paper));
		color: var(--mj-accent-ink);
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
</style>
