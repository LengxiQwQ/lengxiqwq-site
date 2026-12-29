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
import MacaronIcon from "../../macaron/MacaronIcon.svelte";
import type {
	MacaronAlbumPreview,
	MacaronDynamicItem,
	MacaronFriendItem,
	MacaronStatsData,
	MacaronTrack,
} from "../../macaron/types";
import { playZakkaSfx } from "../../macaron/zakkaSfx";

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

// 1. 热敏小票
const ZAKKA_GIFTS = [
	"草莓奶油大福 ×1",
	"冰镇波子汽水 ×1",
	"无 Bug 蕾丝护符 ×1",
	"热腾腾小笼包 ×1",
	"扇贝和纸胶带 ×1",
	"糖纸贴纸礼袋 ×1",
	"伯爵草莓红茶 ×1",
];

let giftIndex = $state(0);
let todayVisitors = $state<number | null>(null);
let todayPageviews = $state<number | null>(null);
let visitorsLoading = $state(true);
let stampAnimKey = $state(0);
let hasManualStamp = $state(false);

// 2. 丝带糖纸幸运签袋（Omikuji）
interface OmikujiEntry {
	rank: string;
	flavor: string;
	tone: "pink" | "mint" | "lemon" | "lavender";
	poem: string;
	good: string;
	avoid: string;
	trackIdx: number;
}

const OMIKUJI_POOL: OmikujiEntry[] = [
	{
		rank: "大吉",
		flavor: "草莓奶昔糖",
		tone: "pink",
		poem: "晴风拂过蕾丝门帘，今日灵感像波子汽水一样咕噜冒泡。",
		good: "写新功能 · 逛独立博客",
		avoid: "忘记 Ctrl+S",
		trackIdx: 0,
	},
	{
		rank: "超吉",
		flavor: "蜂蜜柠檬糖",
		tone: "lemon",
		poem: "推门便逢好天气，折腾已久的小难题今天会迎刃而解！",
		good: "打包发布 · 奖励草莓布丁",
		avoid: "过度重构",
		trackIdx: 1,
	},
	{
		rank: "中吉",
		flavor: "薄荷苏打糖",
		tone: "mint",
		poem: "午后热茶与八音盒相伴，慢慢来反而比着急走得更远。",
		good: "茶室听歌 · 整理书签",
		avoid: "熬夜调样式",
		trackIdx: 2,
	},
	{
		rank: "微甜吉",
		flavor: "芋泥薰衣草糖",
		tone: "lavender",
		poem: "糖纸里藏着一颗草莓软糖，仔细翻找就能遇见温柔小确幸。",
		good: "给友邻留言 · 拍张照片",
		avoid: "空腹写代码",
		trackIdx: 3,
	},
	{
		rank: "大吉",
		flavor: "抹茶牛奶糖",
		tone: "mint",
		poem: "微风与猫耳同时上线，今天的每一次提交都会一路绿灯。",
		good: "尝试新点子 · 喝杯奶茶",
		avoid: "不备份就删库",
		trackIdx: 4,
	},
	{
		rank: "小吉",
		flavor: "白桃汽水糖",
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

// 3. Waline 最新评论
let comments = $state<RecentCommentEntry[]>([]);
let commentsLoading = $state(true);
let commentsError = $state(false);

// 4. 友情链接随机展示 8 位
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

<aside class="av01-right-rail" aria-label="杂货铺单据、糖纸幸运袋与便签墙">
	<!-- 1. 热敏统计小发票 -->
	<section class="av01-receipt" aria-label="杂货铺站点统计小票">
		<div class="av01-receipt-top">
			<svg class="av01-receipt-flourish" viewBox="0 0 140 14" width="126" height="12" aria-hidden="true">
				<path d="M4 7 Q14 2, 24 7 T44 7 T64 7" fill="none" stroke="var(--av01-ribbon-stroke)" stroke-width="1.2" stroke-dasharray="2 1.8" stroke-linecap="round" />
				<path d="M76 7 Q86 2, 96 7 T116 7 T136 7" fill="none" stroke="var(--av01-ribbon-stroke)" stroke-width="1.2" stroke-dasharray="2 1.8" stroke-linecap="round" />
				<circle cx="70" cy="7" r="3.2" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.1" />
				<circle cx="70" cy="7" r="1.2" fill="var(--av01-cream-gold)" />
			</svg>
			<div class="av01-receipt-shop">冷汐的杂货铺</div>
			<div class="av01-receipt-sub mj-tabular">草莓糖纸盘点 · {todayKey}</div>
		</div>

		<div class="av01-receipt-dash" aria-hidden="true"></div>

		<dl class="av01-receipt-items">
			<div class="av01-r-line">
				<dt>文章篇数</dt>
				<span class="av01-r-dots" aria-hidden="true"></span>
				<dd class="mj-tabular">{stats.postCount} 篇</dd>
			</div>
			<div class="av01-r-line">
				<dt>开源项目</dt>
				<span class="av01-r-dots" aria-hidden="true"></span>
				<dd class="mj-tabular">{stats.projectCount} 件</dd>
			</div>
			<div class="av01-r-line">
				<dt>累计字数</dt>
				<span class="av01-r-dots" aria-hidden="true"></span>
				<dd class="mj-tabular">{formattedTotalWords}</dd>
			</div>
			<div class="av01-r-line">
				<dt>运行天数</dt>
				<span class="av01-r-dots" aria-hidden="true"></span>
				<dd class="mj-tabular">{runningDays} 天</dd>
			</div>
			<div class="av01-r-line">
				<dt>友情链接</dt>
				<span class="av01-r-dots" aria-hidden="true"></span>
				<dd class="mj-tabular">{stats.friendCount} 位</dd>
			</div>
			<div class="av01-r-line">
				<dt>最近更新</dt>
				<span class="av01-r-dots" aria-hidden="true"></span>
				<dd class="mj-tabular">{stats.lastUpdated}</dd>
			</div>
		</dl>

		<div class="av01-receipt-crease" aria-hidden="true"></div>

		<div class="av01-receipt-gift">
			<div class="av01-gift-row">
				<span class="av01-gift-label">
					<MacaronIcon name="gift" size={13} />
					<span>今日附赠</span>
				</span>
				<strong class="av01-gift-val">{ZAKKA_GIFTS[giftIndex]}</strong>
			</div>
			<button type="button" class="av01-lace-btn av01-reprint-btn" onclick={reprintGift}>
				<MacaronIcon name="refresh" size={12} />
				<span>换份小礼</span>
			</button>
		</div>

		<div class="av01-receipt-dash" aria-hidden="true"></div>

		<div class="av01-receipt-bottom">
			<div class="av01-barcode-box">
				<svg class="av01-barcode-svg" viewBox="0 0 132 28" aria-hidden="true">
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
				<span class="av01-barcode-no mj-tabular">{receiptSerial}</span>
			</div>

			<button
				type="button"
				class="av01-stamp-pad"
				aria-label={todayVisitors !== null ? `今日访客 ${todayVisitors} 人，点击重新盖章` : "杂货铺今日访客印章，点击盖章"}
				onclick={handleReceiptStamp}
			>
				{#key stampAnimKey}
					<span class="av01-inked-seal" class:is-fresh-thud={hasManualStamp}>
						<span class="av01-seal-label">今日访客</span>
						<strong class="av01-seal-num mj-tabular">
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
						<span class="av01-seal-burst" aria-hidden="true">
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

	<!-- 2. 重点精雕：丝带系口糖纸幸运签袋（Ribbon-Tied Candy Paper Fortune Pouch） -->
	<section class="av01-fortune-pouch" aria-label="丝带糖纸每日幸运签袋">
		<!-- 褶皱束口扇形糖纸袋口 + 居中缎带大蝴蝶结 -->
		<div class="av01-pouch-crest" aria-hidden="true">
			<span class="av01-pouch-ruffle"></span>
			<svg class="av01-pouch-bow" viewBox="0 0 116 26" width="110" height="24">
				<path d="M4 12h36M76 12h36" stroke="var(--av01-ribbon-stroke)" stroke-width="1.4" stroke-dasharray="3 2.5" stroke-linecap="round" />
				<path d="M58 12 C51 4, 41 5, 43 12 C41 19, 51 20, 58 12 Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.45" stroke-linejoin="round" />
				<path d="M58 12 C65 4, 75 5, 73 12 C75 19, 65 20, 58 12 Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.45" stroke-linejoin="round" />
				<path d="M55 15 L48 24 M61 15 L68 24" stroke="var(--av01-ribbon-stroke)" stroke-width="1.45" stroke-linecap="round" />
				<circle cx="58" cy="12" r="3.1" fill="var(--av01-cream-gold)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.35" />
			</svg>
		</div>

		<div class="av01-pouch-body">
			<div class="av01-pouch-top">
				<!-- 丝带糖纸束口袋手绘插画（摇晃时内部糖纸签轻轻弹动） -->
				<div class="av01-sachet-ico" class:is-shaking={shakingOmikuji} aria-hidden="true">
					<svg viewBox="0 0 46 50" width="42" height="46" fill="none">
						<!-- 袋口探出的三枚彩色糖纸签 -->
						<g class="av01-sachet-slips">
							<rect x="13" y="4" width="6" height="14" rx="2.5" transform="rotate(-14 13 4)" fill="#F7C2D2" stroke="var(--av01-ribbon-stroke)" stroke-width="1.2" />
							<rect x="20" y="2" width="6" height="16" rx="2.5" fill="#F6DF98" stroke="var(--av01-cream-gold-stroke)" stroke-width="1.2" class="av01-hero-slip" />
							<rect x="28" y="4.5" width="6" height="14" rx="2.5" transform="rotate(14 28 4.5)" fill="#BEE8D7" stroke="var(--av01-leaf-stroke)" stroke-width="1.2" />
						</g>
						<!-- 束口袋身 -->
						<path
							d="M14 16 L32 16 L38.5 34.5 C40 39.5 36.5 45 31 45 L15 45 C9.5 45 6 39.5 7.5 34.5 Z"
							fill="var(--av01-paper)"
							stroke="var(--av01-ribbon-stroke)"
							stroke-width="1.55"
							stroke-linejoin="round"
						/>
						<!-- 袋身虚线车缝纹 -->
						<path d="M12.5 39.5 Q23 42.5 33.5 39.5" stroke="var(--av01-stitch)" stroke-width="1.2" stroke-dasharray="2.5 2" stroke-linecap="round" />
						<!-- 袋口系带 -->
						<rect x="12.5" y="14.5" width="21" height="4" rx="2" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.35" />
						<!-- 袋身迷你草莓章 -->
						<circle cx="23" cy="29.5" r="5.2" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.2" stroke-dasharray="2 1.4" />
						<circle cx="23" cy="29.5" r="1.8" fill="var(--av01-cream-gold)" />
					</svg>
				</div>

				<div class="av01-pouch-copy">
					<div class="av01-pouch-title">糖纸幸运签袋</div>
					<div class="av01-pouch-sub">解开丝带 · 抽一枚今日甜运</div>
				</div>

				<button
					type="button"
					class="av01-lace-btn av01-draw-btn"
					disabled={shakingOmikuji}
					onclick={drawOmikuji}
				>
					{shakingOmikuji ? "拆袋中..." : currentOmikuji ? "再抽一枚" : "抽糖纸签"}
				</button>
			</div>

			{#if currentOmikuji}
				{@const recTrack = playlist[currentOmikuji.trackIdx % Math.max(1, playlist.length)]}
				<div class={`av01-candy-slip tone-${currentOmikuji.tone}`}>
					<span class="av01-slip-ear is-l" aria-hidden="true"></span>
					<span class="av01-slip-ear is-r" aria-hidden="true"></span>

					<div class="av01-slip-head">
						<span class="mj-seal-chip is-dashed av01-slip-rank">{currentOmikuji.rank}</span>
						<span class="av01-slip-flavor">{currentOmikuji.flavor}</span>
						<span class="av01-slip-yi">宜：{currentOmikuji.good}</span>
					</div>

					<p class="av01-slip-poem">{currentOmikuji.poem}</p>

					<div class="av01-slip-foot">
						<span class="av01-slip-ji">忌：{currentOmikuji.avoid}</span>
						{#if recTrack}
							<button
								type="button"
								class="av01-soft-btn av01-slip-bgm"
								onclick={() => {
									onSelectTrack(currentOmikuji!.trackIdx % playlist.length);
									onToast(`正在为你播放今日糖纸签运曲目《${recTrack.name}》 ♪`);
								}}
							>
								<MacaronIcon name="play" size={11} />
								<span class="av01-bgm-name">听《{recTrack.name}》</span>
							</button>
						{/if}
					</div>
				</div>
			{/if}
		</div>
	</section>

	<!-- 3. 海盐横线动态便签本（1:1 严格行高横线对齐，条目间无虚线分隔） -->
	<section class="av01-memopad" aria-label="最新动态">
		<div class="av01-memopad-spine">
			<span>最新动态</span>
			<a href="/dynamic/">全部 →</a>
		</div>
		<div class="av01-memopad-perf" aria-hidden="true"></div>

		<div class="av01-memopad-pages">
			{#if dynamics.length === 0}
				<p class="av01-empty">最近很安静，还没写新便签~</p>
			{:else}
				{#each dynamics as item (item.id)}
					<a href={item.url} class="av01-memo-entry">
						<div class="av01-memo-meta">
							<time class="mj-tabular">{item.published}</time>
							{#if item.pinned}
								<span class="av01-memo-pin">置顶</span>
							{:else if item.location}
								<span class="av01-memo-loc">{item.location}</span>
							{/if}
						</div>
						<p class="av01-memo-text">{item.text}</p>
					</a>
				{/each}
			{/if}
		</div>

		<svg class="av01-memo-fold" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
			<path d="M24 0 L0 24 L24 24 Z" fill="var(--av01-bg)" />
			<path d="M24 0 L0 24 L0 6 Q0 0 6 0 Z" fill="var(--mj-sky-soft)" stroke="var(--mj-sky)" stroke-width="1.2" stroke-dasharray="2 1.5" />
			<circle cx="8" cy="8" r="1.6" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="0.9" />
		</svg>
	</section>

	<!-- 4. 重点精雕：扇贝蕾丝留言纸笺（Scalloped Lace Memo Slips） -->
	<section class="av01-comments-wall" aria-label="最新访客评论">
		<div class="mj-rail-divider">
			<h2 class="mj-divider-tag tone-lavender">最新评论</h2>
			<span class="mj-divider-line" aria-hidden="true"></span>
			<a href="/guestbook/" class="mj-divider-more">去留言 →</a>
		</div>

		{#if commentsLoading}
			<div class="av01-slips-stack">
				{#each [0, 1, 2] as idx}
					<div class={`av01-lace-slip tone-${SLIP_TONES[idx]}`} aria-hidden="true">
						<span class="av01-slip-scallop-top"></span>
						<div class="av01-sk-line w-40"></div>
						<div class="av01-sk-line w-85"></div>
					</div>
				{/each}
			</div>
		{:else if commentsError || comments.length === 0}
			<div class="av01-lace-slip tone-lemon">
				<span class="av01-slip-scallop-top" aria-hidden="true"></span>
				<p class="av01-empty">蕾丝留言夹还空着，去留言板贴第一张纸笺吧~</p>
			</div>
		{:else}
			<div class="av01-slips-stack">
				{#each comments as entry, idx (entry.id)}
					<a
						href={getCommentHref(entry)}
						class={`av01-lace-slip tone-${SLIP_TONES[idx % SLIP_TONES.length]}`}
					>
						<span class="av01-slip-scallop-top" aria-hidden="true"></span>
						<span class="av01-slip-tack" aria-hidden="true"></span>

						<div class="av01-slip-row">
							<img
								src={entry.avatar || getDiceBearGlassAvatar(entry.nick || "guest")}
								alt={entry.nick}
								width="24"
								height="24"
								loading="lazy"
								decoding="async"
								onerror={(e) => handleAvatarFallback(e, entry.nick)}
							/>
							<span class="av01-slip-nick">{entry.nick}</span>
							<span class="av01-slip-src">{extractSourceLabel(entry.url)}</span>
						</div>
						<p class="av01-slip-body">{entry.content}</p>
						<time class="av01-slip-time mj-tabular">{formatRelativeTime(entry.time)}</time>
					</a>
				{/each}
			</div>
		{/if}
	</section>

	<!-- 5. 友邻徽章板 -->
	{#if friends.length > 0}
		<section class="av01-friends-box" aria-label="友情链接">
			<div class="mj-rail-divider">
				<h2 class="mj-divider-tag tone-mint">友情链接</h2>
				<span class="mj-divider-line" aria-hidden="true"></span>
				<div class="av01-rail-actions">
					{#if friends.length > FRIEND_SHOWCASE_LIMIT}
						<button
							type="button"
							class="av01-soft-btn is-ghost av01-shuffle-btn"
							aria-label="随机换一批友邻"
							title="换一批"
							onclick={shuffleFriends}
						>
							<MacaronIcon name="refresh" size={12} />
						</button>
					{/if}
					<a href="/friends/" class="mj-divider-more">全部友链 →</a>
				</div>
			</div>
			<div class="av01-badges-board">
				{#each visibleFriends as f (f.siteurl)}
					<a
						href={f.siteurl}
						target="_blank"
						rel="noopener noreferrer"
						class="av01-friend-badge"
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

	<!-- 6. 和纸胶带三联拍立得旅途相册 -->
	{#if albums.length > 0}
		<section class="av01-albums-box" aria-label="旅途相册">
			<div class="mj-rail-divider">
				<h2 class="mj-divider-tag tone-lemon">旅途相册</h2>
				<span class="mj-divider-line" aria-hidden="true"></span>
				<a href="/gallery/" class="mj-divider-more">全部相册 →</a>
			</div>
			<div class="av01-polaroids-row">
				{#each albums.slice(0, 3) as album, i (album.id)}
					<a
						href={album.url}
						class="av01-polaroid-print"
						aria-label={album.name}
						title={album.name}
					>
						<span class={`av01-p-tape ${i === 0 ? "mj-tape-pink" : i === 1 ? "mj-tape-mint" : "mj-tape-sky"}`} aria-hidden="true"></span>
						<div class="av01-p-frame">
							<img src={album.cover} alt={album.name} loading="eager" decoding="async" />
						</div>
						<span class="av01-p-caption">{album.name.split("·")[0].trim()}</span>
					</a>
				{/each}
			</div>
		</section>
	{/if}
</aside>

<style>
	.av01-right-rail {
		display: flex;
		flex-direction: column;
		gap: 1.4rem;
		padding-top: 0.45rem;
	}

	/* 1. 锯齿热敏小发票 */
	.av01-receipt {
		position: relative;
		padding: 1.12rem 1.08rem 1.05rem;
		background-color: var(--av01-paper);
		background-image: var(--av01-cotton-grain);
		background-size: 180px 180px;
		filter: drop-shadow(0 4px 10px rgba(108, 62, 74, 0.09));
		font-family: var(--mj-font-mono);
		margin: 7px 0;
		transition: filter 0.24s ease;
	}

	:global(html.dark) .av01-receipt {
		filter: drop-shadow(0 6px 14px rgba(4, 2, 10, 0.48));
	}

	.av01-receipt:hover {
		filter: drop-shadow(0 10px 20px rgba(108, 62, 74, 0.14));
	}

	.av01-receipt::before,
	.av01-receipt::after {
		content: "";
		position: absolute;
		left: 0;
		right: 0;
		height: 7px;
		background-size: 12px 7px;
		background-repeat: repeat-x;
	}

	.av01-receipt::before {
		top: -6.5px;
		background-image:
			linear-gradient(135deg, transparent 43%, color-mix(in srgb, var(--av01-paper) 48%, transparent) 50%, var(--av01-paper) 57%),
			linear-gradient(225deg, transparent 43%, color-mix(in srgb, var(--av01-paper) 48%, transparent) 50%, var(--av01-paper) 57%);
	}

	.av01-receipt::after {
		bottom: -6.5px;
		background-image:
			linear-gradient(45deg, transparent 43%, color-mix(in srgb, var(--av01-paper) 48%, transparent) 50%, var(--av01-paper) 57%),
			linear-gradient(315deg, transparent 43%, color-mix(in srgb, var(--av01-paper) 48%, transparent) 50%, var(--av01-paper) 57%);
	}

	.av01-receipt-top {
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		margin-bottom: 0.6rem;
	}

	.av01-receipt-flourish { display: block; margin-bottom: 0.22rem; }

	.av01-receipt-shop {
		font-family: var(--mj-font-display);
		font-size: 0.98rem;
		font-weight: 700;
		letter-spacing: 0.06em;
		color: var(--mj-ink);
	}

	.av01-receipt-sub {
		margin-top: 0.14rem;
		font-size: 0.67rem;
		color: var(--mj-ink-3);
	}

	.av01-receipt-dash {
		border-top: 1.5px dashed var(--av01-stitch);
		margin: 0.58rem 0;
	}

	.av01-receipt-items {
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}

	.av01-r-line {
		display: flex;
		align-items: baseline;
		gap: 0.35rem;
		font-size: 0.78rem;
		padding: 1px 2px;
		border-radius: 4px;
		transition: background-color 0.14s ease;
	}

	.av01-r-line:hover {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 48%, transparent);
	}

	.av01-r-line dt { color: var(--mj-ink-2); white-space: nowrap; }
	.av01-r-dots {
		flex: 1;
		border-bottom: 1px dotted var(--av01-stitch);
		transform: translateY(-3px);
	}
	.av01-r-line dd { margin: 0; font-weight: 700; color: var(--mj-ink); white-space: nowrap; }

	.av01-receipt-crease {
		margin: 0.6rem 0;
		border-top: 1px dotted var(--av01-stitch-muted);
	}

	.av01-receipt-gift {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.4rem;
		padding: 0.4rem 0.52rem;
		border-radius: 8px;
		background-color: var(--av01-paper-blush);
		border: 1px dashed var(--av01-stitch-muted);
	}

	.av01-gift-row { display: flex; flex-direction: column; gap: 0.12rem; min-width: 0; }
	.av01-gift-label {
		display: inline-flex;
		align-items: center;
		gap: 0.24rem;
		font-size: 0.66rem;
		color: var(--mj-ink-3);
	}
	.av01-gift-val {
		font-family: var(--mj-font-body);
		font-size: 0.78rem;
		color: var(--mj-accent-ink);
	}

	.av01-reprint-btn {
		gap: 0.22rem;
		padding: 0.22rem 0.5rem;
		font-family: var(--mj-font-body);
		font-size: 0.68rem;
		font-weight: 700;
		flex-shrink: 0;
	}

	.av01-reprint-btn :global(svg) { transition: transform 0.34s var(--av01-ease); }
	.av01-reprint-btn:hover :global(svg) { transform: rotate(180deg); }

	.av01-receipt-bottom {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.6rem;
		padding-top: 0.18rem;
	}

	.av01-barcode-box { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
	.av01-barcode-svg { width: 118px; height: 26px; fill: var(--mj-ink); opacity: 0.82; }
	.av01-barcode-no { font-size: 0.58rem; color: var(--mj-ink-3); letter-spacing: 0.04em; }

	.av01-stamp-pad {
		position: relative;
		width: 64px;
		height: 64px;
		flex-shrink: 0;
		padding: 0;
		border: none;
		background: transparent;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
	}

	.av01-inked-seal {
		width: 58px;
		height: 58px;
		border-radius: 999px;
		border: 1.8px dashed var(--mj-seal);
		box-shadow: inset 0 0 0 2px var(--av01-paper), inset 0 0 0 3px color-mix(in srgb, var(--mj-seal) 52%, transparent);
		color: var(--mj-seal-ink);
		background-color: color-mix(in srgb, var(--mj-pink-soft) 56%, var(--av01-paper));
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 1px;
		font-family: var(--mj-font-display);
		line-height: 1.1;
		transform: rotate(-9deg);
		transition: transform 0.22s var(--av01-ease), background-color 0.18s ease;
	}

	.av01-stamp-pad:hover .av01-inked-seal {
		background-color: color-mix(in srgb, var(--mj-pink-soft) 84%, var(--av01-paper));
		transform: rotate(-5deg);
	}

	.av01-inked-seal.is-fresh-thud {
		animation: mjStampThud 0.36s var(--av01-ease) forwards;
	}

	.av01-seal-label { font-size: 0.58rem; font-weight: 700; }
	.av01-seal-num { font-family: var(--mj-font-mono); font-size: 0.74rem; font-weight: 800; line-height: 1.05; }
	.av01-seal-num small { font-family: var(--mj-font-display); font-size: 0.56rem; margin-left: 1px; }

	.av01-seal-burst { position: absolute; inset: 50% auto auto 50%; pointer-events: none; }
	.av01-seal-burst i {
		position: absolute;
		width: 6px;
		height: 6px;
		border-radius: 999px;
		animation: mjSparkleBurst 0.54s var(--av01-ease) forwards;
	}

	/* 2. 丝带糖纸幸运签袋 */
	.av01-fortune-pouch {
		position: relative;
		padding: 0 0.48rem 0.54rem;
		margin-top: 6px;
		border-radius: 16px;
		border: 1.2px solid color-mix(in srgb, var(--av01-ribbon-stroke) 48%, var(--mj-border));
		background-color: var(--av01-pouch-fill);
		background-image: var(--av01-candy-stripes);
		box-shadow: var(--av01-shadow-card);
		transition: border-color 0.22s ease, box-shadow 0.24s ease;
	}

	.av01-fortune-pouch:hover {
		border-color: var(--mj-accent);
		box-shadow: var(--av01-shadow-hover);
	}

	.av01-pouch-crest {
		position: relative;
		display: flex;
		justify-content: center;
		margin-top: -10px;
		margin-bottom: 0.2rem;
		pointer-events: none;
	}

	.av01-pouch-ruffle {
		position: absolute;
		top: 0;
		left: 14px;
		right: 14px;
		height: 10px;
		background-image: var(--av01-scallop-top);
		background-repeat: repeat-x;
		background-size: 24px 10px;
	}

	.av01-pouch-bow {
		position: relative;
		z-index: 2;
		margin-top: 2px;
	}

	.av01-pouch-body {
		padding: 0.64rem 0.68rem 0.7rem;
		border-radius: 11px;
		border: 1.25px dashed color-mix(in srgb, var(--av01-ribbon-stroke) 48%, var(--mj-border));
		background-color: color-mix(in srgb, var(--av01-paper) 94%, transparent);
	}

	.av01-pouch-top {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.av01-sachet-ico {
		display: inline-flex;
		flex-shrink: 0;
		transform-origin: center bottom;
		transition: transform 0.26s var(--av01-spring);
	}

	.av01-sachet-ico:hover:not(.is-shaking) {
		transform: rotate(-5deg) scale(1.04);
	}

	.av01-sachet-ico :global(.av01-hero-slip) {
		transition: transform 0.26s var(--av01-spring);
	}

	.av01-sachet-ico:hover:not(.is-shaking) :global(.av01-hero-slip) {
		transform: translateY(-2.5px);
	}

	.av01-sachet-ico.is-shaking {
		animation: mjOmikujiShake 0.44s ease infinite;
	}

	.av01-pouch-copy { flex: 1; min-width: 0; }
	.av01-pouch-title {
		font-family: var(--mj-font-display);
		font-size: 0.9rem;
		font-weight: 700;
		color: var(--mj-ink);
	}
	.av01-pouch-sub { font-size: 0.68rem; color: var(--mj-ink-2); }

	.av01-draw-btn {
		padding: 0.34rem 0.68rem;
		color: var(--mj-seal-ink);
		font-size: 0.72rem;
		font-weight: 700;
		flex-shrink: 0;
	}

	/* 糖纸拧耳幸运签纸 */
	.av01-candy-slip {
		position: relative;
		margin-top: 0.74rem;
		padding: 0.74rem 0.84rem 0.68rem;
		border-radius: 10px;
		border: 1.35px dashed var(--av01-stitch);
		background-color: var(--av01-paper);
		box-shadow: var(--mj-shadow-sm);
		animation: av01SlipUnfold 0.26s var(--av01-ease);
	}

	@keyframes av01SlipUnfold {
		from { opacity: 0; transform: translateY(-6px) scaleY(0.92); }
		to { opacity: 1; transform: translateY(0) scaleY(1); }
	}

	.av01-slip-ear {
		position: absolute;
		top: 50%;
		width: 8px;
		height: 8px;
		border-radius: 999px;
		background: var(--av01-pouch-fill);
		border: 1.2px dashed var(--av01-stitch);
		transform: translateY(-50%);
	}
	.av01-slip-ear.is-l { left: -5px; }
	.av01-slip-ear.is-r { right: -5px; }

	.av01-slip-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.36rem;
		margin-bottom: 0.36rem;
	}

	.av01-slip-rank {
		padding: 0.08rem 0.44rem;
		font-size: 0.75rem;
		background-color: color-mix(in srgb, var(--mj-pink-soft) 74%, var(--av01-paper));
	}

	.av01-slip-flavor {
		padding: 0.06rem 0.4rem;
		border-radius: 5px;
		background-color: var(--mj-lemon-soft);
		color: var(--mj-lemon-ink);
		font-size: 0.65rem;
		font-weight: 700;
	}

	.av01-slip-yi {
		font-size: 0.71rem;
		font-weight: 600;
		color: var(--mj-mint-ink);
		width: 100%;
	}

	.av01-slip-poem {
		margin: 0 0 0.5rem;
		font-size: 0.78rem;
		line-height: 1.56;
		color: var(--mj-ink);
	}

	.av01-slip-foot {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.42rem;
		padding-top: 0.44rem;
		border-top: 1px dotted var(--av01-stitch-muted);
	}

	.av01-slip-ji { font-size: 0.71rem; color: var(--mj-ink-3); }

	.av01-slip-bgm {
		--btn-accent: var(--mj-mint);
		--btn-ink: var(--mj-mint-ink);
		--btn-soft: var(--mj-mint-soft);
		gap: 0.28rem;
		max-width: 100%;
		padding: 0.24rem 0.6rem;
		color: var(--mj-mint-ink);
		font-size: 0.7rem;
		font-weight: 700;
	}

	.av01-bgm-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* 3. 海盐横线动态便签本（1:1 严格行高对齐，条目间无分隔线） */
	.av01-memopad {
		position: relative;
		border-radius: 14px 14px 4px 14px;
		border: 1px solid color-mix(in srgb, var(--mj-sky) 44%, var(--mj-border));
		background-color: var(--av01-paper);
		background-image: var(--av01-cotton-grain);
		box-shadow: var(--av01-shadow-card);
		overflow: hidden;
	}

	.av01-memopad-spine {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.56rem 0.9rem;
		background-color: color-mix(in srgb, var(--mj-sky-soft) 76%, var(--av01-paper));
		color: var(--mj-sky-ink);
		font-family: var(--mj-font-display);
		font-size: 0.88rem;
		font-weight: 700;
	}

	.av01-memopad-spine a {
		font-family: var(--mj-font-body);
		font-size: 0.73rem;
		color: inherit;
		opacity: 0.85;
		text-decoration: none;
	}

	.av01-memopad-perf {
		height: 6px;
		border-bottom: 1.5px dotted color-mix(in srgb, var(--mj-sky) 64%, var(--mj-border-strong));
		background-color: var(--av01-paper);
	}

	.av01-memopad-pages {
		padding: 0.64rem 0.9rem 1.05rem;
		display: flex;
		flex-direction: column;
		gap: 0.68rem;
	}

	.av01-memo-entry {
		display: block;
		text-decoration: none;
		color: var(--mj-ink);
	}

	.av01-memo-entry:hover .av01-memo-text { color: var(--mj-accent-ink); }

	.av01-memo-meta {
		display: flex;
		align-items: center;
		justify-content: space-between;
		font-size: 0.69rem;
		font-weight: 700;
		color: var(--mj-sky-ink);
		margin-bottom: 0.22rem;
	}

	.av01-memo-pin {
		padding: 0.04rem 0.4rem;
		border-radius: 5px;
		background-color: var(--mj-lemon-soft);
		color: var(--mj-lemon-ink);
		font-size: 0.64rem;
	}

	.av01-memo-loc { color: var(--mj-ink-3); font-weight: 500; }

	/* 1:1 严格行高横线对齐，条目间无虚线分隔 */
	.av01-memo-text {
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

	.av01-memo-fold {
		position: absolute;
		right: 0;
		bottom: 0;
		pointer-events: none;
	}

	/* 4. 扇贝蕾丝留言纸笺（Scalloped Lace Memo Slips） */
	.av01-slips-stack {
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
		padding-top: 6px;
	}

	.av01-lace-slip {
		--slip-accent: var(--mj-pink);
		position: relative;
		display: block;
		padding: 0.72rem 0.84rem 0.64rem;
		border-radius: 0 0 11px 11px;
		border: 1.2px dashed color-mix(in srgb, var(--slip-accent) 46%, var(--mj-border));
		border-top: none;
		box-shadow: var(--mj-shadow-sm);
		text-decoration: none;
		color: var(--mj-ink);
		transition:
			border-color 0.2s ease,
			box-shadow 0.24s ease;
	}

	.av01-lace-slip:hover {
		border-color: var(--slip-accent);
		box-shadow: var(--av01-shadow-hover);
	}

	.av01-lace-slip.tone-pink { --slip-accent: var(--mj-pink); background-color: var(--mj-pink-tint); }
	.av01-lace-slip.tone-mint { --slip-accent: var(--mj-mint); background-color: var(--mj-mint-tint); }
	.av01-lace-slip.tone-lemon { --slip-accent: var(--mj-lemon); background-color: var(--mj-lemon-note); }
	.av01-lace-slip.tone-sky { --slip-accent: var(--mj-sky); background-color: var(--mj-sky-tint); }

	/* 纸笺顶部扇贝蕾丝边 */
	.av01-slip-scallop-top {
		position: absolute;
		left: -1px;
		right: -1px;
		top: -8px;
		height: 9px;
		background-image: var(--av01-scallop-top);
		background-repeat: repeat-x;
		background-size: 20px 9px;
		pointer-events: none;
	}

	/* 右上角小缎带结固定点 */
	.av01-slip-tack {
		position: absolute;
		top: 6px;
		right: 10px;
		width: 8px;
		height: 8px;
		border-radius: 999px;
		background: var(--av01-paper);
		border: 1.6px solid var(--slip-accent);
		pointer-events: none;
	}

	.av01-slip-row {
		display: flex;
		align-items: center;
		gap: 0.42rem;
		margin-bottom: 0.3rem;
		padding-right: 12px;
	}

	.av01-slip-row img {
		width: 24px;
		height: 24px;
		border-radius: 999px;
		object-fit: cover;
		border: 1.5px solid var(--av01-paper);
	}

	.av01-slip-nick {
		font-size: 0.78rem;
		font-weight: 700;
		color: var(--mj-ink);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.av01-slip-src {
		margin-left: auto;
		padding: 0.04rem 0.38rem;
		border-radius: 5px;
		background: var(--av01-paper);
		border: 1px dashed color-mix(in srgb, var(--slip-accent) 44%, var(--mj-border));
		font-size: 0.62rem;
		font-weight: 700;
		color: var(--mj-ink-2);
	}

	.av01-slip-body {
		margin: 0;
		font-size: 0.77rem;
		line-height: 1.52;
		color: var(--mj-ink-2);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.av01-slip-time {
		display: block;
		margin-top: 0.24rem;
		font-size: 0.65rem;
		color: var(--mj-ink-3);
	}

	.av01-sk-line {
		height: 9px;
		border-radius: 999px;
		background: var(--mj-border);
		margin-bottom: 0.4rem;
	}
	.av01-sk-line.w-40 { width: 42%; }
	.av01-sk-line.w-85 { width: 85%; margin-bottom: 0; }

	.av01-empty {
		margin: 0;
		font-size: 0.78rem;
		color: var(--mj-ink-3);
		text-align: center;
		padding: 0.5rem 0;
	}

	/* 5. 友邻徽章板 */
	.av01-rail-actions {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
	}

	.av01-shuffle-btn {
		width: 1.56rem;
		height: 1.56rem;
		padding: 0;
		border-radius: 999px;
		color: var(--mj-ink-3);
	}

	.av01-shuffle-btn :global(svg) { transition: transform 0.34s var(--av01-ease); }
	.av01-shuffle-btn:hover :global(svg) { transform: rotate(180deg); }

	.av01-badges-board {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 0.6rem;
		justify-items: center;
		padding: 0.82rem 0.68rem;
		border-radius: 14px;
		background-color: var(--av01-paper);
		background-image: var(--av01-cotton-grain);
		border: 1.2px dashed color-mix(in srgb, var(--av01-lace-stroke) 64%, var(--mj-border));
		box-shadow: var(--av01-shadow-card);
	}

	.av01-friend-badge {
		display: block;
		width: 44px;
		height: 44px;
		padding: 2.5px;
		border-radius: 999px;
		background: var(--av01-paper);
		border: 1.3px dashed var(--mj-border-strong);
		box-shadow: var(--mj-shadow-sm);
		transition: transform 0.24s var(--av01-spring), border-color 0.18s ease;
	}

	.av01-friend-badge:hover {
		border-color: var(--mj-accent);
		transform: scale(1.07);
	}

	.av01-friend-badge img {
		width: 100%;
		height: 100%;
		border-radius: 999px;
		object-fit: cover;
		display: block;
	}

	/* 6. 旅途三联拍立得 */
	.av01-polaroids-row {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.55rem;
		padding-top: 0.35rem;
	}

	.av01-polaroid-print {
		position: relative;
		display: flex;
		flex-direction: column;
		padding: 6px 6px 8px;
		border-radius: 8px;
		border: 1px solid var(--mj-border);
		background-color: var(--av01-paper);
		box-shadow: var(--mj-shadow-sm);
		text-decoration: none;
		transition: border-color 0.2s ease, box-shadow 0.24s ease;
	}

	.av01-polaroid-print:hover {
		border-color: var(--mj-accent);
		box-shadow: var(--av01-shadow-hover);
	}

	.av01-p-tape {
		position: absolute;
		top: -7px;
		left: 50%;
		transform: translateX(-50%);
		width: 34px;
		height: 11px;
		opacity: 0.9;
		z-index: 4;
	}

	.av01-p-frame {
		aspect-ratio: 1 / 1;
		overflow: hidden;
		border-radius: 4px;
		background: var(--av01-paper-inset);
		border: 1px solid var(--mj-border);
	}

	.av01-p-frame img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
		transition: transform 0.32s var(--av01-ease);
	}

	.av01-polaroid-print:hover .av01-p-frame img { transform: scale(1.07); }

	.av01-p-caption {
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
