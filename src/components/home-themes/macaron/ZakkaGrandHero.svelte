<script lang="ts">
import { flushSync, onMount, untrack } from "svelte";
import { getCommittedWallpaperId } from "@/core/selectionStore";
import {
	readThemeWallpaperPreferenceMap,
	SITE_WALLPAPER_CHANGE_EVENT,
	siteActions,
} from "@/core/siteActions";
import {
	type EffectiveSiteWallpaper,
	resolveEffectiveSiteWallpaper,
} from "@/core/wallpaperSelector";
import type {
	PageHeroMeta,
	SiteWallpaperAsset,
	ThemeId,
	WallpaperDevice,
} from "@/themes/contracts";
import {
	DEFAULT_PUBLIC_THEME_ID,
	PUBLIC_THEME_DECLARATIONS,
	SITE_THEME_CHANGE_EVENT,
} from "@/themes/registry";
import { getWallpapersForTheme } from "@/themes/wallpaperBinding";
import { getRuntimeSiteWallpaperAssets } from "@/themes/wallpaperCatalog";
import { getRuntimeThemeCatalog } from "../registry";
import { getSiteTodayDotStamp } from "../services/calendarModel";
import { themeRuntime } from "../services/themeRuntime.svelte";
import {
	getMacaronSkinConfig,
	getMacaronSkinCopyVariants,
	resolveMacaronPartVariant,
} from "../skins/macaronSkinRegistry.svelte";
import {
	CURATED_DEFAULT_INDICES,
	CURATED_HERO_ANCHORS,
	CURATED_HERO_STAMPS,
	CURATED_STAMP_ANCHORS,
	CURATED_STICKER_STORAGE_KEY,
	CURATED_STICKERS,
	CURATED_UNIQUE_CHARACTER_COUNT,
	type CuratedHeroAnchor,
	type CuratedHeroStampItem,
	type CuratedStampAnchor,
	type CuratedStickerItem,
	deduplicateSavedStickers,
	getDefaultHeroStampsForVariant,
	pickFreshShopPostalPhrase,
	pickOneUniqueCharacter,
	pickUniqueCharacterBatch,
	resolveCharacterKey,
} from "./curatedStickers";
import HeroZakkaStamp from "./HeroZakkaStamp.svelte";
import MacaronIcon from "./MacaronIcon.svelte";
import {
	handleQuickCopySocialClick,
	isExternalSocialLink,
	mapSocialIcon,
} from "./socialContact";
import type { MacaronProfileLink } from "./types";
import { playZakkaSfx } from "./zakkaSfx";

interface Props {
	siteTitle: string;
	subtitles: string[];
	avatar: string;
	ownerName: string;
	socialLinks: MacaronProfileLink[];
	initialPath?: string;
	initialIsCompact?: boolean;
	initialPageMeta?: PageHeroMeta | null;
	onCopyToast: (msg: string) => void;
	onScrollToDesk: () => void;
}

let {
	siteTitle,
	subtitles,
	avatar,
	ownerName,
	socialLinks,
	initialPath = "/",
	initialIsCompact = false,
	initialPageMeta = null,
	onCopyToast,
	onScrollToDesk,
}: Props = $props();

const HERO_QUICK_LINKS = [
	{ label: "茶室", href: "/chat/", tone: "pink" },
	{ label: "项目", href: "/projects/", tone: "mint" },
	{ label: "归档", href: "/archive/", tone: "lemon" },
	{ label: "友链", href: "/friends/", tone: "sky" },
	{ label: "留言板", href: "/guestbook/", tone: "lavender" },
] as const;

const DOILY_TONES = ["pink", "mint", "lemon", "sky", "lavender"] as const;
const skinCopyVariants = getMacaronSkinCopyVariants();
let swingingDoilyIdx = $state<number | null>(null);

function triggerDoilySwing(idx: number) {
	if (
		typeof window !== "undefined" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	) {
		return;
	}
	swingingDoilyIdx = idx;
}

async function handleHeroSocialClick(e: MouseEvent, link: MacaronProfileLink) {
	const handled = await handleQuickCopySocialClick(e, link, onCopyToast);
	playZakkaSfx(handled ? "stamp" : "paper");
}

interface HeroWallpaperDot {
	id: string;
	wallpaperId: string;
	themeId?: ThemeId;
	label: string;
	ariaLabel: string;
	dot: string;
	isActive: boolean;
}

const activeThemeCatalog = getRuntimeThemeCatalog();

type StickerKind = "character" | "stamp";
type TrayCategory = "all" | CuratedStickerItem["category"] | "stamps";

const TRAY_CATEGORIES: Array<{ key: TrayCategory; label: string }> = [
	{ key: "all", label: "全部" },
	{ key: "music", label: "轻音·乐队" },
	{ key: "daily", label: "温柔日常" },
	{ key: "moe", label: "软萌伙伴" },
	{ key: "zakka", label: "杂货小物" },
	{ key: "stamps", label: "印章票根" },
];

interface HeroSticker {
	id: string;
	poolId?: string;
	characterKey?: string;
	stampId?: string;
	stampTopText?: string;
	stampBottomText?: string;
	label: string;
	kind: StickerKind;
	src?: string;
	x: number;
	y: number;
	w: number;
	rot: number;
	z: number;
	lines: string[];
	userAdded?: boolean;
	userMoved?: boolean;
	mobileVisible?: boolean;
	mx?: number;
	my?: number;
}

function buildCharacterSticker(
	entry: CuratedStickerItem,
	anchor: CuratedHeroAnchor,
	uidSuffix: string,
): HeroSticker {
	return {
		id: `${entry.id}-${uidSuffix}`,
		poolId: entry.id,
		characterKey: entry.characterKey,
		label: entry.label,
		kind: "character",
		src: entry.src,
		x: anchor.x,
		y: anchor.y,
		w: anchor.w,
		rot: anchor.rot,
		z: anchor.z,
		lines: [...entry.lines],
		mobileVisible: anchor.mobileVisible,
		mx: anchor.mx,
		my: anchor.my,
	};
}

function buildStampSticker(
	stamp: CuratedHeroStampItem,
	anchor: CuratedStampAnchor,
	uidSuffix = "",
	userAdded = false,
	dynamicPhrase?: { topText: string; bottomText: string; line: string },
): HeroSticker {
	const topText = dynamicPhrase?.topText ?? stamp.topText;
	const bottomText = dynamicPhrase?.bottomText ?? stamp.bottomText;
	const lines = dynamicPhrase
		? [dynamicPhrase.line, ...stamp.lines.slice(1)]
		: [...stamp.lines];
	return {
		id: uidSuffix ? `stamp-${stamp.id}-${uidSuffix}` : `stamp-${stamp.id}`,
		stampId: stamp.id,
		stampTopText: topText,
		stampBottomText: bottomText,
		label:
			stamp.id === "shop-postal" ? `${topText} · ${bottomText}` : stamp.label,
		kind: "stamp",
		x: anchor.x,
		y: anchor.y,
		w: stamp.width,
		rot: anchor.rot,
		z: anchor.z,
		lines,
		userAdded,
		mobileVisible: userAdded ? true : anchor.mobileVisible,
		mx: userAdded ? undefined : anchor.mx,
		my: userAdded ? undefined : anchor.my,
	};
}

function getDefaultV01Stamps(
	uidPrefix: string,
	freshPhrase?: { topText: string; bottomText: string; line: string },
): HeroSticker[] {
	const list = getDefaultHeroStampsForVariant("v01");
	return list.map((stamp, idx) => {
		const anchor =
			list.length === 1
				? CURATED_STAMP_ANCHORS[1]
				: CURATED_STAMP_ANCHORS[idx % CURATED_STAMP_ANCHORS.length];
		return buildStampSticker(
			stamp,
			anchor,
			`${uidPrefix}-${idx}`,
			false,
			stamp.id === "shop-postal" ? freshPhrase : undefined,
		);
	});
}

const HERO_ANCHORS: ReadonlyArray<CuratedHeroAnchor> = CURATED_HERO_ANCHORS ?? [
	{
		x: 9.5,
		y: 24,
		w: 102,
		rot: -5,
		z: 18,
		mobileVisible: true,
		mx: 13,
		my: 13,
	},
	{ x: 9.2, y: 53, w: 96, rot: 4, z: 19, mobileVisible: false },
	{
		x: 11.2,
		y: 80,
		w: 94,
		rot: -4,
		z: 17,
		mobileVisible: true,
		mx: 13,
		my: 79,
	},
	{ x: 23.5, y: 82, w: 86, rot: 5, z: 17, mobileVisible: false },
	{
		x: 91.5,
		y: 24,
		w: 100,
		rot: 5,
		z: 20,
		mobileVisible: true,
		mx: 87,
		my: 13,
	},
	{
		x: 91.2,
		y: 70,
		w: 96,
		rot: -4,
		z: 21,
		mobileVisible: true,
		mx: 87,
		my: 79,
	},
];

const SAFE_EDGE_SLOTS: Array<{ x: number; y: number }> = [
	{ x: 9.5, y: 26 },
	{ x: 10.5, y: 52 },
	{ x: 11, y: 76 },
	{ x: 22, y: 83 },
	{ x: 76.5, y: 83 },
	{ x: 89.5, y: 27 },
	{ x: 88.5, y: 52 },
	{ x: 89, y: 74 },
];

const LEGACY_PRESET_DESKTOP_SLOTS: ReadonlyArray<{ x: number; y: number }> = [
	...HERO_ANCHORS,
	...CURATED_STAMP_ANCHORS,
	...SAFE_EDGE_SLOTS,
];

function isNearLegacyPresetSlot(x: number, y: number): boolean {
	return LEGACY_PRESET_DESKTOP_SLOTS.some(
		(slot) => Math.abs(x - slot.x) <= 3.6 && Math.abs(y - slot.y) <= 4.6,
	);
}

function hydrateSavedStickerMobileSlots(list: HeroSticker[]): HeroSticker[] {
	let charIdx = 0;
	let stampIdx = 0;
	return list.map((item) => {
		if (item.userAdded) {
			return item;
		}
		if (item.kind === "character") {
			const anchor = HERO_ANCHORS[charIdx % HERO_ANCHORS.length];
			charIdx += 1;
			const userMoved =
				item.userMoved ?? !isNearLegacyPresetSlot(item.x, item.y);
			return {
				...item,
				mobileVisible: item.mobileVisible ?? anchor.mobileVisible,
				mx: item.mx ?? anchor.mx,
				my: item.my ?? anchor.my,
				userMoved,
			};
		}
		const anchor =
			CURATED_STAMP_ANCHORS[stampIdx % CURATED_STAMP_ANCHORS.length];
		stampIdx += 1;
		const userMoved = item.userMoved ?? !isNearLegacyPresetSlot(item.x, item.y);
		return {
			...item,
			mobileVisible: item.mobileVisible ?? anchor.mobileVisible,
			mx: item.mx ?? anchor.mx,
			my: item.my ?? anchor.my,
			userMoved,
		};
	});
}

const DEFAULT_INDICES = CURATED_DEFAULT_INDICES ?? [0, 5, 17, 23, 29, 40];

function createDefaultHeroStickers(
	entries: readonly CuratedStickerItem[] = DEFAULT_INDICES.map(
		(idx) => CURATED_STICKERS[idx % CURATED_STICKERS.length],
	),
): HeroSticker[] {
	const charStickers = entries
		.slice(0, HERO_ANCHORS.length)
		.map((entry, idx) =>
			buildCharacterSticker(entry, HERO_ANCHORS[idx], `init-${idx}`),
		);
	const defaultStamps = getDefaultV01Stamps("init");
	return [...charStickers, ...defaultStamps];
}

const HERO_STICKERS_STORAGE =
	CURATED_STICKER_STORAGE_KEY ?? "lengxi-hero-stickers-curated-v6";

let hydrated = $state(false);
let isMobileStickerViewport = $state(false);
let wallpaperDevice = $state<WallpaperDevice>("desktop");
let preferredWallpaperMap = $state<Record<string, string>>({});
let failedAssetIds = $state<Set<string>>(new Set());
let leavingWallpaper = $state<{
	src: string;
	position: string;
} | null>(null);
let activeImageReady = $state(true);
let activeImgEl: HTMLImageElement | null = $state(null);
let wpFadeTimer: ReturnType<typeof setTimeout> | null = null;
let lastRenderedSrc: string | null = null;
let lastRenderedPos = "center";

const runtimeWallpaperAssets = $derived(
	hydrated ? getRuntimeSiteWallpaperAssets() : getRuntimeSiteWallpaperAssets(),
);

const wallpaperAssetMap = $derived(
	new Map<string, SiteWallpaperAsset>(
		runtimeWallpaperAssets.map((asset) => [asset.id, asset]),
	),
);

function resolvePreferredWallpaperId(themeId: ThemeId): string | null {
	const committed = getCommittedWallpaperId(themeId);
	if (committed) return committed;
	const stored = readThemeWallpaperPreferenceMap()[themeId];
	return stored || null;
}

function syncPreferredWallpapers(
	themeId: ThemeId,
	explicitWallpaperId?: string | null,
) {
	const nextMap = readThemeWallpaperPreferenceMap();
	const preferred = explicitWallpaperId ?? resolvePreferredWallpaperId(themeId);
	if (preferred) {
		nextMap[themeId] = preferred;
	}
	preferredWallpaperMap = nextMap;
}

const effectiveThemeId = $derived<ThemeId>(
	hydrated ? themeRuntime.themeId : DEFAULT_PUBLIC_THEME_ID,
);

const resolvedWallpaper = $derived<EffectiveSiteWallpaper>(
	resolveEffectiveSiteWallpaper({
		themeId: effectiveThemeId,
		device: wallpaperDevice,
		catalog: activeThemeCatalog,
		assets: runtimeWallpaperAssets,
		preferredMap: hydrated ? preferredWallpaperMap : undefined,
		failedAssetIds,
	}),
);

const activeFallbackBg = $derived(
	hydrated && themeRuntime.isDark
		? resolvedWallpaper.darkFallbackColor
		: resolvedWallpaper.fallbackColor,
);

const isCompact = $derived(
	hydrated ? !themeRuntime.isHome : Boolean(initialIsCompact),
);

const activePageMeta = $derived<PageHeroMeta | null>(
	hydrated
		? (themeRuntime.pageHeroMeta ??
				(themeRuntime.currentPath === initialPath
					? (initialPageMeta ?? null)
					: null))
		: (initialPageMeta ?? null),
);

const compactTitleKey = $derived(
	`${activePageMeta?.title ?? ""}:${hydrated ? themeRuntime.currentPath : initialPath}`,
);

let syncTypingState: ((compact: boolean) => void) | null = null;

$effect(() => {
	const compact = isCompact;
	const visible = heroVisible;
	if (!hydrated) return;
	untrack(() => {
		if (compact) {
			clearActiveDragVisuals();
			trayOpen = false;
			activeBubble = null;
		}
		if (syncTypingState) {
			syncTypingState(compact || !visible);
		}
	});
});

const isHeroSlotVisible = $derived(
	themeRuntime.active &&
		themeRuntime.regions.hero &&
		themeRuntime.layout !== "workspace" &&
		themeRuntime.layout !== "single",
);

const shouldRenderWallpaperImage = $derived(
	hydrated &&
		isHeroSlotVisible &&
		resolvedWallpaper.status === "resolved" &&
		Boolean(resolvedWallpaper.src),
);

const wallpaperDots = $derived.by<HeroWallpaperDot[]>(() => {
	const themeWallpapers = getWallpapersForTheme(
		effectiveThemeId,
		activeThemeCatalog,
		runtimeWallpaperAssets,
	);
	if (themeWallpapers.length > 1) {
		return themeWallpapers.map((asset) => ({
			id: asset.id,
			wallpaperId: asset.id,
			themeId: effectiveThemeId,
			label: asset.label,
			ariaLabel: `切换壁纸：${asset.label}`,
			dot: asset.dot,
			isActive: resolvedWallpaper.wallpaperId === asset.id,
		}));
	}
	const dots: HeroWallpaperDot[] = [];
	for (const theme of PUBLIC_THEME_DECLARATIONS) {
		const asset = wallpaperAssetMap.get(theme.wallpapers.defaultWallpaperId);
		if (!asset) continue;
		dots.push({
			id: `${theme.id}:${asset.id}`,
			wallpaperId: asset.id,
			themeId: theme.id,
			label: `${theme.shortName} · ${asset.label}`,
			ariaLabel: `切换到${theme.name}（${asset.label}）`,
			dot: asset.dot,
			isActive: effectiveThemeId === theme.id,
		});
	}
	return dots;
});

$effect(() => {
	if (!hydrated) return;
	const currentTheme = themeRuntime.themeId;
	syncPreferredWallpapers(currentTheme);
});

$effect(() => {
	const nextSrc = shouldRenderWallpaperImage ? resolvedWallpaper.src : null;
	const nextPos = resolvedWallpaper.position || "center";
	untrack(() => {
		if (nextSrc === lastRenderedSrc) {
			lastRenderedPos = nextPos;
			return;
		}
		if (wpFadeTimer) {
			clearTimeout(wpFadeTimer);
			wpFadeTimer = null;
		}
		if (lastRenderedSrc && nextSrc) {
			leavingWallpaper = {
				src: lastRenderedSrc,
				position: lastRenderedPos,
			};
			activeImageReady = false;
			wpFadeTimer = setTimeout(() => {
				leavingWallpaper = null;
				activeImageReady = true;
				wpFadeTimer = null;
			}, 720);
		} else {
			leavingWallpaper = null;
			activeImageReady = true;
		}
		lastRenderedSrc = nextSrc;
		lastRenderedPos = nextPos;
	});
});

$effect(() => {
	const el = activeImgEl;
	if (!el || activeImageReady) return;
	if (el.complete && el.naturalWidth > 0) {
		requestAnimationFrame(() => {
			activeImageReady = true;
		});
	}
});

let heroVisible = $state(true);
let stickers = $state<HeroSticker[]>(createDefaultHeroStickers());
let trayOpen = $state(false);
let trayTab = $state<TrayCategory>("all");
let topZ = $state(26);
let isShuffling = $state(false);
let swapBatchSpin = $state(false);

let activeBubble = $state<{
	stickerId: string;
	speaker: string;
	text: string;
} | null>(null);
let burstAt = $state<{ x: number; y: number; key: number } | null>(null);
let lineCursorMap: Record<string, number> = {};
let bubbleTimeout: ReturnType<typeof setTimeout> | null = null;
let burstTimer: ReturnType<typeof setTimeout> | null = null;
let shuffleTimer: ReturnType<typeof setTimeout> | null = null;
let swapSpinTimer: ReturnType<typeof setTimeout> | null = null;

const activeBubbleSticker = $derived(
	activeBubble
		? (stickers.find((s) => s.id === activeBubble?.stickerId) ?? null)
		: null,
);

let parallaxRaf = 0;
let pendingClientX = 0;
let pendingClientY = 0;

let stageEl: HTMLElement | null = $state(null);
let draggingId = $state<string | null>(null);
let dragPointerId: number | null = null;
let dragStartClientX = 0;
let dragStartClientY = 0;
let dragMoved = false;
let dragItemEl: HTMLElement | null = null;
let dragRaf = 0;
let dragPendingDx = 0;
let dragPendingDy = 0;
let dragBaseRot = 0;
let dragBounds: {
	stageW: number;
	stageH: number;
	minDx: number;
	maxDx: number;
	minDy: number;
	maxDy: number;
	startPctX: number;
	startPctY: number;
} | null = null;

function clearActiveDragVisuals() {
	if (dragRaf) {
		cancelAnimationFrame(dragRaf);
		dragRaf = 0;
	}
	if (dragItemEl) {
		dragItemEl.style.transform = "";
		dragItemEl = null;
	}
	dragBounds = null;
	dragPendingDx = 0;
	dragPendingDy = 0;
	draggingId = null;
	dragPointerId = null;
	dragMoved = false;
}

const FALLBACK_HERO_SUBTITLES = [
	"Hi，很高兴遇见你！",
	"在技术与游戏之间反复横跳 (´• ω •`)",
	"暂时放弃游戏主线任务，狂刷技术副本中...",
	"Live Photo Box & Playlist Out 开发者",
	"梦想是打造自由度拉满的开放世界游戏",
];

let typedSubtitle = $state(
	untrack(() => subtitles[0] || FALLBACK_HERO_SUBTITLES[0]),
);

const todayStamp = getSiteTodayDotStamp();

// 严格保持 CURATED_STICKERS 原始顺序
const filteredCatalog = $derived(
	trayTab === "stamps"
		? []
		: trayTab === "all"
			? CURATED_STICKERS
			: CURATED_STICKERS.filter((item) => item.category === trayTab),
);

const PETALS = Array.from({ length: 10 }, (_, i) => ({
	id: i,
	left: `${(i * 10.5 + 4) % 94}%`,
	delay: `${(i * 1.45).toFixed(2)}s`,
	dur: `${11 + (i % 5) * 2.4}s`,
	size: `${8 + (i % 4) * 2.5}px`,
	drift: `${(i % 2 === 0 ? 1 : -1) * (24 + (i % 3) * 18)}px`,
}));

function saveStickersToStorage() {
	try {
		localStorage.setItem(HERO_STICKERS_STORAGE, JSON.stringify(stickers));
	} catch {}
}

function handleWallpaperLoad() {
	if (activeImageReady) return;
	requestAnimationFrame(() => {
		activeImageReady = true;
	});
}

function handleWallpaperError(wallpaperId: string | null | undefined) {
	if (!wallpaperId || failedAssetIds.has(wallpaperId)) return;
	const next = new Set(failedAssetIds);
	next.add(wallpaperId);
	failedAssetIds = next;
	leavingWallpaper = null;
	activeImageReady = true;
}

async function handleSelectWallpaperDot(dot: HeroWallpaperDot) {
	if (dot.isActive) return;
	playZakkaSfx("paper");
	const result = await siteActions.selectSiteWallpaper(
		dot.wallpaperId,
		dot.themeId,
	);
	if (!result.ok && result.reason === "failed") {
		onCopyToast("主题或壁纸资源加载失败，已保留当前主题");
	}
}

function triggerSparkleBurst(xPct: number, yPct: number) {
	if (burstTimer) clearTimeout(burstTimer);
	burstAt = { x: xPct, y: yPct, key: Date.now() };
	burstTimer = setTimeout(() => {
		burstAt = null;
		burstTimer = null;
	}, 650);
}

function getStickerDisplayCoords(sticker: HeroSticker): {
	x: number;
	y: number;
} {
	if (
		isMobileStickerViewport &&
		!sticker.userAdded &&
		!sticker.userMoved &&
		typeof sticker.mx === "number" &&
		typeof sticker.my === "number"
	) {
		return { x: sticker.mx, y: sticker.my };
	}
	return { x: sticker.x, y: sticker.y };
}

function showBubble(sticker: HeroSticker) {
	if (bubbleTimeout) clearTimeout(bubbleTimeout);
	const idx = lineCursorMap[sticker.id] ?? 0;
	const text = sticker.lines[idx % sticker.lines.length];
	lineCursorMap[sticker.id] = idx + 1;
	activeBubble = {
		stickerId: sticker.id,
		speaker: sticker.label,
		text,
	};
	playZakkaSfx(sticker.kind === "stamp" ? "stamp" : "sticker");
	const pos = getStickerDisplayCoords(sticker);
	triggerSparkleBurst(pos.x, pos.y);
	bubbleTimeout = setTimeout(() => {
		if (activeBubble?.stickerId === sticker.id) {
			activeBubble = null;
		}
	}, 4300);
}

function applyParallaxVars(x: number, y: number) {
	if (!stageEl) return;
	stageEl.style.setProperty("--hero-bg-x", `${(-x * 0.45).toFixed(1)}px`);
	stageEl.style.setProperty("--hero-bg-y", `${(-y * 0.45).toFixed(1)}px`);
	stageEl.style.setProperty("--hero-fg-x", `${(x * 0.4).toFixed(1)}px`);
	stageEl.style.setProperty("--hero-fg-y", `${(y * 0.35).toFixed(1)}px`);
}

function handleStagePointerMove(e: PointerEvent) {
	if (e.pointerType !== "mouse") return;
	if (!stageEl || draggingId || !heroVisible) return;
	if (window.innerWidth < 1024) return;
	pendingClientX = e.clientX;
	pendingClientY = e.clientY;
	if (!parallaxRaf) {
		parallaxRaf = requestAnimationFrame(() => {
			parallaxRaf = 0;
			if (!stageEl) return;
			const rect = stageEl.getBoundingClientRect();
			if (rect.width <= 0 || rect.height <= 0) return;
			const px = ((pendingClientX - rect.left) / rect.width - 0.5) * 12;
			const py = ((pendingClientY - rect.top) / rect.height - 0.5) * 10;
			applyParallaxVars(px, py);
		});
	}
}

function handleStagePointerLeave() {
	if (parallaxRaf) {
		cancelAnimationFrame(parallaxRaf);
		parallaxRaf = 0;
	}
	applyParallaxVars(0, 0);
}

function handleStickerPointerDown(e: PointerEvent, sticker: HeroSticker) {
	if ((e.target as HTMLElement)?.closest(".mj-sticker-remove")) return;
	if (e.button !== 0 && e.pointerType === "mouse") return;
	if (!stageEl) return;

	e.preventDefault();
	clearActiveDragVisuals();
	const target = e.currentTarget as HTMLElement;
	try {
		target.setPointerCapture(e.pointerId);
	} catch {}

	// 仅在按下瞬间测量一次边界并缓存，拖拽全程零 getBoundingClientRect()、零 left/top 重排、零 Svelte 响应式重算
	const stageRect = stageEl.getBoundingClientRect();
	const itemRect = target.getBoundingClientRect();
	const startPos = getStickerDisplayCoords(sticker);
	const stageW = stageRect.width;
	const stageH = stageRect.height;
	const halfWPct =
		stageW > 0 ? Math.min(28, ((itemRect.width / 2 + 16) / stageW) * 100) : 10;
	const topPadPx = Math.max(
		itemRect.height / 2 + 16,
		62 + itemRect.height * 0.35,
	);
	const botPadPx = Math.max(itemRect.height / 2 + 14, 62);
	const minYPct = stageH > 0 ? Math.min(35, (topPadPx / stageH) * 100) : 14;
	const maxYPct =
		stageH > 0 ? Math.max(65, 100 - (botPadPx / stageH) * 100) : 86;

	topZ += 1;
	sticker.z = topZ;
	draggingId = sticker.id;
	dragPointerId = e.pointerId;
	dragItemEl = target;
	dragBaseRot = sticker.rot;
	dragStartClientX = e.clientX;
	dragStartClientY = e.clientY;
	dragPendingDx = 0;
	dragPendingDy = 0;
	dragBounds = {
		stageW,
		stageH,
		minDx: ((halfWPct - startPos.x) / 100) * stageW,
		maxDx: ((100 - halfWPct - startPos.x) / 100) * stageW,
		minDy: ((minYPct - startPos.y) / 100) * stageH,
		maxDy: ((maxYPct - startPos.y) / 100) * stageH,
		startPctX: startPos.x,
		startPctY: startPos.y,
	};
	dragMoved = false;
	isShuffling = false;
}

function handleStickerPointerMove(e: PointerEvent, sticker: HeroSticker) {
	if (draggingId !== sticker.id || dragPointerId !== e.pointerId || !stageEl) {
		return;
	}
	const rawDx = e.clientX - dragStartClientX;
	const rawDy = e.clientY - dragStartClientY;
	if (!dragMoved && Math.hypot(rawDx, rawDy) >= 5) {
		dragMoved = true;
		if (activeBubble?.stickerId === sticker.id) activeBubble = null;
	}
	if (!dragMoved || !dragBounds || !dragItemEl) return;

	dragPendingDx = Math.max(dragBounds.minDx, Math.min(dragBounds.maxDx, rawDx));
	dragPendingDy = Math.max(dragBounds.minDy, Math.min(dragBounds.maxDy, rawDy));

	if (!dragRaf) {
		dragRaf = requestAnimationFrame(() => {
			dragRaf = 0;
			if (!dragItemEl) return;
			dragItemEl.style.transform = `translate3d(calc(-50% + ${dragPendingDx.toFixed(1)}px), calc(-50% + ${dragPendingDy.toFixed(1)}px), 0) rotate(${dragBaseRot}deg)`;
		});
	}
}

function handleStickerPointerCancel(e: PointerEvent, sticker: HeroSticker) {
	if (draggingId !== sticker.id || dragPointerId !== e.pointerId) return;
	const target = e.currentTarget as HTMLElement;
	try {
		if (target.hasPointerCapture(e.pointerId)) {
			target.releasePointerCapture(e.pointerId);
		}
	} catch {}
	clearActiveDragVisuals();
}

function handleStickerPointerUp(e: PointerEvent, sticker: HeroSticker) {
	if (draggingId !== sticker.id || dragPointerId !== e.pointerId) return;
	const target = e.currentTarget as HTMLElement;
	const pointerId = e.pointerId;
	const wasClick = !dragMoved;
	const bounds = dragBounds;
	const finalDx = bounds
		? Math.max(
				bounds.minDx,
				Math.min(bounds.maxDx, e.clientX - dragStartClientX),
			)
		: dragPendingDx;
	const finalDy = bounds
		? Math.max(
				bounds.minDy,
				Math.min(bounds.maxDy, e.clientY - dragStartClientY),
			)
		: dragPendingDy;

	if (wasClick) {
		clearActiveDragVisuals();
		try {
			if (target.hasPointerCapture(pointerId)) {
				target.releasePointerCapture(pointerId);
			}
		} catch {}
		showBubble(sticker);
	} else {
		if (bounds && bounds.stageW > 0 && bounds.stageH > 0) {
			flushSync(() => {
				sticker.x = Number(
					(bounds.startPctX + (finalDx / bounds.stageW) * 100).toFixed(2),
				);
				sticker.y = Number(
					(bounds.startPctY + (finalDy / bounds.stageH) * 100).toFixed(2),
				);
				sticker.userMoved = true;
				draggingId = null;
			});
		}
		clearActiveDragVisuals();
		try {
			if (target.hasPointerCapture(pointerId)) {
				target.releasePointerCapture(pointerId);
			}
		} catch {}
		playZakkaSfx("sticker");
		saveStickersToStorage();
	}
}

function handleStickerLostPointerCapture(
	e: PointerEvent,
	sticker: HeroSticker,
) {
	if (draggingId === sticker.id && dragPointerId === e.pointerId) {
		clearActiveDragVisuals();
	}
}

function getCurrentCharacterKeys(): string[] {
	const keys: string[] = [];
	for (const s of stickers) {
		if (s.kind !== "character") continue;
		const key = resolveCharacterKey(s);
		if (key) keys.push(key);
	}
	return keys;
}

function swapRandomStickerBatch() {
	clearActiveDragVisuals();
	activeBubble = null;
	isShuffling = true;
	swapBatchSpin = true;
	playZakkaSfx("shake");

	const prevIds = stickers
		.filter((s) => s.kind === "character")
		.map((s) => s.poolId ?? "")
		.filter(Boolean);
	const picked = pickUniqueCharacterBatch(
		HERO_ANCHORS.length,
		getCurrentCharacterKeys(),
		prevIds,
	);
	const batchTag = Date.now().toString(36);
	const nextCharStickers = picked.map((entry, idx) => {
		const base = HERO_ANCHORS[idx];
		return buildCharacterSticker(
			entry,
			{
				x: Number((base.x + (Math.random() - 0.5) * 2).toFixed(1)),
				y: Number((base.y + (Math.random() - 0.5) * 2.4).toFixed(1)),
				w: base.w,
				rot: base.rot + Math.round((Math.random() - 0.5) * 4),
				z: base.z,
				mobileVisible: base.mobileVisible,
				mx: base.mx,
				my: base.my,
			},
			`${batchTag}-${idx}`,
		);
	});
	const prevPostalBottom = stickers.find(
		(s) => s.kind === "stamp" && s.stampId === "shop-postal",
	)?.stampBottomText;
	const freshPhrase = pickFreshShopPostalPhrase(prevPostalBottom);
	const nextStampStickers = getDefaultV01Stamps(batchTag, freshPhrase).map(
		(st) => ({
			...st,
			x: Number((st.x + (Math.random() - 0.5) * 2).toFixed(1)),
			y: Number((st.y + (Math.random() - 0.5) * 2.4).toFixed(1)),
			rot: st.rot + Math.round((Math.random() - 0.5) * 6),
		}),
	);
	stickers = [...nextCharStickers, ...nextStampStickers];
	saveStickersToStorage();

	if (shuffleTimer) clearTimeout(shuffleTimer);
	shuffleTimer = setTimeout(() => {
		isShuffling = false;
		shuffleTimer = null;
	}, 460);

	if (swapSpinTimer) clearTimeout(swapSpinTimer);
	swapSpinTimer = setTimeout(() => {
		swapBatchSpin = false;
		swapSpinTimer = null;
	}, 500);
}

function shuffleStickers() {
	clearActiveDragVisuals();
	activeBubble = null;
	isShuffling = true;
	playZakkaSfx("shake");
	const slots = [...SAFE_EDGE_SLOTS];
	for (let i = slots.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[slots[i], slots[j]] = [slots[j], slots[i]];
	}
	const mobileSlots = stickers
		.filter(
			(item) =>
				!item.userAdded &&
				!item.userMoved &&
				item.mobileVisible !== false &&
				typeof item.mx === "number" &&
				typeof item.my === "number",
		)
		.map((item) => ({ mx: item.mx as number, my: item.my as number }));
	for (let i = mobileSlots.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[mobileSlots[i], mobileSlots[j]] = [mobileSlots[j], mobileSlots[i]];
	}
	let mobileSlotCursor = 0;
	stickers = stickers.map((item, idx) => {
		const slot = slots[idx % slots.length];
		const canShuffleMobile =
			!item.userAdded &&
			!item.userMoved &&
			item.mobileVisible !== false &&
			typeof item.mx === "number" &&
			typeof item.my === "number" &&
			mobileSlotCursor < mobileSlots.length;
		const nextMobile = canShuffleMobile
			? mobileSlots[mobileSlotCursor++]
			: null;
		return {
			...item,
			x: Math.max(
				6,
				Math.min(94, Number((slot.x + (Math.random() - 0.5) * 3.5).toFixed(1))),
			),
			y: Math.max(
				12,
				Math.min(88, Number((slot.y + (Math.random() - 0.5) * 4.5).toFixed(1))),
			),
			...(nextMobile ? { mx: nextMobile.mx, my: nextMobile.my } : {}),
			rot: Math.round((Math.random() - 0.5) * 18),
		};
	});
	saveStickersToStorage();
	if (shuffleTimer) clearTimeout(shuffleTimer);
	shuffleTimer = setTimeout(() => {
		isShuffling = false;
		shuffleTimer = null;
	}, 480);
}

function resetStickers() {
	clearActiveDragVisuals();
	activeBubble = null;
	isShuffling = true;
	playZakkaSfx("paper");
	stickers = createDefaultHeroStickers();
	topZ = 26;
	try {
		localStorage.removeItem(HERO_STICKERS_STORAGE);
	} catch {}
	if (shuffleTimer) clearTimeout(shuffleTimer);
	shuffleTimer = setTimeout(() => {
		isShuffling = false;
		shuffleTimer = null;
	}, 480);
}

function addStickerFromCatalog(entry: CuratedStickerItem) {
	const existingIdx = stickers.findIndex(
		(s) =>
			s.kind === "character" && resolveCharacterKey(s) === entry.characterKey,
	);
	topZ += 1;
	if (existingIdx >= 0) {
		const prev = stickers[existingIdx];
		const updated: HeroSticker = {
			...prev,
			id: `${entry.id}-${Date.now()}`,
			poolId: entry.id,
			characterKey: entry.characterKey,
			label: entry.label,
			src: entry.src,
			z: topZ,
			lines: [...entry.lines],
		};
		stickers = stickers.map((s, idx) => (idx === existingIdx ? updated : s));
		saveStickersToStorage();
		showBubble(updated);
		return;
	}

	const slot =
		SAFE_EDGE_SLOTS[Math.floor(Math.random() * SAFE_EDGE_SLOTS.length)];
	const newItem: HeroSticker = {
		id: `${entry.id}-${Date.now()}`,
		poolId: entry.id,
		characterKey: entry.characterKey,
		label: entry.label,
		kind: "character",
		src: entry.src,
		x: Math.max(
			7,
			Math.min(93, Number((slot.x + (Math.random() - 0.5) * 6).toFixed(1))),
		),
		y: Math.max(
			14,
			Math.min(86, Number((slot.y + (Math.random() - 0.5) * 6).toFixed(1))),
		),
		w: 98,
		rot: Math.round((Math.random() - 0.5) * 16),
		z: topZ,
		lines: [...entry.lines],
		userAdded: true,
	};
	stickers = [...stickers, newItem];
	saveStickersToStorage();
	showBubble(newItem);
}

function pickFreeEdgeSlot(): { x: number; y: number } {
	const freeSlots = SAFE_EDGE_SLOTS.filter((slot) =>
		stickers.every((s) => Math.hypot(s.x - slot.x, s.y - slot.y) > 8.5),
	);
	const pool = freeSlots.length > 0 ? freeSlots : SAFE_EDGE_SLOTS;
	return pool[Math.floor(Math.random() * pool.length)];
}

function addStampFromCatalog(stamp: CuratedHeroStampItem) {
	const existing = stickers.find(
		(s) => s.kind === "stamp" && s.stampId === stamp.id,
	);
	if (existing) {
		topZ += 1;
		existing.z = topZ;
		saveStickersToStorage();
		showBubble(existing);
		return;
	}

	topZ += 1;
	const slot = pickFreeEdgeSlot();
	const newStamp = buildStampSticker(
		stamp,
		{
			x: Math.max(
				7,
				Math.min(93, Number((slot.x + (Math.random() - 0.5) * 4).toFixed(1))),
			),
			y: Math.max(
				14,
				Math.min(86, Number((slot.y + (Math.random() - 0.5) * 4).toFixed(1))),
			),
			rot: Math.round((Math.random() - 0.5) * 14),
			z: topZ,
		},
		`${Date.now()}`,
		true,
	);
	stickers = [...stickers, newStamp];
	saveStickersToStorage();
	showBubble(newStamp);
}

function addRandomStickerFromPool() {
	if (trayTab === "stamps") {
		const usedStampIds = new Set(
			stickers
				.filter((s) => s.kind === "stamp")
				.map((s) => s.stampId ?? "")
				.filter(Boolean),
		);
		const availableStamps = CURATED_HERO_STAMPS.filter(
			(stamp) => !usedStampIds.has(stamp.id),
		);
		if (availableStamps.length === 0) {
			onCopyToast(
				`全部 ${CURATED_HERO_STAMPS.length} 款邮票印章都在壁纸上啦，点「换一批」可换新组合~`,
			);
			playZakkaSfx("paper");
			return;
		}
		const picked =
			availableStamps[Math.floor(Math.random() * availableStamps.length)];
		addStampFromCatalog(picked);
		return;
	}

	const entry = pickOneUniqueCharacter(
		getCurrentCharacterKeys(),
		trayTab === "all" ? undefined : trayTab,
	);
	if (!entry) {
		onCopyToast(
			`全部 ${CURATED_UNIQUE_CHARACTER_COUNT} 位角色都在壁纸上啦，点「换一批」可换新造型~`,
		);
		playZakkaSfx("paper");
		return;
	}
	addStickerFromCatalog(entry);
}

function removeUserSticker(id: string) {
	if (draggingId === id) clearActiveDragVisuals();
	if (activeBubble?.stickerId === id) activeBubble = null;
	stickers = stickers.filter((s) => s.id !== id);
	playZakkaSfx("paper");
	saveStickersToStorage();
}

onMount(() => {
	hydrated = true;
	const deviceMq = window.matchMedia("(width < 1024px)");
	const mobileStickerMq = window.matchMedia("(max-width: 720px)");
	const syncMobileStickerViewport = () => {
		isMobileStickerViewport = mobileStickerMq.matches;
	};
	const syncWallpaperDevice = () => {
		const nextDevice: WallpaperDevice = deviceMq.matches ? "mobile" : "desktop";
		if (nextDevice !== wallpaperDevice) {
			wallpaperDevice = nextDevice;
			if (failedAssetIds.size > 0) {
				failedAssetIds = new Set();
			}
		}
	};
	syncMobileStickerViewport();
	syncWallpaperDevice();
	syncPreferredWallpapers(themeRuntime.themeId);

	const onWallpaperChange = (e: Event) => {
		const detail = (
			e as CustomEvent<{ themeId?: ThemeId; wallpaperId?: string }>
		).detail;
		const targetTheme = detail?.themeId ?? themeRuntime.themeId;
		syncPreferredWallpapers(targetTheme, detail?.wallpaperId);
	};
	const onThemeChange = () => {
		syncPreferredWallpapers(themeRuntime.themeId);
	};
	deviceMq.addEventListener("change", syncWallpaperDevice);
	mobileStickerMq.addEventListener("change", syncMobileStickerViewport);
	window.addEventListener(SITE_WALLPAPER_CHANGE_EVENT, onWallpaperChange);
	window.addEventListener(SITE_THEME_CHANGE_EVENT, onThemeChange);

	const freshPhrase = pickFreshShopPostalPhrase();
	try {
		const savedStickers = localStorage.getItem(HERO_STICKERS_STORAGE);
		if (savedStickers) {
			const parsed = JSON.parse(savedStickers) as HeroSticker[];
			if (Array.isArray(parsed)) {
				const validItems = parsed.filter(
					(item): item is HeroSticker =>
						Boolean(item) && typeof item.kind === "string",
				);
				const sanitized = deduplicateSavedStickers(validItems);
				if (sanitized.some((item) => item.kind === "character")) {
					const hasStamp = sanitized.some((item) => item.kind === "stamp");
					const fallbackStamps = hasStamp
						? []
						: getDefaultV01Stamps("restore", freshPhrase);
					const nextStickers = hydrateSavedStickerMobileSlots([
						...sanitized,
						...fallbackStamps,
					]).map((item) =>
						item.kind === "stamp" && item.stampId === "shop-postal"
							? {
									...item,
									stampTopText: freshPhrase.topText,
									stampBottomText: freshPhrase.bottomText,
									label: `${freshPhrase.topText} · ${freshPhrase.bottomText}`,
									lines: [freshPhrase.line, ...item.lines.slice(1)],
								}
							: item,
					);
					stickers = nextStickers;
					topZ = Math.max(26, ...nextStickers.map((s) => s.z || 14)) + 1;
				}
			}
		} else {
			// 每次刷新页面自动轮换「冷汐的杂货铺」圆形邮戳文字
			stickers = stickers.map((item) =>
				item.kind === "stamp" && item.stampId === "shop-postal"
					? {
							...item,
							stampTopText: freshPhrase.topText,
							stampBottomText: freshPhrase.bottomText,
							label: `${freshPhrase.topText} · ${freshPhrase.bottomText}`,
							lines: [freshPhrase.line, ...item.lines.slice(1)],
						}
					: item,
			);
		}
	} catch {}

	const pool = subtitles.length > 0 ? subtitles : FALLBACK_HERO_SUBTITLES;
	let idx = 0;
	let charIdx = pool[0].length;
	let deleting = true;
	typedSubtitle = pool[0];
	let timer: ReturnType<typeof setTimeout> | null = null;

	const clearTypeTimer = () => {
		if (timer !== null) {
			clearTimeout(timer);
			timer = null;
		}
	};

	const step = () => {
		timer = null;
		if (!heroVisible || document.hidden || isCompact) return;
		const target = pool[idx];
		if (!deleting) {
			charIdx += 1;
			typedSubtitle = target.slice(0, charIdx);
			if (charIdx >= target.length) {
				deleting = true;
				timer = setTimeout(step, 2300);
				return;
			}
			timer = setTimeout(step, 82);
		} else {
			charIdx -= 1;
			typedSubtitle = target.slice(0, charIdx);
			if (charIdx <= 0) {
				deleting = false;
				idx = (idx + 1) % pool.length;
				timer = setTimeout(step, 380);
				return;
			}
			timer = setTimeout(step, 40);
		}
	};

	const scheduleTyping = (delay: number) => {
		clearTypeTimer();
		if (heroVisible && !document.hidden && !isCompact) {
			timer = setTimeout(step, delay);
		}
	};

	syncTypingState = (paused: boolean) => {
		if (paused || document.hidden) {
			clearTypeTimer();
		} else if (timer === null) {
			scheduleTyping(1200);
		}
	};

	let visObserver: IntersectionObserver | null = null;
	if (stageEl && typeof IntersectionObserver !== "undefined") {
		visObserver = new IntersectionObserver(
			(entries) => {
				const nextVisible = Boolean(entries[0]?.isIntersecting);
				if (nextVisible === heroVisible) return;
				heroVisible = nextVisible;
				if (nextVisible && !isCompact) {
					scheduleTyping(900);
				} else {
					clearTypeTimer();
				}
			},
			{ threshold: 0.01 },
		);
		visObserver.observe(stageEl);
	}

	const onVisChange = () => {
		if (document.hidden) {
			clearActiveDragVisuals();
			clearTypeTimer();
		} else if (isCompact) {
			clearTypeTimer();
		} else if (heroVisible) {
			scheduleTyping(900);
		}
	};

	const onSwupReplace = () => {
		trayOpen = false;
		clearActiveDragVisuals();
		if (bubbleTimeout) {
			clearTimeout(bubbleTimeout);
			bubbleTimeout = null;
		}
		activeBubble = null;
		swingingDoilyIdx = null;
	};

	scheduleTyping(3600);

	const onDocPointerDown = (e: PointerEvent) => {
		const target = e.target as HTMLElement | null;
		if (activeBubble && !target?.closest(".mj-sticker-item")) {
			if (bubbleTimeout) {
				clearTimeout(bubbleTimeout);
				bubbleTimeout = null;
			}
			activeBubble = null;
		}
		if (
			trayOpen &&
			!target?.closest(".mj-hero-tray") &&
			!target?.closest(".mj-dock-btn.is-bag")
		) {
			trayOpen = false;
		}
	};
	const onDocKeyDown = (e: KeyboardEvent) => {
		if (e.key !== "Escape") return;
		if (activeBubble) {
			if (bubbleTimeout) {
				clearTimeout(bubbleTimeout);
				bubbleTimeout = null;
			}
			activeBubble = null;
		}
		if (trayOpen) {
			trayOpen = false;
		}
	};
	document.addEventListener("pointerdown", onDocPointerDown);
	document.addEventListener("keydown", onDocKeyDown);
	document.addEventListener("visibilitychange", onVisChange);
	document.addEventListener("swup:content:replace", onSwupReplace);

	return () => {
		syncTypingState = null;
		clearActiveDragVisuals();
		clearTypeTimer();
		if (bubbleTimeout) clearTimeout(bubbleTimeout);
		if (burstTimer) clearTimeout(burstTimer);
		if (shuffleTimer) clearTimeout(shuffleTimer);
		if (swapSpinTimer) clearTimeout(swapSpinTimer);
		if (wpFadeTimer) clearTimeout(wpFadeTimer);
		if (parallaxRaf) cancelAnimationFrame(parallaxRaf);
		visObserver?.disconnect();
		deviceMq.removeEventListener("change", syncWallpaperDevice);
		mobileStickerMq.removeEventListener("change", syncMobileStickerViewport);
		window.removeEventListener(SITE_WALLPAPER_CHANGE_EVENT, onWallpaperChange);
		window.removeEventListener(SITE_THEME_CHANGE_EVENT, onThemeChange);
		document.removeEventListener("pointerdown", onDocPointerDown);
		document.removeEventListener("keydown", onDocKeyDown);
		document.removeEventListener("visibilitychange", onVisChange);
		document.removeEventListener("swup:content:replace", onSwupReplace);
	};
});
</script>

<section
	class="mj-grand-hero"
	class:is-compact={isCompact}
	class:is-shuffling={isShuffling}
	aria-label={isCompact ? `${activePageMeta?.title || siteTitle} 页首壁纸横幅` : "冷汐的杂货铺全景大壁纸手账扉页"}
	bind:this={stageEl}
	onpointermove={handleStagePointerMove}
	onpointerleave={handleStagePointerLeave}
>
	<!-- 1. 同源 M:N 站点主壁纸层（按当前主题 + 设备裁切解析；加载失败稳定回退同主题纯色兜底，原版流萤零偷跑带宽） -->
	<div
		class="mj-hero-bg-layer"
		style={`background-color:${activeFallbackBg}`}
		aria-hidden="true"
	>
		{#if leavingWallpaper}
			<img
				src={leavingWallpaper.src}
				alt=""
				class="mj-hero-wallpaper is-leaving"
				style={`object-position:${leavingWallpaper.position}`}
				decoding="async"
				draggable="false"
			/>
		{/if}
		{#if shouldRenderWallpaperImage && resolvedWallpaper.src}
			{#key resolvedWallpaper.src}
				<img
					bind:this={activeImgEl}
					src={resolvedWallpaper.src}
					alt=""
					class="mj-hero-wallpaper is-active"
					class:is-ready={activeImageReady}
					style={`object-position:${resolvedWallpaper.position || "center"}`}
					data-wp-id={resolvedWallpaper.wallpaperId}
					fetchpriority="high"
					decoding="async"
					draggable="false"
					onload={handleWallpaperLoad}
					onerror={() => handleWallpaperError(resolvedWallpaper.wallpaperId)}
				/>
			{/key}
		{/if}
	</div>

	<div class="mj-hero-atmosphere" aria-hidden="true"></div>

	<!-- 飘落奶油花瓣粒子（拖拽贴纸期间暂停，释放移动端合成线程） -->
	<div class="mj-petals-layer" class:is-paused={!heroVisible || Boolean(draggingId)} aria-hidden="true">
		{#each PETALS as p (p.id)}
			<span
				class="mj-petal"
				style={`left:${p.left}; width:${p.size}; height:${p.size}; --delay:${p.delay}; --dur:${p.dur}; --drift:${p.drift};`}
			></span>
		{/each}
	</div>

	<!-- 2. 首页全景扉页 vs 非首页半屏微缩标题牌 -->
	{#if isCompact}
		{@const hasPostMeta = Boolean(
			activePageMeta?.isPost &&
				(activePageMeta.published ||
					typeof activePageMeta.words === "number" ||
					typeof activePageMeta.minutes === "number"),
		)}
		<div class="mj-compact-center-wrap">
			{#key compactTitleKey}
				<div class="mj-compact-sheet" class:has-post-meta={hasPostMeta}>
					<span class="mj-tape mj-tape-pink mj-compact-top-tape" aria-hidden="true"></span>
					<div class="mj-compact-inner-seam" aria-hidden="true"></div>

					{#if activePageMeta?.category}
						<div class="mj-compact-eyebrow">
							<span class="mj-compact-cat-pill">
								<MacaronIcon name="folder" size={12} />
								<span>{activePageMeta.category}</span>
							</span>
						</div>
					{:else}
						<div class="mj-compact-ornament" aria-hidden="true">
							<span class="mj-owner-stitch">
								<svg viewBox="0 0 18 10" width="15" height="9">
									<path
										d="M1 5 Q4.5 1.2 9 5 T17 5"
										fill="none"
										stroke="var(--mj-pink)"
										stroke-width="1.65"
										stroke-linecap="round"
										stroke-dasharray="3 2"
									/>
								</svg>
							</span>
							<span class="mj-compact-site-tag">{siteTitle}</span>
							<span class="mj-owner-stitch">
								<svg viewBox="0 0 18 10" width="15" height="9">
									<path
										d="M1 5 Q4.5 1.2 9 5 T17 5"
										fill="none"
										stroke="var(--mj-mint)"
										stroke-width="1.65"
										stroke-linecap="round"
										stroke-dasharray="3 2"
									/>
								</svg>
							</span>
						</div>
					{/if}

					<p class="mj-compact-title">
						{activePageMeta?.title || siteTitle}
					</p>

					{#if activePageMeta?.description}
						<div class="mj-compact-divider" aria-hidden="true"></div>
						<p class="mj-compact-desc">{activePageMeta.description}</p>
					{/if}

					{#if hasPostMeta && activePageMeta}
						<div class="mj-compact-meta">
							{#if activePageMeta.published}
								<span class="mj-compact-meta-item">
									<MacaronIcon name="calendar" size={13} />
									<span>{activePageMeta.published}</span>
								</span>
							{/if}
							{#if typeof activePageMeta.words === "number"}
								<span class="mj-compact-meta-item">
									<MacaronIcon name="feather" size={13} />
									<span>{activePageMeta.words} 字</span>
								</span>
							{/if}
							{#if typeof activePageMeta.minutes === "number"}
								<span class="mj-compact-meta-item">
									<MacaronIcon name="clock" size={13} />
									<span>约 {activePageMeta.minutes} 分钟</span>
								</span>
							{/if}
						</div>
					{/if}
				</div>
			{/key}
		</div>
	{:else}
		<div class="mj-hero-center-wrap">
		<div class="mj-frosted-stage">
			<div class="mj-frosted-sheet">
				<!-- 顶部单条居中淡粉和纸胶带 -->
				<span class="mj-tape mj-tape-pink mj-sheet-top-tape" aria-hidden="true"></span>

				<!-- 融合 V10：内框平针虚线框 + 四角粉彩小三角拼布与十字绣 -->
				<div class="mj-folio-inner-seam" aria-hidden="true">
					<span class="mj-corner-patch is-tl"></span>
					<span class="mj-corner-patch is-tr"></span>
					<span class="mj-corner-patch is-bl"></span>
					<span class="mj-corner-patch is-br"></span>
					<span class="mj-corner-x is-tl">×</span>
					<span class="mj-corner-x is-tr">×</span>
					<span class="mj-corner-x is-bl">×</span>
					<span class="mj-corner-x is-br">×</span>
				</div>

				<div class="mj-sheet-avatar">
					{#if hydrated && isHeroSlotVisible}
						<img src={avatar} alt={ownerName} width="66" height="66" decoding="async" />
					{/if}
				</div>

				<!-- 昵称行：两侧 V02 双色波浪小线 + 昵称 -->
				<div class="mj-sheet-owner">
					<span class="mj-owner-stitch" aria-hidden="true">
						<svg viewBox="0 0 18 10" width="15" height="9">
							<path
								d="M1 5 Q4.5 1.2 9 5 T17 5"
								fill="none"
								stroke="var(--mj-pink)"
								stroke-width="1.65"
								stroke-linecap="round"
								stroke-dasharray="3 2"
							/>
						</svg>
					</span>
					<span>{ownerName}</span>
					<span class="mj-owner-stitch" aria-hidden="true">
						<svg viewBox="0 0 18 10" width="15" height="9">
							<path
								d="M1 5 Q4.5 1.2 9 5 T17 5"
								fill="none"
								stroke="var(--mj-mint)"
								stroke-width="1.65"
								stroke-linecap="round"
								stroke-dasharray="3 2"
							/>
						</svg>
					</span>
				</div>

				<h1 class="mj-grand-title">{siteTitle}</h1>

				<!-- 固定行宽居中打字机（动态打字机对读屏静默，静态 sr-only 提供完整标语） -->
				<p class="mj-sheet-subtitle">
					<span class="sr-only">{subtitles[0] || FALLBACK_HERO_SUBTITLES[0]}</span>
					<span class="mj-subtitle-text" aria-hidden="true">{typedSubtitle}</span>
					<span class="mj-caret" aria-hidden="true"></span>
				</p>

				<!-- 融合 V03：硫酸纸索引快捷导航面板（无多余色点、居中对称排布 + 叶脉微隔断） -->
				<nav class="mj-vellum-tabs" aria-label="快捷入口">
					{#each HERO_QUICK_LINKS as item, idx (item.href)}
						{#if idx > 0}
							<svg class="mj-vein-divider" viewBox="0 0 10 18" width="9" height="16" fill="none" aria-hidden="true">
								<path d="M5 2v14" stroke="var(--mj-border-strong)" stroke-width="1.1" stroke-linecap="round" opacity="0.72" />
								<path d="M5 7L8 5M5 11L2 9" stroke="var(--mj-mint)" stroke-width="1" stroke-linecap="round" opacity="0.65" />
							</svg>
						{/if}
						<a
							href={item.href}
							class={`mj-vellum-tab tone-${item.tone}`}
							onclick={() => playZakkaSfx("paper")}
						>
							<span>{item.label}</span>
						</a>
					{/each}
				</nav>
			</div>

			<!-- 底部保留悬垂 5 枚圆形社交吊牌（外层 <a> 热区绝对静止，内层 .mj-doily-body 承载视觉摆动与非线性缩放，彻底根绝边缘抽搐！） -->
			{#if socialLinks.length > 0}
				<div class="mj-doily-tags" aria-label="站长社交吊牌">
					{#each socialLinks.slice(0, 5) as link, idx (link.name)}
						{@const iconName = mapSocialIcon(link.icon)}
						{@const external = isExternalSocialLink(link)}
						{@const tone = DOILY_TONES[idx % DOILY_TONES.length]}
						<a
							href={external ? link.url : "#"}
							target={external ? "_blank" : undefined}
							rel={external ? "me noopener noreferrer" : "me"}
							class={`mj-doily-tag tone-${tone}`}
							style={`--cord-len:${idx % 2 === 0 ? "18px" : "24px"}; --sway-dir:${idx % 2 === 0 ? "-5deg" : "5deg"};`}
							aria-label={link.copyText ? `${link.name}（点击复制）` : link.name}
							onmouseenter={() => triggerDoilySwing(idx)}
							onfocus={() => triggerDoilySwing(idx)}
							onclick={(e) => void handleHeroSocialClick(e, link)}
						>
							<span
								class="mj-doily-body"
								class:is-swinging={swingingDoilyIdx === idx}
								onanimationend={(e) => {
									if (e.target === e.currentTarget && swingingDoilyIdx === idx) {
										swingingDoilyIdx = null;
									}
								}}
							>
								<span class="mj-doily-cord" aria-hidden="true"></span>
								<span class="mj-doily-medallion">
									<span class="mj-doily-ico"><MacaronIcon name={iconName} size={16} /></span>
								</span>
							</span>
							<span class="mj-doily-label" aria-hidden="true">{link.name}</span>
						</a>
					{/each}
				</div>
			{/if}
		</div>
	</div>

	<!-- 4. 全屏自由拖拽站长亲选 56 枚贴纸 + 圆形朱红邮戳 -->
	<div class="mj-hero-stickers">
		{#each stickers as item (item.id)}
			{@const isDragging = draggingId === item.id}
			{@const talking = activeBubble?.stickerId === item.id}
			<div
				class="mj-sticker-item"
				class:is-dragging={isDragging}
				class:is-talking={talking}
				class:is-user-added={Boolean(item.userAdded)}
				class:is-user-moved={Boolean(item.userMoved)}
				class:is-desktop-only-slot={!item.userAdded && !item.userMoved && item.mobileVisible === false}
				class:kind-character={item.kind === "character"}
				class:kind-stamp={item.kind === "stamp"}
				style={`--dx:${item.x}%; --dy:${item.y}%;${typeof item.mx === "number" ? ` --mx:${item.mx}%;` : ""}${typeof item.my === "number" ? ` --my:${item.my}%;` : ""} width:${item.w}px; z-index:${isDragging || talking ? topZ + 12 : item.z}; --rot:${item.rot}deg;`}
				role="button"
				tabindex="0"
				aria-label={`${item.label}（点击对话，按住可拖拽移动）`}
				onpointerdown={(e) => handleStickerPointerDown(e, item)}
				onpointermove={(e) => handleStickerPointerMove(e, item)}
				onpointerup={(e) => handleStickerPointerUp(e, item)}
				onpointercancel={(e) => handleStickerPointerCancel(e, item)}
				onlostpointercapture={(e) => handleStickerLostPointerCapture(e, item)}
				onkeydown={(e) => {
					if (e.key === "Enter" || e.key === " ") {
						e.preventDefault();
						showBubble(item);
					}
				}}
			>
				<div class="mj-sticker-visual">
					{#if item.kind === "character" && item.src}
						{#if hydrated && isHeroSlotVisible}
							<img src={item.src} alt={item.label} class="mj-char-img" fetchpriority="low" decoding="async" draggable="false" />
						{/if}
					{:else if item.kind === "stamp"}
						<HeroZakkaStamp
							stampId={item.stampId}
							{todayStamp}
							topText={item.stampTopText}
							bottomText={item.stampBottomText}
						/>
					{/if}
				</div>

				{#if item.userAdded}
					<button
						type="button"
						class="mj-sticker-remove"
						aria-label={`撕下${item.label}`}
						onclick={(e) => {
							e.stopPropagation();
							removeUserSticker(item.id);
						}}
					>
						<MacaronIcon name="close" size={11} />
					</button>
				{/if}
			</div>
		{/each}

		{#if burstAt}
			{#key burstAt.key}
				<div class="mj-sparkle-burst" style={`left:${burstAt.x}%; top:${burstAt.y}%;`} aria-hidden="true">
					{#each [
						{ bx: "-36px", by: "-28px", c: "#F2A8BD" },
						{ bx: "38px", by: "-24px", c: "#85D4B6" },
						{ bx: "-28px", by: "26px", c: "#F4D174" },
						{ bx: "32px", by: "28px", c: "#90C6F0" },
						{ bx: "0px", by: "-42px", c: "#C2B0F2" },
						{ bx: "-44px", by: "2px", c: "#FFF5CC" },
					] as sp}
						<span style={`--bx:${sp.bx}; --by:${sp.by}; background:${sp.c};`}></span>
					{/each}
				</div>
			{/key}
		{/if}
	</div>

	<!-- 独立顶层对话气泡 -->
	{#if activeBubble && activeBubbleSticker}
		{@const bubblePos = getStickerDisplayCoords(activeBubbleSticker)}
		{@const placeBelow = bubblePos.y < 38}
		<div class="mj-hero-bubble-layer" aria-live="polite">
			<div
				class="mj-speech-bubble"
				class:pos-below={placeBelow}
				class:pos-above={!placeBelow}
				style={`left: clamp(132px, ${bubblePos.x}%, calc(100% - 132px)); top: clamp(64px, ${placeBelow ? bubblePos.y + 11 : bubblePos.y - 11}%, calc(100% - 76px));`}
				role="status"
			>
				<span class="mj-bubble-name">{activeBubble.speaker}</span>
				<span>{activeBubble.text}</span>
			</div>
		</div>
	{/if}

	<!-- 5. 底部中央清爽向下引导（文案随皮肤切换并支持缺省回退） + 右下角壁纸与精选贴纸袋工具条 -->
	<button type="button" class="v01-lace-btn mj-scroll-cue" onclick={onScrollToDesk}>
		{#each skinCopyVariants as entry (entry.variant)}
			<span
				data-part-slot="skinCopy"
				data-part-variant={entry.variant}
			>
				{entry.variant === "default" &&
				hydrated &&
				resolveMacaronPartVariant(themeRuntime.skin, "skinCopy") === "default"
					? (getMacaronSkinConfig(themeRuntime.skin).heroScrollLabel ?? "翻开手账")
					: (entry.config.heroScrollLabel ?? "翻开手账")}
			</span>
		{/each}
		<span class="mj-scroll-arrow"><MacaronIcon name="arrow-down" size={13} /></span>
	</button>

	<div class="mj-hero-dock" role="toolbar" aria-label="壁纸与贴纸工具">
		<div class="mj-wp-dots" role="group" aria-label="切换首屏站点主壁纸">
			{#each wallpaperDots as dot (dot.id)}
				<button
					type="button"
					class="mj-wp-dot"
					class:is-active={dot.isActive}
					data-wp-dot={dot.wallpaperId}
					style={`--dot:${dot.dot}`}
					aria-label={dot.ariaLabel}
					aria-pressed={dot.isActive}
					title={dot.label}
					onclick={() => void handleSelectWallpaperDot(dot)}
				></button>
			{/each}
		</div>

		<span class="mj-dock-sep" aria-hidden="true"></span>

		<button
			type="button"
			class="mj-dock-btn is-swap"
			class:is-spinning={swapBatchSpin}
			aria-label="随机换一批精选贴纸"
			onclick={swapRandomStickerBatch}
		>
			<MacaronIcon name="refresh" size={13} />
			<span class="mj-dock-label">换一批</span>
		</button>
		<button type="button" class="mj-dock-btn" aria-label="打乱贴纸位置" title="打乱位置" onclick={shuffleStickers}>
			<MacaronIcon name="sparkle" size={13} />
		</button>
		<button type="button" class="mj-dock-btn" aria-label="贴纸归位" title="归位" onclick={resetStickers}>
			<MacaronIcon name="reset" size={13} />
		</button>
		<button
			type="button"
			class="mj-dock-btn is-bag"
			class:is-open={trayOpen}
			aria-expanded={trayOpen}
			onclick={() => {
				trayOpen = !trayOpen;
				playZakkaSfx("paper");
			}}
		>
			<MacaronIcon name="sticker" size={13} />
			<span>贴纸袋</span>
		</button>
	</div>

	<!-- 站长亲选 56 枚贴纸收纳袋抽屉（无花边清爽框） -->
	{#if trayOpen && isHeroSlotVisible}
		<div class="mj-hero-tray" role="dialog" aria-label="站长亲选贴纸收纳袋">
			<div class="mj-tray-header">
				<div class="mj-tray-tabs" role="tablist">
					{#each TRAY_CATEGORIES as cat (cat.key)}
						{@const count =
							cat.key === "all"
								? CURATED_STICKERS.length
								: cat.key === "stamps"
									? CURATED_HERO_STAMPS.length
									: CURATED_STICKERS.filter((item) => item.category === cat.key).length}
						<button
							type="button"
							role="tab"
							aria-selected={trayTab === cat.key}
							class="mj-tray-tab"
							class:is-active={trayTab === cat.key}
							onclick={() => {
								playZakkaSfx("paper");
								trayTab = cat.key;
							}}
						>
							{cat.label} ({count})
						</button>
					{/each}
				</div>

				<div class="mj-tray-actions">
					<button
						type="button"
						class="mj-soft-btn mj-tray-random-btn"
						onclick={addRandomStickerFromPool}
					>
						<MacaronIcon name="sparkle" size={13} />
						<span>随机贴一枚</span>
					</button>
					<button
						type="button"
						class="mj-soft-btn is-ghost mj-tray-close"
						aria-label="收起贴纸袋"
						onclick={() => (trayOpen = false)}
					>
						<MacaronIcon name="close" size={14} />
					</button>
				</div>
			</div>
			<div class="mj-tray-grid">
				{#if trayTab === "stamps"}
					{#each CURATED_HERO_STAMPS as stamp (stamp.id)}
						<button
							type="button"
							class="mj-tray-item"
							onclick={() => addStampFromCatalog(stamp)}
						>
							<span class="mj-tray-stamp-preview">
								<HeroZakkaStamp stampId={stamp.id} {todayStamp} />
							</span>
							<span>{stamp.label}</span>
						</button>
					{/each}
				{:else}
					{#each filteredCatalog as entry (entry.id)}
						<button
							type="button"
							class="mj-tray-item"
							onclick={() => addStickerFromCatalog(entry)}
						>
							<img src={entry.src} alt={entry.label} loading="lazy" decoding="async" />
							<span>{entry.label}</span>
						</button>
					{/each}
				{/if}
			</div>
		</div>
	{/if}
	{/if}
</section>

<style>
	.mj-grand-hero {
		position: relative;
		width: 100%;
		height: var(--mj-hero-full-h, calc(100dvh - var(--mj-nav-h)));
		min-height: 550px;
		max-height: 920px;
		overflow: hidden;
		contain: layout style paint;
		display: flex;
		align-items: center;
		justify-content: center;
		background: var(--mj-bg);
		user-select: none;
	}

	.mj-grand-hero.is-compact {
		height: var(--mj-hero-compact-h, clamp(250px, 40dvh, 390px));
		min-height: 0;
		max-height: none;
	}

	/* 始终按全屏 Hero 高度居中铺排壁纸层，首页 ⇄ 非首页半屏过渡时壁纸零缩放、零重排、零跳变 */
	.mj-hero-bg-layer {
		position: absolute;
		left: 0;
		right: 0;
		top: 50%;
		height: var(--mj-hero-full-h, calc(100dvh - var(--mj-nav-h, 66px)));
		z-index: 0;
		transform: translate3d(var(--hero-bg-x, 0px), calc(-50% + var(--hero-bg-y, 0px)), 0) scale(1.03);
		transition: transform 0.35s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-hero-wallpaper {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
		pointer-events: none;
	}

	.mj-hero-wallpaper.is-leaving {
		opacity: 1;
		z-index: 1;
	}

	.mj-hero-wallpaper.is-active {
		opacity: 0;
		z-index: 2;
		transition: opacity 0.55s ease;
	}

	.mj-hero-wallpaper.is-active.is-ready {
		opacity: 1;
	}

	@media (prefers-reduced-motion: reduce) {
		.mj-hero-wallpaper.is-active {
			transition: none;
		}
	}

	.mj-hero-atmosphere {
		position: absolute;
		inset: 0;
		z-index: 1;
		pointer-events: none;
		background: rgba(54, 34, 42, 0.08);
	}

	:global(html.dark) .mj-hero-atmosphere {
		background: rgba(18, 12, 24, 0.34);
	}

	.mj-petals-layer {
		position: absolute;
		inset: 0;
		z-index: 2;
		pointer-events: none;
		overflow: hidden;
	}

	.mj-petals-layer.is-paused .mj-petal {
		animation-play-state: paused;
	}

	.mj-petal {
		position: absolute;
		top: -16px;
		border-radius: var(--mj-petal-radius, 70% 10% 70% 10%);
		background: var(--mj-petal-bg, rgba(255, 224, 234, 0.88));
		border: 1px solid var(--mj-petal-border, rgba(223, 123, 151, 0.35));
		opacity: 0;
		animation: mjPetalFall var(--dur, 13s) linear var(--delay, 0s) infinite;
	}

	@keyframes mjPetalFall {
		0% {
			opacity: 0;
			transform: translate3d(0, -10px, 0) rotate(0deg);
		}
		10% {
			opacity: 0.72;
		}
		85% {
			opacity: 0.55;
		}
		100% {
			opacity: 0;
			transform: translate3d(var(--drift, 32px), 102vh, 0) rotate(240deg);
		}
	}

	/* 2. 中央柔毛手缝手账扉页 */
	.mj-hero-center-wrap {
		position: relative;
		z-index: 12;
		width: 100%;
		max-width: 508px;
		padding: 0 1.25rem;
		margin-top: -1.45rem;
		animation: mjCompactTitleIn 0.32s cubic-bezier(0.22, 1, 0.36, 1) backwards;
	}

	/* 2B. 非首页半屏微缩 Hero 标题牌（绝对锚定在 --mj-hero-compact-h 区域居中，FLIP 收缩全程 0 像素跳变） */
	.mj-compact-center-wrap {
		position: absolute;
		top: 0;
		left: 0;
		right: 0;
		height: var(--mj-hero-compact-h, clamp(272px, 40dvh, 400px));
		margin: 0 auto;
		z-index: 12;
		width: 100%;
		max-width: min(680px, calc(100% - 2rem));
		padding: 0.75rem 0 0.5rem;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.mj-compact-sheet {
		position: relative;
		width: 100%;
		padding: 1.15rem 2rem 1.05rem;
		border-radius: var(--ui-panel-radius, var(--mj-radius, 14px));
		background-color: color-mix(in srgb, var(--mj-paper) 84%, transparent);
		background-image: var(--ui-paper-grain, var(--v01-paper-grain));
		background-size: 180px 180px;
		border: 1px solid color-mix(in srgb, var(--mj-border-strong) 76%, rgba(255, 255, 255, 0.45));
		box-shadow: var(--mj-shadow-float);
		backdrop-filter: blur(12px) saturate(1.14);
		-webkit-backdrop-filter: blur(12px) saturate(1.14);
		text-align: center;
		color: var(--mj-ink);
		user-select: text;
		animation: mjCompactTitleIn 0.32s cubic-bezier(0.22, 1, 0.36, 1) backwards;
	}

	:global(html.dark) .mj-compact-sheet {
		background-color: color-mix(in srgb, var(--mj-paper) 82%, transparent);
		border-color: color-mix(in srgb, var(--mj-border-strong) 78%, rgba(255, 245, 240, 0.12));
	}

	:global(html.is-hero-flipping) .mj-compact-sheet {
		backdrop-filter: none;
		-webkit-backdrop-filter: none;
		background-color: color-mix(in srgb, var(--mj-paper) 94%, transparent);
	}

	.mj-compact-top-tape {
		top: -7px;
		left: 50%;
		transform: translateX(-50%) rotate(-1.1deg);
		width: 64px;
		height: 16px;
	}

	.mj-compact-inner-seam {
		position: absolute;
		inset: 7px;
		border-radius: max(4px, calc(var(--ui-panel-radius, var(--mj-radius, 14px)) - 5px));
		border: 1px dashed color-mix(in srgb, var(--mj-accent) 32%, var(--mj-border-strong));
		pointer-events: none;
	}

	.mj-compact-eyebrow {
		position: relative;
		z-index: 1;
		margin-bottom: 0.42rem;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.mj-compact-cat-pill {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.16rem 0.66rem;
		border-radius: 999px;
		background-color: color-mix(in srgb, var(--mj-accent-soft) 84%, var(--mj-paper));
		border: 1px solid color-mix(in srgb, var(--mj-accent) 30%, var(--mj-border));
		color: var(--mj-accent-ink);
		font-size: 0.74rem;
		font-weight: 700;
		line-height: 1.3;
	}

	.mj-compact-ornament {
		position: relative;
		z-index: 1;
		margin-bottom: 0.32rem;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.42rem;
		font-size: 0.74rem;
		font-weight: 700;
		letter-spacing: 0.05em;
		color: var(--mj-ink-3);
	}

	.mj-compact-site-tag {
		font-family: var(--mj-font-display);
	}

	.mj-compact-title {
		position: relative;
		z-index: 1;
		margin: 0;
		font-family: var(--mj-font-display);
		font-size: clamp(1.38rem, 2.55vw, 2.02rem);
		font-weight: 700;
		letter-spacing: 0.03em;
		line-height: 1.28;
		color: var(--mj-ink);
		text-wrap: balance;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.mj-compact-divider {
		position: relative;
		z-index: 1;
		width: 2.5rem;
		height: 1.5px;
		margin: 0.56rem auto 0.48rem;
		border-radius: 999px;
		background: linear-gradient(
			90deg,
			transparent,
			color-mix(in srgb, var(--mj-accent) 68%, var(--mj-border-strong)),
			transparent
		);
	}

	.mj-compact-desc {
		position: relative;
		z-index: 1;
		margin: 0 auto;
		max-width: 44rem;
		font-size: 0.88rem;
		font-weight: 500;
		line-height: 1.55;
		color: var(--mj-ink-2);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.mj-compact-meta {
		position: relative;
		z-index: 1;
		margin-top: 0.62rem;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: 0.35rem 0.9rem;
		font-family: var(--mj-font-mono);
		font-size: 0.74rem;
		font-weight: 600;
		color: var(--mj-ink-3);
	}

	.mj-compact-meta-item {
		display: inline-flex;
		align-items: center;
		gap: 0.28rem;
	}

	@keyframes mjCompactTitleIn {
		from {
			opacity: 0;
			transform: translate3d(0, 10px, 0);
		}
		to {
			opacity: 1;
			transform: translate3d(0, 0, 0);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.mj-hero-center-wrap,
		.mj-compact-sheet {
			animation: none;
		}
	}

	.mj-frosted-stage {
		display: flex;
		flex-direction: column;
		align-items: center;
	}

	.mj-frosted-sheet {
		position: relative;
		z-index: 4;
		width: 100%;
		padding: 1.88rem 2.15rem 1.72rem;
		border-radius: 8px;
		background: transparent;
		border: none;
		text-align: center;
		color: var(--mj-ink);
		user-select: text;
	}

	.mj-frosted-sheet::before {
		content: "";
		position: absolute;
		inset: 0;
		z-index: -1;
		border-radius: 8px;
		background-color: var(--mj-paper);
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
		filter:
			url("#mj-paper-edge")
			drop-shadow(0 3px 6px rgba(72, 46, 40, 0.1))
			drop-shadow(0 18px 34px rgba(56, 36, 32, 0.18));
		pointer-events: none;
	}

	:global(html.dark) .mj-frosted-sheet::before {
		box-shadow: inset 0 0 0 1px rgba(255, 245, 240, 0.08);
		filter:
			url("#mj-paper-edge")
			drop-shadow(0 5px 12px rgba(4, 2, 10, 0.44))
			drop-shadow(0 22px 44px rgba(4, 2, 10, 0.56));
	}

	.mj-sheet-top-tape {
		top: -8px;
		left: 50%;
		transform: translateX(-50%) rotate(-1.2deg);
		width: 82px;
		height: 20px;
	}

	/* 融合 V10：扉页内圈平针虚线框 + 四角粉彩三角拼布与十字绣 */
	.mj-folio-inner-seam {
		position: absolute;
		inset: 10px;
		border-radius: 6px;
		border: 1.5px dashed color-mix(in srgb, var(--mj-accent) 36%, var(--mj-border-strong));
		pointer-events: none;
		overflow: hidden;
		z-index: 1;
	}

	.mj-corner-patch {
		position: absolute;
		width: 30px;
		height: 30px;
		opacity: 0.78;
	}

	.mj-corner-patch.is-tl {
		top: 0;
		left: 0;
		background-color: var(--v01-patch-pink);
		clip-path: polygon(0 0, 100% 0, 0 100%);
	}

	.mj-corner-patch.is-tr {
		top: 0;
		right: 0;
		background-color: var(--v01-patch-mint);
		clip-path: polygon(0 0, 100% 0, 100% 100%);
	}

	.mj-corner-patch.is-bl {
		bottom: 0;
		left: 0;
		background-color: var(--v01-patch-lemon);
		clip-path: polygon(0 0, 0 100%, 100% 100%);
	}

	.mj-corner-patch.is-br {
		bottom: 0;
		right: 0;
		background-color: var(--v01-patch-sky);
		clip-path: polygon(100% 0, 0 100%, 100% 100%);
	}

	.mj-corner-x {
		position: absolute;
		font-family: var(--mj-font-mono);
		font-size: 0.62rem;
		font-weight: 800;
		line-height: 1;
	}

	.mj-corner-x.is-tl { top: 4px; left: 6px; color: var(--mj-pink-ink); }
	.mj-corner-x.is-tr { top: 4px; right: 6px; color: var(--mj-mint-ink); }
	.mj-corner-x.is-bl { bottom: 4px; left: 6px; color: var(--mj-lemon-ink); }
	.mj-corner-x.is-br { bottom: 4px; right: 6px; color: var(--mj-sky-ink); }

	/* 清爽圆形头像框 */
	.mj-sheet-avatar {
		position: relative;
		z-index: 1;
		width: 70px;
		height: 70px;
		margin: 0 auto 0.58rem;
		padding: 3.5px;
		border-radius: 999px;
		background-color: var(--mj-paper);
		border: 1.5px solid var(--mj-border-strong);
		box-shadow: 0 4px 12px -4px rgba(84, 58, 42, 0.16);
	}

	.mj-sheet-avatar img {
		width: 100%;
		height: 100%;
		border-radius: 999px;
		object-fit: cover;
		display: block;
	}

	.mj-sheet-owner {
		position: relative;
		z-index: 1;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.42rem;
		margin-bottom: 0.36rem;
		font-size: 0.8rem;
		font-weight: 700;
		letter-spacing: 0.04em;
		color: var(--mj-ink-2);
	}

	.mj-owner-stitch {
		display: inline-flex;
		align-items: center;
	}

	.mj-grand-title {
		position: relative;
		z-index: 1;
		margin: 0 0 0.5rem;
		font-family: var(--mj-font-display);
		font-size: clamp(1.88rem, 3.2vw, 2.44rem);
		font-weight: 700;
		letter-spacing: 0.06em;
		line-height: 1.22;
		color: var(--mj-ink);
	}

	.mj-sheet-subtitle {
		position: relative;
		z-index: 1;
		margin: 0 0 1.02rem;
		width: 100%;
		min-height: 1.6rem;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 2px;
		font-size: 0.9rem;
		font-weight: 500;
		line-height: 1.5;
		color: var(--mj-ink-2);
	}

	.mj-subtitle-text {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 100%;
	}

	.mj-caret {
		display: inline-block;
		width: 2px;
		height: 0.95em;
		border-radius: 2px;
		background: var(--mj-accent);
		flex-shrink: 0;
		animation: mjHeroBlink 1s steps(1) infinite;
	}

	@keyframes mjHeroBlink {
		0%, 49% { opacity: 1; }
		50%, 100% { opacity: 0; }
	}

	/* Hero 内嵌快捷导航条（纯净无网格素雅柔纸条，清爽居中对称） */
	.mj-vellum-tabs {
		position: relative;
		z-index: 2;
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: 0.16rem;
		max-width: 100%;
		margin: 0 auto;
		padding: 0.34rem 0.64rem;
		border-radius: 10px;
		border: 1px solid color-mix(in srgb, var(--mj-border-strong) 62%, transparent);
		background-color: color-mix(in srgb, var(--mj-paper-warm) 56%, var(--mj-paper));
		box-shadow: inset 0 1px 0 color-mix(in srgb, var(--mj-paper) 78%, transparent);
	}

	.mj-vein-divider {
		flex-shrink: 0;
		opacity: 0.85;
	}

	.mj-vellum-tab {
		--tab-tint: var(--mj-pink-soft);
		--tab-ink: var(--mj-pink-ink);
		--tab-dot: var(--mj-pink);
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0.32rem 0.78rem;
		border-radius: 7px;
		color: var(--mj-ink-2);
		font-family: var(--mj-font-display);
		font-size: 0.84rem;
		font-weight: 700;
		line-height: 1.25;
		text-align: center;
		text-decoration: none;
		transition:
			background-color 0.2s ease,
			color 0.2s ease;
	}

	.mj-vellum-tab.tone-mint {
		--tab-tint: var(--mj-mint-soft);
		--tab-ink: var(--mj-mint-ink);
		--tab-dot: var(--mj-mint);
	}

	.mj-vellum-tab.tone-lemon {
		--tab-tint: var(--mj-lemon-soft);
		--tab-ink: var(--mj-lemon-ink);
		--tab-dot: #d4a228;
	}

	:global(html.dark) .mj-vellum-tab.tone-lemon {
		--tab-dot: var(--mj-lemon);
	}

	.mj-vellum-tab.tone-sky {
		--tab-tint: var(--mj-sky-soft);
		--tab-ink: var(--mj-sky-ink);
		--tab-dot: var(--mj-sky);
	}

	.mj-vellum-tab.tone-lavender {
		--tab-tint: var(--mj-lavender-soft);
		--tab-ink: var(--mj-lavender-ink);
		--tab-dot: var(--mj-lavender);
	}

	.mj-vellum-tab::after {
		content: "";
		position: absolute;
		left: 0.62rem;
		right: 0.62rem;
		bottom: 3px;
		height: 0;
		border-bottom: 1.5px dashed var(--tab-dot);
		transform: scaleX(0);
		transform-origin: center;
		transition: transform 0.22s var(--v01-ease);
	}

	.mj-vellum-tab:hover,
	.mj-vellum-tab:focus-visible {
		background-color: var(--tab-tint);
		color: var(--tab-ink);
	}

	.mj-vellum-tab:hover::after,
	.mj-vellum-tab:focus-visible::after {
		transform: scaleX(1);
	}

	@media (max-width: 480px) {
		.mj-vein-divider {
			display: none;
		}
		.mj-vellum-tabs {
			gap: 0.22rem;
			padding: 0.3rem 0.42rem;
		}
		.mj-vellum-tab {
			padding: 0.24rem 0.52rem;
			font-size: 0.78rem;
		}
	}

	/* 底部悬垂 5 枚圆形虚线社交吊牌：外层 .mj-doily-tag 为绝对静止的稳定热区，
	   所有摆动与非线性微缩放都在内层 pointer-events: none 的 .mj-doily-body 上完成，彻底杜绝边缘悬停抽搐！ */
	.mj-doily-tags {
		display: flex;
		align-items: flex-start;
		justify-content: center;
		gap: 0.78rem;
		height: 76px;
		margin-top: -6px;
		position: relative;
		z-index: 3;
	}

	.mj-doily-tag {
		--tag-paper: var(--mj-paper);
		--tag-border: var(--mj-pink);
		--tag-ink: var(--mj-pink-ink);
		--tag-soft: var(--mj-pink-soft);
		position: relative;
		display: inline-flex;
		flex-direction: column;
		align-items: center;
		padding: 0 4px 6px;
		margin: 0 -4px;
		text-decoration: none;
		color: var(--tag-ink);
	}

	.mj-doily-tag.tone-pink {
		--tag-border: var(--mj-pink);
		--tag-ink: var(--mj-pink-ink);
		--tag-soft: var(--mj-pink-soft);
	}

	.mj-doily-tag.tone-lemon {
		--tag-border: var(--mj-lemon);
		--tag-ink: var(--mj-lemon-ink);
		--tag-soft: var(--mj-lemon-soft);
	}

	.mj-doily-tag.tone-mint {
		--tag-border: var(--mj-mint);
		--tag-ink: var(--mj-mint-ink);
		--tag-soft: var(--mj-mint-soft);
	}

	.mj-doily-tag.tone-sky {
		--tag-border: var(--mj-sky);
		--tag-ink: var(--mj-sky-ink);
		--tag-soft: var(--mj-sky-soft);
	}

	.mj-doily-tag.tone-lavender {
		--tag-border: var(--mj-lavender);
		--tag-ink: var(--mj-lavender-ink);
		--tag-soft: var(--mj-lavender-soft);
	}

	.mj-doily-body {
		display: inline-flex;
		flex-direction: column;
		align-items: center;
		pointer-events: none;
		transform-origin: top center;
	}

	.mj-doily-body.is-swinging {
		animation: mjDoilyPendulum 0.72s cubic-bezier(0.22, 1, 0.36, 1) 1;
	}

	.mj-doily-cord {
		width: 2px;
		height: var(--cord-len, 18px);
		border-left: 2px dotted var(--tag-border);
		transform-origin: top center;
		transition: transform 0.24s var(--mj-ease-card, cubic-bezier(0.22, 1, 0.36, 1));
	}

	.mj-doily-medallion {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2.62rem;
		height: 2.62rem;
		margin-top: -2px;
		border-radius: 999px;
		background-color: var(--tag-paper);
		border: 2px dashed var(--tag-border);
		box-shadow: none;
		transform-origin: center center;
		transition:
			background-color 0.2s ease,
			transform 0.22s var(--mj-ease-pop, cubic-bezier(0.34, 1.38, 0.64, 1));
	}

	.mj-doily-medallion::before {
		content: "";
		position: absolute;
		inset: 3.5px;
		border-radius: 999px;
		border: 1px dashed color-mix(in srgb, var(--tag-border) 48%, transparent);
		pointer-events: none;
	}

	.mj-doily-ico {
		position: relative;
		z-index: 1;
		display: inline-flex;
		align-items: center;
		justify-content: center;
	}

	.mj-doily-label {
		position: absolute;
		top: calc(100% + 2px);
		left: 50%;
		transform: translate(-50%, -4px) scale(0.92);
		padding: 0.16rem 0.56rem;
		border-radius: 7px;
		border: 1.5px dashed var(--tag-border);
		background-color: var(--mj-paper);
		color: var(--tag-ink);
		font-family: var(--mj-font-display);
		font-size: 0.69rem;
		font-weight: 700;
		white-space: nowrap;
		box-shadow: none;
		opacity: 0;
		pointer-events: none;
		transition:
			opacity 0.18s ease,
			transform 0.22s var(--mj-ease-pop, cubic-bezier(0.34, 1.38, 0.64, 1));
	}

	.mj-doily-tag:hover .mj-doily-medallion,
	.mj-doily-tag:focus-visible .mj-doily-medallion {
		border-style: dotted;
		background-color: color-mix(in srgb, var(--tag-soft) 68%, var(--mj-paper));
		box-shadow: none;
	}

	.mj-doily-tag:hover .mj-doily-medallion::before,
	.mj-doily-tag:focus-visible .mj-doily-medallion::before {
		border-style: dotted;
	}

	.mj-doily-tag:hover .mj-doily-label,
	.mj-doily-tag:focus-visible .mj-doily-label {
		opacity: 1;
		transform: translate(-50%, 0) scale(1);
	}

	@keyframes mjDoilyPendulum {
		0% { transform: rotate(0deg); }
		24% { transform: rotate(var(--sway-dir, -5deg)); }
		54% { transform: rotate(calc(var(--sway-dir, -5deg) * -0.52)); }
		80% { transform: rotate(calc(var(--sway-dir, -5deg) * 0.22)); }
		100% { transform: rotate(0deg); }
	}

	/* 4. 自由拖拽贴纸层（外层保留拖拽位置与原始倾角，悬停缩放与轻回正下沉至内层视觉容器，避免边角抽搐） */
	.mj-hero-stickers {
		position: absolute;
		inset: 0;
		z-index: 24;
		pointer-events: none;
		transform: translate3d(var(--hero-fg-x, 0px), var(--hero-fg-y, 0px), 0);
		transition: transform 0.32s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-hero-bubble-layer {
		position: absolute;
		inset: 0;
		z-index: 50;
		pointer-events: none;
	}

	.mj-sticker-item {
		position: absolute;
		left: var(--dx);
		top: var(--dy);
		transform: translate3d(-50%, -50%, 0) rotate(var(--rot, 0deg));
		pointer-events: auto;
		cursor: grab;
		touch-action: none;
	}

	.mj-sticker-visual {
		pointer-events: none;
		transform-origin: center center;
		transition: transform 0.22s var(--mj-ease-card, cubic-bezier(0.22, 1, 0.36, 1));
	}

	.mj-grand-hero.is-shuffling .mj-sticker-item {
		transition:
			left 0.46s cubic-bezier(0.22, 1, 0.36, 1),
			top 0.46s cubic-bezier(0.22, 1, 0.36, 1),
			transform 0.46s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-sticker-item:hover .mj-sticker-visual {
		transform: rotate(calc(var(--rot, 0deg) * -0.35));
	}

	.mj-sticker-item.is-dragging {
		cursor: grabbing;
		will-change: transform;
		transition: none !important;
	}

	.mj-sticker-item.is-dragging .mj-sticker-visual {
		transition: none !important;
		transform: rotate(calc(var(--rot, 0deg) * -0.5));
	}

	.mj-char-img {
		display: block;
		width: 100%;
		height: auto;
		filter: var(--mj-sticker-shadow);
		pointer-events: none;
	}

	@media (hover: hover) and (pointer: fine) {
		.mj-sticker-item.is-dragging .mj-char-img {
			filter: var(--mj-sticker-shadow-lift);
		}
	}

	.mj-sticker-remove {
		position: absolute;
		top: -6px;
		right: -6px;
		width: 21px;
		height: 21px;
		border-radius: 999px;
		border: 1.5px solid var(--mj-paper);
		background: var(--mj-ink);
		color: var(--mj-paper);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		opacity: 0;
		transition: opacity 0.16s ease;
	}

	.mj-sticker-item:hover .mj-sticker-remove,
	.mj-sticker-item:focus-within .mj-sticker-remove {
		opacity: 0.94;
	}

	.mj-speech-bubble {
		position: absolute;
		width: max-content;
		max-width: min(14.8rem, calc(100vw - 2.5rem));
		padding: 0.56rem 0.84rem;
		border-radius: 12px;
		border: 1px solid var(--mj-border-strong);
		background-color: var(--mj-paper);
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
		color: var(--mj-ink);
		font-size: 0.78rem;
		line-height: 1.48;
		box-shadow: var(--mj-shadow-float);
		display: flex;
		flex-direction: column;
		gap: 0.14rem;
		pointer-events: none;
		animation: mjSpeechPop 0.2s var(--v01-ease);
	}

	.mj-speech-bubble.pos-above {
		transform: translate(-50%, -100%);
	}

	.mj-speech-bubble.pos-below {
		transform: translate(-50%, 0);
	}

	.mj-bubble-name {
		font-size: 0.69rem;
		font-weight: 700;
		color: var(--mj-accent-ink);
	}

	@keyframes mjSpeechPop {
		from { opacity: 0; scale: 0.92; }
		to { opacity: 1; scale: 1; }
	}

	.mj-sparkle-burst {
		position: absolute;
		pointer-events: none;
		z-index: 60;
	}

	.mj-sparkle-burst span {
		position: absolute;
		width: 8px;
		height: 8px;
		border-radius: 999px;
		animation: mjSparkleBurst 0.58s cubic-bezier(0.22, 1, 0.36, 1) forwards;
	}

	/* 5. 底部向下浏览圆角矩形虚线按钮 & 右下角圆角矩形工具条 */
	.mj-scroll-cue {
		position: absolute;
		bottom: 16px;
		left: 50%;
		transform: translateX(-50%);
		z-index: 28;
		gap: 0.36rem;
		height: 2.2rem;
		padding: 0 1rem;
		border-radius: 9px;
		font-size: 0.77rem;
		font-weight: 700;
		box-shadow: none;
	}

	.mj-scroll-cue:hover {
		box-shadow: none;
	}

	.mj-scroll-arrow {
		display: inline-flex;
		animation: mjScrollFloat 2s ease-in-out infinite;
	}

	@keyframes mjScrollFloat {
		0%, 100% { transform: translateY(0); }
		50% { transform: translateY(2.5px); }
	}

	.mj-hero-dock {
		position: absolute;
		right: 22px;
		bottom: 16px;
		z-index: 32;
		display: inline-flex;
		align-items: center;
		gap: 0.32rem;
		padding: 0.32rem 0.48rem 0.32rem 0.62rem;
		border-radius: 10px;
		border: 1px solid var(--mj-border-strong);
		background-color: var(--mj-paper);
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
		box-shadow: 0 6px 18px rgba(56, 30, 42, 0.14);
	}

	.mj-wp-dots {
		display: inline-flex;
		align-items: center;
		gap: 0.42rem;
		position: relative;
		z-index: 1;
	}

	.mj-wp-dot {
		width: 12px;
		height: 12px;
		border-radius: 999px;
		border: none;
		background: var(--dot);
		box-shadow: inset 0 0 0 1px rgba(56, 46, 43, 0.18);
		cursor: pointer;
		padding: 0;
		transition: transform 0.18s var(--v01-ease), box-shadow 0.16s ease;
	}

	.mj-wp-dot:hover {
		transform: scale(1.12);
	}

	.mj-wp-dot.is-active {
		transform: scale(1.04);
		box-shadow:
			0 0 0 1.5px var(--mj-paper),
			0 0 0 2.8px var(--dot);
	}

	.mj-dock-sep {
		width: 1px;
		height: 16px;
		border-left: 1px dotted var(--v01-lace-outer);
		margin: 0 0.12rem;
		position: relative;
		z-index: 1;
	}

	.mj-dock-btn {
		--btn-ink: var(--mj-accent-ink);
		--btn-soft: var(--mj-accent-soft);
		position: relative;
		z-index: 1;
		display: inline-flex;
		align-items: center;
		gap: 0.26rem;
		height: 1.84rem;
		padding: 0 0.56rem;
		border-radius: 7px;
		border: none;
		background-color: transparent;
		color: var(--mj-ink-2);
		font-size: 0.73rem;
		font-weight: 700;
		white-space: nowrap;
		flex-shrink: 0;
		box-shadow: none;
		cursor: pointer;
		transition:
			background-color 0.18s ease,
			color 0.18s ease;
	}

	.mj-dock-btn:hover,
	.mj-dock-btn:focus-visible {
		background-color: color-mix(in srgb, var(--btn-soft) 84%, var(--mj-paper));
		color: var(--btn-ink);
		box-shadow: none;
	}

	.mj-dock-btn.is-swap {
		--btn-ink: var(--mj-mint-ink);
		--btn-soft: var(--mj-mint-soft);
		padding: 0 0.64rem;
		background-color: color-mix(in srgb, var(--mj-mint-soft) 62%, var(--mj-paper));
		color: var(--mj-mint-ink);
	}

	.mj-dock-btn.is-swap :global(svg) {
		transition: transform 0.42s var(--mj-ease-paper);
	}

	.mj-dock-btn.is-swap.is-spinning :global(svg) {
		transform: rotate(360deg);
	}

	.mj-dock-btn.is-bag {
		padding: 0 0.7rem;
		background-color: color-mix(in srgb, var(--mj-accent-soft) 62%, var(--mj-paper));
		color: var(--mj-accent-ink);
	}

	.mj-dock-btn.is-bag.is-open {
		background-color: var(--mj-accent-soft);
		box-shadow: none;
	}

	/* 清爽哑光贴纸收纳袋抽屉 */
	.mj-hero-tray {
		position: absolute;
		left: 50%;
		bottom: 64px;
		transform: translateX(-50%);
		width: min(800px, calc(100% - 2rem));
		z-index: 48;
		border-radius: 14px;
		border: 1px solid var(--mj-border-strong);
		background-color: var(--mj-paper);
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
		box-shadow: var(--mj-shadow-float);
		overflow: visible;
		animation: mjTrayRise 0.22s var(--v01-ease);
	}

	@keyframes mjTrayRise {
		from { opacity: 0; transform: translate(-50%, 10px) scale(0.98); }
		to { opacity: 1; transform: translate(-50%, 0) scale(1); }
	}

	.mj-tray-header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.72rem 0.9rem 0.54rem;
		border-bottom: 1px solid var(--mj-border);
	}

	.mj-tray-tabs {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 0.28rem;
	}

	.mj-tray-tab {
		padding: 0.24rem 0.66rem;
		border-radius: 7px;
		border: none;
		background-color: transparent;
		color: var(--mj-ink-2);
		font-size: 0.72rem;
		font-weight: 700;
		box-shadow: none;
		cursor: pointer;
		transition:
			background-color 0.18s ease,
			color 0.18s ease;
	}

	.mj-tray-tab:hover,
	.mj-tray-tab:focus-visible {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 68%, var(--mj-paper));
		color: var(--mj-accent-ink);
		box-shadow: none;
	}

	.mj-tray-tab.is-active {
		background-color: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
		box-shadow: none;
	}

	.mj-tray-actions {
		display: inline-flex;
		align-items: center;
		gap: 0.42rem;
		margin-left: auto;
	}

	.mj-tray-random-btn {
		gap: 0.28rem;
		height: 1.82rem;
		padding: 0 0.68rem;
		border-radius: 7px;
		font-size: 0.72rem;
		font-weight: 700;
		color: var(--mj-accent-ink);
	}

	.mj-tray-close {
		width: 1.82rem;
		height: 1.82rem;
		border-radius: 999px;
		color: var(--mj-ink-2);
	}

	.mj-tray-grid {
		display: flex;
		gap: 0.48rem;
		overflow-x: auto;
		padding: 0.62rem 0.9rem 0.84rem;
	}

	.mj-tray-item {
		flex: 0 0 auto;
		width: 5.1rem;
		padding: 0.46rem 0.34rem 0.4rem;
		border-radius: 10px;
		border: 1px solid var(--mj-border);
		background-color: var(--mj-paper);
		color: var(--mj-ink-2);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.26rem;
		cursor: pointer;
		transition:
			background-color 0.16s ease,
			border-color 0.16s ease,
			color 0.16s ease;
	}

	.mj-tray-item:hover {
		border-color: color-mix(in srgb, var(--mj-accent) 45%, var(--mj-border));
		background-color: color-mix(in srgb, var(--mj-accent-soft) 56%, var(--mj-paper));
		color: var(--mj-accent-ink);
		box-shadow: none;
	}

	.mj-tray-item img {
		width: 48px;
		height: 48px;
		object-fit: contain;
	}

	.mj-tray-stamp-preview {
		width: 64px;
		height: 54px;
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		overflow: visible;
		pointer-events: none;
	}

	.mj-tray-stamp-preview > :global(*) {
		transform: scale(0.6);
		transform-origin: center;
		flex-shrink: 0;
	}

	.mj-tray-item > span:not(.mj-tray-stamp-preview) {
		font-size: 0.66rem;
		font-weight: 600;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 100%;
	}

	@media (max-width: 1120px) {
		.mj-sticker-item.kind-character {
			width: 82px !important;
		}
	}

	@media (max-width: 720px) {
		.mj-grand-hero {
			height: var(--mj-hero-full-h, calc(100dvh - var(--mj-nav-h)));
			min-height: 500px;
			max-height: 760px;
		}
		.mj-grand-hero.is-compact {
			height: var(--mj-hero-compact-h, clamp(220px, 34dvh, 286px));
			min-height: 0;
			max-height: none;
		}
		.mj-compact-center-wrap {
			max-width: calc(100% - 1.4rem);
			padding: 0.65rem 0 0.4rem;
		}
		.mj-compact-sheet {
			padding: 0.8rem 1.05rem 0.76rem;
		}
		.mj-compact-inner-seam {
			inset: 5px;
		}
		.mj-compact-eyebrow,
		.mj-compact-ornament {
			margin-bottom: 0.24rem;
		}
		.mj-compact-title {
			font-size: clamp(1.14rem, 4.8vw, 1.44rem);
		}
		.mj-compact-divider {
			margin: 0.38rem auto 0.32rem;
		}
		.mj-compact-desc {
			font-size: 0.79rem;
			-webkit-line-clamp: 1;
		}
		.mj-compact-meta {
			margin-top: 0.38rem;
			gap: 0.2rem 0.6rem;
			font-size: 0.68rem;
		}
		.mj-frosted-sheet {
			padding: 1.55rem 1.25rem 1.45rem;
		}
		.mj-folio-inner-seam {
			inset: 7px;
		}
		.mj-corner-patch {
			width: 22px;
			height: 22px;
		}
		.mj-corner-x {
			font-size: 0.54rem;
		}
		.mj-sheet-avatar {
			width: 58px;
			height: 58px;
		}
		.mj-sheet-subtitle {
			font-size: 0.84rem;
			margin-bottom: 0.92rem;
		}
		.mj-vellum-tab {
			padding: 0.24rem 0.54rem;
			font-size: 0.78rem;
		}
		.mj-doily-tags {
			gap: 0.5rem;
		}
		.mj-doily-medallion {
			width: 2.3rem;
			height: 2.3rem;
		}
		.mj-sticker-item.is-desktop-only-slot {
			display: none;
		}
		.mj-sticker-item:not(.is-user-added):not(.is-user-moved) {
			left: var(--mx, var(--dx));
			top: var(--my, var(--dy));
		}
		.mj-sticker-item.kind-character {
			width: 64px !important;
		}
		.mj-sticker-item.kind-stamp {
			width: 58px !important;
			height: 58px;
		}
		.mj-sticker-item.kind-stamp .mj-sticker-visual {
			width: 100%;
			height: 100%;
			display: flex;
			align-items: center;
			justify-content: center;
		}
		.mj-sticker-item.kind-stamp .mj-sticker-visual > :global(*) {
			flex-shrink: 0;
			transform: scale(0.71);
			transform-origin: center center;
		}
		.mj-scroll-cue {
			bottom: 58px;
		}
		.mj-hero-dock {
			right: 50%;
			transform: translateX(50%);
			bottom: 12px;
			max-width: calc(100vw - 1.2rem);
			gap: 0.22rem;
			padding: 0.26rem 0.38rem 0.26rem 0.44rem;
		}
		.mj-dock-label {
			display: none;
		}
		.mj-wp-dot {
			width: 12px;
			height: 12px;
		}
	}

	@media (max-width: 720px) and (max-height: 680px) {
		.mj-compact-sheet.has-post-meta .mj-compact-divider,
		.mj-compact-sheet.has-post-meta .mj-compact-desc {
			display: none;
		}
		.mj-sticker-item.kind-character {
			width: 56px !important;
		}
		.mj-sticker-item.kind-stamp {
			width: 52px !important;
			height: 52px;
		}
		.mj-sticker-item.kind-stamp .mj-sticker-visual > :global(*) {
			transform: scale(0.635);
		}
	}
</style>