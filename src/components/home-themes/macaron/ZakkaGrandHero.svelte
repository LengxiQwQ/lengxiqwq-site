<script lang="ts">
import { onMount } from "svelte";
import SiteStyleSwitcher from "../SiteStyleSwitcher.svelte";
import {
	CURATED_DEFAULT_INDICES,
	CURATED_HERO_ANCHORS,
	CURATED_HERO_STAMPS,
	CURATED_STAMP_ANCHORS,
	CURATED_STICKER_STORAGE_KEY,
	CURATED_STICKERS,
	CURATED_UNIQUE_CHARACTER_COUNT,
	type CuratedHeroStampItem,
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
	sfxEnabled: boolean;
	onToggleSfx: () => void;
	onCopyToast: (msg: string) => void;
	onScrollToDesk: () => void;
}

let {
	siteTitle,
	subtitles,
	avatar,
	ownerName,
	socialLinks,
	sfxEnabled,
	onToggleSfx,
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

const DOILY_TONES = ["pink", "lemon", "mint", "sky", "lavender"] as const;

async function handleHeroSocialClick(e: MouseEvent, link: MacaronProfileLink) {
	const handled = await handleQuickCopySocialClick(e, link, onCopyToast);
	playZakkaSfx(handled ? "stamp" : "paper");
}

interface HeroWallpaper {
	id: string;
	label: string;
	src: string;
	dot: string;
	position?: string;
}

const HERO_WALLPAPERS: HeroWallpaper[] = [
	{
		id: "sakura-slope",
		label: "樱花坡道",
		src: "/wallpapers/backup/clannad-nagisa.webp",
		dot: "#F2A8BD",
		position: "center 30%",
	},
	{
		id: "miku-porch",
		label: "绿植门廊",
		src: "/wallpapers/backup/miku-garden-porch.webp",
		dot: "#7FC8AE",
		position: "center 35%",
	},
	{
		id: "love-letter",
		label: "夕阳信笺",
		src: "/wallpapers/backup/miku-love-letter.webp",
		dot: "#F0C57D",
		position: "center 28%",
	},
	{
		id: "macaron-room",
		label: "甜点茶室",
		src: "/wallpapers/desktop/inugami-korone.webp",
		dot: "#F6BDD0",
		position: "center 38%",
	},
	{
		id: "bocchi-studio",
		label: "奶油画室",
		src: "/wallpapers/chat/center/center-bocchi-kita.webp",
		dot: "#F3CCA2",
		position: "center 25%",
	},
];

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
}

function buildCharacterSticker(
	entry: CuratedStickerItem,
	anchor: { x: number; y: number; w: number; rot: number; z: number },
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
	};
}

function buildStampSticker(
	stamp: CuratedHeroStampItem,
	anchor: { x: number; y: number; rot: number; z: number },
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

const HERO_ANCHORS = CURATED_HERO_ANCHORS ?? [
	{ x: 10, y: 26, w: 104, rot: -5, z: 18 },
	{ x: 11, y: 74, w: 98, rot: 4, z: 19 },
	{ x: 22, y: 83, w: 86, rot: -4, z: 17 },
	{ x: 89.5, y: 27, w: 102, rot: 5, z: 20 },
	{ x: 89, y: 74, w: 98, rot: -4, z: 21 },
	{ x: 76.5, y: 83, w: 86, rot: 4, z: 17 },
];

const DEFAULT_INDICES = CURATED_DEFAULT_INDICES ?? [0, 6, 20, 30, 40, 75];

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

const HERO_WP_STORAGE = "lengxi-hero-wallpaper-v2";
const HERO_STICKERS_STORAGE =
	CURATED_STICKER_STORAGE_KEY ?? "lengxi-hero-stickers-curated-v6";

let wpIndex = $state(0);
let prevWpIndex = $state<number | null>(null);
let wpFadeTimer: ReturnType<typeof setTimeout> | null = null;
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
let dragStartPctX = 0;
let dragStartPctY = 0;
let dragMoved = false;

let typedSubtitle = $state("");

const todayStamp = (() => {
	const d = new Date();
	return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
})();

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

function selectWallpaper(idx: number) {
	if (idx === wpIndex) return;
	if (wpFadeTimer) clearTimeout(wpFadeTimer);
	prevWpIndex = wpIndex;
	wpIndex = idx;
	playZakkaSfx("paper");
	try {
		localStorage.setItem(HERO_WP_STORAGE, HERO_WALLPAPERS[idx].id);
	} catch {}
	wpFadeTimer = setTimeout(() => {
		prevWpIndex = null;
	}, 720);
}

function triggerSparkleBurst(xPct: number, yPct: number) {
	if (burstTimer) clearTimeout(burstTimer);
	burstAt = { x: xPct, y: yPct, key: Date.now() };
	burstTimer = setTimeout(() => {
		burstAt = null;
		burstTimer = null;
	}, 650);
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
	triggerSparkleBurst(sticker.x, sticker.y);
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
	const target = e.currentTarget as HTMLElement;
	try {
		target.setPointerCapture(e.pointerId);
	} catch {}

	topZ += 1;
	sticker.z = topZ;
	draggingId = sticker.id;
	dragPointerId = e.pointerId;
	dragStartClientX = e.clientX;
	dragStartClientY = e.clientY;
	dragStartPctX = sticker.x;
	dragStartPctY = sticker.y;
	dragMoved = false;
	isShuffling = false;
}

function handleStickerPointerMove(e: PointerEvent, sticker: HeroSticker) {
	if (draggingId !== sticker.id || dragPointerId !== e.pointerId || !stageEl) {
		return;
	}
	const dx = e.clientX - dragStartClientX;
	const dy = e.clientY - dragStartClientY;
	if (!dragMoved && Math.hypot(dx, dy) >= 5) {
		dragMoved = true;
		if (activeBubble?.stickerId === sticker.id) activeBubble = null;
	}
	if (!dragMoved) return;

	const rect = stageEl.getBoundingClientRect();
	if (rect.width <= 0 || rect.height <= 0) return;
	const itemEl = e.currentTarget as HTMLElement;
	const itemRect = itemEl.getBoundingClientRect();
	const halfWPct = Math.min(28, ((itemRect.width / 2 + 16) / rect.width) * 100);
	const topPadPx = Math.max(
		itemRect.height / 2 + 16,
		62 + itemRect.height * 0.35,
	);
	const botPadPx = Math.max(itemRect.height / 2 + 14, 62);
	const minYPct = Math.min(35, (topPadPx / rect.height) * 100);
	const maxYPct = Math.max(65, 100 - (botPadPx / rect.height) * 100);
	sticker.x = Math.max(
		halfWPct,
		Math.min(
			100 - halfWPct,
			Number((dragStartPctX + (dx / rect.width) * 100).toFixed(2)),
		),
	);
	sticker.y = Math.max(
		minYPct,
		Math.min(
			maxYPct,
			Number((dragStartPctY + (dy / rect.height) * 100).toFixed(2)),
		),
	);
}

function handleStickerPointerUp(e: PointerEvent, sticker: HeroSticker) {
	if (draggingId !== sticker.id || dragPointerId !== e.pointerId) return;
	const target = e.currentTarget as HTMLElement;
	try {
		if (target.hasPointerCapture(e.pointerId)) {
			target.releasePointerCapture(e.pointerId);
		}
	} catch {}

	const wasClick = !dragMoved;
	draggingId = null;
	dragPointerId = null;

	if (wasClick) {
		showBubble(sticker);
	} else {
		playZakkaSfx("sticker");
		saveStickersToStorage();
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
	activeBubble = null;
	isShuffling = true;
	playZakkaSfx("shake");
	const slots = [...SAFE_EDGE_SLOTS];
	for (let i = slots.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[slots[i], slots[j]] = [slots[j], slots[i]];
	}
	stickers = stickers.map((item, idx) => {
		const slot = slots[idx % slots.length];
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
	if (activeBubble?.stickerId === id) activeBubble = null;
	stickers = stickers.filter((s) => s.id !== id);
	playZakkaSfx("paper");
	saveStickersToStorage();
}

onMount(() => {
	const freshPhrase = pickFreshShopPostalPhrase();
	try {
		const savedWp = localStorage.getItem(HERO_WP_STORAGE);
		if (savedWp) {
			const idx = HERO_WALLPAPERS.findIndex((w) => w.id === savedWp);
			if (idx >= 0) wpIndex = idx;
		}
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
					const nextStickers = [...sanitized, ...fallbackStamps].map((item) =>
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

	const pool =
		subtitles.length > 0
			? subtitles
			: [
					"Hi，很高兴遇见你！",
					"在技术与游戏之间反复横跳 (´• ω •`)",
					"暂时放弃游戏主线任务，狂刷技术副本中...",
					"Live Photo Box & Playlist Out 开发者",
					"梦想是打造自由度拉满的开放世界游戏",
				];
	let idx = 0;
	let charIdx = pool[0].length;
	let deleting = true;
	typedSubtitle = pool[0];
	let timer: ReturnType<typeof setTimeout>;

	const step = () => {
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

	let visObserver: IntersectionObserver | null = null;
	if (stageEl && typeof IntersectionObserver !== "undefined") {
		visObserver = new IntersectionObserver(
			(entries) => {
				heroVisible = Boolean(entries[0]?.isIntersecting);
			},
			{ threshold: 0.01 },
		);
		visObserver.observe(stageEl);
	}

	timer = setTimeout(step, 3600);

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

	return () => {
		clearTimeout(timer);
		if (bubbleTimeout) clearTimeout(bubbleTimeout);
		if (burstTimer) clearTimeout(burstTimer);
		if (shuffleTimer) clearTimeout(shuffleTimer);
		if (swapSpinTimer) clearTimeout(swapSpinTimer);
		if (wpFadeTimer) clearTimeout(wpFadeTimer);
		if (parallaxRaf) cancelAnimationFrame(parallaxRaf);
		visObserver?.disconnect();
		document.removeEventListener("pointerdown", onDocPointerDown);
		document.removeEventListener("keydown", onDocKeyDown);
	};
});
</script>

<section
	class="mj-grand-hero"
	class:is-shuffling={isShuffling}
	aria-label="冷汐的杂货铺草莓糖纸全景大壁纸橱窗"
	bind:this={stageEl}
	onpointermove={handleStagePointerMove}
	onpointerleave={handleStagePointerLeave}
>
	<!-- 1. 全宽按需挂载高清大壁纸层 -->
	<div class="mj-hero-bg-layer" aria-hidden="true">
		{#each HERO_WALLPAPERS as wp, idx (wp.id)}
			{#if idx === wpIndex || idx === prevWpIndex}
				<img
					src={wp.src}
					alt=""
					class="mj-hero-wallpaper"
					class:is-active={idx === wpIndex}
					style={`object-position:${wp.position || "center"}`}
					fetchpriority={idx === wpIndex ? "high" : undefined}
					decoding="async"
				/>
			{/if}
		{/each}
	</div>

	<div class="mj-hero-atmosphere" aria-hidden="true"></div>

	<!-- 飘落奶油花瓣粒子 -->
	<div class="mj-petals-layer" class:is-paused={!heroVisible} aria-hidden="true">
		{#each PETALS as p (p.id)}
			<span
				class="mj-petal"
				style={`left:${p.left}; width:${p.size}; height:${p.size}; --delay:${p.delay}; --dur:${p.dur}; --drift:${p.drift};`}
			></span>
		{/each}
	</div>

	<!-- 2. 右上角蕾丝虚线糖纸工具栏（音效开关 + 主题切换） -->
	<div class="mj-sky-bar">
		<div class="mj-sky-tools">
			<button
				type="button"
				class="v01-lace-btn mj-sky-pill"
				class:is-on={sfxEnabled}
				aria-label={sfxEnabled ? "关闭轻音效" : "开启风铃与盖章轻音效"}
				onclick={onToggleSfx}
			>
				<MacaronIcon name={sfxEnabled ? "bell" : "bell-off"} size={14} />
				<span class="mj-sky-pill-label">{sfxEnabled ? "风铃开" : "静音"}</span>
			</button>

			<SiteStyleSwitcher variant="macaron" placement="down" />
		</div>
	</div>

	<!-- 3. 中央清爽手账扉页（V02 素雅布艺手账质感、无花边内框、保留四周手绘小元素、昵称双色波浪线与 V01 原版悬垂社交吊坠） -->
	<div class="mj-hero-center-wrap">
		<div class="mj-frosted-stage">
			<div class="mj-frosted-sheet">
				<!-- 顶部单条居中淡粉和纸胶带 -->
				<span class="mj-tape mj-tape-pink mj-sheet-top-tape" aria-hidden="true"></span>

				<!-- 扉页四周精致扁平小花与枝叶角饰 -->
				<svg class="mj-sheet-blossom is-tl" viewBox="0 0 28 28" width="24" height="24" aria-hidden="true">
					<path d="M5 20 C7 14, 12 13, 14 15 C10 17, 8 21, 5 20 Z" fill="var(--v01-leaf-fill)" stroke="var(--v01-leaf-stroke)" stroke-width="1.25" stroke-linejoin="round" />
					<g transform="translate(15 12)">
						<circle cx="0" cy="-5.2" r="3.4" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1.2" />
						<circle cx="5" cy="-1.6" r="3.4" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1.2" />
						<circle cx="3.1" cy="4.2" r="3.4" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1.2" />
						<circle cx="-3.1" cy="4.2" r="3.4" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1.2" />
						<circle cx="-5" cy="-1.6" r="3.4" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1.2" />
						<circle cx="0" cy="0" r="2.7" fill="var(--v01-blossom-center)" stroke="var(--v01-blossom-stroke)" stroke-width="1.15" />
					</g>
				</svg>

				<svg class="mj-sheet-blossom is-tr" viewBox="0 0 26 24" width="22" height="20" fill="none" aria-hidden="true">
					<path d="M4 18C9 12 14 9 21 6" stroke="var(--v01-leaf-stroke)" stroke-width="1.25" stroke-linecap="round" opacity="0.72" />
					<path d="M12 13c-3.6-1.4-5-4.2-3.5-7 2.9 1.4 4.3 4.2 3.5 7Z" fill="var(--v01-leaf-fill)" stroke="var(--v01-leaf-stroke)" stroke-width="1.05" />
					<circle cx="20" cy="6.5" r="2.4" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1.05" />
				</svg>

				<svg class="mj-sheet-blossom is-bl" viewBox="0 0 26 24" width="22" height="20" fill="none" aria-hidden="true">
					<path d="M22 6C17 12 12 15 5 18" stroke="var(--v01-leaf-stroke)" stroke-width="1.25" stroke-linecap="round" opacity="0.72" />
					<path d="M14 11c3.6 1.4 5 4.2 3.5 7-2.9-1.4-4.3-4.2-3.5-7Z" fill="var(--v01-leaf-fill)" stroke="var(--v01-leaf-stroke)" stroke-width="1.05" />
					<circle cx="6" cy="17.5" r="2.4" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1.05" />
				</svg>

				<svg class="mj-sheet-blossom is-br" viewBox="0 0 28 28" width="22" height="22" aria-hidden="true">
					<path d="M23 9 C20 14, 16 15, 14 13 C18 11, 20 8, 23 9 Z" fill="var(--v01-leaf-fill)" stroke="var(--v01-leaf-stroke)" stroke-width="1.25" stroke-linejoin="round" />
					<g transform="translate(13 15)">
						<circle cx="0" cy="-4.6" r="3" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1.15" />
						<circle cx="4.4" cy="-1.4" r="3" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1.15" />
						<circle cx="2.7" cy="3.8" r="3" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1.15" />
						<circle cx="-2.7" cy="3.8" r="3" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1.15" />
						<circle cx="-4.4" cy="-1.4" r="3" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1.15" />
						<circle cx="0" cy="0" r="2.3" fill="var(--v01-blossom-center)" stroke="var(--v01-blossom-stroke)" stroke-width="1.1" />
					</g>
				</svg>

				<div class="mj-sheet-avatar">
					<img src={avatar} alt={ownerName} width="66" height="66" decoding="async" />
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

				<!-- 固定行宽居中打字机 -->
				<p class="mj-sheet-subtitle" aria-live="polite">
					<span class="mj-subtitle-text">{typedSubtitle}</span>
					<span class="mj-caret" aria-hidden="true"></span>
				</p>

				<!-- V02 清爽矩形手账布签快捷入口 -->
				<nav class="mj-sheet-links" aria-label="快捷入口">
					{#each HERO_QUICK_LINKS as item (item.href)}
						<a
							href={item.href}
							class={`mj-sheet-link tone-${item.tone}`}
							onclick={() => playZakkaSfx("paper")}
						>
							<span>{item.label}</span>
						</a>
					{/each}
				</nav>
			</div>

			<!-- 底部保留 V01 原版悬垂 5 枚圆形社交吊牌 -->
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
							style={`--cord-len:${idx % 2 === 0 ? "18px" : "24px"}; --sway-dir:${idx % 2 === 0 ? "-6deg" : "6deg"};`}
							aria-label={link.copyText ? `${link.name}（点击复制）` : link.name}
							onclick={(e) => void handleHeroSocialClick(e, link)}
						>
							<span class="mj-doily-cord" aria-hidden="true"></span>
							<span class="mj-doily-medallion">
								<span class="mj-doily-eyelet" aria-hidden="true"></span>
								<span class="mj-doily-ico"><MacaronIcon name={iconName} size={16} /></span>
							</span>
							<span class="mj-doily-label" aria-hidden="true">{link.name}</span>
						</a>
					{/each}
				</div>
			{/if}
		</div>
	</div>

	<!-- 4. 全屏自由拖拽站长亲选 82 枚贴纸 + 圆形朱红邮戳 -->
	<div class="mj-hero-stickers">
		{#each stickers as item (item.id)}
			{@const isDragging = draggingId === item.id}
			{@const talking = activeBubble?.stickerId === item.id}
			<div
				class="mj-sticker-item"
				class:is-dragging={isDragging}
				class:is-talking={talking}
				class:kind-character={item.kind === "character"}
				class:kind-stamp={item.kind === "stamp"}
				style={`left:${item.x}%; top:${item.y}%; width:${item.w}px; z-index:${isDragging || talking ? topZ + 12 : item.z}; --rot:${item.rot}deg;`}
				role="button"
				tabindex="0"
				aria-label={`${item.label}（点击对话，按住可拖拽移动）`}
				onpointerdown={(e) => handleStickerPointerDown(e, item)}
				onpointermove={(e) => handleStickerPointerMove(e, item)}
				onpointerup={(e) => handleStickerPointerUp(e, item)}
				onpointercancel={(e) => handleStickerPointerUp(e, item)}
				onkeydown={(e) => {
					if (e.key === "Enter" || e.key === " ") {
						e.preventDefault();
						showBubble(item);
					}
				}}
			>
				{#if item.kind === "character" && item.src}
					<img src={item.src} alt={item.label} class="mj-char-img" fetchpriority="low" decoding="async" draggable="false" />
				{:else if item.kind === "stamp"}
					<HeroZakkaStamp
						stampId={item.stampId}
						{todayStamp}
						topText={item.stampTopText}
						bottomText={item.stampBottomText}
					/>
				{/if}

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
		{@const placeBelow = activeBubbleSticker.y < 38}
		<div class="mj-hero-bubble-layer" aria-live="polite">
			<div
				class="mj-speech-bubble"
				class:pos-below={placeBelow}
				class:pos-above={!placeBelow}
				style={`left: clamp(132px, ${activeBubbleSticker.x}%, calc(100% - 132px)); top: clamp(64px, ${placeBelow ? activeBubbleSticker.y + 11 : activeBubbleSticker.y - 11}%, calc(100% - 76px));`}
				role="status"
			>
				<span class="mj-bubble-name">{activeBubble.speaker}</span>
				<span>{activeBubble.text}</span>
			</div>
		</div>
	{/if}

	<!-- 5. 底部中央清爽手账向下引导 + 右下角壁纸与精选 82 枚贴纸袋工具条 -->
	<button type="button" class="v01-lace-btn mj-scroll-cue" onclick={onScrollToDesk}>
		<span>翻开手账</span>
		<span class="mj-scroll-arrow"><MacaronIcon name="arrow-down" size={13} /></span>
	</button>

	<div class="mj-hero-dock" role="toolbar" aria-label="壁纸与贴纸工具">
		<div class="mj-wp-dots" role="group" aria-label="切换首屏大壁纸">
			{#each HERO_WALLPAPERS as wp, idx (wp.id)}
				<button
					type="button"
					class="mj-wp-dot"
					class:is-active={idx === wpIndex}
					style={`--dot:${wp.dot}`}
					aria-label={`切换壁纸：${wp.label}`}
					title={wp.label}
					onclick={() => selectWallpaper(idx)}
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

	<!-- 站长亲选 82 枚贴纸收纳袋抽屉（无花边清爽框） -->
	{#if trayOpen}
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
						class="v01-lace-btn mj-tray-random-btn"
						onclick={addRandomStickerFromPool}
					>
						<MacaronIcon name="sparkle" size={13} />
						<span>随机贴一枚</span>
					</button>
					<button
						type="button"
						class="v01-lace-btn mj-tray-close"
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
</section>

<style>
	.mj-grand-hero {
		position: relative;
		width: 100%;
		height: calc(100dvh - var(--mj-nav-h));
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

	.mj-hero-bg-layer {
		position: absolute;
		inset: 0;
		z-index: 0;
		transform: translate3d(var(--hero-bg-x, 0px), var(--hero-bg-y, 0px), 0) scale(1.03);
		transition: transform 0.35s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-hero-wallpaper {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		opacity: 0;
		transition: opacity 0.65s ease;
		pointer-events: none;
	}

	.mj-hero-wallpaper.is-active {
		opacity: 1;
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
		border-radius: 70% 10% 70% 10%;
		background: rgba(255, 224, 234, 0.88);
		border: 1px solid rgba(223, 123, 151, 0.35);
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

	/* 2. 右上角工具条 */
	.mj-sky-bar {
		position: absolute;
		top: 18px;
		left: 24px;
		right: 24px;
		z-index: 54;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 0.75rem;
		pointer-events: none;
	}

	.mj-sky-tools {
		pointer-events: auto;
		display: inline-flex;
		align-items: center;
		gap: 0.48rem;
	}

	.mj-sky-pill {
		gap: 0.38rem;
		height: 2.26rem;
		padding: 0 0.88rem;
		border-radius: 999px;
		font-size: 0.78rem;
		font-weight: 700;
		box-shadow: 0 4px 12px rgba(64, 36, 46, 0.14);
	}

	.mj-sky-pill:hover :global(svg) {
		animation: mjBellRing 0.55s ease;
	}

	.mj-sky-pill.is-on {
		border-style: dotted;
		border-color: var(--mj-mint);
		background-image: var(--v01-candy-stripe-mint), var(--v01-sugar-dots-dense);
		background-size: auto, 10px 10px;
		color: var(--mj-mint-ink);
	}

	/* 3. 中央实体草莓糖纸手账扉页 */
	.mj-hero-center-wrap {
		position: relative;
		z-index: 12;
		width: 100%;
		max-width: 504px;
		padding: 0 1.25rem;
		margin-top: -0.9rem;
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
		padding: 1.9rem 2.2rem 1.56rem;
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
			drop-shadow(0 18px 34px rgba(56, 36, 32, 0.2));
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
		top: -11px;
		left: 50%;
		transform: translateX(-50%) rotate(-1.2deg);
		width: 82px;
		height: 20px;
	}

	.mj-sheet-blossom {
		position: absolute;
		z-index: 2;
		pointer-events: none;
		opacity: 0.88;
	}

	.mj-sheet-blossom.is-tl { top: 14px; left: 15px; }
	.mj-sheet-blossom.is-tr { top: 14px; right: 15px; }
	.mj-sheet-blossom.is-bl { bottom: 13px; left: 15px; }
	.mj-sheet-blossom.is-br { bottom: 13px; right: 15px; }

	/* 清爽圆润头像框 */
	.mj-sheet-avatar {
		position: relative;
		z-index: 1;
		width: 70px;
		height: 70px;
		margin: 0 auto 0.64rem;
		padding: 3px;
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

	/* 扉页底部快捷按钮：V02 清爽矩形布签风（无花边、无彩色阴影、悬停柔彩斜纹+底部细线书写展开） */
	.mj-sheet-links {
		position: relative;
		z-index: 1;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: 0.42rem 0.52rem;
		padding-top: 0.86rem;
		border-top: 1px solid var(--mj-border);
	}

	.mj-sheet-link {
		--sl-edge: var(--mj-pink);
		--sl-ink: var(--mj-pink-ink);
		--sl-stripe: var(--v01-candy-stripe);
		position: relative;
		display: inline-flex;
		align-items: center;
		padding: 0.28rem 0.76rem 0.32rem;
		border-radius: 6px;
		border: 1px dashed color-mix(in srgb, var(--mj-border-strong) 84%, transparent);
		background-color: var(--mj-paper);
		color: var(--mj-ink-2);
		font-size: 0.82rem;
		font-weight: 600;
		letter-spacing: 0.03em;
		text-decoration: none;
		transition:
			transform 0.26s var(--v01-spring),
			border-color 0.18s ease,
			border-style 0.18s ease,
			color 0.18s ease,
			box-shadow 0.24s ease;
	}

	.mj-sheet-link::after {
		content: "";
		position: absolute;
		left: 8px;
		right: 8px;
		bottom: 3px;
		height: 1.5px;
		border-radius: 2px;
		background: color-mix(in srgb, var(--sl-edge) 72%, transparent);
		clip-path: inset(0 100% 0 0);
		opacity: 0.8;
		pointer-events: none;
		transition: clip-path 0.36s cubic-bezier(0.16, 1, 0.3, 1);
	}

	.mj-sheet-link.tone-mint {
		--sl-edge: var(--mj-mint);
		--sl-ink: var(--mj-mint-ink);
		--sl-stripe: var(--v01-candy-stripe-mint);
	}

	.mj-sheet-link.tone-lemon {
		--sl-edge: var(--mj-lemon);
		--sl-ink: var(--mj-lemon-ink);
		--sl-stripe: var(--v01-candy-stripe-lemon);
	}

	.mj-sheet-link.tone-sky {
		--sl-edge: var(--mj-sky);
		--sl-ink: var(--mj-sky-ink);
		--sl-stripe: var(--v01-candy-stripe-sky);
	}

	.mj-sheet-link.tone-lavender {
		--sl-edge: var(--mj-lavender);
		--sl-ink: var(--mj-lavender-ink);
		--sl-stripe: var(--v01-candy-stripe-lavender);
	}

	.mj-sheet-link:hover {
		border-style: dotted;
		border-color: var(--sl-edge);
		background-color: var(--mj-paper);
		background-image: var(--sl-stripe);
		color: var(--sl-ink);
		transform: scale(1.035);
		box-shadow: 0 2px 6px rgba(84, 58, 42, 0.08);
	}

	.mj-sheet-link:hover::after {
		clip-path: inset(0 0% 0 0);
	}

	/* 底部保留 V01 原版悬垂 5 枚圆形社交吊牌（去彩色外光晕，保留柔和暖影与点线悬停） */
	.mj-doily-tags {
		display: flex;
		align-items: flex-start;
		justify-content: center;
		gap: 0.78rem;
		margin-top: -6px;
		position: relative;
		z-index: 3;
	}

	.mj-doily-tag {
		--tag-paper: var(--mj-paper);
		--tag-border: #df7b97;
		--tag-ink: #a23b5b;
		--tag-stripe: var(--v01-candy-stripe);
		position: relative;
		display: inline-flex;
		flex-direction: column;
		align-items: center;
		text-decoration: none;
		color: var(--tag-ink);
		transform-origin: top center;
		transition: transform 0.28s var(--v01-spring);
	}

	.mj-doily-tag.tone-pink {
		--tag-border: #df7b97;
		--tag-ink: #a23b5b;
		--tag-stripe: var(--v01-candy-stripe);
	}

	.mj-doily-tag.tone-lemon {
		--tag-border: #d8ad3e;
		--tag-ink: #7a5508;
		--tag-stripe: var(--v01-candy-stripe-lemon);
	}

	.mj-doily-tag.tone-mint {
		--tag-border: #5eb292;
		--tag-ink: #22664e;
		--tag-stripe: var(--v01-candy-stripe-mint);
	}

	.mj-doily-tag.tone-sky {
		--tag-border: #68a5d8;
		--tag-ink: #245c88;
		--tag-stripe: var(--v01-candy-stripe-sky);
	}

	.mj-doily-tag.tone-lavender {
		--tag-border: #9f89d8;
		--tag-ink: #553f93;
		--tag-stripe: var(--v01-candy-stripe-lavender);
	}

	:global(html.dark) .mj-doily-tag.tone-pink {
		--tag-border: #f19cb4;
		--tag-ink: #fbc0d2;
	}
	:global(html.dark) .mj-doily-tag.tone-lemon {
		--tag-border: #f2d277;
		--tag-ink: #f7dfa0;
	}
	:global(html.dark) .mj-doily-tag.tone-mint {
		--tag-border: #85d4b6;
		--tag-ink: #a9e5cf;
	}
	:global(html.dark) .mj-doily-tag.tone-sky {
		--tag-border: #90c6f0;
		--tag-ink: #b5dbf7;
	}
	:global(html.dark) .mj-doily-tag.tone-lavender {
		--tag-border: #c2b0f2;
		--tag-ink: #d9ccf8;
	}

	.mj-doily-cord {
		width: 2px;
		height: var(--cord-len, 18px);
		border-left: 2px dotted var(--tag-border);
		transition: height 0.24s var(--v01-spring);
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
		box-shadow:
			inset 0 0 0 2.5px var(--mj-paper),
			0 5px 12px rgba(64, 34, 44, 0.2);
		transition:
			border-style 0.18s ease,
			box-shadow 0.24s ease,
			transform 0.26s var(--v01-spring);
	}

	.mj-doily-medallion::before {
		content: "";
		position: absolute;
		inset: 3.5px;
		border-radius: 999px;
		border: 1px dotted color-mix(in srgb, var(--tag-border) 58%, transparent);
		pointer-events: none;
	}

	.mj-doily-eyelet {
		position: absolute;
		top: 3px;
		left: 50%;
		transform: translateX(-50%);
		width: 4.5px;
		height: 4.5px;
		border-radius: 999px;
		background: var(--mj-bg);
		border: 1.2px solid var(--tag-border);
		z-index: 2;
	}

	.mj-doily-ico {
		position: relative;
		z-index: 1;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		margin-top: 2px;
	}

	.mj-doily-label {
		position: absolute;
		top: calc(100% + 6px);
		left: 50%;
		transform: translate(-50%, -4px) scale(0.92);
		padding: 0.16rem 0.58rem;
		border-radius: 999px;
		border: 1.5px dashed var(--tag-border);
		background-color: var(--mj-paper);
		background-image: var(--tag-stripe);
		color: var(--tag-ink);
		font-family: var(--mj-font-display);
		font-size: 0.69rem;
		font-weight: 700;
		white-space: nowrap;
		box-shadow: 0 4px 10px rgba(56, 30, 40, 0.16);
		opacity: 0;
		pointer-events: none;
		transition:
			opacity 0.18s ease,
			transform 0.24s var(--v01-spring);
	}

	.mj-doily-tag:hover,
	.mj-doily-tag:focus-visible {
		animation: mjDoilyPendulum 0.72s cubic-bezier(0.25, 0.46, 0.45, 0.94);
	}

	.mj-doily-tag:hover .mj-doily-cord,
	.mj-doily-tag:focus-visible .mj-doily-cord {
		height: calc(var(--cord-len, 18px) + 4px);
	}

	.mj-doily-tag:hover .mj-doily-medallion,
	.mj-doily-tag:focus-visible .mj-doily-medallion {
		border-style: dotted;
		background-image: var(--tag-stripe);
		transform: scale(1.08);
		box-shadow:
			inset 0 0 0 2.5px var(--mj-paper),
			0 7px 15px rgba(56, 32, 42, 0.22);
	}

	.mj-doily-tag:hover .mj-doily-label,
	.mj-doily-tag:focus-visible .mj-doily-label {
		opacity: 1;
		transform: translate(-50%, 0) scale(1);
	}

	@keyframes mjDoilyPendulum {
		0% { transform: rotate(0deg); }
		22% { transform: rotate(var(--sway-dir, -6deg)); }
		52% { transform: rotate(calc(var(--sway-dir, -6deg) * -0.58)); }
		78% { transform: rotate(calc(var(--sway-dir, -6deg) * 0.24)); }
		100% { transform: rotate(0deg); }
	}

	/* 4. 自由拖拽贴纸层 */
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
		transform: translate(-50%, -50%) rotate(var(--rot, 0deg));
		pointer-events: auto;
		cursor: grab;
		touch-action: none;
		transition: transform 0.22s var(--v01-spring);
	}

	.mj-grand-hero.is-shuffling .mj-sticker-item {
		transition:
			left 0.46s cubic-bezier(0.22, 1, 0.36, 1),
			top 0.46s cubic-bezier(0.22, 1, 0.36, 1),
			transform 0.46s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-sticker-item:hover {
		transform: translate(-50%, -50%) rotate(calc(var(--rot, 0deg) * 0.45)) scale(1.06);
	}

	.mj-sticker-item.is-dragging {
		cursor: grabbing;
		transition: none !important;
		transform: translate(-50%, -50%) rotate(calc(var(--rot, 0deg) * 0.3)) scale(1.1);
	}

	.mj-char-img {
		display: block;
		width: 100%;
		height: auto;
		filter: var(--mj-sticker-shadow);
		pointer-events: none;
	}

	.mj-sticker-item.is-dragging .mj-char-img {
		filter: var(--mj-sticker-shadow-lift);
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
		border: 1.5px dashed var(--mj-accent);
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		color: var(--mj-ink);
		font-size: 0.78rem;
		line-height: 1.48;
		box-shadow: var(--mj-shadow-float);
		display: flex;
		flex-direction: column;
		gap: 0.14rem;
		pointer-events: none;
		animation: mjSpeechPop 0.2s var(--v01-spring);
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

	/* 5. 底部向下浏览按钮 & 右下角糖纸工具栏 */
	.mj-scroll-cue {
		position: absolute;
		bottom: 16px;
		left: 50%;
		transform: translateX(-50%);
		z-index: 28;
		gap: 0.36rem;
		height: 2.2rem;
		padding: 0 1.02rem;
		border-radius: 999px;
		font-size: 0.77rem;
		font-weight: 700;
		box-shadow: 0 4px 14px rgba(56, 30, 42, 0.16);
	}

	.mj-scroll-cue:hover {
		transform: translateX(-50%) scale(1.04) !important;
	}

	.mj-scroll-cue:active {
		transform: translateX(-50%) scale(0.97) !important;
	}

	.mj-scroll-arrow {
		display: inline-flex;
		animation: mjBounceDown 1.7s ease-in-out infinite;
	}

	@keyframes mjBounceDown {
		0%, 100% { transform: translateY(0); }
		50% { transform: translateY(3px); }
	}

	.mj-hero-dock {
		position: absolute;
		right: 22px;
		bottom: 16px;
		z-index: 32;
		display: inline-flex;
		align-items: center;
		gap: 0.32rem;
		padding: 0.32rem 0.5rem 0.32rem 0.62rem;
		border-radius: 999px;
		border: 1.5px dashed var(--v01-lace-outer);
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		box-shadow: 0 6px 18px rgba(56, 30, 42, 0.15);
	}

	.mj-hero-dock::before {
		content: "";
		position: absolute;
		inset: 2.5px;
		border-radius: 999px;
		border: 1px dotted var(--v01-lace-inner);
		pointer-events: none;
	}

	.mj-wp-dots {
		display: inline-flex;
		align-items: center;
		gap: 0.32rem;
		position: relative;
		z-index: 1;
	}

	.mj-wp-dot {
		width: 14px;
		height: 14px;
		border-radius: 999px;
		border: 2px solid var(--mj-paper);
		background: var(--dot);
		box-shadow: 0 0 0 1px rgba(56, 46, 43, 0.22);
		cursor: pointer;
		padding: 0;
		transition: transform 0.2s var(--v01-spring), box-shadow 0.16s ease;
	}

	.mj-wp-dot:hover {
		transform: scale(1.2);
	}

	.mj-wp-dot.is-active {
		transform: scale(1.22);
		box-shadow: 0 0 0 2px var(--mj-accent);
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
		position: relative;
		z-index: 1;
		display: inline-flex;
		align-items: center;
		gap: 0.26rem;
		height: 1.84rem;
		padding: 0 0.54rem;
		border-radius: 999px;
		border: 1.5px dashed transparent;
		background-color: transparent;
		color: var(--mj-ink-2);
		font-size: 0.73rem;
		font-weight: 700;
		white-space: nowrap;
		flex-shrink: 0;
		cursor: pointer;
		transition:
			border-color 0.18s ease,
			border-style 0.18s ease,
			color 0.16s ease,
			transform 0.24s var(--v01-spring);
	}

	.mj-dock-btn:hover {
		border-style: dotted;
		border-color: var(--mj-accent);
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe), var(--v01-sugar-dots-dense);
		background-size: auto, 10px 10px;
		color: var(--mj-accent-ink);
		transform: scale(1.05);
	}

	.mj-dock-btn.is-swap {
		padding: 0 0.62rem;
		border-color: color-mix(in srgb, var(--mj-mint) 64%, transparent);
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe-mint), var(--v01-sugar-dots-dense);
		background-size: auto, 10px 10px;
		color: var(--mj-mint-ink);
	}

	.mj-dock-btn.is-swap:hover {
		border-style: dotted;
		border-color: var(--mj-mint);
		color: var(--mj-mint-ink);
	}

	.mj-dock-btn.is-swap :global(svg) {
		transition: transform 0.42s var(--mj-ease-paper);
	}

	.mj-dock-btn.is-swap.is-spinning :global(svg) {
		transform: rotate(360deg);
	}

	.mj-dock-btn.is-bag {
		padding: 0 0.68rem;
		border-color: color-mix(in srgb, var(--mj-accent) 68%, transparent);
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe), var(--v01-sugar-dots-dense);
		background-size: auto, 10px 10px;
		color: var(--mj-accent-ink);
	}

	.mj-dock-btn.is-bag.is-open {
		border-style: dotted;
		border-color: var(--mj-accent);
		box-shadow: 0 2px 6px rgba(84, 58, 42, 0.08);
	}

	/* 清爽无花边贴纸收纳袋抽屉 */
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
		animation: mjTrayRise 0.22s var(--v01-spring);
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
		border-bottom: 1px dashed var(--v01-lace-inner);
	}

	.mj-tray-tabs {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 0.28rem;
	}

	.mj-tray-tab {
		padding: 0.24rem 0.66rem;
		border-radius: 999px;
		border: 1px dashed var(--v01-lace-inner);
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		color: var(--mj-ink-2);
		font-size: 0.72rem;
		font-weight: 700;
		cursor: pointer;
		transition: border-color 0.16s ease, color 0.16s ease, transform 0.2s var(--v01-spring);
	}

	.mj-tray-tab:hover {
		border-style: dotted;
		border-color: var(--mj-accent);
		background-image: var(--v01-candy-stripe), var(--v01-sugar-dots-dense);
		color: var(--mj-accent-ink);
		transform: scale(1.04);
	}

	.mj-tray-tab.is-active {
		border-style: dotted;
		border-color: var(--mj-accent);
		background-image: var(--v01-candy-stripe);
		color: var(--mj-accent-ink);
		box-shadow: 0 2px 5px rgba(84, 58, 42, 0.07);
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
		padding: 0 0.7rem;
		border-radius: 999px;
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
		border: 1.5px dashed var(--v01-lace-inner);
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		color: var(--mj-ink-2);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.26rem;
		cursor: pointer;
		transition:
			transform 0.22s var(--v01-spring),
			border-color 0.16s ease,
			border-style 0.16s ease,
			color 0.16s ease;
	}

	.mj-tray-item:hover {
		transform: scale(1.06);
		border-style: dotted;
		border-color: var(--mj-accent);
		background-image: var(--v01-candy-stripe), var(--v01-sugar-dots-dense);
		background-size: auto, 10px 10px;
		color: var(--mj-accent-ink);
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
			height: calc(100dvh - var(--mj-nav-h));
			min-height: 500px;
			max-height: 760px;
		}
		.mj-sky-bar {
			top: 12px;
			left: 12px;
			right: 12px;
		}
		.mj-sky-pill-label {
			display: none;
		}
		.mj-frosted-sheet {
			padding: 1.5rem 1.25rem 1.35rem;
		}
		.mj-sheet-blossom {
			display: none;
		}
		.mj-sheet-avatar {
			width: 58px;
			height: 58px;
		}
		.mj-sheet-subtitle {
			font-size: 0.84rem;
			margin-bottom: 0.92rem;
		}
		.mj-sheet-link {
			padding: 0.22rem 0.56rem;
			font-size: 0.76rem;
		}
		.mj-doily-tags {
			gap: 0.5rem;
		}
		.mj-doily-medallion {
			width: 2.3rem;
			height: 2.3rem;
		}
		.mj-sticker-item.kind-stamp,
		.mj-sticker-item:nth-child(2),
		.mj-sticker-item:nth-child(4),
		.mj-sticker-item:nth-child(6),
		.mj-sticker-item:nth-child(8) {
			display: none;
		}
		.mj-sticker-item.kind-character {
			width: 68px !important;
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
</style>
