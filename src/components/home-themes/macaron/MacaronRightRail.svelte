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
	"焦糖布丁 ×1",
	"无 Bug 护身符 ×1",
	"热腾腾小笼包 ×1",
	"樱花和纸胶带 ×1",
	"猫耳模切贴纸包 ×1",
	"手冲乌龙热茶 ×1",
];

let giftIndex = $state(0);
let todayVisitors = $state<number | null>(null);
let todayPageviews = $state<number | null>(null);
let visitorsLoading = $state(true);
let stampAnimKey = $state(0);
let hasManualStamp = $state(false);

// 2. 杂货铺每日幸运签筒（Omikuji）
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
		good: "打包发布 · 奖励焦糖布丁",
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
		poem: "把今天的心情折进手账页，哪怕平淡也值得被认真收藏。",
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

// 4. 友情链接随机抽选 8 位（每次进站随机展示，也可点击换一批）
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
	// 每日种子赠品 & 随机抽选 8 位友邻
	const dayNum = new Date().getDate();
	giftIndex = dayNum % ZAKKA_GIFTS.length;
	if (friends.length > FRIEND_SHOWCASE_LIMIT) {
		shuffledFriends = pickRandomFriends(friends);
	}

	let disposed = false;

	// 联动全站洞察系统（与 /stats/ 页面同源接口，5 分钟 sessionStorage 轻量缓存）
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
	<!-- 1. 杂货铺热敏小发票 -->
	<section class="mj-thermal-receipt" aria-label="杂货铺站点统计小票">
		<div class="mj-receipt-top">
			<div class="mj-receipt-shop">★ 冷汐的杂货铺 ★</div>
			<div class="mj-receipt-sub mj-tabular">小店盘点 · {todayKey}</div>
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

		<!-- 中段折痕与随机赠品彩蛋行 -->
		<div class="mj-receipt-crease" aria-hidden="true"></div>

		<div class="mj-receipt-gift">
			<div class="mj-gift-row">
				<span class="mj-gift-label">
					<MacaronIcon name="gift" size={13} />
					<span>今日附赠</span>
				</span>
				<strong class="mj-gift-val">{ZAKKA_GIFTS[giftIndex]}</strong>
			</div>
			<button type="button" class="mj-reprint-btn" onclick={reprintGift}>
				<MacaronIcon name="refresh" size={12} />
				<span>换份小礼</span>
			</button>
		</div>

		<div class="mj-receipt-dash" aria-hidden="true"></div>

		<!-- 矢量条形码 + 可点击落印红泥章 -->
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

	<!-- 2. 杂货铺彩蛋：温润牛皮纸御神签袋（与上方纯白小票拉开一白一牛皮的材质对比） -->
	<section class="mj-omikuji-box" aria-label="杂货铺每日幸运签筒">
		<div class="mj-omikuji-frame">
			<div class="mj-omikuji-top">
				<div class="mj-omi-shaker" class:is-shaking={shakingOmikuji} aria-hidden="true">
					<MacaronIcon name="fortune" size={20} />
				</div>
				<div class="mj-omi-copy">
					<div class="mj-omi-title">今日幸运签</div>
					<div class="mj-omi-sub">摇一签，看看运势与推荐歌曲</div>
				</div>
				<button type="button" class="mj-omi-btn" disabled={shakingOmikuji} onclick={drawOmikuji}>
					{shakingOmikuji ? "摇签中..." : currentOmikuji ? "再抽一签" : "摇一签"}
				</button>
			</div>

			{#if currentOmikuji}
				{@const recTrack = playlist[currentOmikuji.trackIdx % Math.max(1, playlist.length)]}
				<div class={`mj-omi-slip tone-${currentOmikuji.tone}`}>
					<div class="mj-omi-slip-head">
						<span class="mj-omi-rank">{currentOmikuji.rank}</span>
						<span class="mj-omi-yi">宜：{currentOmikuji.good}</span>
					</div>
					<p class="mj-omi-poem">{currentOmikuji.poem}</p>
					<div class="mj-omi-slip-foot">
						<span class="mj-omi-ji">忌：{currentOmikuji.avoid}</span>
						{#if recTrack}
							<button
								type="button"
								class="mj-omi-bgm"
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

	<!-- 3. 顶部涂胶撕页动态便签本 -->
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
	</section>

	<!-- 4. 彩色留言小纸条（Waline 真实留言） -->
	<section class="mj-cork-wall" aria-label="最新访客评论">
		<div class="mj-wall-head">
			<span class="mj-wall-label">最新评论</span>
			<a href="/guestbook/" class="mj-wall-more">去留言 →</a>
		</div>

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
				<p class="mj-empty-note">墙上还空着，去留言板贴第一张纸条吧~</p>
			</div>
		{:else}
			<div class="mj-slips-stack">
				{#each comments as entry, idx (entry.id)}
					<a
						href={getCommentHref(entry)}
						class={`mj-note-slip tone-${SLIP_TONES[idx % SLIP_TONES.length]}`}
					>
						<span class="mj-slip-tape" aria-hidden="true"></span>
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
	</section>

	<!-- 5. 桌面直贴：随机友邻徽章 + 旅途拍立得 -->
	{#if friends.length > 0}
		<section class="mj-desk-pins" aria-label="友情链接">
			<div class="mj-desk-mini-head">
				<span>友情链接</span>
				<div class="mj-desk-head-actions">
					{#if friends.length > FRIEND_SHOWCASE_LIMIT}
						<button
							type="button"
							class="mj-friends-shuffle"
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
		gap: 1.35rem;
		padding-top: 0.45rem;
	}

	/* 1. 加长版真·热敏小发票（drop-shadow 紧贴上下锯齿边缘，无硬直黑影切锯齿） */
	.mj-thermal-receipt {
		position: relative;
		padding: 1.15rem 1.1rem 1.05rem;
		background: var(--mj-paper);
		border-radius: 0;
		filter: drop-shadow(0 4px 8px rgba(84, 58, 42, 0.11));
		font-family: var(--mj-font-mono);
		margin: 7px 0;
		transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), filter 0.24s ease;
	}

	:global(html.dark) .mj-thermal-receipt {
		filter: drop-shadow(0 6px 14px rgba(4, 2, 8, 0.55));
	}

	.mj-thermal-receipt:hover {
		transform: translateY(-2px);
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
			linear-gradient(135deg, transparent 50%, var(--mj-paper) 50%),
			linear-gradient(225deg, transparent 50%, var(--mj-paper) 50%);
	}

	.mj-thermal-receipt::after {
		bottom: -6.5px;
		background-image:
			linear-gradient(45deg, transparent 50%, var(--mj-paper) 50%),
			linear-gradient(315deg, transparent 50%, var(--mj-paper) 50%);
	}

	.mj-receipt-top {
		text-align: center;
		margin-bottom: 0.65rem;
	}

	.mj-receipt-shop {
		font-family: var(--mj-font-display);
		font-size: 0.98rem;
		font-weight: 700;
		letter-spacing: 0.06em;
		color: var(--mj-ink);
	}

	.mj-receipt-sub {
		margin-top: 0.16rem;
		font-size: 0.68rem;
		color: var(--mj-ink-3);
	}

	.mj-receipt-dash {
		border-top: 1.5px dashed var(--mj-border-strong);
		margin: 0.62rem 0;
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
		background: var(--mj-paper-warm);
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
		border-bottom: 1px dotted var(--mj-border-strong);
		transform: translateY(-3px);
		transition: border-color 0.16s ease;
	}

	.mj-r-line dd {
		margin: 0;
		font-weight: 700;
		color: var(--mj-ink);
		white-space: nowrap;
	}

	/* 纸张中段虚线裁切线（去脏渐变） */
	.mj-receipt-crease {
		height: 0;
		margin: 0.65rem 0;
		border-top: 1px dashed var(--mj-border);
	}

	.mj-receipt-gift {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.4rem;
		padding: 0.35rem 0.48rem;
		border-radius: 4px;
		background: var(--mj-paper-warm);
		border: 1px dashed var(--mj-border-strong);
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
		display: inline-flex;
		align-items: center;
		gap: 0.22rem;
		padding: 0.22rem 0.45rem;
		border-radius: 4px;
		border: 1px solid var(--mj-border-strong);
		background: var(--mj-paper);
		color: var(--mj-ink-2);
		font-family: var(--mj-font-body);
		font-size: 0.68rem;
		font-weight: 600;
		cursor: pointer;
		flex-shrink: 0;
		transition: border-color 0.16s ease, color 0.16s ease, background-color 0.16s ease;
	}

	.mj-reprint-btn :global(svg) {
		display: block;
		flex-shrink: 0;
		transform-origin: center center;
		transition: transform 0.34s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-reprint-btn:hover {
		border-color: var(--mj-accent);
		background: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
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
		border-radius: 8px;
		border: 1.5px dashed var(--mj-border-strong);
		background: transparent;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		transition: border-color 0.16s ease, background-color 0.16s ease;
	}

	.mj-stamp-pad:hover {
		border-color: var(--mj-seal);
		background: var(--mj-pink-tint);
	}

	.mj-stamp-pad.is-stamped,
	.mj-stamp-pad.is-stamped:hover {
		border-color: transparent;
		background: transparent;
	}

	.mj-inked-seal {
		width: 56px;
		height: 56px;
		border-radius: 999px;
		border: 2px solid var(--mj-seal);
		box-shadow: inset 0 0 0 2px var(--mj-paper), inset 0 0 0 3px color-mix(in srgb, var(--mj-seal) 65%, transparent);
		color: var(--mj-seal-ink);
		background: color-mix(in srgb, var(--mj-pink-soft) 55%, transparent);
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 1px;
		font-family: var(--mj-font-display);
		line-height: 1.1;
		transform: rotate(-9deg);
		opacity: 0.94;
		transition: transform 0.2s ease, opacity 0.16s ease;
	}

	.mj-stamp-pad:hover .mj-inked-seal {
		opacity: 1;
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

	/* 2. 每日幸运签：温润牛皮纸御神签袋（去顶胶带，配朱红细内框，与纯白小票材质分层） */
	.mj-omikuji-box {
		position: relative;
		padding: 0.36rem;
		border-radius: 10px;
		border: 1.5px solid var(--mj-kraft-border);
		background: var(--mj-kraft);
		box-shadow: var(--mj-shadow-paper);
		transition:
			transform 0.24s cubic-bezier(0.22, 1, 0.36, 1),
			box-shadow 0.24s ease,
			border-color 0.2s ease;
	}

	.mj-omikuji-box:hover {
		transform: translateY(-2px);
		border-color: color-mix(in srgb, var(--mj-seal) 55%, var(--mj-kraft-border));
		box-shadow: var(--mj-shadow-hover);
	}

	.mj-omikuji-frame {
		padding: 0.66rem 0.68rem 0.64rem;
		border-radius: 7px;
		border: 1px dashed color-mix(in srgb, var(--mj-seal) 48%, var(--mj-kraft-border));
	}

	.mj-omikuji-top {
		display: flex;
		align-items: center;
		gap: 0.56rem;
	}

	.mj-omi-shaker {
		width: 2.3rem;
		height: 2.3rem;
		border-radius: 8px;
		background: color-mix(in srgb, var(--mj-paper) 88%, var(--mj-pink-soft));
		border: 1.5px solid color-mix(in srgb, var(--mj-seal) 45%, var(--mj-kraft-border));
		color: var(--mj-seal-ink);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.16s ease;
	}

	.mj-omikuji-box:hover .mj-omi-shaker:not(.is-shaking) {
		border-color: var(--mj-seal);
	}

	.mj-omi-shaker.is-shaking {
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
		font-size: 0.7rem;
		color: var(--mj-ink-2);
	}

	.mj-omi-btn {
		padding: 0.34rem 0.76rem;
		border-radius: 999px;
		border: 1.5px solid var(--mj-seal);
		background: var(--mj-paper);
		color: var(--mj-seal-ink);
		font-size: 0.74rem;
		font-weight: 700;
		cursor: pointer;
		flex-shrink: 0;
		transition: transform 0.16s ease, background-color 0.16s ease;
	}

	.mj-omi-btn:hover:not(:disabled) {
		background: var(--mj-pink-soft);
		transform: translateY(-1px);
	}

	.mj-omi-btn:disabled {
		opacity: 0.65;
		cursor: wait;
	}

	.mj-omi-slip {
		margin-top: 0.7rem;
		padding: 0.68rem 0.75rem;
		border-radius: 6px;
		border: 1px solid var(--mj-border-strong);
		background: var(--mj-paper);
		box-shadow: var(--mj-shadow-sm);
		animation: mjSlipUnfold 0.24s cubic-bezier(0.22, 1, 0.36, 1);
	}

	@keyframes mjSlipUnfold {
		from { opacity: 0; transform: translateY(-6px) scaleY(0.92); }
		to { opacity: 1; transform: translateY(0) scaleY(1); }
	}

	.mj-omi-slip-head {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		margin-bottom: 0.35rem;
	}

	.mj-omi-rank {
		padding: 0.08rem 0.46rem;
		border-radius: 4px;
		border: 1.5px solid var(--mj-seal);
		background: var(--mj-pink-soft);
		color: var(--mj-seal-ink);
		font-family: var(--mj-font-display);
		font-size: 0.76rem;
		font-weight: 700;
	}

	.mj-omi-yi {
		font-size: 0.72rem;
		font-weight: 600;
		color: var(--mj-mint-ink);
	}

	.mj-omi-poem {
		margin: 0 0 0.5rem;
		font-size: 0.78rem;
		line-height: 1.56;
		color: var(--mj-ink);
	}

	.mj-omi-slip-foot {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.42rem;
		padding-top: 0.45rem;
		border-top: 1px dashed var(--mj-border);
	}

	.mj-omi-ji {
		font-size: 0.72rem;
		color: var(--mj-ink-3);
		line-height: 1.4;
	}

	.mj-omi-bgm {
		display: inline-flex;
		align-items: center;
		gap: 0.28rem;
		max-width: 100%;
		padding: 0.22rem 0.58rem;
		border-radius: 999px;
		border: 1px solid color-mix(in srgb, var(--mj-mint) 45%, transparent);
		background: var(--mj-mint-soft);
		color: var(--mj-mint-ink);
		font-size: 0.7rem;
		font-weight: 700;
		cursor: pointer;
		transition: border-color 0.16s ease, background-color 0.16s ease;
	}

	.mj-omi-bgm:hover {
		border-color: var(--mj-mint);
	}

	.mj-omi-bgm-title {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* 3. 顶部涂胶撕页动态便签本（柔和海盐浅底封头 + 悬停柔和位移） */
	.mj-memopad {
		border-radius: 8px;
		border: 1px solid var(--mj-border-strong);
		background: var(--mj-paper);
		box-shadow: var(--mj-shadow-paper);
		overflow: hidden;
		transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.24s ease;
	}

	.mj-memopad:hover {
		transform: translateY(-2px);
		box-shadow: var(--mj-shadow-hover);
	}

	.mj-memopad-spine {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.56rem 0.9rem;
		background: var(--mj-sky-soft);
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

	.mj-memopad-spine a:hover {
		opacity: 1;
	}

	.mj-memopad-perf {
		height: 5px;
		border-bottom: 1.5px dashed var(--mj-border-strong);
		background: var(--mj-paper-warm);
	}

	.mj-memopad-pages {
		padding: 0.62rem 0.88rem 0.78rem;
		display: flex;
		flex-direction: column;
		gap: 0.65rem;
	}

	.mj-memo-entry {
		display: block;
		text-decoration: none;
		color: var(--mj-ink);
		transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1), color 0.15s ease;
	}

	.mj-memo-entry:hover {
		transform: translateX(3px);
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
		padding: 0.04rem 0.36rem;
		border-radius: 3px;
		background: var(--mj-lemon-soft);
		color: var(--mj-lemon-ink);
		font-size: 0.64rem;
	}

	.mj-memo-loc {
		color: var(--mj-ink-3);
		font-weight: 500;
	}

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

	/* 4. 牛皮衬底彩色留言小纸条墙（无外框白盒） */
	.mj-cork-wall {
		padding: 0.2rem 0.1rem;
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
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.45rem;
		height: 1.45rem;
		padding: 0;
		border-radius: 6px;
		border: 1px solid var(--mj-border-strong);
		background: var(--mj-paper);
		color: var(--mj-ink-3);
		cursor: pointer;
		transition: border-color 0.16s ease, color 0.16s ease, background-color 0.16s ease;
	}

	.mj-friends-shuffle :global(svg) {
		display: block;
		transform-origin: center center;
		transition: transform 0.34s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-friends-shuffle:hover {
		border-color: var(--mj-accent);
		background: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
	}

	.mj-friends-shuffle:hover :global(svg) {
		transform: rotate(180deg);
	}

	.mj-slips-stack {
		display: flex;
		flex-direction: column;
		gap: 0.62rem;
	}

	.mj-note-slip {
		position: relative;
		display: block;
		padding: 0.68rem 0.78rem 0.6rem;
		border-radius: 6px;
		border: 1px solid rgba(92, 68, 52, 0.14);
		box-shadow: var(--mj-shadow-sm);
		text-decoration: none;
		color: var(--mj-ink);
		transition:
			transform 0.22s cubic-bezier(0.22, 1, 0.36, 1),
			box-shadow 0.22s ease,
			border-color 0.18s ease;
	}

	.mj-note-slip:hover {
		transform: translateY(-2.5px);
		border-color: var(--mj-accent);
		box-shadow: var(--mj-shadow-hover);
		z-index: 4;
	}

	.mj-note-slip:hover img {
		transform: scale(1.08);
	}

	.mj-note-slip.tone-pink { background: var(--mj-pink-tint); }
	.mj-note-slip.tone-mint { background: var(--mj-mint-tint); }
	.mj-note-slip.tone-lemon { background: var(--mj-lemon-note); }
	.mj-note-slip.tone-sky { background: var(--mj-sky-tint); }

	.mj-slip-tape {
		position: absolute;
		top: -6px;
		right: 16px;
		width: 34px;
		height: 11px;
		background: rgba(255, 253, 248, 0.78);
		border: 1px solid rgba(180, 158, 136, 0.28);
		border-radius: 2px;
	}

	.mj-slip-top {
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
		padding: 0.04rem 0.36rem;
		border-radius: 4px;
		background: var(--mj-paper);
		border: 1px solid var(--mj-border);
		font-size: 0.63rem;
		font-weight: 700;
		color: var(--mj-ink-2);
	}

	.mj-slip-body {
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

	/* 5. 直贴桌面：软木质感友邻徽章板 + 端正拍立得相片 */
	.mj-badges-ribbon {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 0.6rem;
		justify-items: center;
		padding: 0.75rem 0.62rem;
		border-radius: 10px;
		background-color: var(--mj-kraft);
		background-image: radial-gradient(color-mix(in srgb, var(--mj-kraft-border) 55%, transparent) 1px, transparent 1px);
		background-size: 10px 10px;
		border: 1.5px solid var(--mj-kraft-border);
		box-shadow: inset 0 2px 5px rgba(72, 48, 32, 0.08);
	}

	.mj-tin-badge {
		position: relative;
		display: block;
		width: 44px;
		height: 44px;
		padding: 2.5px;
		border-radius: 999px;
		background: var(--mj-paper);
		border: 1.5px solid var(--mj-border-strong);
		box-shadow: var(--mj-shadow-sm);
		transition:
			transform 0.2s cubic-bezier(0.22, 1, 0.36, 1),
			border-color 0.18s ease,
			box-shadow 0.2s ease;
	}

	.mj-tin-badge:hover {
		transform: translateY(-3px) scale(1.07);
		border-color: var(--mj-accent);
		box-shadow: 0 6px 14px -4px rgba(72, 48, 38, 0.22);
	}

	.mj-tin-badge img {
		width: 100%;
		height: 100%;
		border-radius: 999px;
		object-fit: cover;
		display: block;
		background: var(--mj-paper-inset);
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
		padding: 5px 5px 8px;
		border-radius: 4px;
		border: 1px solid var(--mj-border-strong);
		background: #fffdf9;
		box-shadow: var(--mj-shadow-sm);
		text-decoration: none;
		transition:
			transform 0.24s cubic-bezier(0.22, 1, 0.36, 1),
			box-shadow 0.24s ease,
			border-color 0.2s ease;
	}

	:global(html.dark) .mj-polaroid-print {
		background: #2c2535;
	}

	.mj-polaroid-print:hover {
		transform: translateY(-4px);
		border-color: var(--mj-accent);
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
		opacity: 0.88;
		z-index: 4;
	}

	.mj-p-frame {
		aspect-ratio: 1 / 1;
		overflow: hidden;
		border-radius: 2px;
		background: var(--mj-paper-inset);
	}

	.mj-p-frame img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
		transition: transform 0.32s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-polaroid-print:hover .mj-p-frame img {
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
