<script lang="ts">
import { onMount } from "svelte";
import type { CommentConfig } from "@/types/commentConfig";
import { getWorkerApiUrl } from "@/utils/api-config";
import { getDiceBearGlassAvatar } from "@/utils/avatar-utils";
import { formatRelativeTime } from "@/utils/date-utils";
import {
	fetchRecentComments,
	type RecentCommentEntry,
} from "@/utils/recent-comments-adapter";
import MacaronIcon from "./MacaronIcon.svelte";
import type {
	MacaronAlbumPreview,
	MacaronDynamicItem,
	MacaronFriendItem,
	MacaronStatsData,
	MacaronTrack,
} from "./types";
import { playZakkaSfx } from "./zakkaSfx";

interface Props {
	dynamics: MacaronDynamicItem[];
	friends: MacaronFriendItem[];
	albums: MacaronAlbumPreview[];
	stats: MacaronStatsData;
	commentConfig: CommentConfig;
	authorName: string;
	playlist: MacaronTrack[];
	onSelectTrack: (idx: number) => void;
	onToast: (msg: string) => void;
}

let {
	dynamics,
	friends,
	albums,
	stats,
	commentConfig,
	authorName,
	playlist,
	onSelectTrack,
	onToast,
}: Props = $props();

// 1. 热敏小票互动盖章 & 随机杂货铺赠品彩蛋
const ZAKKA_GIFTS = [
	"冰镇波子汽水 ×1",
	"草莓奶油布丁 ×1",
	"无 Bug 护身符 ×1",
	"热腾腾小笼包 ×1",
	"蕾丝和纸胶带 ×1",
	"糖纸贴纸礼袋 ×1",
	"手冲伯爵热茶 ×1",
];

let giftIndex = $state(0);
let todayVisitors = $state<number | null>(null);
let todayPageviews = $state<number | null>(null);
let visitorsLoading = $state(true);
let stampAnimKey = $state(0);
let hasManualStamp = $state(false);

// 2. 杂货铺每日幸运签袋（Omikuji）
interface OmikujiEntry {
	rank: string;
	tone: "pink" | "mint" | "lemon" | "lavender";
	poem: string;
	good: string;
	avoid: string;
	trackIdx: number;
}

const OMIKUJI_POOL: OmikujiEntry[] = [
	{
		rank: "大吉",
		tone: "pink",
		poem: "晴风拂过杂货铺门帘，今日灵感如波子汽水般咕噜冒泡。",
		good: "写新功能 · 逛独立博客",
		avoid: "忘记 Ctrl+S",
		trackIdx: 0,
	},
	{
		rank: "超吉",
		tone: "lemon",
		poem: "推门便逢好天气，折腾已久的小难题今天会迎刃而解！",
		good: "打包发布 · 奖励草莓布丁",
		avoid: "过度重构",
		trackIdx: 1,
	},
	{
		rank: "中吉",
		tone: "mint",
		poem: "午后热茶与轻音乐相伴，慢慢来反而比着急走得更远。",
		good: "茶室听歌 · 整理书签",
		avoid: "熬夜调样式",
		trackIdx: 2,
	},
	{
		rank: "微甜吉",
		tone: "lavender",
		poem: "生活里藏着一颗草莓糖，仔细翻找就能遇见温柔小确幸。",
		good: "给友邻留言 · 拍张照片",
		avoid: "空腹写代码",
		trackIdx: 3,
	},
	{
		rank: "大吉",
		tone: "mint",
		poem: "微风与猫耳同时上线，今天的每一次提交都会一路绿灯。",
		good: "尝试新点子 · 喝杯奶茶",
		avoid: "不备份就删库",
		trackIdx: 4,
	},
	{
		rank: "小吉",
		tone: "pink",
		poem: "把今天的心情折进糖纸手账页，哪怕平淡也值得被认真收藏。",
		good: "听吉他弹唱 · 早睡半小时",
		avoid: "内耗纠结",
		trackIdx: 5,
	},
];

let shakingOmikuji = $state(false);
let currentOmikuji = $state<OmikujiEntry | null>(null);
let omikujiTimer: ReturnType<typeof setTimeout> | null = null;

// 3. Waline 真实留言
let comments = $state<RecentCommentEntry[]>([]);
let commentsLoading = $state(true);
let commentsError = $state(false);

// 4. 友情链接随机抽选 8 位
const FRIEND_SHOWCASE_LIMIT = 8;
let shuffledFriends = $state<MacaronFriendItem[] | null>(null);
const visibleFriends = $derived(
	shuffledFriends ?? friends.slice(0, FRIEND_SHOWCASE_LIMIT),
);

function pickRandomFriends(pool: MacaronFriendItem[]): MacaronFriendItem[] {
	const copy = [...pool];
	for (let i = copy.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[copy[i], copy[j]] = [copy[j], copy[i]];
	}
	return copy.slice(0, FRIEND_SHOWCASE_LIMIT);
}

function shuffleFriends() {
	playZakkaSfx("paper");
	shuffledFriends = pickRandomFriends(friends);
}

const todayKey = (() => {
	const d = new Date();
	return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
})();

const receiptSerial = $derived(
	`${(stats.siteStartDate || "2026-09-19").replace(/-/g, "")}-${String(stats.postCount).padStart(4, "0")}-${stats.totalWords}`,
);

const runningDays = $derived.by(() => {
	const start = new Date(stats.siteStartDate || "2026-09-19");
	const now = new Date();
	const diff = Math.floor(
		(now.getTime() - start.getTime()) / (1000 * 60 * 60 * 24),
	);
	return Math.max(1, diff + 1);
});

const formattedTotalWords = $derived.by(() => {
	if (stats.totalWords >= 1000) {
		return `${(stats.totalWords / 1000).toFixed(1)}k 字`;
	}
	return `${stats.totalWords} 字`;
});

function handleReceiptStamp() {
	hasManualStamp = true;
	stampAnimKey = Date.now();
	playZakkaSfx("stamp");
	if (todayVisitors !== null) {
		const pvTip =
			todayPageviews !== null ? `（共 ${todayPageviews} 次浏览）` : "";
		onToast(
			`咚！今日已有 ${todayVisitors} 位小伙伴逛过杂货铺${pvTip}，欢迎常来坐坐 OωO`,
		);
	} else {
		onToast("咚！欢迎来逛冷汐的杂货铺 OωO");
	}
}

function reprintGift() {
	giftIndex = (giftIndex + 1) % ZAKKA_GIFTS.length;
	playZakkaSfx("paper");
}

function drawOmikuji() {
	if (shakingOmikuji) return;
	shakingOmikuji = true;
	playZakkaSfx("shake");
	if (omikujiTimer) clearTimeout(omikujiTimer);
	omikujiTimer = setTimeout(() => {
		const nextIdx = Math.floor(Math.random() * OMIKUJI_POOL.length);
		currentOmikuji = OMIKUJI_POOL[nextIdx];
		shakingOmikuji = false;
		omikujiTimer = null;
		playZakkaSfx("chime");
	}, 460);
}

function extractSourceLabel(rawUrl: string): string {
	if (!rawUrl) return "文章";
	let path = rawUrl;
	try {
		if (rawUrl.startsWith("http")) path = new URL(rawUrl).pathname;
	} catch {}
	if (path.startsWith("/guestbook")) return "留言";
	if (path.startsWith("/dynamic")) return "动态";
	if (path.startsWith("/friends")) return "友链";
	if (path.startsWith("/projects")) return "项目";
	if (path.startsWith("/gallery")) return "相册";
	if (path.startsWith("/about")) return "关于";
	return "文章";
}

function getCommentHref(entry: RecentCommentEntry): string {
	let path = entry.url || "/";
	try {
		if (path.startsWith("http")) path = new URL(path).pathname;
	} catch {}
	const clean = path.split("#")[0].split("?")[0] || "/";
	const normalized = clean.endsWith("/") ? clean : `${clean}/`;
	return `${normalized}#${entry.id}`;
}

function handleAvatarFallback(e: Event, seed: string) {
	const img = e.currentTarget as HTMLImageElement;
	const fallback = getDiceBearGlassAvatar(seed || "guest");
	if (img && img.src !== fallback) {
		img.src = fallback;
	}
}

const SLIP_TONES = ["pink", "mint", "lemon", "sky"] as const;

onMount(() => {
	const dayNum = new Date().getDate();
	giftIndex = dayNum % ZAKKA_GIFTS.length;
	if (friends.length > FRIEND_SHOWCASE_LIMIT) {
		shuffledFriends = pickRandomFriends(friends);
	}

	let disposed = false;

	const STATS_CACHE_KEY = "lengxi-receipt-today-stats";
	const STATS_CACHE_TTL = 5 * 60 * 1000;
	let loadedFromCache = false;
	try {
		const cachedRaw = sessionStorage.getItem(STATS_CACHE_KEY);
		if (cachedRaw) {
			const cached = JSON.parse(cachedRaw) as {
				uv?: number;
				pv?: number;
				ts?: number;
			};
			if (
				typeof cached.uv === "number" &&
				typeof cached.ts === "number" &&
				Date.now() - cached.ts < STATS_CACHE_TTL
			) {
				todayVisitors = cached.uv;
				todayPageviews = typeof cached.pv === "number" ? cached.pv : null;
				visitorsLoading = false;
				loadedFromCache = true;
			}
		}
	} catch {}

	if (!loadedFromCache) {
		const workerApiUrl = getWorkerApiUrl();
		void fetch(`${workerApiUrl}/api/stats/summary`, {
			signal: AbortSignal.timeout(5500),
		})
			.then((res) => (res.ok ? res.json() : null))
			.then((json) => {
				if (disposed || !json) return;
				const d = json.data || json;
				let uv: number | null = null;
				let pv: number | null = null;
				if (typeof d.last24hUv === "number") {
					uv = d.last24hUv;
					pv = typeof d.last24hPv === "number" ? d.last24hPv : null;
				} else if (Array.isArray(d.chart) && d.chart.length > 0) {
					const latest = d.chart[d.chart.length - 1];
					if (typeof latest?.uv === "number") uv = latest.uv;
					if (typeof latest?.pv === "number") pv = latest.pv;
				}
				if (uv !== null) {
					todayVisitors = uv;
					todayPageviews = pv;
					try {
						sessionStorage.setItem(
							STATS_CACHE_KEY,
							JSON.stringify({ uv, pv, ts: Date.now() }),
						);
					} catch {}
				}
			})
			.catch(() => {})
			.finally(() => {
				if (!disposed) visitorsLoading = false;
			});
	}

	void fetchRecentComments(commentConfig, 4, authorName, true)
		.then((res) => {
			if (!disposed) comments = res;
		})
		.catch(() => {
			if (!disposed) commentsError = true;
		})
		.finally(() => {
			if (!disposed) commentsLoading = false;
		});

	return () => {
		disposed = true;
		if (omikujiTimer) clearTimeout(omikujiTimer);
	};
});
</script>

<aside class="mj-right-rail" aria-label="杂货铺收银台单据与便签墙">
	<!-- 1. 草莓糖纸细点热敏小发票（扇贝蕾丝店头饰花 + 微点棉纸纹理 + 朱红访客章） -->
	<section class="mj-thermal-receipt" aria-label="杂货铺站点统计小票">
		<div class="mj-receipt-top">
			<svg class="mj-receipt-flourish" viewBox="0 0 140 14" width="126" height="12" aria-hidden="true">
				<path d="M4 7 Q14 2, 24 7 T44 7 T64 7" fill="none" stroke="var(--v01-ribbon-stroke)" stroke-width="1.2" stroke-dasharray="2 1.8" stroke-linecap="round" />
				<path d="M76 7 Q86 2, 96 7 T116 7 T136 7" fill="none" stroke="var(--v01-ribbon-stroke)" stroke-width="1.2" stroke-dasharray="2 1.8" stroke-linecap="round" />
				<circle cx="70" cy="7" r="3.2" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1.1" />
				<circle cx="70" cy="7" r="1.2" fill="var(--v01-blossom-center)" />
			</svg>
			<div class="mj-receipt-shop">冷汐的杂货铺</div>
			<div class="mj-receipt-sub mj-tabular">甜点手账盘点 · {todayKey}</div>
		</div>

		<div class="mj-receipt-dash" aria-hidden="true"></div>

		<dl class="mj-receipt-items">
			<div class="mj-r-line">
				<dt>文章篇数</dt>
				<span class="mj-r-dots" aria-hidden="true"></span>
				<dd class="mj-tabular">{stats.postCount} 篇</dd>
			</div>
			<div class="mj-r-line">
				<dt>开源项目</dt>
				<span class="mj-r-dots" aria-hidden="true"></span>
				<dd class="mj-tabular">{stats.projectCount} 件</dd>
			</div>
			<div class="mj-r-line">
				<dt>累计字数</dt>
				<span class="mj-r-dots" aria-hidden="true"></span>
				<dd class="mj-tabular">{formattedTotalWords}</dd>
			</div>
			<div class="mj-r-line">
				<dt>运行天数</dt>
				<span class="mj-r-dots" aria-hidden="true"></span>
				<dd class="mj-tabular">{runningDays} 天</dd>
			</div>
			<div class="mj-r-line">
				<dt>友情链接</dt>
				<span class="mj-r-dots" aria-hidden="true"></span>
				<dd class="mj-tabular">{stats.friendCount} 位</dd>
			</div>
			<div class="mj-r-line">
				<dt>最近更新</dt>
				<span class="mj-r-dots" aria-hidden="true"></span>
				<dd class="mj-tabular">{stats.lastUpdated}</dd>
			</div>
		</dl>

		<div class="mj-receipt-crease" aria-hidden="true"></div>

		<div class="mj-receipt-gift">
			<div class="mj-gift-row">
				<span class="mj-gift-label">
					<MacaronIcon name="gift" size={13} />
					<span>今日附赠</span>
				</span>
				<strong class="mj-gift-val">{ZAKKA_GIFTS[giftIndex]}</strong>
			</div>
			<button type="button" class="v01-lace-btn mj-reprint-btn" onclick={reprintGift}>
				<MacaronIcon name="refresh" size={12} />
				<span>换份小礼</span>
			</button>
		</div>

		<div class="mj-receipt-dash" aria-hidden="true"></div>

		<div class="mj-receipt-bottom">
			<div class="mj-barcode-box">
				<svg class="mj-barcode-svg" viewBox="0 0 132 28" aria-hidden="true">
					<rect x="2" y="2" width="3" height="24" />
					<rect x="7" y="2" width="1.5" height="24" />
					<rect x="11" y="2" width="4" height="24" />
					<rect x="18" y="2" width="2" height="24" />
					<rect x="22" y="2" width="1.5" height="24" />
					<rect x="26" y="2" width="3.5" height="24" />
					<rect x="33" y="2" width="2" height="24" />
					<rect x="38" y="2" width="4.5" height="24" />
					<rect x="45" y="2" width="1.5" height="24" />
					<rect x="49" y="2" width="3" height="24" />
					<rect x="55" y="2" width="2" height="24" />
					<rect x="60" y="2" width="1.5" height="24" />
					<rect x="64" y="2" width="4" height="24" />
					<rect x="71" y="2" width="2" height="24" />
					<rect x="76" y="2" width="3" height="24" />
					<rect x="82" y="2" width="1.5" height="24" />
					<rect x="86" y="2" width="4" height="24" />
					<rect x="93" y="2" width="2" height="24" />
					<rect x="98" y="2" width="3" height="24" />
					<rect x="104" y="2" width="1.5" height="24" />
					<rect x="109" y="2" width="3.5" height="24" />
					<rect x="115" y="2" width="2" height="24" />
					<rect x="120" y="2" width="4" height="24" />
					<rect x="127" y="2" width="2.5" height="24" />
				</svg>
				<span class="mj-barcode-no mj-tabular">{receiptSerial}</span>
			</div>

			<button
				type="button"
				class="mj-stamp-pad is-stamped"
				aria-label={todayVisitors !== null ? `今日访客 ${todayVisitors} 人，点击重新盖章` : "杂货铺今日访客印章，点击盖章"}
				onclick={handleReceiptStamp}
			>
				{#key stampAnimKey}
					<span class="mj-inked-seal" class:is-fresh-thud={hasManualStamp}>
						<span class="mj-seal-label">今日访客</span>
						<strong class="mj-seal-num mj-tabular">
							{#if visitorsLoading}
								···
							{:else if todayVisitors !== null}
								{todayVisitors}<small>人</small>
							{:else}
								欢迎来逛
							{/if}
						</strong>
					</span>
					{#if hasManualStamp}
						<span class="mj-seal-burst" aria-hidden="true">
							{#each [
								{ bx: "-26px", by: "-20px", c: "#DF7B97" },
								{ bx: "26px", by: "-22px", c: "#E7C055" },
								{ bx: "-22px", by: "20px", c: "#63B496" },
								{ bx: "24px", by: "18px", c: "#6EAADC" },
							] as p}
								<i style={`--bx:${p.bx}; --by:${p.by}; background:${p.c};`}></i>
							{/each}
						</span>
					{/if}
				{/key}
			</button>
		</div>
	</section>

	<!-- 2. 草莓糖纸蝴蝶结幸运签信封袋（粉彩糖纸袋 + 手绘丝带蝴蝶结 + 蕾丝边签纸） -->
	<section class="mj-omikuji-box" aria-label="杂货铺每日幸运签袋">
		<div class="mj-omi-flap" aria-hidden="true"></div>
		<!-- 居中系带丝带蝴蝶结 SVG -->
		<div class="mj-omi-ribbon-knot" aria-hidden="true">
			<svg viewBox="0 0 88 22" width="84" height="20">
				<path d="M4 11h26M58 11h26" stroke="var(--v01-ribbon-stroke)" stroke-width="1.35" stroke-dasharray="2.5 2.5" stroke-linecap="round" />
				<path d="M44 11 C38 4, 29 5, 31 11 C29 17, 38 18, 44 11 Z" fill="var(--v01-ribbon-fill)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.4" stroke-linejoin="round" />
				<path d="M44 11 C50 4, 59 5, 57 11 C59 17, 50 18, 44 11 Z" fill="var(--v01-ribbon-fill)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.4" stroke-linejoin="round" />
				<path d="M42 13 L37 20 M46 13 L51 20" stroke="var(--v01-ribbon-stroke)" stroke-width="1.4" stroke-linecap="round" />
				<circle cx="44" cy="11" r="2.8" fill="var(--v01-blossom-center)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.3" />
			</svg>
		</div>

		<div class="mj-omikuji-frame">
			<div class="mj-omikuji-top">
				<!-- 融合 V08 木质抽签筒与三支粉彩签条图标 -->
				<div class="mj-omi-cup" class:is-shaking={shakingOmikuji} aria-hidden="true">
					<svg viewBox="0 0 44 46" width="40" height="42" fill="none">
						<g class="mj-omi-sticks">
							<rect x="11.5" y="6" width="4.5" height="16" rx="2" transform="rotate(-11 11.5 6)" fill="#F19CB4" stroke="var(--mj-ink)" stroke-width="1.35" />
							<rect x="19.5" y="2.5" width="4.5" height="19" rx="2" fill="#F2CE6B" stroke="var(--mj-ink)" stroke-width="1.35" class="mj-omi-hero-stick" />
							<rect x="28" y="6" width="4.5" height="16" rx="2" transform="rotate(10 28 6)" fill="#85D4B6" stroke="var(--mj-ink)" stroke-width="1.35" />
						</g>
						<path
							d="M9 17.5h26l-2.2 21.8a3.2 3.2 0 0 1-3.2 2.9H14.4a3.2 3.2 0 0 1-3.2-2.9L9 17.5Z"
							fill="var(--v01-wood-cup)"
							stroke="var(--v01-wood-stroke)"
							stroke-width="1.6"
							stroke-linejoin="round"
						/>
						<rect x="7.5" y="15.5" width="29" height="4.2" rx="2" fill="var(--v01-wood-cup-deep)" stroke="var(--v01-wood-stroke)" stroke-width="1.5" />
						<rect x="15.5" y="24" width="13" height="11" rx="2" fill="var(--mj-paper)" stroke="var(--mj-seal)" stroke-width="1.2" />
						<line x1="18.5" y1="27.8" x2="25.5" y2="27.8" stroke="var(--mj-seal)" stroke-width="1.3" stroke-linecap="round" />
						<line x1="19.5" y1="31.2" x2="24.5" y2="31.2" stroke="var(--mj-seal)" stroke-width="1.3" stroke-linecap="round" />
					</svg>
				</div>
				<div class="mj-omi-copy">
					<div class="mj-omi-title">今日幸运签</div>
					<div class="mj-omi-sub">摇一摇木签筒 · 抽运势与曲目</div>
				</div>
				<button type="button" class="v01-lace-btn mj-omi-btn" disabled={shakingOmikuji} onclick={drawOmikuji}>
					{shakingOmikuji ? "摇签中..." : currentOmikuji ? "再抽一签" : "摇一签"}
				</button>
			</div>

			{#if currentOmikuji}
				{@const recTrack = playlist[currentOmikuji.trackIdx % Math.max(1, playlist.length)]}
				<div class={`mj-omi-slip tone-${currentOmikuji.tone}`}>
					<div class="mj-omi-slip-head">
						<span class="mj-seal-chip is-dashed mj-omi-rank">{currentOmikuji.rank}</span>
						<span class="mj-omi-yi">宜：{currentOmikuji.good}</span>
					</div>
					<p class="mj-omi-poem">{currentOmikuji.poem}</p>
					<div class="mj-omi-slip-foot">
						<span class="mj-omi-ji">忌：{currentOmikuji.avoid}</span>
						{#if recTrack}
							<button
								type="button"
								class="v01-lace-btn mj-omi-bgm"
								onclick={() => {
									onSelectTrack(currentOmikuji!.trackIdx % playlist.length);
									onToast(`正在为你播放今日签运曲目《${recTrack.name}》 ♪`);
								}}
							>
								<MacaronIcon name="play" size={11} />
								<span class="mj-omi-bgm-title">听《{recTrack.name}》</span>
							</button>
						{/if}
					</div>
				</div>
			{/if}
		</div>
	</section>

	<!-- 3. 海盐横线动态便签本（1:1 横线对齐、条目间无虚线分隔） -->
	<section class="mj-memopad" aria-label="最新动态">
		<div class="mj-memopad-spine">
			<span>最新动态</span>
			<a href="/dynamic/">全部 →</a>
		</div>
		<div class="mj-memopad-perf" aria-hidden="true"></div>

		<div class="mj-memopad-pages">
			{#if dynamics.length === 0}
				<p class="mj-muted-empty">最近很安静，还没写新便签~</p>
			{:else}
				{#each dynamics as item (item.id)}
					<a href={item.url} class="mj-memo-entry">
						<div class="mj-memo-meta">
							<time class="mj-tabular">{item.published}</time>
							{#if item.pinned}
								<span class="mj-memo-pin">置顶</span>
							{:else if item.location}
								<span class="mj-memo-loc">{item.location}</span>
							{/if}
						</div>
						<p class="mj-memo-text">{item.text}</p>
					</a>
				{/each}
			{/if}
		</div>

		<!-- 右下角手工折纸小角标装饰 -->
		<svg class="mj-memo-fold-corner" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
			<path d="M24 0 L0 24 L24 24 Z" fill="var(--mj-bg)" />
			<path d="M24 0 L0 24 L0 6 Q0 0 6 0 Z" fill="var(--mj-sky-soft)" stroke="var(--mj-sky)" stroke-width="1.2" stroke-dasharray="2 1.5" />
			<circle cx="8" cy="8" r="1.6" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="0.9" />
		</svg>
	</section>

	<!-- 4. 蕾丝边糖纸留言纸条墙（粉彩小纽扣平针固定） -->
	<section class="mj-cork-wall" aria-label="最新访客评论">
		<div class="mj-wall-head">
			<span class="mj-wall-label">最新评论</span>
			<a href="/guestbook/" class="mj-wall-more">去留言 →</a>
		</div>

		<div class="mj-looseleaf-rail">
			{#if commentsLoading}
				<div class="mj-slips-stack">
					{#each [0, 1, 2] as idx}
						<div class={`mj-note-slip tone-${SLIP_TONES[idx]}`} aria-hidden="true">
							<div class="mj-sk-line w-40"></div>
							<div class="mj-sk-line w-85"></div>
						</div>
					{/each}
				</div>
			{:else if commentsError || comments.length === 0}
				<div class="mj-note-slip tone-lemon">
					<p class="mj-empty-note">留言夹还空着，去留言板贴第一张纸条吧~</p>
				</div>
			{:else}
				<div class="mj-slips-stack">
					{#each comments as entry, idx (entry.id)}
						<a
							href={getCommentHref(entry)}
							class={`mj-note-slip tone-${SLIP_TONES[idx % SLIP_TONES.length]}`}
						>
							<div class="mj-slip-top">
								<img
									src={entry.avatar || getDiceBearGlassAvatar(entry.nick || "guest")}
									alt={entry.nick}
									width="24"
									height="24"
									loading="lazy"
									decoding="async"
									onerror={(e) => handleAvatarFallback(e, entry.nick)}
								/>
								<span class="mj-slip-nick">{entry.nick}</span>
								<span class="mj-slip-src">{extractSourceLabel(entry.url)}</span>
							</div>
							<p class="mj-slip-body">{entry.content}</p>
							<time class="mj-slip-time mj-tabular">{formatRelativeTime(entry.time)}</time>
						</a>
					{/each}
				</div>
			{/if}
		</div>
	</section>

	<!-- 5. 草莓格纹蕾丝友邻徽章板 -->
	{#if friends.length > 0}
		<section class="mj-desk-pins" aria-label="友情链接">
			<div class="mj-desk-mini-head">
				<span>友情链接</span>
				<div class="mj-desk-head-actions">
					{#if friends.length > FRIEND_SHOWCASE_LIMIT}
						<button
							type="button"
							class="v01-lace-btn mj-friends-shuffle"
							aria-label="随机换一批友邻"
							title="换一批"
							onclick={shuffleFriends}
						>
							<MacaronIcon name="refresh" size={12} />
						</button>
					{/if}
					<a href="/friends/">全部友链 →</a>
				</div>
			</div>
			<div class="mj-badges-ribbon">
				{#each visibleFriends as f (f.siteurl)}
					<a
						href={f.siteurl}
						target="_blank"
						rel="noopener noreferrer"
						class="mj-tin-badge"
						aria-label={`${f.title} - ${f.desc}`}
						title={`${f.title}：${f.desc}`}
					>
						<img
							src={f.imgurl || getDiceBearGlassAvatar(f.title)}
							alt={f.title}
							width="38"
							height="38"
							loading="lazy"
							decoding="async"
							referrerpolicy="no-referrer"
							onerror={(e) => handleAvatarFallback(e, f.title)}
						/>
					</a>
				{/each}
			</div>
		</section>
	{/if}

	<!-- 6. 奶油波点扇贝角贴旅途相册 -->
	{#if albums.length > 0}
		<section class="mj-desk-polaroids" aria-label="旅途相册">
			<div class="mj-desk-mini-head">
				<span>旅途相册</span>
				<a href="/gallery/">全部相册 →</a>
			</div>
			<div class="mj-polaroids-row">
				{#each albums.slice(0, 3) as album, i (album.id)}
					<a
						href={album.url}
						class="mj-polaroid-print"
						aria-label={album.name}
					>
						<span class={`mj-p-tape ${i === 0 ? "mj-tape-pink" : i === 1 ? "mj-tape-mint" : "mj-tape-sky"}`} aria-hidden="true"></span>
						<div class="mj-p-frame">
							<img src={album.cover} alt={album.name} loading="lazy" decoding="async" />
						</div>
						<span class="mj-p-caption">{album.name.split("·")[0].trim()}</span>
					</a>
				{/each}
			</div>
		</section>
	{/if}
</aside>

<style>
	.mj-right-rail {
		display: flex;
		flex-direction: column;
		gap: 1.38rem;
		padding-top: 0.45rem;
	}

	/* 1. 草莓微点奶油热敏小发票（默认沉稳不动，顺从全局大卡片缩放开关） */
	.mj-thermal-receipt {
		position: relative;
		padding: 1.12rem 1.1rem 1.05rem;
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots), var(--v01-paper-grain);
		background-size: 16px 16px, 180px 180px;
		border-radius: 0;
		filter: drop-shadow(0 4px 8px rgba(84, 58, 42, 0.11));
		font-family: var(--mj-font-mono);
		margin: 7px 0;
		transition: transform 0.36s cubic-bezier(0.16, 1, 0.3, 1), filter 0.24s ease;
	}

	:global(html.dark) .mj-thermal-receipt {
		filter: drop-shadow(0 6px 14px rgba(4, 2, 8, 0.55));
	}

	.mj-thermal-receipt:hover {
		filter: drop-shadow(0 8px 16px rgba(84, 58, 42, 0.16));
	}

	:global(html.dark) .mj-thermal-receipt:hover {
		filter: drop-shadow(0 10px 20px rgba(4, 2, 8, 0.68));
	}

	.mj-thermal-receipt::before,
	.mj-thermal-receipt::after {
		content: "";
		position: absolute;
		left: 0;
		right: 0;
		height: 7px;
		background-size: 12px 7px;
		background-repeat: repeat-x;
	}

	.mj-thermal-receipt::before {
		top: -6.5px;
		background-image:
			linear-gradient(
				135deg,
				transparent 43%,
				color-mix(in srgb, var(--mj-paper) 48%, transparent) 50%,
				var(--mj-paper) 57%
			),
			linear-gradient(
				225deg,
				transparent 43%,
				color-mix(in srgb, var(--mj-paper) 48%, transparent) 50%,
				var(--mj-paper) 57%
			);
	}

	.mj-thermal-receipt::after {
		bottom: -6.5px;
		background-image:
			linear-gradient(
				45deg,
				transparent 43%,
				color-mix(in srgb, var(--mj-paper) 48%, transparent) 50%,
				var(--mj-paper) 57%
			),
			linear-gradient(
				315deg,
				transparent 43%,
				color-mix(in srgb, var(--mj-paper) 48%, transparent) 50%,
				var(--mj-paper) 57%
			);
	}

	.mj-receipt-top {
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		margin-bottom: 0.62rem;
	}

	.mj-receipt-flourish {
		display: block;
		margin-bottom: 0.22rem;
	}

	.mj-receipt-shop {
		font-family: var(--mj-font-display);
		font-size: 0.98rem;
		font-weight: 700;
		letter-spacing: 0.06em;
		color: var(--mj-ink);
	}

	.mj-receipt-sub {
		margin-top: 0.14rem;
		font-size: 0.67rem;
		color: var(--mj-ink-3);
	}

	.mj-receipt-dash {
		border-top: 1.5px dashed var(--v01-lace-outer);
		margin: 0.6rem 0;
	}

	.mj-receipt-items {
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 0.42rem;
	}

	.mj-r-line {
		display: flex;
		align-items: baseline;
		gap: 0.35rem;
		font-size: 0.78rem;
		padding: 1px 2px;
		border-radius: 4px;
		transition: background-color 0.14s ease;
	}

	.mj-r-line:hover {
		background-image: var(--v01-candy-stripe);
	}

	.mj-r-line:hover .mj-r-dots {
		border-bottom-color: var(--mj-accent);
	}

	.mj-r-line dt {
		color: var(--mj-ink-2);
		white-space: nowrap;
	}

	.mj-r-dots {
		flex: 1;
		border-bottom: 1px dotted var(--v01-lace-outer);
		transform: translateY(-3px);
		transition: border-color 0.16s ease;
	}

	.mj-r-line dd {
		margin: 0;
		font-weight: 700;
		color: var(--mj-ink);
		white-space: nowrap;
	}

	.mj-receipt-crease {
		height: 0;
		margin: 0.62rem 0;
		border-top: 1px dotted var(--v01-lace-inner);
	}

	.mj-receipt-gift {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.4rem;
		padding: 0.38rem 0.5rem;
		border-radius: 8px;
		background-color: color-mix(in srgb, var(--mj-pink-tint) 60%, var(--mj-paper));
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		border: 1px dashed var(--v01-lace-outer);
	}

	.mj-gift-row {
		display: flex;
		flex-direction: column;
		gap: 0.12rem;
		min-width: 0;
	}

	.mj-gift-label {
		display: inline-flex;
		align-items: center;
		gap: 0.24rem;
		font-size: 0.66rem;
		color: var(--mj-ink-3);
	}

	.mj-gift-val {
		font-family: var(--mj-font-body);
		font-size: 0.78rem;
		color: var(--mj-accent-ink);
	}

	.mj-reprint-btn {
		gap: 0.22rem;
		padding: 0.22rem 0.52rem;
		border-radius: 999px;
		color: var(--mj-ink-2);
		font-family: var(--mj-font-body);
		font-size: 0.68rem;
		font-weight: 700;
		flex-shrink: 0;
	}

	.mj-reprint-btn :global(svg) {
		display: block;
		flex-shrink: 0;
		transform-origin: center center;
		transition: transform 0.34s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-reprint-btn:hover :global(svg) {
		transform: rotate(180deg);
	}

	.mj-receipt-bottom {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.6rem;
		padding-top: 0.18rem;
	}

	.mj-barcode-box {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 2px;
		min-width: 0;
	}

	.mj-barcode-svg {
		width: 120px;
		height: 26px;
		fill: var(--mj-ink);
		opacity: 0.82;
	}

	.mj-barcode-no {
		font-size: 0.58rem;
		color: var(--mj-ink-3);
		letter-spacing: 0.04em;
	}

	.mj-stamp-pad {
		position: relative;
		width: 64px;
		height: 64px;
		flex-shrink: 0;
		padding: 0;
		border-radius: 999px;
		border: none;
		background: transparent;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
	}

	.mj-inked-seal {
		width: 58px;
		height: 58px;
		border-radius: 999px;
		border: 2px dashed var(--mj-seal);
		box-shadow: inset 0 0 0 2px var(--mj-paper), inset 0 0 0 3.2px color-mix(in srgb, var(--mj-seal) 62%, transparent);
		color: var(--mj-seal-ink);
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe);
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 1px;
		font-family: var(--mj-font-display);
		line-height: 1.1;
		transform: rotate(-9deg);
		opacity: 0.94;
		transition: transform 0.24s var(--v01-spring), opacity 0.16s ease;
	}

	.mj-stamp-pad:hover .mj-inked-seal {
		opacity: 1;
		transform: rotate(-5deg) scale(1.06);
	}

	.mj-inked-seal.is-fresh-thud {
		animation: mjStampThud 0.36s cubic-bezier(0.22, 1, 0.36, 1) forwards;
	}

	.mj-seal-label {
		font-size: 0.58rem;
		font-weight: 700;
		letter-spacing: 0.02em;
	}

	.mj-seal-num {
		font-family: var(--mj-font-mono);
		font-size: 0.74rem;
		font-weight: 800;
		line-height: 1.05;
	}

	.mj-seal-num small {
		font-family: var(--mj-font-display);
		font-size: 0.56rem;
		font-weight: 700;
		margin-left: 1px;
	}

	.mj-seal-burst {
		position: absolute;
		inset: 50% auto auto 50%;
		pointer-events: none;
	}

	.mj-seal-burst i {
		position: absolute;
		width: 6px;
		height: 6px;
		border-radius: 999px;
		animation: mjSparkleBurst 0.54s cubic-bezier(0.22, 1, 0.36, 1) forwards;
	}

	/* 2. 草莓糖纸蝴蝶结幸运签信封袋（默认沉稳不动，顺从全局大卡片缩放开关） */
	.mj-omikuji-box {
		position: relative;
		padding: 0.34rem 0.42rem 0.44rem;
		border-radius: 13px;
		border: 1.5px dashed var(--v01-lace-outer);
		background-color: color-mix(in srgb, var(--mj-pink-tint) 68%, var(--mj-paper));
		background-image: var(--v01-sugar-dots), var(--v01-paper-grain);
		background-size: 16px 16px, 180px 180px;
		box-shadow: var(--mj-shadow-paper);
		overflow: hidden;
		transition:
			transform 0.36s cubic-bezier(0.16, 1, 0.3, 1),
			box-shadow 0.24s ease,
			border-color 0.2s ease;
	}

	/* 粉彩格纹三角信封封盖 */
	.mj-omi-flap {
		position: absolute;
		top: 0;
		left: 0;
		right: 0;
		height: 26px;
		background-color: color-mix(in srgb, var(--mj-pink-soft) 55%, var(--mj-paper));
		background-image: var(--v01-gingham-pink);
		background-size: 16px 16px;
		clip-path: polygon(0 0, 100% 0, 50% 100%);
		pointer-events: none;
		z-index: 1;
	}

	.mj-omi-ribbon-knot {
		position: relative;
		z-index: 3;
		display: flex;
		justify-content: center;
		margin: 2px 0 0.28rem;
		pointer-events: none;
	}

	.mj-omikuji-box:hover {
		border-color: var(--mj-accent);
		box-shadow: var(--mj-shadow-hover);
	}

	.mj-omikuji-frame {
		position: relative;
		z-index: 2;
		padding: 0.62rem 0.68rem 0.66rem;
		border-radius: 9px;
		background-color: color-mix(in srgb, var(--mj-paper) 92%, transparent);
	}

	.mj-omikuji-top {
		display: flex;
		align-items: center;
		gap: 0.54rem;
	}

	.mj-omi-cup {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		transform-origin: center bottom;
		transition: transform 0.28s var(--v01-spring);
	}

	.mj-omi-cup :global(.mj-omi-hero-stick) {
		transition: transform 0.28s var(--v01-spring);
	}

	.mj-omi-cup:hover:not(.is-shaking) {
		transform: rotate(-4deg);
	}

	.mj-omi-cup:hover:not(.is-shaking) :global(.mj-omi-hero-stick) {
		transform: translateY(-2.5px);
	}

	.mj-omi-cup.is-shaking {
		animation: mjOmikujiShake 0.45s ease infinite;
	}

	.mj-omi-copy {
		flex: 1;
		min-width: 0;
	}

	.mj-omi-title {
		font-family: var(--mj-font-display);
		font-size: 0.9rem;
		font-weight: 700;
		color: var(--mj-ink);
	}

	.mj-omi-sub {
		font-size: 0.69rem;
		color: var(--mj-ink-2);
	}

	.mj-omi-btn {
		padding: 0.34rem 0.76rem;
		border-radius: 999px;
		color: var(--mj-seal-ink);
		font-size: 0.73rem;
		font-weight: 700;
		flex-shrink: 0;
	}

	.mj-omi-btn:disabled {
		opacity: 0.65;
		cursor: wait;
	}

	/* 简洁单层幸运签纸 */
	.mj-omi-slip {
		position: relative;
		margin-top: 0.72rem;
		padding: 0.72rem 0.78rem 0.68rem;
		border-radius: 8px;
		border: 1.5px dashed var(--v01-lace-outer);
		background-color: var(--mj-paper);
		box-shadow: var(--mj-shadow-sm);
		animation: mjSlipUnfold 0.24s cubic-bezier(0.22, 1, 0.36, 1);
	}

	@keyframes mjSlipUnfold {
		from { opacity: 0; transform: translateY(-6px) scaleY(0.92); }
		to { opacity: 1; transform: translateY(0) scaleY(1); }
	}

	.mj-omi-slip-head {
		position: relative;
		z-index: 1;
		display: flex;
		align-items: center;
		gap: 0.45rem;
		margin-bottom: 0.35rem;
	}

	.mj-omi-rank {
		padding: 0.08rem 0.46rem;
		font-size: 0.76rem;
		background-image: var(--v01-candy-stripe);
	}

	.mj-omi-yi {
		font-size: 0.72rem;
		font-weight: 600;
		color: var(--mj-mint-ink);
	}

	.mj-omi-poem {
		position: relative;
		z-index: 1;
		margin: 0 0 0.5rem;
		font-size: 0.78rem;
		line-height: 1.56;
		color: var(--mj-ink);
	}

	.mj-omi-slip-foot {
		position: relative;
		z-index: 1;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.42rem;
		padding-top: 0.45rem;
		border-top: 1px dotted var(--v01-lace-inner);
	}

	.mj-omi-ji {
		font-size: 0.72rem;
		color: var(--mj-ink-3);
		line-height: 1.4;
	}

	.mj-omi-bgm {
		gap: 0.28rem;
		max-width: 100%;
		padding: 0.24rem 0.64rem;
		border-radius: 999px;
		color: var(--mj-mint-ink);
		font-size: 0.7rem;
		font-weight: 700;
	}

	.mj-omi-bgm-title {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* 3. 海盐横线动态便签本（非粉色主题卡：去掉强行虚线花边，保留干净晴空便签质感与 1:1 横线对齐） */
	.mj-memopad {
		position: relative;
		border-radius: 12px 12px 4px 12px;
		border: 1px solid color-mix(in srgb, var(--mj-sky) 40%, var(--mj-border));
		background-color: var(--mj-paper);
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
		box-shadow: var(--mj-shadow-paper);
		overflow: hidden;
	}

	.mj-memopad:hover {
		border-color: color-mix(in srgb, var(--mj-sky) 68%, var(--mj-border-strong));
	}

	.mj-memopad-spine {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.56rem 0.9rem;
		border-radius: 10.5px 10.5px 0 0;
		background-color: color-mix(in srgb, var(--mj-sky-soft) 72%, var(--mj-paper));
		color: var(--mj-sky-ink);
		font-family: var(--mj-font-display);
		font-size: 0.88rem;
		font-weight: 700;
	}

	.mj-memopad-spine a {
		font-family: var(--mj-font-body);
		font-size: 0.73rem;
		color: inherit;
		opacity: 0.85;
		text-decoration: none;
		transition: opacity 0.15s ease;
	}

	.mj-memopad-spine a:hover { opacity: 1; }

	.mj-memopad-perf {
		height: 6px;
		border-bottom: 1.5px dotted color-mix(in srgb, var(--mj-sky) 64%, var(--mj-border-strong));
		background-color: var(--mj-paper);
	}

	.mj-memopad-pages {
		padding: 0.64rem 0.9rem 1.05rem;
		display: flex;
		flex-direction: column;
		gap: 0.68rem;
	}

	.mj-memo-entry {
		display: block;
		text-decoration: none;
		color: var(--mj-ink);
		transition: color 0.15s ease;
	}

	.mj-memo-entry:hover .mj-memo-text {
		color: var(--mj-accent-ink);
	}

	.mj-memo-meta {
		display: flex;
		align-items: center;
		justify-content: space-between;
		font-size: 0.69rem;
		font-weight: 700;
		color: var(--mj-sky-ink);
		margin-bottom: 0.22rem;
	}

	.mj-memo-pin {
		padding: 0.04rem 0.4rem;
		border-radius: 999px;
		border: 1px dashed var(--mj-lemon);
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe-lemon);
		color: var(--mj-lemon-ink);
		font-size: 0.64rem;
	}

	.mj-memo-loc {
		color: var(--mj-ink-3);
		font-weight: 500;
	}

	/* 1:1 横线精确对齐，条目间无虚线分隔 */
	.mj-memo-text {
		--memo-lh: 24px;
		margin: 0;
		font-size: 0.8rem;
		line-height: var(--memo-lh);
		color: var(--mj-ink-2);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		background-image: repeating-linear-gradient(
			to bottom,
			transparent 0,
			transparent calc(var(--memo-lh) - 1px),
			var(--mj-grid-line) calc(var(--memo-lh) - 1px),
			var(--mj-grid-line) var(--memo-lh)
		);
		background-position: 0 0;
	}

	.mj-memo-fold-corner {
		position: absolute;
		right: 0;
		bottom: 0;
		display: block;
		pointer-events: none;
	}

	/* 4. 蕾丝边糖纸留言条墙（默认沉稳不动，顺从全局大卡片缩放开关） */
	.mj-cork-wall {
		padding: 0.2rem 0.05rem;
		transition: transform 0.36s cubic-bezier(0.16, 1, 0.3, 1);
	}

	.mj-looseleaf-rail {
		position: relative;
		padding: 0.62rem 0.5rem 0.58rem;
		border-radius: 12px;
		border: 1px solid color-mix(in srgb, var(--mj-border) 72%, transparent);
		background-color: color-mix(in srgb, var(--mj-paper-warm) 54%, var(--mj-paper));
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
	}

	.mj-wall-head,
	.mj-desk-mini-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 0.65rem;
		padding: 0 0.2rem;
	}

	.mj-wall-label,
	.mj-desk-mini-head span {
		font-family: var(--mj-font-display);
		font-size: 0.9rem;
		font-weight: 700;
		color: var(--mj-ink);
	}

	.mj-wall-more,
	.mj-desk-mini-head a {
		font-size: 0.74rem;
		font-weight: 600;
		color: var(--mj-ink-3);
		text-decoration: none;
	}

	.mj-wall-more:hover,
	.mj-desk-mini-head a:hover {
		color: var(--mj-accent-ink);
	}

	.mj-desk-head-actions {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
	}

	.mj-friends-shuffle {
		width: 1.6rem;
		height: 1.6rem;
		padding: 0;
		border-radius: 999px;
		color: var(--mj-ink-3);
	}

	.mj-friends-shuffle :global(svg) {
		display: block;
		transform-origin: center center;
		transition: transform 0.34s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-friends-shuffle:hover :global(svg) {
		transform: rotate(180deg);
	}

	.mj-slips-stack {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}

	.mj-note-slip {
		--pin-color: var(--mj-pink);
		position: relative;
		display: block;
		padding: 0.64rem 0.76rem 0.58rem;
		border-radius: 9px;
		border: 1px solid color-mix(in srgb, var(--pin-color) 28%, var(--mj-border));
		box-shadow: var(--mj-shadow-sm);
		text-decoration: none;
		color: var(--mj-ink);
		transition:
			transform 0.36s var(--mj-ease-card, cubic-bezier(0.22, 1, 0.36, 1)),
			box-shadow 0.36s var(--mj-ease-card, cubic-bezier(0.22, 1, 0.36, 1)),
			border-color 0.2s ease;
	}

	.mj-note-slip:hover {
		transform: scale(1.016);
		border-color: color-mix(in srgb, var(--pin-color) 62%, var(--mj-border-strong));
		box-shadow: var(--mj-shadow-hover);
		z-index: 4;
	}

	.mj-slip-top img:hover {
		transform: scale(1.08);
	}

	.mj-note-slip.tone-pink {
		--pin-color: var(--mj-pink);
		background-color: var(--mj-pink-tint);
	}
	.mj-note-slip.tone-mint {
		--pin-color: var(--mj-mint);
		background-color: var(--mj-mint-tint);
	}
	.mj-note-slip.tone-lemon {
		--pin-color: var(--mj-lemon);
		background-color: var(--mj-lemon-note);
	}
	.mj-note-slip.tone-sky {
		--pin-color: var(--mj-sky);
		background-color: var(--mj-sky-tint);
	}

	.mj-slip-top {
		position: relative;
		z-index: 1;
		display: flex;
		align-items: center;
		gap: 0.42rem;
		margin-bottom: 0.28rem;
	}

	.mj-slip-top img {
		width: 24px;
		height: 24px;
		border-radius: 999px;
		object-fit: cover;
		border: 1.5px solid var(--mj-paper);
		transition: transform 0.2s ease;
	}

	.mj-slip-nick {
		font-size: 0.78rem;
		font-weight: 700;
		color: var(--mj-ink);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.mj-slip-src {
		margin-left: auto;
		padding: 0.04rem 0.38rem;
		border-radius: 999px;
		background: var(--mj-paper);
		border: 1px dashed var(--v01-lace-inner);
		font-size: 0.62rem;
		font-weight: 700;
		color: var(--mj-ink-2);
	}

	.mj-slip-body {
		position: relative;
		z-index: 1;
		margin: 0;
		font-size: 0.77rem;
		line-height: 1.5;
		color: var(--mj-ink-2);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.mj-slip-time {
		position: relative;
		z-index: 1;
		display: block;
		margin-top: 0.22rem;
		font-size: 0.65rem;
		color: var(--mj-ink-3);
	}

	.mj-sk-line {
		height: 9px;
		border-radius: 999px;
		background: var(--mj-border);
		margin-bottom: 0.4rem;
	}
	.mj-sk-line.w-40 { width: 42%; }
	.mj-sk-line.w-85 { width: 85%; margin-bottom: 0; }

	.mj-empty-note,
	.mj-muted-empty {
		margin: 0;
		font-size: 0.78rem;
		color: var(--mj-ink-3);
		text-align: center;
		padding: 0.5rem 0;
	}

	/* 5. 清爽奶油友邻徽章板（去掉强行格纹与双层蕾丝花边，让友邻头像干净突出） */
	.mj-desk-pins {
		transition: transform var(--mj-dur-card, 0.44s) var(--mj-ease-card, cubic-bezier(0.22, 1, 0.36, 1));
	}

	.mj-badges-ribbon {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 0.6rem;
		justify-items: center;
		padding: 0.78rem 0.64rem;
		border-radius: 13px;
		background-color: var(--mj-paper);
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
		border: 1px solid var(--mj-border);
		box-shadow: var(--mj-shadow-paper);
	}

	.mj-tin-badge {
		position: relative;
		display: block;
		width: 44px;
		height: 44px;
		padding: 2.5px;
		border-radius: 999px;
		background: var(--mj-paper);
		border: 1.25px solid var(--mj-border-strong);
		box-shadow: var(--mj-shadow-sm);
		transition:
			transform 0.34s var(--mj-ease-card, cubic-bezier(0.22, 1, 0.36, 1)),
			border-color 0.2s ease,
			box-shadow 0.34s var(--mj-ease-card, cubic-bezier(0.22, 1, 0.36, 1));
	}

	.mj-tin-badge:hover {
		transform: scale(1.06);
		border-color: var(--mj-accent);
		box-shadow: 0 3px 10px -2px rgba(84, 58, 42, 0.12);
	}

	.mj-tin-badge img {
		width: 100%;
		height: 100%;
		border-radius: 999px;
		object-fit: cover;
		display: block;
		background: var(--mj-paper-inset);
	}

	/* 6. 奶油扇贝角贴旅途相册（外层容器沉稳不动，单张小拍立得平滑微缩） */
	.mj-desk-polaroids {
		transition: transform 0.36s cubic-bezier(0.16, 1, 0.3, 1);
	}

	.mj-polaroids-row {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.55rem;
		padding-top: 0.35rem;
	}

	.mj-polaroid-print {
		position: relative;
		display: flex;
		flex-direction: column;
		padding: 6px 6px 8px;
		border-radius: 6px;
		border: 1px solid var(--mj-border);
		background-color: var(--mj-paper);
		box-shadow: var(--mj-shadow-sm);
		text-decoration: none;
		transition:
			transform 0.36s var(--mj-ease-card, cubic-bezier(0.22, 1, 0.36, 1)),
			box-shadow 0.36s var(--mj-ease-card, cubic-bezier(0.22, 1, 0.36, 1)),
			border-color 0.2s ease;
	}

	.mj-polaroid-print:hover {
		transform: scale(1.035);
		border-color: var(--mj-border-strong);
		box-shadow: var(--mj-shadow-hover);
		z-index: 5;
	}

	.mj-p-tape {
		position: absolute;
		top: -7px;
		left: 50%;
		transform: translateX(-50%);
		width: 34px;
		height: 11px;
		opacity: 0.9;
		z-index: 4;
	}

	.mj-p-frame {
		aspect-ratio: 1 / 1;
		overflow: hidden;
		border-radius: 3px;
		background: var(--mj-paper-inset);
		border: 1px solid var(--mj-border);
	}

	.mj-p-frame img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
		transition: transform 0.32s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-p-frame:hover img {
		transform: scale(1.07);
	}

	.mj-p-caption {
		margin-top: 5px;
		font-family: var(--mj-font-display);
		font-size: 0.62rem;
		font-weight: 700;
		color: var(--mj-ink-2);
		text-align: center;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
</style>
