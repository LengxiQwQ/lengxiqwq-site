<script lang="ts">
import { onMount } from "svelte";
import SiteStyleSwitcher from "../SiteStyleSwitcher.svelte";
import MacaronIcon from "./MacaronIcon.svelte";
import { playZakkaSfx } from "./zakkaSfx";

interface Props {
	siteTitle: string;
	subtitles: string[];
	siteDescription: string;
	sfxEnabled: boolean;
	onToggleSfx: () => void;
	onOpenSearch: () => void;
	onScrollToDesk: () => void;
}

let {
	siteTitle,
	subtitles,
	siteDescription,
	sfxEnabled,
	onToggleSfx,
	onOpenSearch,
	onScrollToDesk,
}: Props = $props();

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

type StickerKind = "character" | "miku" | "note" | "stamp";

interface HeroSticker {
	id: string;
	label: string;
	kind: StickerKind;
	src?: string;
	noteText?: string;
	noteTape?: "pink" | "mint" | "sky" | "lavender";
	x: number;
	y: number;
	w: number;
	rot: number;
	z: number;
	lines: string[];
	userAdded?: boolean;
}

interface CatalogEntry {
	id: string;
	label: string;
	kind: "character" | "miku";
	src: string;
	lines: string[];
}

const STICKER_CATALOG: CatalogEntry[] = [
	{
		id: "cat-tenchou",
		label: "店长欢迎",
		kind: "character",
		src: "/assets/decor/stickers/tenchou.webp",
		lines: [
			"欢迎来冷汐的杂货铺逛逛~",
			"往下滚一点就能看到文章、项目和小票啦！",
			"点右下角小圆点，还能换不同的大壁纸哦~",
		],
	},
	{
		id: "cat-soda",
		label: "波子汽水",
		kind: "character",
		src: "/assets/decor/stickers/soda.webp",
		lines: [
			"刚冰好的波子汽水，噗嗤一声超解暑！",
			"点导航栏小风铃可以打开手账盖章轻音效哦~",
		],
	},
	{
		id: "cat-coder",
		label: "写码女孩",
		kind: "character",
		src: "/assets/decor/stickers/coder.webp",
		lines: [
			"Bug 修好啦（大概）",
			"Live Photo Box 和 Playlist Out 都摆在下面货架上！",
		],
	},
	{
		id: "cat-music",
		label: "听歌女孩",
		kind: "character",
		src: "/assets/decor/stickers/music.webp",
		lines: [
			"下面的复古卡带机装了 6 首日系宝藏曲目 ♪",
			"也可以直接去茶室和大家一起点歌听！",
		],
	},
	{
		id: "cat-witch",
		label: "抱书魔女",
		kind: "character",
		src: "/assets/decor/stickers/witch.webp",
		lines: [
			"把每一次折腾仔细装订成耐看的手账本。",
			"右下角还藏着一筒今日幸运签，待会记得抽一签！",
		],
	},
	{
		id: "cat-xmas",
		label: "冬夜礼盒",
		kind: "character",
		src: "/assets/decor/stickers/xmas.webp",
		lines: [
			"送你一份刚拆封的杂货铺小礼物！",
			"小票右下角的红泥章点一下真的能盖章哦~",
		],
	},
	{
		id: "cat-miku-peace",
		label: "花环比耶",
		kind: "miku",
		src: "/assets/stickers/miku/miku_花环比耶.webp",
		lines: ["耶！把贴纸拖到壁纸的任何角落都行~", "今天也要开开心心的呀！"],
	},
	{
		id: "cat-miku-pudding",
		label: "吃布丁",
		kind: "miku",
		src: "/assets/stickers/miku/miku_吃布丁.webp",
		lines: [
			"焦糖布丁配下午茶，灵感值 +100%！",
			"去试试连续点站长头像 5 次，有小惊喜！",
		],
	},
	{
		id: "cat-miku-heart",
		label: "抱爱心",
		kind: "miku",
		src: "/assets/stickers/miku/miku_抱爱心.webp",
		lines: [
			"收到一颗热乎乎的草莓爱心！",
			"欢迎去留言板往杂货铺墙上贴张便利贴~",
		],
	},
	{
		id: "cat-miku-cat",
		label: "猫猫招手",
		kind: "miku",
		src: "/assets/stickers/miku/miku_猫猫招手.webp",
		lines: [
			"招招手，路过的小伙伴进来喝杯热茶喵！",
			"下面导航栏滚上去会自动吸顶哦~",
		],
	},
	{
		id: "cat-miku-sakura",
		label: "樱初音害羞",
		kind: "miku",
		src: "/assets/stickers/miku/miku_樱初音害羞.webp",
		lines: ["樱花坡道壁纸和樱初音超配的！", "被你盯着看略微有点害羞……"],
	},
	{
		id: "cat-miku-cheer",
		label: "元气打气",
		kind: "miku",
		src: "/assets/stickers/miku/miku_元气打气.webp",
		lines: ["加油加油！今天的任务一定满分通关！", "干劲满满，出发！"],
	},
	{
		id: "cat-miku-peek",
		label: "猫耳探头",
		kind: "miku",
		src: "/assets/stickers/miku/miku_猫耳探头.webp",
		lines: ["悄悄探头看看你在逛哪一篇手账~", "发现一只宝藏访客！"],
	},
	{
		id: "cat-miku-hat",
		label: "礼帽魔术",
		kind: "miku",
		src: "/assets/stickers/miku/miku_礼帽魔术.webp",
		lines: [
			"噔噔！按 Ctrl+K 可以施展全站瞬移检索魔法！",
			"欢迎光临冷汐的杂货铺~",
		],
	},
	{
		id: "cat-miku-cute",
		label: "我超可爱",
		kind: "miku",
		src: "/assets/stickers/miku/miku_我超可爱.webp",
		lines: ["贴在最显眼的地方啦，超可爱！", "可以随便把我拖到别处哦~"],
	},
	{
		id: "cat-miku-idea",
		label: "灵机一动",
		kind: "miku",
		src: "/assets/stickers/miku/miku_灵机一动.webp",
		lines: ["叮！突然冒出一个好玩的桌面工具点子！", "快记进杂货铺便签本里~"],
	},
	{
		id: "cat-miku-leek",
		label: "偷藏大葱",
		kind: "miku",
		src: "/assets/stickers/miku/miku_偷藏大葱.webp",
		lines: ["嘘，往杂货铺货架偷偷塞一根葱！", "这是镇店幸运物（大概）！"],
	},
	{
		id: "cat-miku-flower",
		label: "蹦跳小花",
		kind: "miku",
		src: "/assets/stickers/miku/miku_蹦跳小花.webp",
		lines: ["蹦蹦跳跳，今天也要开心呀！", "下面相册拍立得里藏着旅途回忆~"],
	},
];

// 全屏大壁纸四周与柜台底沿默认排布（严格留出中央大片壁纸呼吸与扉页区）
function createDefaultHeroStickers(): HeroSticker[] {
	return [
		{
			id: "tenchou",
			label: "店长欢迎",
			kind: "character",
			src: "/assets/decor/stickers/tenchou.webp",
			x: 10.5,
			y: 34,
			w: 118,
			rot: -6,
			z: 18,
			lines: [
				"欢迎来冷汐的杂货铺逛逛~",
				"点我或者把我拖到壁纸任何角落都行！",
				"点右下角贴纸袋，还能往壁纸上多贴几枚贴纸哦~",
			],
		},
		{
			id: "soda",
			label: "波子汽水",
			kind: "character",
			src: "/assets/decor/stickers/soda.webp",
			x: 11,
			y: 78,
			w: 108,
			rot: 4,
			z: 19,
			lines: [
				"要来一瓶刚从冷柜拿出来的波子汽水吗？",
				"下面底部那条导航栏，滚动时会自动吸顶哦~",
			],
		},
		{
			id: "coder",
			label: "写码女孩",
			kind: "character",
			src: "/assets/decor/stickers/coder.webp",
			x: 89.5,
			y: 34,
			w: 118,
			rot: 6,
			z: 20,
			lines: [
				"Bug 修好啦（大概）",
				"Live Photo Box 和 Playlist Out 就摆在下面货架上！",
			],
		},
		{
			id: "music",
			label: "听歌女孩",
			kind: "character",
			src: "/assets/decor/stickers/music.webp",
			x: 88.5,
			y: 74,
			w: 106,
			rot: -5,
			z: 21,
			lines: [
				"下面的复古磁带机里装了 6 首日系歌，按播放键双轮会转哦 ♪",
				"也可以直接点中央按钮推门去茶室听歌！",
			],
		},
		{
			id: "witch",
			label: "抱书魔女",
			kind: "character",
			src: "/assets/decor/stickers/witch.webp",
			x: 21.5,
			y: 83,
			w: 92,
			rot: -3,
			z: 17,
			lines: [
				"右边有杂货铺热敏小票和每日幸运签，别忘了盖个章！",
				"每一篇文章都像摊开的手账内页一样舒服好读。",
			],
		},
		{
			id: "miku-peace",
			label: "初音 · 花环比耶",
			kind: "miku",
			src: "/assets/stickers/miku/miku_花环比耶.webp",
			x: 17.5,
			y: 19,
			w: 64,
			rot: -9,
			z: 15,
			lines: [
				"花环比耶！右上角还能切换回原版流萤主题哦~",
				"试试点右下角贴纸袋，往壁纸上多贴几枚贴纸吧！",
			],
		},
		{
			id: "miku-heart",
			label: "初音 · 抱爱心",
			kind: "miku",
			src: "/assets/stickers/miku/miku_抱爱心.webp",
			x: 82,
			y: 19,
			w: 64,
			rot: 8,
			z: 15,
			lines: [
				"送你一颗大大的草莓爱心！",
				"点右上角小风铃可以开启柔和的杂货铺文具音效哦~",
			],
		},
		{
			id: "miku-pudding",
			label: "初音 · 吃布丁",
			kind: "miku",
			src: "/assets/stickers/miku/miku_吃布丁.webp",
			x: 32,
			y: 86,
			w: 60,
			rot: 6,
			z: 16,
			lines: [
				"焦糖布丁太香啦！连续点站长头像 5 次还有隐藏彩蛋~",
				"贴纸位置会自动帮你记在浏览器里哦！",
			],
		},
		{
			id: "note-open",
			label: "小便签",
			kind: "note",
			noteText: "欢迎随便逛逛~",
			noteTape: "mint",
			x: 23,
			y: 48,
			w: 120,
			rot: -4,
			z: 14,
			lines: [
				"这是一张可以到处拖动的小便签！",
				"有空也欢迎去留言板留张纸条吧~",
			],
		},
		{
			id: "stamp-shop",
			label: "杂货铺邮戳",
			kind: "stamp",
			x: 76.5,
			y: 83,
			w: 76,
			rot: 9,
			z: 14,
			lines: [
				"咚！盖上一个今日到访邮戳~",
				"滚下去还能在右侧热敏小票上亲自盖章哦！",
			],
		},
	];
}

const SAFE_EDGE_SLOTS: Array<{ x: number; y: number }> = [
	{ x: 8.5, y: 24 },
	{ x: 9.5, y: 52 },
	{ x: 10.5, y: 80 },
	{ x: 19, y: 17 },
	{ x: 21, y: 83 },
	{ x: 32, y: 86 },
	{ x: 68, y: 86 },
	{ x: 78, y: 82 },
	{ x: 82, y: 18 },
	{ x: 91, y: 26 },
	{ x: 90.5, y: 52 },
	{ x: 89, y: 78 },
];

const HERO_WP_STORAGE = "lengxi-hero-wallpaper-v2";
const HERO_STICKERS_STORAGE = "lengxi-hero-stickers-v2";

let wpIndex = $state(0);
let prevWpIndex = $state<number | null>(null);
let wpFadeTimer: ReturnType<typeof setTimeout> | null = null;
let heroVisible = $state(true);
let stickers = $state<HeroSticker[]>(createDefaultHeroStickers());
let trayOpen = $state(false);
let trayTab = $state<"miku" | "character">("miku");
let topZ = $state(26);
let isShuffling = $state(false);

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

// 根据当前激活气泡自动查找对应贴纸，渲染在独立顶层防歪斜防裁切
const activeBubbleSticker = $derived(
	activeBubble
		? (stickers.find((s) => s.id === activeBubble?.stickerId) ?? null)
		: null,
);

// 鼠标视差 rAF 节流（直写 CSS 变量，零 Svelte 状态重算）
let parallaxRaf = 0;
let pendingPx = 0;
let pendingPy = 0;

// 拖拽状态
let stageEl: HTMLElement | null = $state(null);
let draggingId = $state<string | null>(null);
let dragPointerId: number | null = null;
let dragStartClientX = 0;
let dragStartClientY = 0;
let dragStartPctX = 0;
let dragStartPctY = 0;
let dragMoved = false;

// 打字机副标题
let typedSubtitle = $state("");

const todayStamp = (() => {
	const d = new Date();
	return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
})();

const filteredCatalog = $derived(
	STICKER_CATALOG.filter((item) => item.kind === trayTab),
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
	const rect = stageEl.getBoundingClientRect();
	pendingPx = ((e.clientX - rect.left) / rect.width - 0.5) * 12;
	pendingPy = ((e.clientY - rect.top) / rect.height - 0.5) * 10;
	if (!parallaxRaf) {
		parallaxRaf = requestAnimationFrame(() => {
			parallaxRaf = 0;
			applyParallaxVars(pendingPx, pendingPy);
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

function addStickerFromCatalog(entry: CatalogEntry) {
	const slot =
		SAFE_EDGE_SLOTS[Math.floor(Math.random() * SAFE_EDGE_SLOTS.length)];
	topZ += 1;
	const newItem: HeroSticker = {
		id: `${entry.id}-${Date.now()}`,
		label: entry.label,
		kind: entry.kind,
		src: entry.src,
		x: Math.max(
			7,
			Math.min(93, Number((slot.x + (Math.random() - 0.5) * 6).toFixed(1))),
		),
		y: Math.max(
			14,
			Math.min(86, Number((slot.y + (Math.random() - 0.5) * 6).toFixed(1))),
		),
		w: entry.kind === "character" ? 104 : 64,
		rot: Math.round((Math.random() - 0.5) * 16),
		z: topZ,
		lines: entry.lines,
		userAdded: true,
	};
	stickers = [...stickers, newItem];
	saveStickersToStorage();
	showBubble(newItem);
}

function removeUserSticker(id: string) {
	if (activeBubble?.stickerId === id) activeBubble = null;
	stickers = stickers.filter((s) => s.id !== id);
	playZakkaSfx("paper");
	saveStickersToStorage();
}

onMount(() => {
	// 恢复壁纸与贴纸布局记忆
	try {
		const savedWp = localStorage.getItem(HERO_WP_STORAGE);
		if (savedWp) {
			const idx = HERO_WALLPAPERS.findIndex((w) => w.id === savedWp);
			if (idx >= 0) wpIndex = idx;
		}
		const savedStickers = localStorage.getItem(HERO_STICKERS_STORAGE);
		if (savedStickers) {
			const parsed = JSON.parse(savedStickers) as HeroSticker[];
			if (Array.isArray(parsed) && parsed.length >= 4) {
				stickers = parsed;
				topZ = Math.max(26, ...parsed.map((s) => s.z || 14)) + 1;
			}
		}
	} catch {}

	// 打字机副标题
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

	// 滚出首屏时自动暂停花瓣动画与鼠标视差，节省 GPU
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

	timer = setTimeout(step, 2400);

	// 点击空白处或按 Esc 自动收起对话气泡与贴纸袋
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
	aria-label="冷汐的杂货铺全景大壁纸橱窗"
	bind:this={stageEl}
	onpointermove={handleStagePointerMove}
	onpointerleave={handleStagePointerLeave}
>
	<!-- 1. 全宽按需挂载高清大壁纸层（最多同时仅渲染当前与切出 2 张，避免 5 张大图占满显存） -->
	<div class="mj-hero-bg-layer" aria-hidden="true">
		{#each HERO_WALLPAPERS as wp, idx (wp.id)}
			{#if idx === wpIndex || idx === prevWpIndex}
				<img
					src={wp.src}
					alt=""
					class="mj-hero-wallpaper"
					class:is-active={idx === wpIndex}
					style={`object-position:${wp.position || "center"}`}
					decoding="async"
				/>
			{/if}
		{/each}
	</div>

	<!-- 轻柔氛围暖光暗角（绝不糊死原画，仅提升边缘景深与可读性） -->
	<div class="mj-hero-atmosphere" aria-hidden="true"></div>

	<!-- 缓慢飘落的柔光花瓣微粒子（滚离首屏自动暂停） -->
	<div class="mj-petals-layer" class:is-paused={!heroVisible} aria-hidden="true">
		{#each PETALS as p (p.id)}
			<span
				class="mj-petal"
				style={`left:${p.left}; width:${p.size}; height:${p.size}; --delay:${p.delay}; --dur:${p.dur}; --drift:${p.drift};`}
			></span>
		{/each}
	</div>

	<!-- 2. 右上角极简工具（音效开关与主题切换直达） -->
	<div class="mj-sky-bar">
		<div class="mj-sky-tools">
			<button
				type="button"
				class="mj-sky-pill"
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

	<!-- 3. 中央半透硫酸纸手工扉页展示区 -->
	<div class="mj-hero-center-wrap">
		<div class="mj-vellum-plaque">
			<span class="mj-tape mj-tape-pink mj-vellum-tape-l" aria-hidden="true"></span>
			<span class="mj-tape mj-tape-mint mj-vellum-tape-r" aria-hidden="true"></span>
			<span class="mj-corner-mark tl" aria-hidden="true"></span>
			<span class="mj-corner-mark tr" aria-hidden="true"></span>
			<span class="mj-corner-mark bl" aria-hidden="true"></span>
			<span class="mj-corner-mark br" aria-hidden="true"></span>

			<h1 class="mj-grand-title">{siteTitle}</h1>

			<p class="mj-grand-typewriter" aria-live="polite">
				<span>{typedSubtitle}</span>
				<span class="mj-caret" aria-hidden="true"></span>
			</p>

			<p class="mj-grand-desc">{siteDescription}</p>

			<div class="mj-grand-actions">
				<a href="/chat/" class="mj-hero-btn is-primary" onclick={() => playZakkaSfx("chime")}>
					<MacaronIcon name="tea" size={15} />
					<span>互联茶室</span>
				</a>
				<a href="/projects/" class="mj-hero-btn is-mint" onclick={() => playZakkaSfx("paper")}>
					<MacaronIcon name="rocket" size={15} />
					<span>自制项目</span>
				</a>
				<button type="button" class="mj-hero-btn is-vellum" onclick={onOpenSearch}>
					<MacaronIcon name="search" size={15} />
					<span>搜全站</span>
				</button>
			</div>
		</div>
	</div>

	<!-- 4. 全屏边缘与底沿可拖拽模切贴纸层 -->
	<div class="mj-hero-stickers">
		{#each stickers as item (item.id)}
			{@const isDragging = draggingId === item.id}
			{@const talking = activeBubble?.stickerId === item.id}
			<div
				class="mj-sticker-item"
				class:is-dragging={isDragging}
				class:is-talking={talking}
				class:kind-character={item.kind === "character"}
				class:kind-miku={item.kind === "miku"}
				class:kind-note={item.kind === "note"}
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
					<img src={item.src} alt={item.label} class="mj-char-img" decoding="async" draggable="false" />
				{:else if item.kind === "miku" && item.src}
					<div class="mj-miku-diecut">
						<img src={item.src} alt={item.label} decoding="async" draggable="false" />
					</div>
				{:else if item.kind === "note"}
					<div class="mj-hero-sticky">
						<span class={`mj-mini-tape mj-tape-${item.noteTape || "mint"}`} aria-hidden="true"></span>
						<span>{item.noteText}</span>
					</div>
				{:else if item.kind === "stamp"}
					<div class="mj-postal-stamp" aria-hidden="true">
						<span class="mj-stamp-top">冷汐杂货铺</span>
						<span class="mj-stamp-date mj-tabular">{todayStamp}</span>
						<span class="mj-stamp-bot">到此一游</span>
					</div>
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

		<!-- 点击贴纸时的柔光星芒爆裂微粒子 -->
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

	<!-- 独立顶层对话气泡（不随贴纸歪斜、不受贴纸层 z-index 锁死且自动避让四周边界） -->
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

	<!-- 5. 底部中央向下浏览引导 + 右下角极简壁纸胶片条与贴纸袋 -->
	<button type="button" class="mj-scroll-cue" onclick={onScrollToDesk}>
		<span>向下浏览</span>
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

		<button type="button" class="mj-dock-btn" aria-label="打乱贴纸" title="打乱贴纸" onclick={shuffleStickers}>
			<MacaronIcon name="sparkle" size={13} />
		</button>
		<button type="button" class="mj-dock-btn" aria-label="贴纸归位" title="贴纸归位" onclick={resetStickers}>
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

	<!-- 贴纸手账袋抽屉（即时往全屏大壁纸上贴新贴纸） -->
	{#if trayOpen}
		<div class="mj-hero-tray" role="dialog" aria-label="杂货铺贴纸手账袋">
			<div class="mj-tray-header">
				<div class="mj-tray-tabs">
					<button
						type="button"
						class="mj-tray-tab"
						class:is-active={trayTab === "miku"}
						onclick={() => (trayTab = "miku")}
					>
						软萌初音 ({STICKER_CATALOG.filter((c) => c.kind === "miku").length})
					</button>
					<button
						type="button"
						class="mj-tray-tab"
						class:is-active={trayTab === "character"}
						onclick={() => (trayTab = "character")}
					>
						杂货铺店员 ({STICKER_CATALOG.filter((c) => c.kind === "character").length})
					</button>
				</div>
				<span class="mj-tray-tip">点选即可往大壁纸上新贴一枚贴纸，支持任意拖拽</span>
				<button
					type="button"
					class="mj-tray-close"
					aria-label="收起贴纸袋"
					onclick={() => (trayOpen = false)}
				>
					<MacaronIcon name="close" size={14} />
				</button>
			</div>
			<div class="mj-tray-grid">
				{#each filteredCatalog as entry (entry.id)}
					<button
						type="button"
						class="mj-tray-item"
						onclick={() => addStickerFromCatalog(entry)}
					>
						<img src={entry.src} alt={entry.label} loading="lazy" />
						<span>{entry.label}</span>
					</button>
				{/each}
			</div>
		</div>
	{/if}
</section>

<style>
	.mj-grand-hero {
		position: relative;
		width: 100%;
		height: calc(100dvh - var(--mj-nav-h));
		min-height: 540px;
		max-height: 920px;
		overflow: hidden;
		contain: layout style paint;
		display: flex;
		align-items: center;
		justify-content: center;
		background: var(--mj-bg);
		user-select: none;
	}

	/* 1. 全宽大壁纸按需淡入层 */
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

	/* 极克制的画册暖光暗角，保真壁纸透亮高级感 */
	.mj-hero-atmosphere {
		position: absolute;
		inset: 0;
		z-index: 1;
		pointer-events: none;
		background:
			linear-gradient(
				180deg,
				rgba(42, 30, 34, 0.16) 0%,
				rgba(255, 250, 244, 0.04) 26%,
				rgba(255, 250, 244, 0.05) 74%,
				rgba(42, 30, 34, 0.24) 100%
			),
			radial-gradient(ellipse 68% 68% at 50% 48%, transparent 45%, rgba(46, 33, 36, 0.14) 100%);
	}

	:global(html.dark) .mj-hero-atmosphere {
		background:
			linear-gradient(
				180deg,
				rgba(18, 14, 24, 0.42) 0%,
				rgba(18, 14, 24, 0.18) 32%,
				rgba(18, 14, 24, 0.22) 72%,
				rgba(18, 14, 24, 0.56) 100%
			),
			radial-gradient(ellipse 68% 68% at 50% 48%, transparent 35%, rgba(16, 12, 22, 0.36) 100%);
	}

	/* 慢速飘落花瓣粒子 */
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
		background: radial-gradient(circle at 30% 30%, #fff8fa 0%, rgba(255, 211, 224, 0.85) 70%);
		box-shadow: 0 0 8px rgba(255, 232, 240, 0.55);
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

	/* 2. 右上角极简工具（高于贴纸袋抽屉，确保主题切换面板不被反盖） */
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
		gap: 0.45rem;
	}

	.mj-sky-pill {
		display: inline-flex;
		align-items: center;
		gap: 0.36rem;
		height: 2.25rem;
		padding: 0 0.76rem;
		border-radius: 999px;
		border: 1px solid rgba(255, 253, 248, 0.82);
		background: rgba(255, 252, 246, 0.93);
		color: #382e2b;
		font-size: 0.78rem;
		font-weight: 600;
		cursor: pointer;
		box-shadow: 0 4px 14px rgba(48, 34, 30, 0.12);
		transition: transform 0.16s ease, background-color 0.16s ease, border-color 0.16s ease;
	}

	:global(html.dark) .mj-sky-pill {
		background: rgba(34, 28, 42, 0.9);
		border-color: rgba(255, 255, 255, 0.16);
		color: #f4ebe4;
	}

	.mj-sky-pill:hover {
		transform: translateY(-1px);
		border-color: var(--mj-accent);
	}

	.mj-sky-pill:hover :global(svg) {
		animation: mjBellRing 0.55s ease;
	}

	.mj-sky-pill.is-on {
		background: var(--mj-mint-soft);
		border-color: var(--mj-mint);
		color: var(--mj-mint-ink);
	}

	/* 3. 中央半透硫酸纸手工扉页展示区 */
	.mj-hero-center-wrap {
		position: relative;
		z-index: 12;
		width: 100%;
		max-width: 576px;
		padding: 0 1.2rem;
	}

	.mj-vellum-plaque {
		position: relative;
		padding: 2rem 2.25rem 1.85rem;
		border-radius: 14px;
		border: 1.5px solid rgba(255, 253, 248, 0.84);
		background: rgba(255, 252, 246, 0.88);
		backdrop-filter: blur(5px);
		box-shadow:
			0 18px 44px -18px rgba(42, 28, 26, 0.3),
			inset 0 0 0 6px rgba(255, 253, 248, 0.35),
			inset 0 0 0 7px rgba(196, 173, 148, 0.35);
		text-align: center;
		user-select: text;
	}

	:global(html.dark) .mj-vellum-plaque {
		background: rgba(32, 26, 40, 0.8);
		border-color: rgba(244, 232, 238, 0.18);
		box-shadow:
			0 24px 58px -16px rgba(6, 3, 12, 0.68),
			inset 0 0 0 6px rgba(255, 255, 255, 0.03),
			inset 0 0 0 7px rgba(210, 184, 198, 0.14);
	}

	.mj-vellum-tape-l {
		top: -11px;
		left: 26px;
		width: 78px;
		height: 21px;
		transform: rotate(-11deg);
	}

	.mj-vellum-tape-r {
		top: -10px;
		right: 26px;
		width: 76px;
		height: 21px;
		transform: rotate(10deg);
	}

	/* 印刷角标细线 */
	.mj-corner-mark {
		position: absolute;
		width: 12px;
		height: 12px;
		border-color: var(--mj-border-strong);
		border-style: solid;
		border-width: 0;
		opacity: 0.78;
		pointer-events: none;
	}

	.mj-corner-mark.tl { top: 12px; left: 12px; border-top-width: 1.5px; border-left-width: 1.5px; }
	.mj-corner-mark.tr { top: 12px; right: 12px; border-top-width: 1.5px; border-right-width: 1.5px; }
	.mj-corner-mark.bl { bottom: 12px; left: 12px; border-bottom-width: 1.5px; border-left-width: 1.5px; }
	.mj-corner-mark.br { bottom: 12px; right: 12px; border-bottom-width: 1.5px; border-right-width: 1.5px; }

	.mj-grand-title {
		margin: 0 0 0.6rem;
		font-family: var(--mj-font-display);
		font-size: clamp(2rem, 3.6vw, 2.75rem);
		font-weight: 700;
		letter-spacing: 0.04em;
		color: var(--mj-ink);
		line-height: 1.2;
	}

	.mj-grand-typewriter {
		margin: 0 0 0.85rem;
		min-height: 1.75rem;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 2px;
		padding: 0.24rem 0.9rem;
		border-radius: 999px;
		background: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
		font-size: 0.9rem;
		font-weight: 600;
	}

	.mj-caret {
		display: inline-block;
		width: 2px;
		height: 0.92em;
		border-radius: 2px;
		background: var(--mj-accent);
		animation: mjHeroBlink 1s steps(1) infinite;
	}

	@keyframes mjHeroBlink {
		0%, 49% { opacity: 1; }
		50%, 100% { opacity: 0; }
	}

	.mj-grand-desc {
		margin: 0 auto 1.25rem;
		max-width: 42ch;
		font-size: 0.92rem;
		line-height: 1.75;
		color: var(--mj-ink-2);
	}

	.mj-grand-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: 0.55rem;
	}

	.mj-hero-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.42rem;
		height: 2.5rem;
		padding: 0 1.1rem;
		border-radius: 999px;
		border: 1.5px solid transparent;
		font-size: 0.86rem;
		font-weight: 700;
		text-decoration: none;
		white-space: nowrap;
		cursor: pointer;
		transition:
			transform 0.18s cubic-bezier(0.22, 1, 0.36, 1),
			box-shadow 0.18s ease,
			background-color 0.18s ease;
	}

	.mj-hero-btn:hover {
		transform: translateY(-2px);
		box-shadow: var(--mj-shadow-paper);
	}

	.mj-hero-btn :global(svg) {
		transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-hero-btn:hover :global(svg) {
		transform: scale(1.12) rotate(-6deg);
	}

	.mj-hero-btn:active {
		transform: translateY(0) scale(0.97);
	}

	.mj-hero-btn.is-primary {
		background: var(--mj-accent-solid);
		color: var(--mj-on-accent);
	}

	.mj-hero-btn.is-mint {
		background: var(--mj-mint-soft);
		color: var(--mj-mint-ink);
		border-color: color-mix(in srgb, var(--mj-mint) 40%, transparent);
	}

	.mj-hero-btn.is-vellum {
		background: var(--mj-paper);
		color: var(--mj-ink);
		border-color: var(--mj-border-strong);
	}

	/* 4. 全屏自由拖拽模切贴纸层 */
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
		transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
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

	.mj-miku-diecut {
		padding: 5px;
		border-radius: 16px;
		background: #fffdf9;
		border: 1px solid rgba(215, 198, 182, 0.78);
		box-shadow:
			0 6px 14px -4px rgba(56, 38, 30, 0.26),
			0 1px 2px rgba(56, 38, 30, 0.14);
	}

	.mj-miku-diecut img {
		display: block;
		width: 100%;
		aspect-ratio: 1 / 1;
		border-radius: 11px;
		object-fit: cover;
		pointer-events: none;
	}

	.mj-hero-sticky {
		position: relative;
		padding: 0.65rem 0.72rem 0.6rem;
		border-radius: 4px 4px 12px 4px;
		background: var(--mj-lemon-note);
		border: 1px solid color-mix(in srgb, var(--mj-lemon) 58%, var(--mj-border));
		box-shadow: 0 6px 14px -6px rgba(72, 50, 24, 0.22);
		text-align: center;
		font-family: var(--mj-font-display);
		font-size: 0.76rem;
		font-weight: 700;
		color: var(--mj-lemon-ink);
	}

	.mj-mini-tape {
		position: absolute;
		top: -9px;
		left: 50%;
		transform: translateX(-50%) rotate(-3deg);
		width: 48px;
		height: 15px;
		opacity: 0.9;
	}

	.mj-postal-stamp {
		width: 76px;
		height: 76px;
		border-radius: 999px;
		border: 2px dashed color-mix(in srgb, var(--mj-seal) 78%, transparent);
		background: color-mix(in srgb, var(--mj-paper) 84%, var(--mj-pink-soft));
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 2px;
		color: var(--mj-seal-ink);
		box-shadow:
			inset 0 0 0 3px var(--mj-paper),
			0 5px 14px -4px rgba(56, 36, 30, 0.25);
	}

	.mj-stamp-top,
	.mj-stamp-bot {
		font-family: var(--mj-font-display);
		font-size: 0.62rem;
		font-weight: 700;
		letter-spacing: 0.04em;
	}

	.mj-stamp-date {
		font-family: var(--mj-font-mono);
		font-size: 0.58rem;
		font-weight: 700;
		padding: 1px 4px;
		border-top: 1px solid color-mix(in srgb, var(--mj-seal) 48%, transparent);
		border-bottom: 1px solid color-mix(in srgb, var(--mj-seal) 48%, transparent);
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
		max-width: min(14.5rem, calc(100vw - 2.5rem));
		padding: 0.52rem 0.78rem;
		border-radius: 14px;
		border: 1.5px solid var(--mj-accent);
		background: var(--mj-paper);
		color: var(--mj-ink);
		font-size: 0.78rem;
		line-height: 1.48;
		box-shadow: var(--mj-shadow-float);
		display: flex;
		flex-direction: column;
		gap: 0.14rem;
		pointer-events: none;
		animation: mjSpeechPop 0.2s cubic-bezier(0.22, 1, 0.36, 1);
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

	/* 点击贴纸星芒粒子 */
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

	/* 5. 底部中央下滑提示 + 右下角极简工具组 */
	.mj-scroll-cue {
		position: absolute;
		bottom: 16px;
		left: 50%;
		transform: translateX(-50%);
		z-index: 28;
		display: inline-flex;
		align-items: center;
		gap: 0.42rem;
		padding: 0.36rem 0.9rem;
		border-radius: 999px;
		border: 1px solid rgba(255, 253, 248, 0.85);
		background: rgba(255, 252, 246, 0.93);
		color: #382e2b;
		font-size: 0.75rem;
		font-weight: 700;
		cursor: pointer;
		box-shadow: 0 4px 14px rgba(42, 28, 24, 0.14);
		transition: transform 0.18s ease, background-color 0.18s ease;
	}

	:global(html.dark) .mj-scroll-cue {
		background: rgba(34, 28, 42, 0.9);
		border-color: rgba(255, 255, 255, 0.16);
		color: #f4ebe4;
	}

	.mj-scroll-cue:hover {
		transform: translate(-50%, -2px);
		border-color: var(--mj-accent);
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
		gap: 0.34rem;
		padding: 0.32rem 0.48rem 0.32rem 0.56rem;
		border-radius: 999px;
		border: 1px solid rgba(255, 253, 248, 0.85);
		background: rgba(255, 252, 246, 0.94);
		box-shadow: 0 6px 18px rgba(42, 28, 24, 0.14);
	}

	:global(html.dark) .mj-hero-dock {
		background: rgba(34, 28, 42, 0.92);
		border-color: rgba(255, 255, 255, 0.16);
	}

	.mj-wp-dots {
		display: inline-flex;
		align-items: center;
		gap: 0.32rem;
	}

	.mj-wp-dot {
		width: 15px;
		height: 15px;
		border-radius: 999px;
		border: 2px solid rgba(255, 253, 248, 0.92);
		background: var(--dot);
		box-shadow: 0 0 0 1px rgba(56, 46, 43, 0.18);
		cursor: pointer;
		padding: 0;
		transition: transform 0.16s ease, box-shadow 0.16s ease;
	}

	.mj-wp-dot:hover {
		transform: scale(1.18);
	}

	.mj-wp-dot.is-active {
		transform: scale(1.22);
		box-shadow: 0 0 0 2px var(--mj-accent);
	}

	.mj-dock-sep {
		width: 1px;
		height: 16px;
		background: var(--mj-border-strong);
		margin: 0 0.12rem;
	}

	.mj-dock-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.28rem;
		height: 1.8rem;
		padding: 0 0.48rem;
		border-radius: 999px;
		border: 1px solid transparent;
		background: transparent;
		color: var(--mj-ink-2);
		font-size: 0.74rem;
		font-weight: 700;
		white-space: nowrap;
		flex-shrink: 0;
		cursor: pointer;
		transition: background-color 0.15s ease, color 0.15s ease;
	}

	.mj-dock-btn:hover {
		background: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
	}

	.mj-dock-btn.is-bag {
		padding: 0 0.65rem;
		background: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
	}

	.mj-dock-btn.is-bag.is-open {
		background: var(--mj-accent-solid);
		color: var(--mj-on-accent);
	}

	/* 贴纸手账袋抽屉 */
	.mj-hero-tray {
		position: absolute;
		left: 50%;
		bottom: 62px;
		transform: translateX(-50%);
		width: min(760px, calc(100% - 2rem));
		z-index: 48;
		padding: 0.8rem 0.95rem;
		border-radius: 16px;
		border: 1.5px solid var(--mj-border-strong);
		background: color-mix(in srgb, var(--mj-paper) 97%, transparent);
		box-shadow: var(--mj-shadow-float);
		animation: mjTrayRise 0.2s cubic-bezier(0.22, 1, 0.36, 1);
	}

	@keyframes mjTrayRise {
		from { opacity: 0; transform: translate(-50%, 10px); }
		to { opacity: 1; transform: translate(-50%, 0); }
	}

	.mj-tray-header {
		display: flex;
		align-items: center;
		gap: 0.65rem;
		margin-bottom: 0.6rem;
	}

	.mj-tray-tabs {
		display: inline-flex;
		gap: 0.28rem;
		padding: 0.2rem;
		border-radius: 999px;
		background: var(--mj-paper-inset);
	}

	.mj-tray-tab {
		padding: 0.22rem 0.7rem;
		border-radius: 999px;
		border: none;
		background: transparent;
		color: var(--mj-ink-2);
		font-size: 0.74rem;
		font-weight: 700;
		cursor: pointer;
	}

	.mj-tray-tab.is-active {
		background: var(--mj-paper);
		color: var(--mj-accent-ink);
		box-shadow: var(--mj-shadow-sm);
	}

	.mj-tray-tip {
		font-size: 0.72rem;
		color: var(--mj-ink-3);
		margin-left: auto;
	}

	.mj-tray-close {
		width: 1.7rem;
		height: 1.7rem;
		border-radius: 999px;
		border: 1px solid var(--mj-border);
		background: var(--mj-paper);
		color: var(--mj-ink-2);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
	}

	.mj-tray-grid {
		display: flex;
		gap: 0.5rem;
		overflow-x: auto;
		padding-bottom: 0.25rem;
	}

	.mj-tray-item {
		flex: 0 0 auto;
		width: 4.65rem;
		padding: 0.42rem 0.35rem;
		border-radius: 12px;
		border: 1px solid var(--mj-border);
		background: var(--mj-paper-warm);
		color: var(--mj-ink-2);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.28rem;
		cursor: pointer;
		transition: transform 0.15s ease, border-color 0.15s ease, background-color 0.15s ease;
	}

	.mj-tray-item:hover {
		transform: translateY(-2px);
		border-color: var(--mj-accent);
		background: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
	}

	.mj-tray-item img {
		width: 44px;
		height: 44px;
		object-fit: contain;
		border-radius: 8px;
	}

	.mj-tray-item span {
		font-size: 0.67rem;
		font-weight: 600;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 100%;
	}

	/* 响应式适配 */
	@media (max-width: 1120px) {
		.mj-sticker-item.kind-character {
			width: 88px !important;
		}
		.mj-sticker-item.kind-miku {
			width: 54px !important;
		}
		.mj-sticker-item.kind-note {
			display: none;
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
		.mj-vellum-plaque {
			padding: 1.45rem 1.2rem 1.3rem;
		}
		.mj-grand-desc {
			font-size: 0.84rem;
			display: -webkit-box;
			-webkit-line-clamp: 3;
			-webkit-box-orient: vertical;
			overflow: hidden;
		}
		.mj-hero-btn {
			height: 2.25rem;
			padding: 0 0.88rem;
			font-size: 0.8rem;
		}
		.mj-sticker-item.kind-stamp,
		.mj-sticker-item:nth-child(5),
		.mj-sticker-item:nth-child(8) {
			display: none;
		}
		.mj-sticker-item.kind-character {
			width: 68px !important;
		}
		.mj-sticker-item.kind-miku {
			width: 48px !important;
		}
		.mj-scroll-cue {
			bottom: 58px;
		}
		.mj-hero-dock {
			right: 50%;
			transform: translateX(50%);
			bottom: 12px;
			max-width: calc(100vw - 1.2rem);
			gap: 0.24rem;
			padding: 0.28rem 0.42rem 0.28rem 0.48rem;
		}
		.mj-wp-dot {
			width: 13px;
			height: 13px;
		}
		.mj-tray-tip {
			display: none;
		}
	}
</style>
