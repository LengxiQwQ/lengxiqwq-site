<script lang="ts">
import { onMount, type Snippet, untrack } from "svelte";
import { DARK_MODE, LIGHT_MODE } from "@/constants/constants";
import { setTheme } from "@/utils/setting-utils";
import MacaronIcon from "../../macaron/MacaronIcon.svelte";
import MacaronSearchModal from "../../macaron/MacaronSearchModal.svelte";
import { createMusicBridge } from "../../macaron/musicStore.svelte";
import type {
	MacaronAccentKey,
	MacaronBaseShellData,
	MacaronShellLayout,
} from "../../macaron/types";
import {
	loadZakkaSfxEnabled,
	playZakkaSfx,
	setZakkaSfxEnabled,
} from "../../macaron/zakkaSfx";
import { VARIANT_ID } from "./assets";
import Footer from "./Footer.svelte";
import LeftRail from "./LeftRail.svelte";
import Navbar from "./Navbar.svelte";
import RightRail from "./RightRail.svelte";

export interface AtelierV01ShellContext {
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
	layout?: MacaronShellLayout;
	currentPath?: string;
	showFooter?: boolean;
	bookmarkThreshold?: number;
	hero?: Snippet<[AtelierV01ShellContext]>;
	leftRail?: Snippet<[AtelierV01ShellContext]>;
	children?: Snippet<[AtelierV01ShellContext]>;
	rightRail?: Snippet<[AtelierV01ShellContext]>;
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

const shellContext: AtelierV01ShellContext = {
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

<!-- 严格不使用 id="macaron-journal-root"，避免触发基线全局覆盖规则 -->
<div class="mj-shell mj-v01-shell" data-macaron-variant={VARIANT_ID}>
	{#if hero}
		{@render hero(shellContext)}
	{/if}

	<Navbar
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

	<main id="mj-zakka-desk" class={`av01-workspace layout-${layout}`}>
		{#if showLeft}
			<div class="av01-left-col">
				{#if leftRail}
					{@render leftRail(shellContext)}
				{:else}
					<LeftRail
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

		<div class="av01-center-col">
			{#if children}
				{@render children(shellContext)}
			{/if}
		</div>

		{#if showRight}
			<div class="av01-right-col">
				{#if rightRail}
					{@render rightRail(shellContext)}
				{:else}
					<RightRail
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

	{#if showFooter}
		<Footer siteTitle={data.siteTitle} friends={data.friends} />
	{/if}

	<!-- 右下角蕾丝糖纸进度书签（严格原地静止：悬停严禁任何 translateY！） -->
	{#if showBookmark}
		<div class="av01-bookmark" role="navigation" aria-label="手账快捷书签">
			<button
				type="button"
				class="av01-bm-btn is-top"
				aria-label={hasHero ? "回到顶部欣赏大壁纸" : "回到页面顶部"}
				title={hasHero ? "回到大壁纸" : "回到顶部"}
				onclick={scrollToTop}
			>
				<MacaronIcon name="arrow-up" size={14} />
				<span class="av01-bm-pct mj-tabular">{scrollPct}%</span>
			</button>
			<span class="av01-bm-line" aria-hidden="true"></span>
			<a href="/chat/" class="av01-bm-btn is-tea" aria-label="去互联茶室" title="去茶室">
				<MacaronIcon name="tea" size={14} />
			</a>
		</div>
	{/if}

	<MacaronSearchModal
		open={searchOpen}
		posts={data.posts ?? []}
		projects={data.projects ?? []}
		onClose={() => (searchOpen = false)}
	/>

	{#if toastMessage}
		<div class="av01-toast" role="status" aria-live="polite">
			{toastMessage}
		</div>
	{/if}
</div>

<style>
	.mj-v01-shell {
		min-height: 100vh;
		position: relative;
	}

	.av01-workspace {
		max-width: 1460px;
		margin: 1.5rem auto 0;
		padding: 0 1.1rem;
		display: grid;
		gap: 1.4rem;
		align-items: stretch;
		scroll-margin-top: calc(var(--mj-nav-h) + 0.75rem);
	}

	.av01-workspace.layout-three-col {
		grid-template-columns: 280px minmax(0, 1fr) 280px;
	}

	.av01-workspace.layout-two-col-left {
		grid-template-columns: 280px minmax(0, 1fr);
	}

	.av01-workspace.layout-two-col-right {
		grid-template-columns: minmax(0, 1fr) 280px;
	}

	.av01-workspace.layout-single {
		max-width: 1080px;
		grid-template-columns: minmax(0, 1fr);
	}

	.av01-left-col,
	.av01-center-col,
	.av01-right-col {
		min-width: 0;
		contain: style;
	}

	.av01-center-col,
	.av01-right-col {
		align-self: start;
	}

	/* 右下角蕾丝糖纸书签：严格零 translateY 上移，悬停完全稳固原地！ */
	.av01-bookmark {
		position: fixed;
		right: 18px;
		bottom: 24px;
		z-index: 55;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.24rem;
		padding: 0.38rem 0.36rem 0.86rem;
		background-color: var(--av01-paper);
		background-image: var(--av01-cotton-grain);
		border: 1.35px dashed var(--av01-stitch);
		border-radius: 12px 12px 3px 3px;
		box-shadow: var(--av01-shadow-float);
		clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 89%, 0 100%);
		transform: none;
		transition: border-color 0.18s ease, box-shadow 0.2s ease, opacity 0.2s ease;
	}

	.av01-bookmark:hover {
		border-color: var(--mj-accent);
		transform: none;
	}

	@media (max-width: 1560px) {
		.av01-bookmark {
			right: 0;
			bottom: 20px;
			padding: 0.32rem 0.16rem 0.38rem 0.24rem;
			border-right: none;
			border-radius: 10px 0 0 10px;
			clip-path: none;
			opacity: 0.94;
		}
		.av01-bookmark:hover {
			opacity: 1;
			transform: none;
		}
		.av01-bookmark .av01-bm-btn {
			width: 1.85rem;
			padding: 0.24rem 0;
		}
		.av01-bookmark .av01-bm-pct { font-size: 0.54rem; }
	}

	.av01-bm-btn {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 2px;
		width: 2.32rem;
		padding: 0.32rem 0;
		border-radius: 8px;
		border: 1px dashed transparent;
		background: transparent;
		color: var(--mj-ink-2);
		text-decoration: none;
		cursor: pointer;
		transform: none;
		transition: background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease;
	}

	.av01-bm-btn:hover,
	.av01-bm-btn:focus-visible {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 78%, var(--av01-paper));
		border-color: color-mix(in srgb, var(--mj-accent) 44%, transparent);
		color: var(--mj-accent-ink);
		transform: none;
	}

	.av01-bm-btn.is-tea:hover,
	.av01-bm-btn.is-tea:focus-visible {
		background-color: color-mix(in srgb, var(--mj-mint-soft) 78%, var(--av01-paper));
		border-color: color-mix(in srgb, var(--mj-mint) 44%, transparent);
		color: var(--mj-mint-ink);
		transform: none;
	}

	.av01-bm-pct {
		font-family: var(--mj-font-mono);
		font-size: 0.58rem;
		font-weight: 700;
	}

	.av01-bm-line {
		width: 1.4rem;
		border-top: 1px dashed var(--av01-stitch-muted);
	}

	.av01-toast {
		position: fixed;
		left: 50%;
		bottom: 4.9rem;
		transform: translateX(-50%);
		z-index: 160;
		padding: 0.56rem 1.08rem;
		border-radius: 10px;
		border: 1.4px dashed var(--av01-stitch);
		background-color: var(--av01-paper);
		background-image: var(--av01-cotton-grain);
		color: var(--mj-ink);
		font-size: 0.84rem;
		font-weight: 600;
		box-shadow: var(--av01-shadow-float);
		animation: av01ToastIn 0.2s var(--av01-ease);
	}

	@keyframes av01ToastIn {
		from { opacity: 0; transform: translate(-50%, 8px); }
		to { opacity: 1; transform: translate(-50%, 0); }
	}

	@media (max-width: 1340px) {
		.av01-workspace { gap: 1.1rem; }
		.av01-workspace.layout-three-col { grid-template-columns: 260px minmax(0, 1fr) 260px; }
		.av01-workspace.layout-two-col-left { grid-template-columns: 260px minmax(0, 1fr); }
		.av01-workspace.layout-two-col-right { grid-template-columns: minmax(0, 1fr) 260px; }
	}

	@media (max-width: 1199px) {
		.av01-workspace.layout-three-col {
			grid-template-columns: 270px minmax(0, 1fr);
			gap: 1.2rem;
		}
		.av01-workspace.layout-three-col .av01-right-col {
			grid-column: 1 / -1;
		}
		.av01-workspace.layout-three-col .av01-right-col :global(.av01-right-rail) {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			align-items: start;
		}
	}

	@media (max-width: 959px) {
		.av01-workspace,
		.av01-workspace.layout-three-col,
		.av01-workspace.layout-two-col-left,
		.av01-workspace.layout-two-col-right,
		.av01-workspace.layout-single {
			grid-template-columns: minmax(0, 1fr);
			padding: 0 0.75rem;
			margin-top: 1.05rem;
			gap: 1.2rem;
		}
		.av01-center-col { order: 1; }
		.av01-left-col { order: 2; }
		.av01-right-col { order: 3; }
		.av01-workspace.layout-three-col .av01-right-col :global(.av01-right-rail) {
			display: flex;
			flex-direction: column;
			align-items: stretch;
		}
		.av01-bookmark { right: 0; bottom: 14px; }
	}
</style>
