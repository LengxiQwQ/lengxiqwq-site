<script lang="ts">
import { onMount } from "svelte";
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
} from "../../macaron/curatedStickers";
import HeroZakkaStamp from "../../macaron/HeroZakkaStamp.svelte";
import MacaronIcon from "../../macaron/MacaronIcon.svelte";
import {
	handleQuickCopySocialClick,
	isExternalSocialLink,
	mapSocialIcon,
} from "../../macaron/socialContact";
import type { MacaronProfileLink } from "../../macaron/types";
import { playZakkaSfx } from "../../macaron/zakkaSfx";

interface Props {
	siteTitle: string;
	subtitles: string[];
	avatar: string;
	ownerName: string;
	socialLinks: MacaronProfileLink[];
	onCopyToast: (msg: string) => void;
	onScrollToDesk: () => void;
}

let {
	siteTitle,
	subtitles,
	avatar,
	ownerName,
	socialLinks,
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

const CHARM_TONES = ["pink", "lemon", "mint", "sky", "lavender"] as const;

let copiedCharmName = $state<string | null>(null);
let copiedCharmTimer: ReturnType<typeof setTimeout> | null = null;

async function handleHeroSocialClick(e: MouseEvent, link: MacaronProfileLink) {
	const handled = await handleQuickCopySocialClick(e, link, onCopyToast);
	playZakkaSfx(handled ? "stamp" : "paper");
	if (handled) {
		copiedCharmName = link.name;
		if (copiedCharmTimer) clearTimeout(copiedCharmTimer);
		copiedCharmTimer = setTimeout(() => {
			if (copiedCharmName === link.name) copiedCharmName = null;
			copiedCharmTimer = null;
		}, 1900);
	}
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
	if ((e.target as HTMLElement)?.closest(".av01-sticker-remove")) return;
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
		if (activeBubble && !target?.closest(".av01-sticker-item")) {
			if (bubbleTimeout) {
				clearTimeout(bubbleTimeout);
				bubbleTimeout = null;
			}
			activeBubble = null;
		}
		if (
			trayOpen &&
			!target?.closest(".av01-hero-tray") &&
			!target?.closest(".av01-dock-btn.is-bag")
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
		if (copiedCharmTimer) clearTimeout(copiedCharmTimer);
		if (parallaxRaf) cancelAnimationFrame(parallaxRaf);
		visObserver?.disconnect();
		document.removeEventListener("pointerdown", onDocPointerDown);
		document.removeEventListener("keydown", onDocKeyDown);
	};
});
</script>

<section
	class="av01-grand-hero"
	class:is-shuffling={isShuffling}
	aria-label="冷汐的杂货铺草莓蕾丝糖纸橱窗"
	bind:this={stageEl}
	onpointermove={handleStagePointerMove}
	onpointerleave={handleStagePointerLeave}
>
	<!-- 1. 全宽按需挂载高清大壁纸 -->
	<div class="av01-hero-bg-layer" aria-hidden="true">
		{#each HERO_WALLPAPERS as wp, idx (wp.id)}
			{#if idx === wpIndex || idx === prevWpIndex}
				<img
					src={wp.src}
					alt=""
					class="av01-hero-wallpaper"
					class:is-active={idx === wpIndex}
					style={`object-position:${wp.position || "center"}`}
					fetchpriority={idx === wpIndex ? "high" : undefined}
					decoding="async"
				/>
			{/if}
		{/each}
	</div>

	<div class="av01-hero-atmosphere" aria-hidden="true"></div>

	<!-- 飘落草莓奶油花瓣 -->
	<div class="av01-petals-layer" class:is-paused={!heroVisible} aria-hidden="true">
		{#each PETALS as p (p.id)}
			<span
				class="av01-petal"
				style={`left:${p.left}; width:${p.size}; height:${p.size}; --delay:${p.delay}; --dur:${p.dur}; --drift:${p.drift};`}
			></span>
		{/each}
	</div>

	<!-- 2. 中央草莓蕾丝糖纸手账扉页 + 底部灵动悬垂糖纸蝴蝶结吊签 -->
	<div class="av01-hero-center-wrap">
		<div class="av01-hero-stage">
			<div class="av01-candy-sheet">
				<!-- 顶部与底部露出的精致扇贝蕾丝纸垫边 -->
				<span class="av01-doily-trim is-top" aria-hidden="true"></span>
				<span class="av01-doily-trim is-bottom" aria-hidden="true"></span>

				<!-- 顶部柔和斜贴糖纸和纸胶带 -->
				<span class="mj-tape mj-tape-pink av01-sheet-tape" aria-hidden="true"></span>

				<!-- 扉页内层草莓籽细虚线花框 -->
				<span class="av01-sheet-stitch-frame" aria-hidden="true"></span>

				<!-- 头像：扇贝蕾丝相框 + 顶冠缎带蝴蝶结 -->
				<div class="av01-sheet-avatar-wrap">
					<svg class="av01-avatar-bow" viewBox="0 0 42 18" width="38" height="16" aria-hidden="true">
						<path d="M21 9 C14 2.5, 5 3.5, 6.5 9 C5 14.5, 14 15.5, 21 9 Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.4" stroke-linejoin="round" />
						<path d="M21 9 C28 2.5, 37 3.5, 35.5 9 C37 14.5, 28 15.5, 21 9 Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.4" stroke-linejoin="round" />
						<circle cx="21" cy="9" r="2.8" fill="var(--av01-cream-gold)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.3" />
					</svg>
					<div class="av01-sheet-avatar">
						<img src={avatar} alt={ownerName} width="66" height="66" decoding="async" />
					</div>
				</div>

				<!-- 店长名与草莓花边缝线 -->
				<div class="av01-sheet-owner">
					<svg viewBox="0 0 26 10" width="22" height="9" aria-hidden="true">
						<path d="M2 5h16" stroke="var(--av01-ribbon-stroke)" stroke-width="1.3" stroke-dasharray="2.5 2.5" stroke-linecap="round" />
						<circle cx="22" cy="5" r="2.1" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.1" />
					</svg>
					<span>{ownerName}</span>
					<svg viewBox="0 0 26 10" width="22" height="9" aria-hidden="true">
						<circle cx="4" cy="5" r="2.1" fill="var(--av01-leaf-fill)" stroke="var(--av01-leaf-stroke)" stroke-width="1.1" />
						<path d="M8 5h16" stroke="var(--av01-leaf-stroke)" stroke-width="1.3" stroke-dasharray="2.5 2.5" stroke-linecap="round" />
					</svg>
				</div>

				<h1 class="av01-grand-title">{siteTitle}</h1>

				<p class="av01-sheet-subtitle" aria-live="polite">
					<span class="av01-subtitle-text">{typedSubtitle}</span>
					<span class="av01-caret" aria-hidden="true"></span>
				</p>

				<!-- 5 枚糖纸燕尾缺口快捷标签（悬停丝带轻展，无生硬纯色块） -->
				<nav class="av01-candy-tabs" aria-label="快捷入口">
					{#each HERO_QUICK_LINKS as item (item.href)}
						<a
							href={item.href}
							class={`av01-candy-tab tone-${item.tone}`}
							onclick={() => playZakkaSfx("paper")}
						>
							<span class="av01-tab-notch is-l" aria-hidden="true"></span>
							<span class="av01-tab-text">{item.label}</span>
							<span class="av01-tab-notch is-r" aria-hidden="true"></span>
						</a>
					{/each}
				</nav>
			</div>

			<!-- 底部灵动悬垂：5 枚半透明糖纸蕾丝眼孔缎带吊签（弹簧摆动物理 + 丝带结 + 顺滑浮现名牌） -->
			{#if socialLinks.length > 0}
				<div class="av01-ribbon-charms" aria-label="站长糖纸社交吊签">
					{#each socialLinks.slice(0, 5) as link, idx (link.name)}
						{@const iconName = mapSocialIcon(link.icon)}
						{@const external = isExternalSocialLink(link)}
						{@const tone = CHARM_TONES[idx % CHARM_TONES.length]}
						{@const isCopied = copiedCharmName === link.name}
						<a
							href={external ? link.url : "#"}
							target={external ? "_blank" : undefined}
							rel={external ? "me noopener noreferrer" : "me"}
							class={`av01-charm tone-${tone}`}
							class:is-copied={isCopied}
							style={`--cord-len:${idx % 2 === 0 ? "16px" : "23px"}; --sway-dir:${idx % 2 === 0 ? "-7deg" : "7deg"};`}
							aria-label={link.copyText ? `${link.name}（点击复制）` : link.name}
							onclick={(e) => void handleHeroSocialClick(e, link)}
						>
							<span class="av01-charm-cord" aria-hidden="true"></span>

							<!-- 迷你手绘缎带蝴蝶结扣 -->
							<svg class="av01-charm-bow" viewBox="0 0 24 12" width="22" height="11" aria-hidden="true">
								<path d="M12 6 C8.5 1.8, 3 2.6, 4 6 C3 9.4, 8.5 10.2, 12 6 Z" fill="var(--charm-soft)" stroke="var(--charm-border)" stroke-width="1.25" stroke-linejoin="round" />
								<path d="M12 6 C15.5 1.8, 21 2.6, 20 6 C21 9.4, 15.5 10.2, 12 6 Z" fill="var(--charm-soft)" stroke="var(--charm-border)" stroke-width="1.25" stroke-linejoin="round" />
								<circle cx="12" cy="6" r="1.9" fill="var(--av01-paper)" stroke="var(--charm-border)" stroke-width="1.15" />
							</svg>

							<!-- 糖纸蕾丝眼孔吊签主体 -->
							<span class="av01-charm-pennant">
								<span class="av01-charm-eyelet" aria-hidden="true"></span>
								<span class="av01-charm-ico">
									<MacaronIcon name={isCopied ? "check" : iconName} size={16} />
								</span>
								<span class="av01-charm-scallop" aria-hidden="true"></span>
							</span>

							<!-- 悬停顺滑展开的糖纸名牌 -->
							<span class="av01-charm-label" aria-hidden="true">
								{#if isCopied}
									已复制 ✓
								{:else if link.copyText}
									{link.name} · 点按复制
								{:else}
									{link.name}
								{/if}
							</span>
						</a>
					{/each}
				</div>
			{/if}
		</div>
	</div>

	<!-- 3. 全屏自由拖拽站长亲选 82 枚贴纸 + 朱红手账邮戳（完整复用） -->
	<div class="av01-hero-stickers">
		{#each stickers as item (item.id)}
			{@const isDragging = draggingId === item.id}
			{@const talking = activeBubble?.stickerId === item.id}
			<div
				class="av01-sticker-item"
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
					<img src={item.src} alt={item.label} class="av01-char-img" fetchpriority="low" decoding="async" draggable="false" />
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
						class="av01-sticker-remove"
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
				<div class="av01-sparkle-burst" style={`left:${burstAt.x}%; top:${burstAt.y}%;`} aria-hidden="true">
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

	<!-- 顶层贴纸对话气泡 -->
	{#if activeBubble && activeBubbleSticker}
		{@const placeBelow = activeBubbleSticker.y < 38}
		<div class="av01-hero-bubble-layer" aria-live="polite">
			<div
				class="av01-speech-bubble"
				class:pos-below={placeBelow}
				class:pos-above={!placeBelow}
				style={`left: clamp(132px, ${activeBubbleSticker.x}%, calc(100% - 132px)); top: clamp(64px, ${placeBelow ? activeBubbleSticker.y + 11 : activeBubbleSticker.y - 11}%, calc(100% - 76px));`}
				role="status"
			>
				<span class="av01-bubble-name">{activeBubble.speaker}</span>
				<span>{activeBubble.text}</span>
			</div>
		</div>
	{/if}

	<!-- 4. 底部中央：糖纸丝带拉签向下引导 -->
	<button type="button" class="av01-ribbon-scroll" onclick={onScrollToDesk}>
		<span class="av01-scroll-bow" aria-hidden="true">
			<svg viewBox="0 0 18 12" width="15" height="10">
				<path d="M9 6 C6 2, 2 2.5, 2.8 6 C2 9.5, 6 10, 9 6 Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.2" />
				<path d="M9 6 C12 2, 16 2.5, 15.2 6 C16 9.5, 12 10, 9 6 Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.2" />
				<circle cx="9" cy="6" r="1.5" fill="var(--av01-cream-gold)" stroke="var(--av01-ribbon-stroke)" stroke-width="1" />
			</svg>
		</span>
		<span>翻开糖纸手账</span>
		<span class="av01-scroll-arrow"><MacaronIcon name="arrow-down" size={13} /></span>
	</button>

	<!-- 5. 右下角：蕾丝糖果文具托盘（切换壁纸 + 82 枚贴纸控制） -->
	<div class="av01-hero-dock" role="toolbar" aria-label="壁纸与贴纸工具">
		<div class="av01-wp-dots" role="group" aria-label="切换首屏大壁纸">
			{#each HERO_WALLPAPERS as wp, idx (wp.id)}
				<button
					type="button"
					class="av01-wp-dot"
					class:is-active={idx === wpIndex}
					style={`--dot:${wp.dot}`}
					aria-label={`切换壁纸：${wp.label}`}
					title={wp.label}
					onclick={() => selectWallpaper(idx)}
				></button>
			{/each}
		</div>

		<span class="av01-dock-sep" aria-hidden="true"></span>

		<button
			type="button"
			class="av01-dock-btn is-swap"
			class:is-spinning={swapBatchSpin}
			aria-label="随机换一批精选贴纸"
			onclick={swapRandomStickerBatch}
		>
			<MacaronIcon name="refresh" size={13} />
			<span class="av01-dock-label">换一批</span>
		</button>
		<button type="button" class="av01-dock-btn" aria-label="打乱贴纸位置" title="打乱位置" onclick={shuffleStickers}>
			<MacaronIcon name="sparkle" size={13} />
		</button>
		<button type="button" class="av01-dock-btn" aria-label="贴纸归位" title="归位" onclick={resetStickers}>
			<MacaronIcon name="reset" size={13} />
		</button>
		<button
			type="button"
			class="av01-dock-btn is-bag"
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

	<!-- 站长亲选 82 枚贴纸收纳糖纸盒 -->
	{#if trayOpen}
		<div class="av01-hero-tray" role="dialog" aria-label="站长亲选贴纸收纳袋">
			<span class="av01-tray-scallop" aria-hidden="true"></span>
			<div class="av01-tray-header">
				<div class="av01-tray-tabs" role="tablist">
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
							class="av01-tray-tab"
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

				<div class="av01-tray-actions">
					<button
						type="button"
						class="av01-lace-btn av01-tray-random-btn"
						onclick={addRandomStickerFromPool}
					>
						<MacaronIcon name="sparkle" size={13} />
						<span>随机贴一枚</span>
					</button>
					<button
						type="button"
						class="av01-soft-btn is-ghost av01-tray-close"
						aria-label="收起贴纸袋"
						onclick={() => (trayOpen = false)}
					>
						<MacaronIcon name="close" size={14} />
					</button>
				</div>
			</div>
			<div class="av01-tray-grid">
				{#if trayTab === "stamps"}
					{#each CURATED_HERO_STAMPS as stamp (stamp.id)}
						<button
							type="button"
							class="av01-tray-item"
							onclick={() => addStampFromCatalog(stamp)}
						>
							<span class="av01-tray-stamp-preview">
								<HeroZakkaStamp stampId={stamp.id} {todayStamp} />
							</span>
							<span>{stamp.label}</span>
						</button>
					{/each}
				{:else}
					{#each filteredCatalog as entry (entry.id)}
						<button
							type="button"
							class="av01-tray-item"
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
	.av01-grand-hero {
		position: relative;
		width: 100%;
		height: calc(100dvh - var(--mj-nav-h));
		min-height: 560px;
		max-height: 920px;
		overflow: hidden;
		contain: layout style paint;
		display: flex;
		align-items: center;
		justify-content: center;
		background: var(--av01-bg);
		user-select: none;
	}

	.av01-hero-bg-layer {
		position: absolute;
		inset: 0;
		z-index: 0;
		transform: translate3d(var(--hero-bg-x, 0px), var(--hero-bg-y, 0px), 0) scale(1.03);
		transition: transform 0.35s var(--av01-ease);
	}

	.av01-hero-wallpaper {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		opacity: 0;
		transition: opacity 0.65s ease;
		pointer-events: none;
	}

	.av01-hero-wallpaper.is-active {
		opacity: 1;
	}

	.av01-hero-atmosphere {
		position: absolute;
		inset: 0;
		z-index: 1;
		pointer-events: none;
		background: rgba(62, 36, 46, 0.08);
	}

	:global(html.dark) .av01-hero-atmosphere {
		background: rgba(20, 12, 26, 0.36);
	}

	.av01-petals-layer {
		position: absolute;
		inset: 0;
		z-index: 2;
		pointer-events: none;
		overflow: hidden;
	}

	.av01-petals-layer.is-paused .av01-petal {
		animation-play-state: paused;
	}

	.av01-petal {
		position: absolute;
		top: -16px;
		border-radius: 70% 10% 70% 10%;
		background: rgba(255, 224, 234, 0.9);
		border: 1px solid rgba(223, 123, 151, 0.38);
		opacity: 0;
		animation: av01PetalFall var(--dur, 13s) linear var(--delay, 0s) infinite;
	}

	@keyframes av01PetalFall {
		0% { opacity: 0; transform: translate3d(0, -10px, 0) rotate(0deg); }
		10% { opacity: 0.74; }
		85% { opacity: 0.56; }
		100% { opacity: 0; transform: translate3d(var(--drift, 32px), 102vh, 0) rotate(240deg); }
	}

	/* 2. 中央草莓蕾丝糖纸手账扉页 */
	.av01-hero-center-wrap {
		position: relative;
		z-index: 12;
		width: 100%;
		max-width: 520px;
		padding: 0 1.25rem;
		margin-top: -1.6rem;
	}

	.av01-hero-stage {
		display: flex;
		flex-direction: column;
		align-items: center;
	}

	.av01-candy-sheet {
		position: relative;
		z-index: 4;
		width: 100%;
		padding: 1.78rem 2.15rem 1.46rem;
		border-radius: 12px;
		background-color: var(--av01-paper);
		background-image: var(--av01-cotton-grain);
		background-size: 180px 180px;
		border: 1.2px solid color-mix(in srgb, var(--av01-lace-stroke) 70%, var(--mj-border));
		box-shadow:
			0 4px 10px rgba(78, 42, 54, 0.11),
			0 20px 38px -12px rgba(64, 34, 46, 0.22);
		text-align: center;
		color: var(--mj-ink);
		user-select: text;
	}

	/* 顶部与底部扇贝蕾丝纸垫边 */
	.av01-doily-trim {
		position: absolute;
		left: 16px;
		right: 16px;
		height: 10px;
		pointer-events: none;
		z-index: -1;
	}

	.av01-doily-trim.is-top {
		top: -9px;
		background-image: var(--av01-scallop-top);
		background-repeat: repeat-x;
		background-size: 24px 10px;
	}

	.av01-doily-trim.is-bottom {
		bottom: -9px;
		background-image: var(--av01-scallop-bottom);
		background-repeat: repeat-x;
		background-size: 20px 10px;
	}

	.av01-sheet-stitch-frame {
		position: absolute;
		inset: 8px;
		border-radius: 8px;
		border: 1.25px dashed color-mix(in srgb, var(--av01-stitch) 66%, transparent);
		pointer-events: none;
	}

	.av01-sheet-tape {
		top: -15px;
		left: 50%;
		transform: translateX(-50%) rotate(-1.4deg);
		width: 84px;
		height: 20px;
	}

	.av01-sheet-avatar-wrap {
		position: relative;
		z-index: 2;
		width: 74px;
		margin: 0 auto 0.56rem;
		padding-top: 8px;
	}

	.av01-avatar-bow {
		position: absolute;
		top: -2px;
		left: 50%;
		transform: translateX(-50%);
		z-index: 4;
		pointer-events: none;
	}

	.av01-sheet-avatar {
		width: 72px;
		height: 72px;
		padding: 3.5px;
		border-radius: 999px;
		background-color: var(--av01-paper);
		border: 1.5px dashed var(--av01-ribbon-stroke);
		box-shadow: 0 4px 12px -4px rgba(108, 62, 74, 0.2);
	}

	.av01-sheet-avatar img {
		width: 100%;
		height: 100%;
		border-radius: 999px;
		object-fit: cover;
		display: block;
	}

	.av01-sheet-owner {
		position: relative;
		z-index: 2;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.45rem;
		margin-bottom: 0.34rem;
		font-size: 0.8rem;
		font-weight: 700;
		letter-spacing: 0.04em;
		color: var(--mj-ink-2);
	}

	.av01-grand-title {
		position: relative;
		z-index: 2;
		margin: 0 0 0.46rem;
		font-family: var(--mj-font-display);
		font-size: clamp(1.88rem, 3.2vw, 2.42rem);
		font-weight: 700;
		letter-spacing: 0.06em;
		line-height: 1.22;
		color: var(--mj-ink);
	}

	.av01-sheet-subtitle {
		position: relative;
		z-index: 2;
		margin: 0 0 1.05rem;
		width: 100%;
		min-height: 1.55rem;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 2px;
		font-size: 0.9rem;
		font-weight: 500;
		line-height: 1.5;
		color: var(--mj-ink-2);
	}

	.av01-subtitle-text {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 100%;
	}

	.av01-caret {
		display: inline-block;
		width: 2px;
		height: 0.95em;
		border-radius: 2px;
		background: var(--mj-accent);
		flex-shrink: 0;
		animation: av01Blink 1s steps(1) infinite;
	}

	@keyframes av01Blink {
		0%, 49% { opacity: 1; }
		50%, 100% { opacity: 0; }
	}

	/* 糖纸缺口燕尾快捷标签（丝带柔洗悬停） */
	.av01-candy-tabs {
		position: relative;
		z-index: 2;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: 0.44rem 0.5rem;
		padding-top: 0.85rem;
		border-top: 1px dashed var(--av01-stitch-muted);
	}

	.av01-candy-tab {
		--tab-border: var(--mj-pink);
		--tab-ink: var(--mj-pink-ink);
		--tab-soft: var(--mj-pink-soft);
		position: relative;
		display: inline-flex;
		align-items: center;
		padding: 0.28rem 0.82rem;
		border-radius: 6px;
		border: 1.35px dashed color-mix(in srgb, var(--tab-border) 55%, var(--mj-border-strong));
		background-color: var(--av01-paper);
		color: var(--mj-ink-2);
		font-size: 0.8rem;
		font-weight: 600;
		letter-spacing: 0.03em;
		text-decoration: none;
		overflow: hidden;
		transition:
			border-color 0.2s ease,
			color 0.2s ease,
			background-color 0.2s ease,
			box-shadow 0.2s ease;
	}

	.av01-candy-tab::before {
		content: "";
		position: absolute;
		inset: 0;
		background-color: color-mix(in srgb, var(--tab-soft) 84%, var(--av01-paper));
		background-image: var(--av01-candy-stripes);
		transform: scaleX(0);
		transform-origin: center;
		transition: transform 0.28s var(--av01-ease);
	}

	.av01-candy-tab.tone-mint {
		--tab-border: var(--mj-mint);
		--tab-ink: var(--mj-mint-ink);
		--tab-soft: var(--mj-mint-soft);
	}
	.av01-candy-tab.tone-lemon {
		--tab-border: var(--mj-lemon);
		--tab-ink: var(--mj-lemon-ink);
		--tab-soft: var(--mj-lemon-soft);
	}
	.av01-candy-tab.tone-sky {
		--tab-border: var(--mj-sky);
		--tab-ink: var(--mj-sky-ink);
		--tab-soft: var(--mj-sky-soft);
	}
	.av01-candy-tab.tone-lavender {
		--tab-border: var(--mj-lavender);
		--tab-ink: var(--mj-lavender-ink);
		--tab-soft: var(--mj-lavender-soft);
	}

	/* 糖纸左右小半圆缺口 */
	.av01-tab-notch {
		position: absolute;
		top: 50%;
		width: 7px;
		height: 7px;
		border-radius: 999px;
		background-color: var(--av01-paper);
		border: 1.2px solid color-mix(in srgb, var(--tab-border) 55%, var(--mj-border-strong));
		transform: translateY(-50%);
		z-index: 2;
		transition: border-color 0.2s ease;
	}
	.av01-tab-notch.is-l { left: -4.5px; }
	.av01-tab-notch.is-r { right: -4.5px; }

	.av01-tab-text {
		position: relative;
		z-index: 1;
	}

	.av01-candy-tab:hover,
	.av01-candy-tab:focus-visible {
		border-color: var(--tab-border);
		color: var(--tab-ink);
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--tab-soft) 72%, transparent);
	}

	.av01-candy-tab:hover::before,
	.av01-candy-tab:focus-visible::before {
		transform: scaleX(1);
	}

	.av01-candy-tab:hover .av01-tab-notch {
		border-color: var(--tab-border);
	}

	/* 底部灵动悬垂 5 枚半透明糖纸蕾丝眼孔缎带吊签 */
	.av01-ribbon-charms {
		display: flex;
		align-items: flex-start;
		justify-content: center;
		gap: 0.86rem;
		margin-top: -2px;
		position: relative;
		z-index: 6;
	}

	.av01-charm {
		--charm-border: #df7b97;
		--charm-ink: #a23b5b;
		--charm-soft: var(--mj-pink-soft);
		position: relative;
		display: inline-flex;
		flex-direction: column;
		align-items: center;
		text-decoration: none;
		color: var(--charm-ink);
		transform-origin: top center;
		will-change: transform;
	}

	.av01-charm.tone-lemon {
		--charm-border: #d8ad3e;
		--charm-ink: #7a5508;
		--charm-soft: var(--mj-lemon-soft);
	}
	.av01-charm.tone-mint {
		--charm-border: #5eb292;
		--charm-ink: #22664e;
		--charm-soft: var(--mj-mint-soft);
	}
	.av01-charm.tone-sky {
		--charm-border: #68a5d8;
		--charm-ink: #245c88;
		--charm-soft: var(--mj-sky-soft);
	}
	.av01-charm.tone-lavender {
		--charm-border: #9f89d8;
		--charm-ink: #553f93;
		--charm-soft: var(--mj-lavender-soft);
	}

	:global(html.dark) .av01-charm.tone-pink { --charm-border: #f19cb4; --charm-ink: #fbc0d2; }
	:global(html.dark) .av01-charm.tone-lemon { --charm-border: #f2d277; --charm-ink: #f7dfa0; }
	:global(html.dark) .av01-charm.tone-mint { --charm-border: #85d4b6; --charm-ink: #a9e5cf; }
	:global(html.dark) .av01-charm.tone-sky { --charm-border: #90c6f0; --charm-ink: #b5dbf7; }
	:global(html.dark) .av01-charm.tone-lavender { --charm-border: #c2b0f2; --charm-ink: #d9ccf8; }

	.av01-charm.is-copied {
		--charm-border: var(--mj-mint);
		--charm-ink: var(--mj-mint-ink);
		--charm-soft: var(--mj-mint-soft);
	}

	.av01-charm-cord {
		width: 2px;
		height: var(--cord-len, 18px);
		border-left: 2px dotted var(--charm-border);
		transition: height 0.28s var(--av01-spring);
	}

	.av01-charm-bow {
		position: relative;
		z-index: 3;
		margin-top: -4px;
		margin-bottom: -5px;
		transition: transform 0.28s var(--av01-spring);
	}

	.av01-charm-pennant {
		position: relative;
		display: inline-flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		width: 2.66rem;
		height: 3rem;
		padding-top: 4px;
		border-radius: 12px 12px 18px 18px;
		background-color: color-mix(in srgb, var(--av01-paper) 90%, var(--charm-soft));
		background-image: linear-gradient(
			135deg,
			rgba(255, 255, 255, 0.55) 0%,
			transparent 46%,
			color-mix(in srgb, var(--charm-soft) 52%, transparent) 100%
		);
		border: 1.6px dashed var(--charm-border);
		box-shadow: 0 5px 12px -4px rgba(72, 42, 54, 0.16);
		transition:
			background-color 0.2s ease,
			box-shadow 0.24s ease,
			transform 0.26s var(--av01-spring);
	}

	.av01-charm-pennant::before {
		content: "";
		position: absolute;
		inset: 3px;
		border-radius: 9px 9px 14px 14px;
		border: 1px dotted color-mix(in srgb, var(--charm-border) 50%, transparent);
		pointer-events: none;
	}

	.av01-charm-eyelet {
		position: absolute;
		top: 5px;
		left: 50%;
		transform: translateX(-50%);
		width: 5px;
		height: 5px;
		border-radius: 999px;
		background: var(--av01-bg);
		border: 1.25px solid var(--charm-border);
	}

	.av01-charm-ico {
		position: relative;
		z-index: 1;
		display: inline-flex;
		margin-top: 4px;
		transition: transform 0.24s var(--av01-spring);
	}

	.av01-charm-scallop {
		position: absolute;
		left: 6px;
		right: 6px;
		bottom: 4px;
		height: 3px;
		border-bottom: 2px dotted color-mix(in srgb, var(--charm-border) 58%, transparent);
		pointer-events: none;
	}

	.av01-charm-label {
		position: absolute;
		top: calc(100% + 7px);
		left: 50%;
		transform: translate(-50%, -6px) scale(0.92);
		padding: 0.2rem 0.58rem;
		border-radius: 7px;
		border: 1.4px dashed var(--charm-border);
		background-color: var(--av01-paper);
		color: var(--charm-ink);
		font-family: var(--mj-font-display);
		font-size: 0.69rem;
		font-weight: 700;
		white-space: nowrap;
		box-shadow: var(--av01-shadow-card);
		opacity: 0;
		pointer-events: none;
		transition:
			opacity 0.18s ease,
			transform 0.26s var(--av01-spring);
	}

	.av01-charm:hover,
	.av01-charm:focus-visible {
		animation: av01CharmPendulum 0.86s cubic-bezier(0.24, 0.56, 0.36, 1);
	}

	.av01-charm:hover .av01-charm-cord,
	.av01-charm:focus-visible .av01-charm-cord {
		height: calc(var(--cord-len, 18px) + 5px);
	}

	.av01-charm:hover .av01-charm-bow,
	.av01-charm:focus-visible .av01-charm-bow {
		transform: scale(1.12);
	}

	.av01-charm:hover .av01-charm-pennant,
	.av01-charm:focus-visible .av01-charm-pennant,
	.av01-charm.is-copied .av01-charm-pennant {
		background-color: color-mix(in srgb, var(--charm-soft) 84%, var(--av01-paper));
		box-shadow: 0 9px 18px -6px rgba(72, 42, 54, 0.22);
	}

	.av01-charm:hover .av01-charm-ico {
		transform: scale(1.12);
	}

	.av01-charm:hover .av01-charm-label,
	.av01-charm:focus-visible .av01-charm-label,
	.av01-charm.is-copied .av01-charm-label {
		opacity: 1;
		transform: translate(-50%, 0) scale(1);
	}

	@keyframes av01CharmPendulum {
		0% { transform: rotate(0deg); }
		20% { transform: rotate(var(--sway-dir, -7deg)); }
		46% { transform: rotate(calc(var(--sway-dir, -7deg) * -0.62)); }
		72% { transform: rotate(calc(var(--sway-dir, -7deg) * 0.28)); }
		88% { transform: rotate(calc(var(--sway-dir, -7deg) * -0.1)); }
		100% { transform: rotate(0deg); }
	}

	/* 3. 自由拖拽 82 枚贴纸层 */
	.av01-hero-stickers {
		position: absolute;
		inset: 0;
		z-index: 24;
		pointer-events: none;
		transform: translate3d(var(--hero-fg-x, 0px), var(--hero-fg-y, 0px), 0);
		transition: transform 0.32s var(--av01-ease);
	}

	.av01-hero-bubble-layer {
		position: absolute;
		inset: 0;
		z-index: 50;
		pointer-events: none;
	}

	.av01-sticker-item {
		position: absolute;
		transform: translate(-50%, -50%) rotate(var(--rot, 0deg));
		pointer-events: auto;
		cursor: grab;
		touch-action: none;
		transition: transform 0.22s var(--av01-spring);
	}

	.av01-grand-hero.is-shuffling .av01-sticker-item {
		transition:
			left 0.46s var(--av01-ease),
			top 0.46s var(--av01-ease),
			transform 0.46s var(--av01-ease);
	}

	.av01-sticker-item:hover {
		transform: translate(-50%, -50%) rotate(calc(var(--rot, 0deg) * 0.45)) scale(1.06);
	}

	.av01-sticker-item.is-dragging {
		cursor: grabbing;
		transition: none !important;
		transform: translate(-50%, -50%) rotate(calc(var(--rot, 0deg) * 0.3)) scale(1.1);
	}

	.av01-char-img {
		display: block;
		width: 100%;
		height: auto;
		filter: var(--mj-sticker-shadow);
		pointer-events: none;
	}

	.av01-sticker-item.is-dragging .av01-char-img {
		filter: var(--mj-sticker-shadow-lift);
	}

	.av01-sticker-remove {
		position: absolute;
		top: -6px;
		right: -6px;
		width: 21px;
		height: 21px;
		border-radius: 999px;
		border: 1.5px solid var(--av01-paper);
		background: var(--mj-ink);
		color: var(--av01-paper);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		opacity: 0;
		transition: opacity 0.16s ease;
	}

	.av01-sticker-item:hover .av01-sticker-remove,
	.av01-sticker-item:focus-within .av01-sticker-remove {
		opacity: 0.94;
	}

	.av01-speech-bubble {
		position: absolute;
		width: max-content;
		max-width: min(14.8rem, calc(100vw - 2.5rem));
		padding: 0.56rem 0.86rem;
		border-radius: 12px;
		border: 1.4px dashed var(--av01-stitch);
		background-color: var(--av01-paper);
		background-image: var(--av01-cotton-grain);
		background-size: 180px 180px;
		color: var(--mj-ink);
		font-size: 0.78rem;
		line-height: 1.48;
		box-shadow: var(--av01-shadow-float);
		display: flex;
		flex-direction: column;
		gap: 0.14rem;
		pointer-events: none;
		animation: av01BubblePop 0.2s var(--av01-ease);
	}

	.av01-speech-bubble.pos-above { transform: translate(-50%, -100%); }
	.av01-speech-bubble.pos-below { transform: translate(-50%, 0); }

	.av01-bubble-name {
		font-size: 0.69rem;
		font-weight: 700;
		color: var(--mj-accent-ink);
	}

	@keyframes av01BubblePop {
		from { opacity: 0; scale: 0.92; }
		to { opacity: 1; scale: 1; }
	}

	.av01-sparkle-burst {
		position: absolute;
		pointer-events: none;
		z-index: 60;
	}

	.av01-sparkle-burst span {
		position: absolute;
		width: 8px;
		height: 8px;
		border-radius: 999px;
		animation: mjSparkleBurst 0.58s var(--av01-ease) forwards;
	}

	/* 4. 底部糖纸丝带拉签 */
	.av01-ribbon-scroll {
		position: absolute;
		bottom: 16px;
		left: 50%;
		transform: translateX(-50%);
		z-index: 28;
		display: inline-flex;
		align-items: center;
		gap: 0.42rem;
		height: 2.26rem;
		padding: 0 1.05rem;
		border-radius: 9px;
		border: 1.5px dashed var(--av01-stitch);
		background-color: var(--av01-paper);
		background-image: var(--av01-cotton-grain);
		color: var(--mj-ink-2);
		font-family: var(--mj-font-display);
		font-size: 0.78rem;
		font-weight: 700;
		box-shadow: 0 6px 16px rgba(68, 36, 48, 0.14);
		cursor: pointer;
		transition:
			border-color 0.18s ease,
			background-color 0.18s ease,
			color 0.18s ease,
			box-shadow 0.2s ease;
	}

	.av01-ribbon-scroll:hover,
	.av01-ribbon-scroll:focus-visible {
		border-color: var(--mj-accent);
		background-color: color-mix(in srgb, var(--mj-accent-soft) 80%, var(--av01-paper));
		color: var(--mj-accent-ink);
		box-shadow: 0 8px 20px rgba(68, 36, 48, 0.18);
	}

	.av01-scroll-bow {
		display: inline-flex;
		transition: transform 0.26s var(--av01-spring);
	}

	.av01-ribbon-scroll:hover .av01-scroll-bow {
		transform: rotate(-8deg) scale(1.12);
	}

	.av01-scroll-arrow {
		display: inline-flex;
		animation: av01ScrollFloat 2s ease-in-out infinite;
	}

	@keyframes av01ScrollFloat {
		0%, 100% { transform: translateY(0); }
		50% { transform: translateY(2.5px); }
	}

	/* 5. 右下角蕾丝糖纸文具托盘 */
	.av01-hero-dock {
		position: absolute;
		right: 22px;
		bottom: 16px;
		z-index: 32;
		display: inline-flex;
		align-items: center;
		gap: 0.32rem;
		padding: 0.32rem 0.5rem 0.32rem 0.64rem;
		border-radius: 11px;
		border: 1.25px dashed var(--av01-stitch);
		background-color: var(--av01-paper);
		background-image: var(--av01-cotton-grain);
		box-shadow: 0 6px 18px rgba(64, 34, 46, 0.16);
	}

	.av01-wp-dots {
		display: inline-flex;
		align-items: center;
		gap: 0.32rem;
	}

	.av01-wp-dot {
		width: 14px;
		height: 14px;
		border-radius: 999px;
		border: 2px solid var(--av01-paper);
		background: var(--dot);
		box-shadow: 0 0 0 1px rgba(64, 42, 48, 0.22);
		cursor: pointer;
		padding: 0;
		transition: transform 0.2s var(--av01-spring), box-shadow 0.16s ease;
	}

	.av01-wp-dot:hover { transform: scale(1.2); }
	.av01-wp-dot.is-active {
		transform: scale(1.22);
		box-shadow: 0 0 0 2px var(--mj-accent);
	}

	.av01-dock-sep {
		width: 1px;
		height: 16px;
		border-left: 1.5px dotted var(--av01-stitch);
		margin: 0 0.12rem;
	}

	.av01-dock-btn {
		--btn-ink: var(--mj-accent-ink);
		--btn-soft: var(--mj-accent-soft);
		display: inline-flex;
		align-items: center;
		gap: 0.26rem;
		height: 1.86rem;
		padding: 0 0.56rem;
		border-radius: 7px;
		border: 1px dashed transparent;
		background-color: transparent;
		color: var(--mj-ink-2);
		font-size: 0.73rem;
		font-weight: 700;
		white-space: nowrap;
		flex-shrink: 0;
		cursor: pointer;
		transition: background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease;
	}

	.av01-dock-btn:hover,
	.av01-dock-btn:focus-visible {
		background-color: color-mix(in srgb, var(--btn-soft) 84%, var(--av01-paper));
		border-color: color-mix(in srgb, var(--mj-accent) 44%, transparent);
		color: var(--btn-ink);
	}

	.av01-dock-btn.is-swap {
		--btn-ink: var(--mj-mint-ink);
		--btn-soft: var(--mj-mint-soft);
		padding: 0 0.64rem;
		background-color: color-mix(in srgb, var(--mj-mint-soft) 64%, var(--av01-paper));
		color: var(--mj-mint-ink);
	}

	.av01-dock-btn.is-swap :global(svg) {
		transition: transform 0.42s var(--av01-ease);
	}

	.av01-dock-btn.is-swap.is-spinning :global(svg) {
		transform: rotate(360deg);
	}

	.av01-dock-btn.is-bag {
		padding: 0 0.7rem;
		background-color: color-mix(in srgb, var(--mj-accent-soft) 64%, var(--av01-paper));
		color: var(--mj-accent-ink);
	}

	.av01-dock-btn.is-bag.is-open {
		border-color: var(--mj-accent);
		background-color: var(--mj-accent-soft);
	}

	/* 贴纸收纳糖纸盒 */
	.av01-hero-tray {
		position: absolute;
		left: 50%;
		bottom: 66px;
		transform: translateX(-50%);
		width: min(800px, calc(100% - 2rem));
		z-index: 48;
		border-radius: 0 0 14px 14px;
		border: 1px solid color-mix(in srgb, var(--av01-lace-stroke) 78%, var(--mj-border-strong));
		border-top: none;
		background-color: var(--av01-paper);
		background-image: var(--av01-cotton-grain);
		box-shadow: var(--av01-shadow-float);
		animation: av01TrayRise 0.22s var(--av01-ease);
	}

	.av01-tray-scallop {
		position: absolute;
		left: -1px;
		right: -1px;
		top: -10px;
		height: 11px;
		background-image: var(--av01-scallop-top);
		background-repeat: repeat-x;
		background-size: 24px 11px;
		pointer-events: none;
	}

	@keyframes av01TrayRise {
		from { opacity: 0; transform: translate(-50%, 10px) scale(0.98); }
		to { opacity: 1; transform: translate(-50%, 0) scale(1); }
	}

	.av01-tray-header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.68rem 0.9rem 0.52rem;
		border-bottom: 1px dashed var(--av01-stitch-muted);
	}

	.av01-tray-tabs {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 0.28rem;
	}

	.av01-tray-tab {
		padding: 0.24rem 0.66rem;
		border-radius: 7px;
		border: 1px dashed transparent;
		background: transparent;
		color: var(--mj-ink-2);
		font-size: 0.72rem;
		font-weight: 700;
		cursor: pointer;
		transition: background-color 0.16s ease, border-color 0.16s ease, color 0.16s ease;
	}

	.av01-tray-tab:hover,
	.av01-tray-tab.is-active {
		background-color: var(--mj-accent-soft);
		border-color: color-mix(in srgb, var(--mj-accent) 44%, transparent);
		color: var(--mj-accent-ink);
	}

	.av01-tray-actions {
		display: inline-flex;
		align-items: center;
		gap: 0.42rem;
		margin-left: auto;
	}

	.av01-tray-random-btn {
		gap: 0.28rem;
		height: 1.82rem;
		padding: 0 0.68rem;
		font-size: 0.72rem;
		font-weight: 700;
		color: var(--mj-accent-ink);
	}

	.av01-tray-close {
		width: 1.82rem;
		height: 1.82rem;
		border-radius: 999px;
	}

	.av01-tray-grid {
		display: flex;
		gap: 0.48rem;
		overflow-x: auto;
		padding: 0.62rem 0.9rem 0.84rem;
	}

	.av01-tray-item {
		flex: 0 0 auto;
		width: 5.1rem;
		padding: 0.46rem 0.34rem 0.4rem;
		border-radius: 10px;
		border: 1px dashed var(--av01-stitch-muted);
		background-color: var(--av01-paper);
		color: var(--mj-ink-2);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.26rem;
		cursor: pointer;
		transition: border-color 0.16s ease, background-color 0.16s ease, color 0.16s ease;
	}

	.av01-tray-item:hover {
		border-color: var(--mj-accent);
		background-color: color-mix(in srgb, var(--mj-accent-soft) 58%, var(--av01-paper));
		color: var(--mj-accent-ink);
	}

	.av01-tray-item img {
		width: 48px;
		height: 48px;
		object-fit: contain;
	}

	.av01-tray-stamp-preview {
		width: 64px;
		height: 54px;
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		pointer-events: none;
	}

	.av01-tray-stamp-preview > :global(*) {
		transform: scale(0.6);
		transform-origin: center;
		flex-shrink: 0;
	}

	.av01-tray-item > span:not(.av01-tray-stamp-preview) {
		font-size: 0.66rem;
		font-weight: 600;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 100%;
	}

	@media (max-width: 1120px) {
		.av01-sticker-item.kind-character { width: 82px !important; }
	}

	@media (max-width: 720px) {
		.av01-grand-hero {
			height: calc(100dvh - var(--mj-nav-h));
			min-height: 510px;
			max-height: 760px;
		}
		.av01-candy-sheet { padding: 1.52rem 1.25rem 1.32rem; }
		.av01-sheet-avatar { width: 60px; height: 60px; }
		.av01-sheet-subtitle { font-size: 0.84rem; margin-bottom: 0.9rem; }
		.av01-candy-tab { padding: 0.22rem 0.62rem; font-size: 0.76rem; }
		.av01-ribbon-charms { gap: 0.56rem; }
		.av01-charm-pennant { width: 2.3rem; height: 2.6rem; }
		.av01-sticker-item.kind-stamp,
		.av01-sticker-item:nth-child(2),
		.av01-sticker-item:nth-child(4),
		.av01-sticker-item:nth-child(6),
		.av01-sticker-item:nth-child(8) { display: none; }
		.av01-sticker-item.kind-character { width: 68px !important; }
		.av01-ribbon-scroll { bottom: 58px; }
		.av01-hero-dock {
			right: 50%;
			transform: translateX(50%);
			bottom: 12px;
			max-width: calc(100vw - 1.2rem);
			gap: 0.22rem;
			padding: 0.26rem 0.38rem 0.26rem 0.44rem;
		}
		.av01-dock-label { display: none; }
		.av01-wp-dot { width: 12px; height: 12px; }
	}
</style>
