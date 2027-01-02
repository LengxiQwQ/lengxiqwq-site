<script lang="ts">
import { onMount } from "svelte";
import type { CommentConfig } from "@/types/commentConfig";
import { getDiceBearGlassAvatar } from "@/utils/avatar-utils";
import { formatRelativeTime } from "@/utils/date-utils";
import { detectHostingPlatformClient } from "@/utils/hosting-platform";
import type { RecentCommentEntry } from "@/utils/recent-comments-adapter";
import {
	getSiteRunningDays,
	getSiteTodayDotStamp,
} from "../services/calendarModel";
import {
	ensureRecentCommentsLoaded,
	ensureVisitorStatsLoaded,
	liveWidgetsState,
} from "../services/liveWidgetsStore.svelte";
import {
	type OmikujiEntry,
	pickRandomOmikuji,
	ZAKKA_GIFTS,
} from "../services/omikujiPool";
import { themeRuntime } from "../services/themeRuntime.svelte";
import {
	getMacaronSkinConfig,
	getMacaronSkinCopyVariants,
	resolveMacaronPartVariant,
} from "../skins/macaronSkinRegistry.svelte";
import MacaronIcon from "./MacaronIcon.svelte";
import { stickyBottomRail } from "./stickyBottomRail";
import { mountTabletAdaptiveRail } from "./tabletAdaptiveRail";
import type {
	MacaronAlbumPreview,
	MacaronDynamicItem,
	MacaronFriendItem,
	MacaronSiteInfoData,
	MacaronStatsData,
	MacaronTrack,
} from "./types";
import { playZakkaSfx } from "./zakkaSfx";

interface Props {
	dynamics: MacaronDynamicItem[];
	friends: MacaronFriendItem[];
	albums: MacaronAlbumPreview[];
	stats: MacaronStatsData;
	siteInfo?: MacaronSiteInfoData;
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
	siteInfo,
	commentConfig,
	authorName,
	playlist,
	onSelectTrack,
	onToast,
}: Props = $props();

// 1. 热敏小票互动盖章 & 随机杂货铺赠品彩蛋（数据与缓存由 L1 liveWidgetsStore + omikujiPool 统一提供）
const skinCopyVariants = getMacaronSkinCopyVariants();
let hydrated = $state(false);
let rightRailEl: HTMLElement | null = $state(null);
const isRightRailVisible = $derived(
	themeRuntime.active &&
		themeRuntime.layout !== "workspace" &&
		themeRuntime.layout !== "single" &&
		themeRuntime.layout !== "two-col-left",
);
const SEAL_ANGLES = [-9, -5, -13, -7, -11] as const;
let giftIndex = $state(0);
const todayVisitors = $derived(liveWidgetsState.todayVisitors);
const todayPageviews = $derived(liveWidgetsState.todayPageviews);
const visitorsLoading = $derived(liveWidgetsState.visitorsLoading);
let stampRippleKey = $state(0);
let stampPressing = $state(false);
let stampAngleIdx = $state(0);
let stampTimer: ReturnType<typeof setTimeout> | null = null;
let stampRaf = 0;

// 2. 杂货铺每日幸运签袋（Omikuji）
let shakingOmikuji = $state(false);
let currentOmikuji = $state<OmikujiEntry | null>(null);
let omikujiTimer: ReturnType<typeof setTimeout> | null = null;

// 3. Waline 真实留言（全会话单例缓存，切页/切主题 0 重复请求）
const comments = $derived(liveWidgetsState.comments);
const commentsLoading = $derived(liveWidgetsState.commentsLoading);
const commentsError = $derived(liveWidgetsState.commentsError);

// 4. 友情链接随机抽选 6 位（双列邻里名牌墙，完整展示头像、站名与简介）
const FRIEND_SHOWCASE_LIMIT = 6;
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

function visitRandomFriend() {
	if (friends.length === 0) return;
	const chosen = friends[Math.floor(Math.random() * friends.length)];
	playZakkaSfx("chime");
	onToast(`出发串门啦 → 正在前往「${chosen.title}」的小站~`);
	window.open(chosen.siteurl, "_blank", "noopener,noreferrer");
}

const todayKey = getSiteTodayDotStamp();

const receiptSerial = $derived(
	`${(stats.siteStartDate || "2026-09-19").replace(/-/g, "")}-${String(stats.postCount).padStart(4, "0")}-${stats.totalWords}`,
);

const runningDays = $derived(getSiteRunningDays(stats.siteStartDate));

const formattedTotalWords = $derived.by(() => {
	if (stats.totalWords >= 1000) {
		return `${(stats.totalWords / 1000).toFixed(1)}k 字`;
	}
	return `${stats.totalWords} 字`;
});

function handleReceiptStamp() {
	stampAngleIdx = (stampAngleIdx + 1) % SEAL_ANGLES.length;
	stampRippleKey += 1;
	stampPressing = false;
	if (stampTimer) clearTimeout(stampTimer);
	if (stampRaf) cancelAnimationFrame(stampRaf);
	stampRaf = requestAnimationFrame(() => {
		stampRaf = 0;
		stampPressing = true;
		stampTimer = setTimeout(() => {
			stampPressing = false;
			stampTimer = null;
		}, 380);
	});
	playZakkaSfx("stamp");
	if (todayVisitors !== null) {
		const pvTip =
			todayPageviews !== null ? `（共 ${todayPageviews} 次浏览）` : "";
		onToast(
			`今日已有 ${todayVisitors} 位小伙伴逛过杂货铺${pvTip}，欢迎常来坐坐 OωO`,
		);
	} else {
		onToast("欢迎来逛冷汐的杂货铺 OωO");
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
		currentOmikuji = pickRandomOmikuji(currentOmikuji);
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

// 5. 站点构建/托管环境信息面板（复刻原版流萤 SiteInfo，客户端按 CDN 响应头动态校准托管平台）
let siteInfoExpanded = $state(false);
let detectedHostingPlatform = $state<string | null>(null);
let hostingProbeAttempted = false;
const effectiveHostingPlatform = $derived(
	detectedHostingPlatform || siteInfo?.hostingPlatform || "Cloudflare Pages",
);

$effect(() => {
	if (!hydrated || !isRightRailVisible) return;
	ensureVisitorStatsLoaded();
	ensureRecentCommentsLoaded(commentConfig, authorName);
	if (siteInfo?.autoDetectHosting && !hostingProbeAttempted) {
		hostingProbeAttempted = true;
		let cancelled = false;
		void detectHostingPlatformClient().then((detected) => {
			if (!cancelled && detected) {
				detectedHostingPlatform = detected;
			}
		});
		return () => {
			cancelled = true;
		};
	}
});

onMount(() => {
	hydrated = true;
	const dayNum = new Date().getDate();
	giftIndex = dayNum % ZAKKA_GIFTS.length;
	if (friends.length > FRIEND_SHOWCASE_LIMIT) {
		shuffledFriends = pickRandomFriends(friends);
	}

	const cleanupTabletRail = rightRailEl
		? mountTabletAdaptiveRail(rightRailEl)
		: null;

	return () => {
		cleanupTabletRail?.();
		if (omikujiTimer) clearTimeout(omikujiTimer);
		if (stampTimer) clearTimeout(stampTimer);
		if (stampRaf) cancelAnimationFrame(stampRaf);
	};
});
</script>

<aside class="mj-right-rail" bind:this={rightRailEl} use:stickyBottomRail aria-label="杂货铺收银台单据、动态、幸运签与评论墙">
	<!-- 1. 热敏小发票（融合 V05 三色小糖球店头标志 + 微点棉纸纹理 + 朱红访客章） -->
	<section class="mj-thermal-receipt" aria-label="杂货铺站点统计小票">
		<div class="mj-receipt-top">
			<svg class="mj-receipt-dango" viewBox="0 0 136 18" width="128" height="17" aria-hidden="true">
				<line x1="6" y1="9" x2="40" y2="9" stroke="var(--v01-dango-guide)" stroke-width="1.15" stroke-dasharray="2.5 2.2" stroke-linecap="round" />
				<line x1="96" y1="9" x2="130" y2="9" stroke="var(--v01-dango-guide)" stroke-width="1.15" stroke-dasharray="2.5 2.2" stroke-linecap="round" />
				<!-- 水平竹签 + 间距拉开的三色小团子 -->
				<line x1="44" y1="9" x2="92" y2="9" stroke="var(--v01-dango-stroke)" stroke-width="1.35" stroke-linecap="round" />
				<circle cx="54" cy="9" r="3.7" fill="var(--v01-dango-pink)" stroke="var(--v01-dango-stroke)" stroke-width="1" />
				<circle cx="68" cy="9" r="3.7" fill="var(--v01-dango-cream)" stroke="var(--v01-dango-stroke)" stroke-width="1" />
				<circle cx="82" cy="9" r="3.7" fill="var(--v01-dango-matcha)" stroke="var(--v01-dango-stroke)" stroke-width="1" />
				<circle cx="52.8" cy="7.9" r="0.85" fill="#fffdf8" opacity="0.72" />
				<circle cx="66.8" cy="7.9" r="0.85" fill="#fffdf8" opacity="0.78" />
				<circle cx="80.8" cy="7.9" r="0.85" fill="#fffdf8" opacity="0.72" />
			</svg>
			<div class="mj-receipt-shop">冷汐的杂货铺</div>
			<div class="mj-receipt-sub mj-tabular">
				{#each skinCopyVariants as entry (entry.variant)}
					<span
						data-part-slot="skinCopy"
						data-part-variant={entry.variant}
					>
						{entry.variant === "default" &&
						hydrated &&
						resolveMacaronPartVariant(themeRuntime.skin, "skinCopy") === "default"
							? (getMacaronSkinConfig(themeRuntime.skin).receiptSubLabel ?? "手账杂货铺盘点")
							: (entry.config.receiptSubLabel ?? "手账杂货铺盘点")}
					</span>
				{/each}
				<span> · {todayKey}</span>
			</div>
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
				style={`--seal-rot:${SEAL_ANGLES[stampAngleIdx]}deg`}
				aria-label={todayVisitors !== null ? `今日访客 ${todayVisitors} 人，点击重新盖章` : "杂货铺今日访客印章，点击盖章"}
				onclick={handleReceiptStamp}
			>
				{#if stampRippleKey > 0}
					{#key stampRippleKey}
						<span class="mj-ink-ripple" aria-hidden="true"></span>
					{/key}
				{/if}
				<span class="mj-inked-seal" class:is-pressing={stampPressing}>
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
			</button>
		</div>
	</section>

	<!-- 2. 海盐横线动态便签本（真实 45° 裁切折纸角 + 1:1 横线对齐、条目间无虚线分隔） -->
	<section class="mj-memopad" aria-label="最新动态">
		<div class="mj-memopad-paper">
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

			<!-- 真实纸页右下角翻折角（与 clip-path 45° 切口严丝合缝） -->
			<svg class="mj-memo-dogear" viewBox="0 0 22 22" width="22" height="22" aria-hidden="true">
				<path d="M1 22 L1 5 Q1 1 5 1 L22 1 L1 22 Z" fill="rgba(56, 46, 43, 0.08)" transform="translate(-1.5 -1)" />
				<path
					d="M1 21.5 L1 5.5 Q1 1.5 5 1.5 L21.5 1.5 Z"
					fill="var(--mj-memo-fold-fill)"
					stroke="var(--mj-memo-fold-stroke)"
					stroke-width="1.15"
					stroke-linejoin="round"
				/>
			</svg>
		</div>
	</section>

	<!-- 3. 杂货铺手缝蝴蝶结幸运签卡（丝带蝴蝶结 + 木质抽签筒 + 虚线手账签纸） -->
	<section class="mj-omikuji-box" aria-label="杂货铺每日幸运签">
		<!-- 居中柔褶手绘缎带蝴蝶结（带自然弧度飘带与小折痕） -->
		<div class="mj-omi-ribbon-knot" aria-hidden="true">
			<svg viewBox="0 0 116 24" width="112" height="22" fill="none">
				<line x1="6" y1="10.5" x2="35" y2="10.5" stroke="var(--v01-ribbon-stroke)" stroke-width="1.1" stroke-dasharray="2.4 2.4" stroke-linecap="round" opacity="0.48" />
				<line x1="81" y1="10.5" x2="110" y2="10.5" stroke="var(--v01-ribbon-stroke)" stroke-width="1.1" stroke-dasharray="2.4 2.4" stroke-linecap="round" opacity="0.48" />
				<!-- 柔和弯曲燕尾飘带 -->
				<path d="M55 12.2 C51.5 16.5, 47.5 19.5, 43.2 21.4 L47.2 20.6 L48.4 22.8 C51.5 20.2, 54.4 17.2, 56.8 13.4 Z" fill="var(--v01-ribbon-fill)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.15" stroke-linejoin="round" />
				<path d="M61 12.2 C64.5 16.5, 68.5 19.5, 72.8 21.4 L68.8 20.6 L67.6 22.8 C64.5 20.2, 61.6 17.2, 59.2 13.4 Z" fill="var(--v01-ribbon-fill)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.15" stroke-linejoin="round" />
				<!-- 饱满圆润左右缎带耳与细小折痕 -->
				<path d="M55.6 9.8 C51 4.2, 42.5 3.6, 40.6 7.4 C39.2 10.3, 41.2 14.2, 46.2 14.4 C50.5 14.5, 53.6 12.8, 55.6 11.4 Z" fill="var(--v01-ribbon-fill)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.25" stroke-linejoin="round" />
				<path d="M60.4 9.8 C65 4.2, 73.5 3.6, 75.4 7.4 C76.8 10.3, 74.8 14.2, 69.8 14.4 C65.5 14.5, 62.4 12.8, 60.4 11.4 Z" fill="var(--v01-ribbon-fill)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.25" stroke-linejoin="round" />
				<path d="M53.2 10.4 C50.4 9.2, 47.2 9.4, 45.2 10.6" stroke="var(--v01-ribbon-stroke)" stroke-width="1.05" stroke-linecap="round" opacity="0.62" />
				<path d="M62.8 10.4 C65.6 9.2, 68.8 9.4, 70.8 10.6" stroke="var(--v01-ribbon-stroke)" stroke-width="1.05" stroke-linecap="round" opacity="0.62" />
				<!-- 柔软包裹缎带中心结 -->
				<rect x="54.8" y="7.4" width="6.4" height="6.4" rx="2.6" fill="var(--v01-ribbon-fill)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.25" />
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
								class="mj-soft-btn mj-omi-bgm"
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

	<!-- 4. 锁边拼布网格留言布条（融合 V10 亚麻细网格 + 锁边虚线 + 四孔马卡龙小纽扣） -->
	<section class="mj-cork-wall" aria-label="最新访客评论">
		<div class="mj-rail-divider">
			<h2 class="mj-divider-tag tone-lavender">最新评论</h2>
			<span class="mj-divider-line" aria-hidden="true"></span>
			<a href="/guestbook/" class="mj-divider-more">去留言 →</a>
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
				<p class="mj-empty-note">留言夹还空着，去留言板钉第一张小纸条吧~</p>
			</div>
		{:else}
			<div class="mj-slips-stack">
				{#each comments as entry, idx (entry.id)}
					<a
						href={getCommentHref(entry)}
						class={`mj-note-slip tone-${SLIP_TONES[idx % SLIP_TONES.length]}`}
					>
						<!-- 右上角迷你四孔马卡龙小纽扣 -->
						<span class="mj-swatch-pin-btn" aria-hidden="true">
							<svg viewBox="0 0 16 16" width="14" height="14">
								<circle cx="8" cy="8" r="6.4" fill="var(--swatch-btn)" stroke="var(--swatch-edge)" stroke-width="1.2" />
								<circle cx="6.4" cy="6.4" r="0.85" fill="var(--swatch-hole)" />
								<circle cx="9.6" cy="6.4" r="0.85" fill="var(--swatch-hole)" />
								<circle cx="6.4" cy="9.6" r="0.85" fill="var(--swatch-hole)" />
								<circle cx="9.6" cy="9.6" r="0.85" fill="var(--swatch-hole)" />
								<path d="M6.4 6.4L9.6 9.6M9.6 6.4L6.4 9.6" stroke="var(--swatch-thread)" stroke-width="1" stroke-linecap="round" />
							</svg>
						</span>

						<div class="mj-slip-top">
							{#if hydrated && isRightRailVisible}
								<img
									src={entry.avatar || getDiceBearGlassAvatar(entry.nick || "guest")}
									alt={entry.nick}
									width="24"
									height="24"
									loading="lazy"
									decoding="async"
									onerror={(e) => handleAvatarFallback(e, entry.nick)}
								/>
							{/if}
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

	<!-- 5. 杂货铺邻里名牌墙（头像 + 站名 + 简介双列展示 + 友邻统计 + 随机串门） -->
	{#if friends.length > 0}
		<section class="mj-desk-pins" aria-label="友情链接">
			<div class="mj-rail-divider">
				<h2 class="mj-divider-tag tone-mint">友情链接</h2>
				<span class="mj-divider-line" aria-hidden="true"></span>
				<div class="mj-desk-head-actions">
					{#if friends.length > FRIEND_SHOWCASE_LIMIT}
						<button
							type="button"
							class="mj-soft-btn is-ghost mj-friends-shuffle"
							aria-label="随机换一批友邻"
							title="换一批"
							onclick={shuffleFriends}
						>
							<MacaronIcon name="refresh" size={12} />
						</button>
					{/if}
					<a href="/friends/" class="mj-divider-more">全部 →</a>
				</div>
			</div>

			<div class="mj-badges-ribbon">
				<div class="mj-friends-grid">
					{#each visibleFriends as f, idx (f.siteurl)}
						<a
							href={f.siteurl}
							target="_blank"
							rel="noopener noreferrer"
							class={`mj-friend-card tone-${SLIP_TONES[idx % SLIP_TONES.length]}`}
							aria-label={`${f.title}${f.desc ? ` - ${f.desc}` : ""}`}
						>
							<span class="mj-friend-avatar">
								{#if hydrated && isRightRailVisible}
									<img
										src={f.imgurl || getDiceBearGlassAvatar(f.title)}
										alt={f.title}
										width="30"
										height="30"
										loading="lazy"
										decoding="async"
										referrerpolicy="no-referrer"
										onerror={(e) => handleAvatarFallback(e, f.title)}
									/>
								{/if}
							</span>
							<span class="mj-friend-info">
								<span class="mj-friend-name">{f.title}</span>
								<span class="mj-friend-desc">{f.desc || "独立博客友邻"}</span>
							</span>
						</a>
					{/each}
				</div>

				<div class="mj-friends-footer">
					<span class="mj-friends-count mj-tabular">共 {friends.length} 位友邻</span>
					<button
						type="button"
						class="v01-lace-btn mj-friend-wander"
						onclick={visitRandomFriend}
					>
						<MacaronIcon name="sparkle" size={11} />
						<span>随机串门</span>
					</button>
				</div>
			</div>
		</section>
	{/if}

	<!-- 6. 和纸胶带三联拍立得旅途相册 -->
	{#if albums.length > 0}
		<section class="mj-desk-polaroids" aria-label="旅途相册">
			<div class="mj-rail-divider">
				<h2 class="mj-divider-tag tone-lemon">旅途相册</h2>
				<span class="mj-divider-line" aria-hidden="true"></span>
				<a href="/gallery/" class="mj-divider-more">全部相册 →</a>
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
							{#if hydrated && isRightRailVisible}
								<img src={album.cover} alt={album.name} loading="lazy" decoding="async" />
							{/if}
						</div>
						<span class="mj-p-caption">{album.name.split("·")[0].trim()}</span>
					</a>
				{/each}
			</div>
		</section>
	{/if}

	<!-- 7. 站点部署与环境档案卡（与原版流萤 SiteInfo 同源：构建平台、托管平台、版本、许可 + 可展开环境详情） -->
	{#if siteInfo}
		<section class="mj-site-info-section" aria-label="站点构建与托管信息">
			<div class="mj-rail-divider">
				<h2 class="mj-divider-tag tone-sky">站点信息</h2>
				<span class="mj-divider-line" aria-hidden="true"></span>
				<span class="mj-site-info-badge mj-tabular">v{siteInfo.blogVersion}</span>
			</div>

			<div class="mj-site-info-card">
				<dl class="mj-si-main-list">
					<div class="mj-si-row">
						<dt class="mj-si-label">
							<span class="mj-si-ico tone-pink"><MacaronIcon name="wrench" size={14} /></span>
							<span>构建平台</span>
						</dt>
						<dd class="mj-si-val mj-tabular" title={siteInfo.buildPlatform}>{siteInfo.buildPlatform}</dd>
					</div>

					<div class="mj-si-row">
						<dt class="mj-si-label">
							<span class="mj-si-ico tone-sky"><MacaronIcon name="cloud" size={14} /></span>
							<span>托管平台</span>
						</dt>
						<dd class="mj-si-val mj-tabular" title={effectiveHostingPlatform}>{effectiveHostingPlatform}</dd>
					</div>

					<div class="mj-si-row">
						<dt class="mj-si-label">
							<span class="mj-si-ico tone-mint"><MacaronIcon name="rocket" size={14} /></span>
							<span>博客版本</span>
						</dt>
						<dd class="mj-si-val mj-tabular">
							<a
								href={siteInfo.blogRepoUrl}
								target="_blank"
								rel="noopener noreferrer"
								class="mj-si-link"
								title={`Firefly v${siteInfo.blogVersion}`}
							>
								Firefly v{siteInfo.blogVersion}
							</a>
						</dd>
					</div>

					<div class="mj-si-row">
						<dt class="mj-si-label">
							<span class="mj-si-ico tone-lavender"><MacaronIcon name="info" size={14} /></span>
							<span>文章许可</span>
						</dt>
						<dd class="mj-si-val mj-tabular" title={siteInfo.licenseName}>{siteInfo.licenseName}</dd>
					</div>
				</dl>

				{#if siteInfoExpanded}
					<div class="mj-si-details">
						<div class="mj-si-detail-item is-full">
							<span class="mj-si-detail-label">
								<MacaronIcon name="link" size={12} />
								<span>站点域名</span>
							</span>
							<strong class="mj-si-detail-val mj-tabular" title={siteInfo.siteDomain}>{siteInfo.siteDomain}</strong>
						</div>

						<div class="mj-si-detail-item">
							<span class="mj-si-detail-label">Firefly</span>
							<strong class="mj-si-detail-val mj-tabular">v{siteInfo.blogVersion}</strong>
						</div>

						<div class="mj-si-detail-item">
							<span class="mj-si-detail-label">Astro</span>
							<strong class="mj-si-detail-val mj-tabular">v{siteInfo.astroVersion}</strong>
						</div>

						<div class="mj-si-detail-item">
							<span class="mj-si-detail-label">Node</span>
							<strong class="mj-si-detail-val mj-tabular">{siteInfo.nodeVersion}</strong>
						</div>

						<div class="mj-si-detail-item">
							<span class="mj-si-detail-label">pnpm</span>
							<strong class="mj-si-detail-val mj-tabular">{siteInfo.pnpmVersion}</strong>
						</div>

						<div class="mj-si-detail-item is-full">
							<span class="mj-si-detail-label">
								<MacaronIcon name="clock" size={12} />
								<span>构建时间</span>
							</span>
							<strong class="mj-si-detail-val mj-tabular" title={siteInfo.buildTime}>{siteInfo.buildTime}</strong>
						</div>

						<div class="mj-si-detail-item is-full">
							<span class="mj-si-detail-label">
								<MacaronIcon name="devices" size={12} />
								<span>运行系统</span>
							</span>
							<strong class="mj-si-detail-val mj-tabular" title={siteInfo.systemInfo}>{siteInfo.systemInfo}</strong>
						</div>
					</div>
				{/if}

				<button
					type="button"
					class="v01-lace-btn mj-si-toggle"
					aria-expanded={siteInfoExpanded}
					onclick={() => {
						siteInfoExpanded = !siteInfoExpanded;
						playZakkaSfx("paper");
					}}
				>
					<span class="mj-si-toggle-ico" class:is-open={siteInfoExpanded}>
						<MacaronIcon name="chevron-down" size={13} />
					</span>
					<span>{siteInfoExpanded ? "收起环境详情" : "展开环境详情"}</span>
				</button>
			</div>
		</section>
	{/if}
</aside>

<style>
	.mj-right-rail {
		display: flex;
		flex-direction: column;
		gap: 1.38rem;
		padding-top: 0;
		height: fit-content;
	}

	/* 1. 草莓微点奶油热敏小发票（顶部锯齿与左/中栏 y=0 严格齐平） */
	.mj-thermal-receipt {
		position: relative;
		padding: 1.12rem 1.1rem 1.05rem;
		background-color: var(--mj-paper);
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
		border-radius: 0;
		filter: drop-shadow(0 4px 10px color-mix(in srgb, var(--mj-ink, #382e2b) 9%, transparent));
		font-family: var(--mj-font-mono);
		margin: 6.5px 0;
		transition: transform 0.24s var(--mj-ease-card, cubic-bezier(0.22, 1, 0.36, 1)), filter 0.24s var(--mj-ease-card, cubic-bezier(0.22, 1, 0.36, 1));
	}

	:global(html.dark) .mj-thermal-receipt {
		filter: drop-shadow(0 6px 14px rgba(4, 2, 8, 0.48));
	}

	.mj-thermal-receipt:hover {
		filter: drop-shadow(0 12px 22px rgba(84, 58, 42, 0.14));
	}

	:global(html.dark) .mj-thermal-receipt:hover {
		filter: drop-shadow(0 12px 24px rgba(4, 2, 10, 0.62));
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

	.mj-receipt-dango {
		display: block;
		margin-bottom: 0.24rem;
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
		background-color: color-mix(in srgb, var(--mj-accent-soft) 45%, transparent);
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
		border: 1px solid var(--mj-border);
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
		padding: 0.22rem 0.5rem;
		border-radius: 7px;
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
		position: relative;
		z-index: 2;
		width: 58px;
		height: 58px;
		border-radius: 999px;
		border: 1.8px dashed var(--mj-seal);
		box-shadow: inset 0 0 0 2px var(--mj-paper), inset 0 0 0 3px color-mix(in srgb, var(--mj-seal) 52%, transparent);
		color: var(--mj-seal-ink);
		background-color: color-mix(in srgb, var(--mj-pink-soft) 52%, var(--mj-paper));
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 1px;
		font-family: var(--mj-font-display);
		line-height: 1.1;
		transform: rotate(var(--seal-rot, -9deg));
		opacity: 0.94;
		transition:
			transform 0.24s cubic-bezier(0.22, 1, 0.36, 1),
			opacity 0.16s ease,
			background-color 0.18s ease,
			border-style 0.16s ease;
	}

	.mj-stamp-pad:hover .mj-inked-seal {
		opacity: 1;
		border-style: dotted;
		border-width: 2px;
		background-color: color-mix(in srgb, var(--mj-pink-soft) 80%, var(--mj-paper));
	}

	.mj-inked-seal.is-pressing {
		animation: mjReceiptInkPress 0.36s cubic-bezier(0.22, 1, 0.36, 1);
	}

	@keyframes mjReceiptInkPress {
		0% {
			transform: rotate(var(--seal-rot, -9deg)) scale(0.88);
			opacity: 0.72;
		}
		52% {
			transform: rotate(var(--seal-rot, -9deg)) scale(1.05);
			opacity: 1;
		}
		100% {
			transform: rotate(var(--seal-rot, -9deg)) scale(1);
			opacity: 0.96;
		}
	}

	/* 柔和朱红印泥波纹扩散，替换原先突兀的彩色圆点炸开 */
	.mj-ink-ripple {
		position: absolute;
		inset: 3px;
		border-radius: 999px;
		border: 1.5px solid color-mix(in srgb, var(--mj-seal) 68%, transparent);
		pointer-events: none;
		z-index: 1;
		animation: mjInkRippleOut 0.48s cubic-bezier(0.2, 0.8, 0.3, 1) forwards;
	}

	@keyframes mjInkRippleOut {
		0% {
			transform: scale(0.92);
			opacity: 0.56;
		}
		100% {
			transform: scale(1.3);
			opacity: 0;
		}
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

	/* 2. 杂货铺蝴蝶结幸运签卡（外框干净实线，摇一签按钮与签等章保留虚线） */
	.mj-omikuji-box {
		position: relative;
		padding: 0.36rem 0.44rem 0.46rem;
		border-radius: 14px;
		border: 1px solid var(--mj-border);
		background-color: color-mix(in srgb, var(--mj-pink-tint) 55%, var(--mj-paper));
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
		box-shadow: var(--mj-shadow-paper);
		overflow: hidden;
		transition:
			box-shadow 0.24s ease,
			border-color 0.2s ease;
	}

	.mj-omi-ribbon-knot {
		position: relative;
		z-index: 3;
		display: flex;
		justify-content: center;
		margin: 1px 0 0.24rem;
		pointer-events: none;
	}

	.mj-omikuji-box:hover {
		border-color: var(--mj-border-strong);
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

	/* 外框静止热区 + 内部 svg 轻倾斜，杜绝边缘悬停抽搐 */
	.mj-omi-cup {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
	}

	.mj-omi-cup svg {
		pointer-events: none;
		transform-origin: center bottom;
		transition: transform 0.26s var(--mj-ease-pop, cubic-bezier(0.34, 1.38, 0.64, 1));
	}

	.mj-omi-cup :global(.mj-omi-hero-stick) {
		transition: transform 0.26s var(--mj-ease-pop, cubic-bezier(0.34, 1.38, 0.64, 1));
	}

	.mj-omi-cup:hover:not(.is-shaking) svg {
		transform: rotate(-4deg);
	}

	.mj-omi-cup:hover:not(.is-shaking) :global(.mj-omi-hero-stick) {
		transform: translateY(-2.5px);
	}

	.mj-omi-cup.is-shaking svg {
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
		padding: 0.34rem 0.72rem;
		border-radius: 8px;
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
		border: 1px solid var(--mj-border);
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
		background-color: color-mix(in srgb, var(--mj-pink-soft) 68%, var(--mj-paper));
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
		--btn-accent: var(--mj-mint);
		--btn-ink: var(--mj-mint-ink);
		--btn-soft: var(--mj-mint-soft);
		gap: 0.28rem;
		max-width: 100%;
		padding: 0.24rem 0.6rem;
		border-radius: 7px;
		color: var(--mj-mint-ink);
		font-size: 0.7rem;
		font-weight: 700;
	}

	.mj-omi-bgm-title {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* 1. 海盐横线动态便签本（外层投影随真实 45° 裁切折角走，彻底透出后方点阵桌底） */
	.mj-memopad {
		--mj-memo-fold-fill: color-mix(in srgb, var(--mj-sky-soft) 72%, var(--mj-paper));
		--mj-memo-fold-stroke: color-mix(in srgb, var(--mj-sky) 56%, var(--mj-border-strong));
		position: relative;
		filter: drop-shadow(0 3px 8px rgba(84, 58, 42, 0.08));
	}

	:global(html.dark) .mj-memopad {
		--mj-memo-fold-fill: color-mix(in srgb, var(--mj-sky) 22%, var(--mj-paper));
		filter: drop-shadow(0 5px 12px rgba(4, 2, 8, 0.44));
	}

	.mj-memopad-paper {
		position: relative;
		border-radius: 14px 14px 0 14px;
		border: 1px solid color-mix(in srgb, var(--mj-sky) 40%, var(--mj-border));
		background-color: var(--mj-paper);
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
		clip-path: polygon(0 0, 100% 0, 100% calc(100% - 21px), calc(100% - 21px) 100%, 0 100%);
		overflow: hidden;
		transition: border-color 0.2s ease;
	}

	.mj-memopad:hover .mj-memopad-paper {
		border-color: color-mix(in srgb, var(--mj-sky) 64%, var(--mj-border-strong));
	}

	.mj-memopad-spine {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.56rem 0.9rem;
		border-radius: 12px 12px 0 0;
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
		padding: 0.64rem 0.9rem 1.25rem;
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
		border-radius: 5px;
		border: none;
		background-color: var(--mj-lemon-soft);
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

	.mj-memo-dogear {
		position: absolute;
		right: 0;
		bottom: 0;
		display: block;
		pointer-events: none;
		z-index: 4;
	}

	/* 4. 淡彩手缝留言条墙（去框中框嵌套，4 张虚线纸条直接贴在点阵手账桌上） */
	.mj-cork-wall {
		padding: 0;
	}

	.mj-desk-head-actions {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		margin-bottom: 0.04rem;
	}

	.mj-friends-shuffle {
		width: 1.56rem;
		height: 1.56rem;
		padding: 0;
		border-radius: 999px;
		color: var(--mj-ink-3);
	}

	.mj-friends-shuffle :global(svg) {
		display: block;
		transform-origin: center center;
		transition: transform 0.34s var(--v01-ease);
	}

	.mj-friends-shuffle:hover :global(svg) {
		transform: rotate(180deg);
	}

	.mj-slips-stack {
		display: flex;
		flex-direction: column;
		gap: 0.68rem;
	}

	/* 融合 V10：锁边虚线 + 亚麻细网格 + 右上角四孔马卡龙小纽扣 */
	.mj-note-slip {
		--swatch-bg: var(--v01-patch-pink);
		--swatch-edge: var(--mj-pink);
		--swatch-btn: #f6cad7;
		--swatch-ink: var(--mj-pink-ink);
		--swatch-hole: var(--swatch-ink);
		--swatch-thread: #fffdf8;
		position: relative;
		display: block;
		padding: 0.72rem 0.82rem 0.62rem;
		border-radius: 9px;
		border: 1.5px dashed color-mix(in srgb, var(--swatch-edge) 56%, var(--mj-border-strong));
		background-color: color-mix(in srgb, var(--swatch-bg) 72%, var(--mj-paper));
		background-image: var(--v01-linen-weave);
		background-size: 18px 18px;
		box-shadow: var(--mj-shadow-sm);
		text-decoration: none;
		color: var(--mj-ink);
		transition:
			transform 0.24s var(--mj-ease-card, cubic-bezier(0.25, 0.1, 0.25, 1)),
			box-shadow 0.24s var(--mj-ease-card, cubic-bezier(0.25, 0.1, 0.25, 1)),
			border-color 0.2s ease,
			background-color 0.2s ease;
	}

	.mj-note-slip.tone-pink {
		--swatch-bg: var(--v01-patch-pink);
		--swatch-edge: var(--mj-pink);
		--swatch-btn: #f6cad7;
		--swatch-ink: var(--mj-pink-ink);
	}
	.mj-note-slip.tone-mint {
		--swatch-bg: var(--v01-patch-mint);
		--swatch-edge: var(--mj-mint);
		--swatch-btn: #b9e5d3;
		--swatch-ink: var(--mj-mint-ink);
	}
	.mj-note-slip.tone-lemon {
		--swatch-bg: var(--v01-patch-lemon);
		--swatch-edge: var(--mj-lemon);
		--swatch-btn: #f5de92;
		--swatch-ink: var(--mj-lemon-ink);
	}
	.mj-note-slip.tone-sky {
		--swatch-bg: var(--v01-patch-sky);
		--swatch-edge: var(--mj-sky);
		--swatch-btn: #bcdcf5;
		--swatch-ink: var(--mj-sky-ink);
	}

	:global(html.dark) .mj-note-slip {
		--swatch-hole: #18131e;
		--swatch-thread: var(--swatch-ink);
		background-color: color-mix(in srgb, var(--swatch-edge) 15%, var(--mj-paper));
	}

	:global(html.dark) .mj-note-slip:hover {
		background-color: color-mix(in srgb, var(--swatch-edge) 23%, var(--mj-paper));
	}

	:global(html.dark) .mj-note-slip.tone-pink {
		--swatch-btn: #4f2f3c;
	}
	:global(html.dark) .mj-note-slip.tone-mint {
		--swatch-btn: #254037;
	}
	:global(html.dark) .mj-note-slip.tone-lemon {
		--swatch-btn: #4a3d24;
	}
	:global(html.dark) .mj-note-slip.tone-sky {
		--swatch-btn: #26394c;
	}

	.mj-note-slip:hover {
		border-color: var(--swatch-edge);
		background-color: var(--swatch-bg);
		box-shadow: var(--mj-shadow-hover);
		z-index: 4;
	}

	.mj-swatch-pin-btn {
		position: absolute;
		top: -6px;
		right: 10px;
		z-index: 3;
		display: inline-flex;
		pointer-events: none;
		filter: drop-shadow(0 1px 2px rgba(64, 42, 30, 0.16));
		transition: transform 0.26s cubic-bezier(0.34, 1.46, 0.64, 1);
	}

	.mj-note-slip:hover .mj-swatch-pin-btn {
		transform: rotate(18deg);
	}

	.mj-slip-top {
		position: relative;
		z-index: 1;
		display: flex;
		align-items: center;
		gap: 0.42rem;
		margin-bottom: 0.28rem;
		padding-right: 12px;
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
		border-radius: 5px;
		background: var(--mj-paper);
		border: 1px dashed var(--swatch-edge);
		font-size: 0.62rem;
		font-weight: 700;
		color: var(--swatch-ink);
		flex-shrink: 0;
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

	/* 5. 杂货铺邻里名牌墙（双列头像+站名+简介 + 底部友邻统计与随机串门） */
	.mj-badges-ribbon {
		display: flex;
		flex-direction: column;
		gap: 0.62rem;
		padding: 0.72rem;
		border-radius: 14px;
		background-color: var(--mj-paper);
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
		border: 1px solid var(--mj-border);
		box-shadow: var(--mj-shadow-paper);
	}

	.mj-badges-ribbon:hover {
		border-color: var(--mj-border-strong);
	}

	.mj-friends-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.44rem;
	}

	@media (min-width: 1200px) and (max-width: 1340px) {
		.mj-friends-grid {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	.mj-friend-card {
		--fr-accent: var(--mj-pink);
		--fr-soft: var(--mj-pink-soft);
		--fr-ink: var(--mj-pink-ink);
		display: flex;
		align-items: center;
		gap: 0.42rem;
		min-width: 0;
		padding: 0.38rem 0.42rem;
		border-radius: 9px;
		border: 1px dashed color-mix(in srgb, var(--mj-border-strong) 78%, transparent);
		background-color: color-mix(in srgb, var(--mj-paper-warm) 54%, var(--mj-paper));
		color: var(--mj-ink);
		text-decoration: none;
		transition:
			border-color 0.18s ease,
			background-color 0.18s ease,
			color 0.18s ease;
	}

	.mj-friend-card.tone-mint {
		--fr-accent: var(--mj-mint);
		--fr-soft: var(--mj-mint-soft);
		--fr-ink: var(--mj-mint-ink);
	}

	.mj-friend-card.tone-lemon {
		--fr-accent: var(--mj-lemon);
		--fr-soft: var(--mj-lemon-soft);
		--fr-ink: var(--mj-lemon-ink);
	}

	.mj-friend-card.tone-sky {
		--fr-accent: var(--mj-sky);
		--fr-soft: var(--mj-sky-soft);
		--fr-ink: var(--mj-sky-ink);
	}

	.mj-friend-card:hover,
	.mj-friend-card:focus-visible {
		border-color: var(--fr-accent);
		background-color: color-mix(in srgb, var(--fr-soft) 62%, var(--mj-paper));
	}

	.mj-friend-avatar {
		display: block;
		width: 30px;
		height: 30px;
		padding: 1.5px;
		border-radius: 999px;
		background: var(--mj-paper);
		border: 1px solid color-mix(in srgb, var(--fr-accent) 44%, var(--mj-border-strong));
		flex-shrink: 0;
		overflow: hidden;
		transition: border-color 0.18s ease;
	}

	.mj-friend-card:hover .mj-friend-avatar {
		border-color: var(--fr-accent);
	}

	.mj-friend-avatar img {
		width: 100%;
		height: 100%;
		border-radius: 999px;
		object-fit: cover;
		display: block;
		background: var(--mj-paper-inset);
	}

	.mj-friend-info {
		display: flex;
		flex-direction: column;
		min-width: 0;
		gap: 0.06rem;
	}

	.mj-friend-name {
		font-size: 0.72rem;
		font-weight: 700;
		color: var(--mj-ink);
		line-height: 1.25;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		transition: color 0.16s ease;
	}

	.mj-friend-card:hover .mj-friend-name {
		color: var(--fr-ink);
	}

	.mj-friend-desc {
		font-size: 0.61rem;
		color: var(--mj-ink-3);
		line-height: 1.25;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.mj-friends-footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.4rem;
		padding-top: 0.54rem;
		border-top: 1px dashed var(--mj-border);
	}

	.mj-friends-count {
		font-family: var(--mj-font-mono);
		font-size: 0.66rem;
		font-weight: 600;
		color: var(--mj-ink-3);
	}

	.mj-friend-wander {
		--btn-accent: var(--mj-mint);
		--btn-ink: var(--mj-mint-ink);
		--btn-soft: var(--mj-mint-soft);
		gap: 0.24rem;
		padding: 0.22rem 0.58rem;
		border-radius: 7px;
		font-size: 0.69rem;
		font-weight: 700;
		color: var(--mj-mint-ink);
	}

	/* 6. 和纸胶带三联拍立得旅途相册 */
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
		border-radius: 8px;
		border: 1px solid var(--mj-border);
		background-color: var(--mj-paper);
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
		box-shadow: var(--mj-shadow-sm);
		text-decoration: none;
		transition:
			transform 0.32s var(--mj-ease-card, cubic-bezier(0.22, 1, 0.36, 1)),
			box-shadow 0.32s var(--mj-ease-card, cubic-bezier(0.22, 1, 0.36, 1)),
			border-color 0.2s ease;
	}

	.mj-polaroid-print:hover {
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
		border-radius: 4px;
		background: var(--mj-paper-inset);
		border: 1px solid var(--mj-border);
	}

	.mj-p-frame img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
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

	/* 7. 站点构建与托管环境档案卡 */
	.mj-site-info-badge {
		font-family: var(--mj-font-mono);
		font-size: 0.67rem;
		font-weight: 700;
		color: var(--mj-sky-ink);
		background-color: color-mix(in srgb, var(--mj-sky-soft) 84%, var(--mj-paper));
		border: 1px solid color-mix(in srgb, var(--mj-sky) 36%, var(--mj-border));
		border-radius: 999px;
		padding: 0.08rem 0.46rem;
		margin-bottom: 0.12rem;
	}

	.mj-site-info-card {
		position: relative;
		padding: 0.85rem 0.88rem 0.82rem;
		border-radius: var(--ui-panel-radius, var(--mj-radius, 14px));
		border: 1px solid var(--mj-border);
		background-color: var(--ui-panel-bg, var(--mj-paper));
		background-image: var(--ui-paper-grain, var(--v01-paper-grain));
		background-size: 180px 180px;
		box-shadow: var(--mj-shadow-paper);
		display: flex;
		flex-direction: column;
		gap: 0.62rem;
	}

	.mj-si-main-list {
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 0.36rem;
	}

	.mj-si-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.34rem 0.52rem;
		border-radius: 8px;
		background-color: color-mix(in srgb, var(--mj-paper-warm) 56%, transparent);
		border: 1px solid color-mix(in srgb, var(--mj-border) 68%, transparent);
	}

	.mj-si-label {
		display: inline-flex;
		align-items: center;
		gap: 0.38rem;
		font-size: 0.76rem;
		font-weight: 600;
		color: var(--mj-ink-2);
		white-space: nowrap;
		flex-shrink: 0;
	}

	.mj-si-ico {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.32rem;
		height: 1.32rem;
		border-radius: 6px;
		background-color: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
	}

	.mj-si-ico.tone-pink {
		background-color: var(--mj-pink-soft);
		color: var(--mj-pink-ink);
	}

	.mj-si-ico.tone-sky {
		background-color: var(--mj-sky-soft);
		color: var(--mj-sky-ink);
	}

	.mj-si-ico.tone-mint {
		background-color: var(--mj-mint-soft);
		color: var(--mj-mint-ink);
	}

	.mj-si-ico.tone-lavender {
		background-color: var(--mj-lavender-soft);
		color: var(--mj-lavender-ink);
	}

	.mj-si-val {
		margin: 0;
		font-family: var(--mj-font-mono);
		font-size: 0.73rem;
		font-weight: 700;
		color: var(--mj-ink);
		text-align: right;
		max-width: 58%;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.mj-si-link {
		color: var(--mj-accent-ink);
		text-decoration: none;
		border-bottom: 1px dashed color-mix(in srgb, var(--mj-accent) 45%, transparent);
		transition: color 0.16s ease, border-color 0.16s ease;
	}

	.mj-si-link:hover,
	.mj-si-link:focus-visible {
		color: var(--mj-accent);
		border-bottom-color: var(--mj-accent);
	}

	.mj-si-details {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.42rem;
		padding-top: 0.48rem;
		border-top: 1px dashed var(--mj-border-strong);
	}

	.mj-si-detail-item {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.16rem;
		padding: 0.42rem 0.45rem;
		border-radius: 8px;
		background-color: color-mix(in srgb, var(--mj-paper-inset) 72%, var(--mj-paper));
		border: 1px solid color-mix(in srgb, var(--mj-border) 74%, transparent);
		min-width: 0;
	}

	.mj-si-detail-item.is-full {
		grid-column: span 2;
	}

	.mj-si-detail-label {
		display: inline-flex;
		align-items: center;
		gap: 0.24rem;
		font-size: 0.67rem;
		font-weight: 600;
		color: var(--mj-ink-3);
	}

	.mj-si-detail-val {
		font-family: var(--mj-font-mono);
		font-size: 0.72rem;
		font-weight: 700;
		color: var(--mj-ink);
		max-width: 100%;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		text-align: center;
	}

	.mj-si-toggle {
		width: 100%;
		height: 1.92rem;
		font-size: 0.74rem;
		font-weight: 700;
		color: var(--mj-ink-2);
	}

	.mj-si-toggle-ico {
		display: inline-flex;
		transition: transform 0.2s ease;
	}

	.mj-si-toggle-ico.is-open {
		transform: rotate(180deg);
	}
</style>