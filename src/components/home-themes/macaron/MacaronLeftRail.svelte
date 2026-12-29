<script lang="ts">
import { onMount } from "svelte";
import MacaronIcon from "./MacaronIcon.svelte";
import MacaronMusicPlayer from "./MacaronMusicPlayer.svelte";
import type { MusicBridgeSnapshot } from "./musicStore.svelte";
import {
	copyTextToClipboard,
	getSocialHref,
	isExternalSocialLink,
	mapSocialIcon,
	openDirectMail,
	openDirectQQ,
} from "./socialContact";
import type {
	MacaronActivityEntry,
	MacaronAnnouncementData,
	MacaronProfileData,
	MacaronProfileLink,
} from "./types";
import { playZakkaSfx } from "./zakkaSfx";

interface Props {
	profile: MacaronProfileData;
	announcement: MacaronAnnouncementData;
	activityMap: Record<string, MacaronActivityEntry>;
	musicState: MusicBridgeSnapshot;
	onCopyToast: (msg: string) => void;
	onTogglePlay: () => void;
	onPrevTrack: () => void;
	onNextTrack: () => void;
	onCycleMode: () => void;
	onSeekMusic: (pct: number) => void;
	onSeekToTime: (seconds: number) => void;
	onSetVolume: (val: number) => void;
	onToggleMute: () => void;
	onSelectTrack: (idx: number) => void;
}

let {
	profile,
	announcement,
	activityMap,
	musicState,
	onCopyToast,
	onTogglePlay,
	onPrevTrack,
	onNextTrack,
	onCycleMode,
	onSeekMusic,
	onSeekToTime,
	onSetVolume,
	onToggleMute,
	onSelectTrack,
}: Props = $props();

// 站长名片展板外观切换（"lace" 1号糖纸挂牌 ⇄ "herbarium" 7号花房标本）
const PROFILE_BOARD_STORAGE_KEY = "lengxi-profile-board-style";
let boardStyle = $state<"lace" | "herbarium">("lace");

function toggleProfileBoardStyle() {
	boardStyle = boardStyle === "lace" ? "herbarium" : "lace";
	playZakkaSfx("paper");
	try {
		localStorage.setItem(PROFILE_BOARD_STORAGE_KEY, boardStyle);
	} catch {}
}

// 彩蛋：连点站长头像 5 次触发小笼包撒花彩蛋
let avatarClicks = $state(0);
let avatarSecretActive = $state(false);
let avatarBurstKey = $state(0);
let avatarClickResetTimer: ReturnType<typeof setTimeout> | null = null;
let avatarSecretTimer: ReturnType<typeof setTimeout> | null = null;

// 社交图标悬停气泡（支持 Email / QQ 的 200ms 宽限期与独立复制/直发选择）
let openSocialPopover = $state<string | null>(null);
let copiedSocialKey = $state<string | null>(null);
let popoverHideTimer: ReturnType<typeof setTimeout> | null = null;
let copiedResetTimer: ReturnType<typeof setTimeout> | null = null;

// 左侧吸顶区：站点更新日历（热力 ⇄ 本月日历）
let calendarTab = $state<"heatmap" | "month">("heatmap");
let hoveredCell = $state<{
	date: string;
	count: number;
	titles: string[];
} | null>(null);

const heatmapWeeks = $derived.by(() => {
	const today = new Date();
	today.setHours(0, 0, 0, 0);
	const totalWeeks = 15;
	const end = new Date(today);
	const endDay = end.getDay();
	const start = new Date(end);
	start.setDate(end.getDate() - (totalWeeks * 7 - 1) - (6 - endDay));

	const weeks: Array<
		Array<{
			date: string;
			count: number;
			level: 0 | 1 | 2 | 3 | 4;
			titles: string[];
			future: boolean;
		}>
	> = [];

	const cursor = new Date(start);
	for (let w = 0; w < totalWeeks; w++) {
		const col = [];
		for (let d = 0; d < 7; d++) {
			const y = cursor.getFullYear();
			const m = String(cursor.getMonth() + 1).padStart(2, "0");
			const day = String(cursor.getDate()).padStart(2, "0");
			const key = `${y}-${m}-${day}`;
			const entry = activityMap[key];
			const count = entry?.count ?? 0;
			const level: 0 | 1 | 2 | 3 | 4 =
				count <= 0
					? 0
					: count === 1
						? 1
						: count === 2
							? 2
							: count === 3
								? 3
								: 4;
			col.push({
				date: key,
				count,
				level,
				titles: entry?.titles ?? [],
				future: cursor.getTime() > today.getTime(),
			});
			cursor.setDate(cursor.getDate() + 1);
		}
		weeks.push(col);
	}
	return weeks;
});

const monthCalendar = $derived.by(() => {
	const now = new Date();
	const year = now.getFullYear();
	const month = now.getMonth();
	const todayDate = now.getDate();
	const firstDay = new Date(year, month, 1).getDay();
	const daysInMonth = new Date(year, month + 1, 0).getDate();

	const cells: Array<{
		day: number | null;
		dateKey: string;
		count: number;
		isToday: boolean;
	}> = [];

	for (let i = 0; i < firstDay; i++) {
		cells.push({ day: null, dateKey: "", count: 0, isToday: false });
	}
	for (let d = 1; d <= daysInMonth; d++) {
		const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
		cells.push({
			day: d,
			dateKey: key,
			count: activityMap[key]?.count ?? 0,
			isToday: d === todayDate,
		});
	}

	return {
		label: `${year} 年 ${month + 1} 月`,
		cells,
	};
});

const todayInfo = (() => {
	const now = new Date();
	const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
	return {
		day: String(now.getDate()).padStart(2, "0"),
		ym: `${now.getFullYear()} · ${String(now.getMonth() + 1).padStart(2, "0")}月`,
		weekday: weekdays[now.getDay()],
	};
})();

const recentTotalEntries = $derived.by(() => {
	let total = 0;
	for (const week of heatmapWeeks) {
		for (const cell of week) {
			if (!cell.future) total += cell.count;
		}
	}
	return total;
});

function handleAvatarTap() {
	if (avatarClickResetTimer) clearTimeout(avatarClickResetTimer);
	avatarClicks += 1;
	if (avatarClicks >= 5) {
		avatarClicks = 0;
		if (avatarSecretTimer) clearTimeout(avatarSecretTimer);
		avatarSecretActive = true;
		avatarBurstKey = Date.now();
		playZakkaSfx("confetti");
		onCopyToast("隐藏彩蛋触发！送你一屉热腾腾的小笼包 OωO");
		avatarSecretTimer = setTimeout(() => {
			avatarSecretActive = false;
			avatarSecretTimer = null;
		}, 4500);
	} else {
		playZakkaSfx("sticker");
		avatarClickResetTimer = setTimeout(() => {
			avatarClicks = 0;
			avatarClickResetTimer = null;
		}, 1800);
	}
}

function clearPopoverHideTimer() {
	if (popoverHideTimer) {
		clearTimeout(popoverHideTimer);
		popoverHideTimer = null;
	}
}

function openPopoverFor(name: string) {
	clearPopoverHideTimer();
	openSocialPopover = name;
}

function scheduleClosePopover(name: string) {
	clearPopoverHideTimer();
	popoverHideTimer = setTimeout(() => {
		if (openSocialPopover === name) {
			openSocialPopover = null;
		}
		popoverHideTimer = null;
	}, 200);
}

function markCopiedTemporarily(name: string) {
	copiedSocialKey = name;
	if (copiedResetTimer) clearTimeout(copiedResetTimer);
	copiedResetTimer = setTimeout(() => {
		if (copiedSocialKey === name) copiedSocialKey = null;
		copiedResetTimer = null;
	}, 2000);
}

async function handleCopyContact(link: MacaronProfileLink) {
	if (!link.copyText) return;
	playZakkaSfx("stamp");
	const ok = await copyTextToClipboard(link.copyText);
	if (ok) {
		markCopiedTemporarily(link.name);
		onCopyToast(`已复制 ${link.name}：${link.copyText}`);
	} else {
		onCopyToast(`${link.name}：${link.copyText}`);
	}
}

async function triggerDirectQQ(link: MacaronProfileLink, e?: MouseEvent) {
	if (!link.isQmUrl) {
		playZakkaSfx("stamp");
	}
	await openDirectQQ(link, {
		event: e,
		onCopied: () => markCopiedTemporarily(link.name),
		onToast: onCopyToast,
	});
}

function handlePrimarySocialClick(e: MouseEvent, link: MacaronProfileLink) {
	if (link.isMailto) {
		e.preventDefault();
		openDirectMail(link);
		return;
	}
	if (link.isQQ && !link.isQmUrl && link.qqNumber) {
		void triggerDirectQQ(link, e);
	}
}

onMount(() => {
	try {
		const savedBoard = localStorage.getItem(PROFILE_BOARD_STORAGE_KEY);
		if (savedBoard === "herbarium" || savedBoard === "lace") {
			boardStyle = savedBoard;
		}
	} catch {}
	const onVisibilityChange = () => {
		if (document.hidden) {
			clearPopoverHideTimer();
			openSocialPopover = null;
		}
	};
	const onPointerDown = (e: PointerEvent) => {
		if (!openSocialPopover) return;
		const target = e.target as HTMLElement | null;
		if (!target?.closest(".mj-social-item")) {
			clearPopoverHideTimer();
			openSocialPopover = null;
		}
	};
	document.addEventListener("visibilitychange", onVisibilityChange);
	document.addEventListener("pointerdown", onPointerDown);
	return () => {
		document.removeEventListener("visibilitychange", onVisibilityChange);
		document.removeEventListener("pointerdown", onPointerDown);
		if (avatarClickResetTimer) clearTimeout(avatarClickResetTimer);
		if (avatarSecretTimer) clearTimeout(avatarSecretTimer);
		clearPopoverHideTimer();
		if (copiedResetTimer) clearTimeout(copiedResetTimer);
	};
});
</script>

<aside class="mj-left-rail" aria-label="站长名片、音乐与更新日历">
	<!-- 顶部随页面滚走区：站长草莓格纹蕾丝名片 + 常驻小站公告 -->
	<div class="mj-left-top">
		<!-- 1. 站长名片展板（支持一键切换：1号草莓糖纸挂牌 ⇄ 7号花房标本展板） -->
		<section
			class="mj-shop-badge"
			class:is-herbarium={boardStyle === "herbarium"}
			class:has-secret={avatarSecretActive || openSocialPopover !== null}
			aria-label="站长名片"
		>
			<div class="mj-board-header">
				<!-- 展板样式切换按钮（糖纸 ⇄ 花房标本） -->
				<button
					type="button"
					class="mj-board-style-toggle"
					aria-label={boardStyle === "lace" ? "切换到花房标本展板样式" : "切换回草莓糖纸展板样式"}
					title={boardStyle === "lace" ? "切到花房标本展板" : "切回草莓糖纸展板"}
					onclick={toggleProfileBoardStyle}
				>
					{#if boardStyle === "lace"}
						<svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden="true">
							<path d="M3 13C5.5 8.5 8.5 5.5 13 3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
							<path d="M7.5 8.5C5 7.5 4.2 5.2 5.2 3.2c2.2 1 3 3.2 2.3 5.3Z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.15" />
						</svg>
						<span>花房</span>
					{:else}
						<svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden="true">
							<path d="M8 8C5.5 4.5 2 5 2.6 8c-.6 3 2.9 3.5 5.4 0Z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.15" />
							<path d="M8 8c2.5-3.5 6-3 5.4 0 .6 3-2.9 3.5-5.4 0Z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.15" />
						</svg>
						<span>糖纸</span>
					{/if}
				</button>

				{#if boardStyle === "herbarium"}
					<span class="mj-herb-corner-tape is-left" aria-hidden="true"></span>
					<span class="mj-herb-corner-tape is-right" aria-hidden="true"></span>
					<span class="mj-board-nail" aria-hidden="true"></span>

					<!-- 花房压花展板左右下角清雅手绘压花枝叶装饰 -->
					<svg class="mj-board-botanical is-l" viewBox="0 0 36 32" width="42" height="36" fill="none" aria-hidden="true">
						<path d="M5 27C10 19 16 14 27 8" stroke="var(--v01-herb-sage)" stroke-width="1.35" stroke-linecap="round" opacity="0.82" />
						<path d="M14 19c-5-2-7-6-5-10 4 2 6 6 5 10Z" fill="var(--v01-herb-sage-soft)" stroke="var(--v01-herb-sage)" stroke-width="1.05" />
						<circle cx="25" cy="9" r="2.5" fill="var(--v01-herb-petal-soft)" stroke="var(--v01-herb-petal)" stroke-width="1.05" />
					</svg>
					<svg class="mj-board-botanical is-r" viewBox="0 0 36 32" width="42" height="36" fill="none" aria-hidden="true">
						<path d="M31 27C26 19 20 14 9 8" stroke="var(--v01-herb-sage)" stroke-width="1.35" stroke-linecap="round" opacity="0.82" />
						<path d="M22 19c5-2 7-6 5-10-4 2-6 6-5 10Z" fill="var(--v01-herb-sage-soft)" stroke="var(--v01-herb-sage)" stroke-width="1.05" />
						<circle cx="11" cy="9" r="2.5" fill="var(--v01-herb-petal-soft)" stroke="var(--v01-herb-petal)" stroke-width="1.05" />
					</svg>
				{:else}
					<span class="mj-tape mj-tape-lemon mj-cork-corner-tape is-left" aria-hidden="true"></span>

					<!-- 扁平手绘蝴蝶结丝带扣（作为头像挂绳旋转轴心） -->
					<span class="mj-bow-clasp" aria-hidden="true">
						<svg viewBox="0 0 36 20" width="32" height="18">
							<path d="M18 10 C12 3.5, 4 4.5, 5.5 10 C4 15.5, 12 16.5, 18 10 Z" fill="var(--v01-ribbon-fill)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.5" stroke-linejoin="round" />
							<path d="M18 10 C24 3.5, 32 4.5, 30.5 10 C32 15.5, 24 16.5, 18 10 Z" fill="var(--v01-ribbon-fill)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.5" stroke-linejoin="round" />
							<circle cx="18" cy="10" r="3" fill="var(--v01-blossom-center)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.4" />
						</svg>
					</span>
				{/if}

				<div class="mj-avatar-pendulum">
					<svg
						class="mj-avatar-strings"
						viewBox="0 0 120 28"
						aria-hidden="true"
					>
						<path
							d="M 60 3 L 22 27 M 60 3 L 98 27"
							class="mj-rope-line"
							fill="none"
						/>
						{#if boardStyle === "lace"}
							<path
								d="M 60 3 L 22 27 M 60 3 L 98 27"
								class="mj-rope-twist"
								fill="none"
							/>
						{/if}
					</svg>

					<div class="mj-polaroid-avatar-wrap">
						<span class="mj-photo-eyelet is-left" aria-hidden="true"></span>
						<span class="mj-photo-eyelet is-right" aria-hidden="true"></span>
						<button
							type="button"
							class="mj-polaroid-photo-btn"
							class:is-bouncing={avatarSecretActive}
							aria-label="点击站长头像（连续点 5 次有彩蛋）"
							onclick={handleAvatarTap}
						>
							<img src={profile.avatar} alt={profile.name} width="96" height="96" loading="lazy" decoding="async" />
						</button>
						<span class="mj-polaroid-sign" aria-hidden="true">
							{#if boardStyle === "herbarium"}
								<i class="mj-sign-leaf"></i>
							{/if}
							<span>LengxiQwQ</span>
						</span>

						{#if avatarSecretActive}
							<div class="mj-secret-bubble" role="status">
								被你点出小笼包彩蛋啦 OωO
							</div>
							{#key avatarBurstKey}
								<div class="mj-avatar-confetti" aria-hidden="true">
									{#each [
										{ bx: "-46px", by: "-34px", c: "#DF7B97" },
										{ bx: "48px", by: "-30px", c: "#63B496" },
										{ bx: "-38px", by: "26px", c: "#E7C055" },
										{ bx: "42px", by: "28px", c: "#6EAADC" },
										{ bx: "0px", by: "-48px", c: "#A690DC" },
									] as p}
										<span style={`--bx:${p.bx}; --by:${p.by}; background:${p.c};`}></span>
									{/each}
								</div>
							{/key}
						{/if}
					</div>
				</div>

				<!-- 格纹墙面底沿扇贝蕾丝花边 -->
				<span class="mj-header-lace-hem" aria-hidden="true"></span>
			</div>

			<div class="mj-board-body">
				<div class="mj-badge-name-row">
					<h2 class="mj-badge-name">{profile.name}</h2>
					<span class="mj-seal-chip mj-owner-seal" aria-label="杂货铺店长">店长</span>
				</div>

				<div class="mj-bio-ribbon">
					<span class="mj-bio-dot" aria-hidden="true"></span>
					<span>{profile.bio}</span>
					<span class="mj-bio-dot" aria-hidden="true"></span>
				</div>

				<p class="mj-badge-intro">{profile.intro}</p>

				<!-- 5 枚双层蕾丝虚线糖纸社交入口；Email / QQ 悬停弹出可复制或直连 -->
				<div class="mj-stamp-socials">
					{#each profile.links as link, idx (link.name)}
						{@const socialKey = mapSocialIcon(link.icon)}
						{@const external = isExternalSocialLink(link)}
						{@const hasPopover = Boolean(link.copyText)}
						{@const isFirst = idx === 0}
						{@const isLast = idx === profile.links.length - 1}
						{@const alignClass = isFirst ? "align-left" : isLast ? "align-right" : "align-center"}
						<div
							class="mj-social-item"
							class:is-open={hasPopover && openSocialPopover === link.name}
							onmouseenter={hasPopover ? () => openPopoverFor(link.name) : undefined}
							onmouseleave={hasPopover ? () => scheduleClosePopover(link.name) : undefined}
							onfocusin={hasPopover ? () => openPopoverFor(link.name) : undefined}
							onfocusout={hasPopover
								? (e) => {
										const next = e.relatedTarget as Node | null;
										if (!next || !(e.currentTarget as HTMLElement).contains(next)) {
											scheduleClosePopover(link.name);
										}
									}
								: undefined}
						>
							<a
								href={getSocialHref(link)}
								target={external ? "_blank" : undefined}
								rel={external ? "me noopener noreferrer" : "me"}
								class="mj-social-btn"
								class:has-simple-tip={!hasPopover}
								data-social={socialKey}
								data-tip={!hasPopover ? link.name : undefined}
								aria-label={link.name}
								onclick={(e) => handlePrimarySocialClick(e, link)}
							>
								<span class="mj-social-ico">
									<MacaronIcon name={socialKey} size={20} />
								</span>
							</a>

							{#if hasPopover}
								<div
									class={`mj-social-popover ${alignClass}`}
									role="dialog"
									aria-label={`${link.name} 联系方式`}
								>
									<div class="mj-social-popover-card">
										<span class="mj-sp-ico" data-social={socialKey}>
											<MacaronIcon name={socialKey} size={15} />
										</span>
										<span class="mj-sp-text mj-tabular">{link.copyText}</span>
										<button
											type="button"
											class="mj-sp-action"
											class:is-copied={copiedSocialKey === link.name}
											aria-label={`复制 ${link.name}：${link.copyText}`}
											title={copiedSocialKey === link.name ? "已复制" : "复制"}
											onclick={(e) => {
												e.stopPropagation();
												void handleCopyContact(link);
											}}
										>
											<MacaronIcon
												name={copiedSocialKey === link.name ? "check" : "copy"}
												size={14}
											/>
										</button>
										{#if link.isMailto}
											<button
												type="button"
												class="mj-sp-action is-primary"
												aria-label="直接发送邮件"
												title="发送邮件"
												onclick={(e) => {
													e.stopPropagation();
													openDirectMail(link);
												}}
											>
												<MacaronIcon name="send" size={13} />
											</button>
										{:else if link.isQQ}
											<button
												type="button"
												class="mj-sp-action is-primary"
												aria-label="打开 QQ"
												title="打开 QQ"
												onclick={(e) => {
													e.stopPropagation();
													void triggerDirectQQ(link);
												}}
											>
												<MacaronIcon name="external" size={13} />
											</button>
										{/if}
										<span class={`mj-sp-arrow ${alignClass}`} aria-hidden="true"></span>
									</div>
								</div>
							{/if}
						</div>
					{/each}
				</div>
			</div>
		</section>

		<!-- 2. 常驻小站公告便利贴（奶油柠檬横线纸 + 顶部和纸胶带，不可关闭） -->
		<section class="mj-postit-note" aria-label="站点公告">
			<span class="mj-tape mj-tape-pink mj-postit-tape" aria-hidden="true"></span>

			<div class="mj-postit-head">
				<span class="mj-postit-title">小站公告</span>
				<!-- 手绘迷你草莓花角饰 -->
				<svg class="mj-postit-blossom" viewBox="0 0 28 24" width="24" height="20" aria-hidden="true">
					<path d="M5 17 C7 12, 12 11, 14 13 C11 16, 8 18, 5 17 Z" fill="var(--v01-leaf-fill)" stroke="var(--v01-leaf-stroke)" stroke-width="1.2" stroke-linejoin="round" />
					<g transform="translate(18 11)">
						<circle cx="0" cy="-4.6" r="2.9" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1.15" />
						<circle cx="4.3" cy="-1.4" r="2.9" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1.15" />
						<circle cx="2.7" cy="3.7" r="2.9" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1.15" />
						<circle cx="-2.7" cy="3.7" r="2.9" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1.15" />
						<circle cx="-4.3" cy="-1.4" r="2.9" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1.15" />
						<circle cx="0" cy="0" r="2.2" fill="var(--v01-blossom-center)" stroke="var(--v01-blossom-stroke)" stroke-width="1.05" />
					</g>
				</svg>
			</div>

			<p class="mj-postit-body">{announcement.content}</p>

			{#if announcement.link?.enable}
				<a
					href={announcement.link.url}
					class="v01-lace-btn mj-postit-cta"
					onclick={() => playZakkaSfx("chime")}
				>
					<MacaronIcon name="tea" size={14} />
					<span>{announcement.link.text}</span>
					<MacaronIcon name="arrow-right" size={14} />
				</a>
			{/if}
		</section>
	</div>

	<!-- 吸顶随行区：音乐盒 + 草莓糖点双线圈小台历 -->
	<div class="mj-left-sticky">
		<MacaronMusicPlayer
			{musicState}
			{onTogglePlay}
			{onPrevTrack}
			{onNextTrack}
			{onCycleMode}
			{onSeekMusic}
			{onSeekToTime}
			{onSetVolume}
			{onToggleMute}
			{onSelectTrack}
		/>

		<!-- 4. 双色粉彩线圈糖纸小台历（糖纸波点页 + 今日手绘小花标记） -->
		<section class="mj-desk-calendar" aria-label="站点更新日历">
			<!-- 顶部 6 枚粉彩双色装订环（草莓粉 & 薄荷绿交替） -->
			<div class="mj-cal-coils" aria-hidden="true">
				{#each [0, 1, 2, 3, 4, 5] as ring (ring)}
					<span class="mj-cal-coil" class:is-mint={ring % 2 === 1}>
						<i class="mj-coil-wire"></i>
						<i class="mj-coil-hole"></i>
					</span>
				{/each}
			</div>

			<!-- 粉彩格纹台历眉条 -->
			<div class="mj-cal-topbar">
				<span class="mj-stamp-card-title">更新台历</span>
				<div class="mj-cal-tabs" role="tablist">
					<button
						type="button"
						role="tab"
						aria-selected={calendarTab === "heatmap"}
						class="mj-cal-tab"
						class:is-active={calendarTab === "heatmap"}
						onclick={() => {
							playZakkaSfx("paper");
							calendarTab = "heatmap";
						}}
					>
						集章
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={calendarTab === "month"}
						class="mj-cal-tab"
						class:is-active={calendarTab === "month"}
						onclick={() => {
							playZakkaSfx("paper");
							calendarTab = "month";
						}}
					>
						月历
					</button>
				</div>
			</div>

			<div class="mj-cal-sheet">
				<!-- 今日日期头 + 手绘草莓小花印记 -->
				<div class="mj-cal-today-strip">
					<div class="mj-today-date-box">
						<strong class="mj-today-day mj-tabular">{todayInfo.day}</strong>
						<div class="mj-today-meta">
							<span class="mj-tabular">{todayInfo.ym}</span>
							<span class="mj-today-wd-row">
								<span>{todayInfo.weekday}</span>
								<svg class="mj-cal-flower" viewBox="0 0 18 18" width="13" height="13" aria-hidden="true">
									<circle cx="9" cy="4.2" r="2.6" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1" />
									<circle cx="13.5" cy="7.5" r="2.6" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1" />
									<circle cx="11.8" cy="12.8" r="2.6" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1" />
									<circle cx="6.2" cy="12.8" r="2.6" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1" />
									<circle cx="4.5" cy="7.5" r="2.6" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1" />
									<circle cx="9" cy="9" r="2" fill="var(--v01-blossom-center)" />
								</svg>
							</span>
						</div>
					</div>
					<div class="mj-cal-stat-badge mj-tabular">
						<span>近15周</span>
						<strong>{recentTotalEntries} 篇</strong>
					</div>
				</div>

				{#if calendarTab === "heatmap"}
					<div class="mj-heatmap-grid" role="img" aria-label="近 15 周更新集章记录">
						{#each heatmapWeeks as week, wIdx (wIdx)}
							<div class="mj-heat-col">
								{#each week as cell (cell.date)}
									<button
										type="button"
										class={`mj-heat-cell lv-${cell.level}`}
										class:is-future={cell.future}
										disabled={cell.future}
										aria-label={`${cell.date}：${cell.count} 条记录`}
										onmouseenter={() => (hoveredCell = cell)}
										onfocus={() => (hoveredCell = cell)}
										onmouseleave={() => (hoveredCell = null)}
									></button>
								{/each}
							</div>
						{/each}
					</div>
					<div class="mj-heat-footer">
						<span class="mj-heat-status mj-tabular">
							{#if hoveredCell}
								{#if hoveredCell.count > 0 && hoveredCell.titles[0]}
									{hoveredCell.date.slice(5)} · {hoveredCell.titles[0]}
								{:else}
									{hoveredCell.date} · {hoveredCell.count > 0 ? `更新 ${hoveredCell.count} 条` : "无更新"}
								{/if}
							{:else}
								悬停查看每日足迹
							{/if}
						</span>
						<span class="mj-heat-legend" aria-hidden="true">
							<i class="lv-0"></i><i class="lv-1"></i><i class="lv-2"></i><i class="lv-3"></i>
						</span>
					</div>
				{:else}
					<div class="mj-month-box">
						<div class="mj-month-label">{monthCalendar.label}</div>
						<div class="mj-week-header">
							{#each ["日", "一", "二", "三", "四", "五", "六"] as wd (wd)}
								<span>{wd}</span>
							{/each}
						</div>
						<div class="mj-month-grid">
							{#each monthCalendar.cells as c, idx (idx)}
								{#if c.day === null}
									<span></span>
								{:else}
									<span
										class="mj-day-cell mj-tabular"
										class:is-today={c.isToday}
										class:has-entry={c.count > 0}
										title={c.count > 0 ? `${c.dateKey}：更新 ${c.count} 条` : undefined}
									>
										{c.day}
										{#if c.count > 0}
											<i class="mj-day-dot" aria-hidden="true"></i>
										{/if}
									</span>
								{/if}
							{/each}
						</div>
					</div>
				{/if}
			</div>
		</section>
	</div>
</aside>

<style>
	.mj-left-rail {
		display: flex;
		flex-direction: column;
		gap: 1.5rem;
		padding-top: 0.25rem;
		height: 100%;
	}

	.mj-left-top {
		display: flex;
		flex-direction: column;
		gap: 1.55rem;
	}

	.mj-left-sticky {
		position: sticky;
		top: calc(var(--mj-nav-h) + 1.15rem);
		display: flex;
		flex-direction: column;
		gap: 1.55rem;
	}

	@media (max-width: 959px) {
		.mj-left-rail {
			height: auto;
		}
		.mj-left-sticky {
			position: static;
			top: auto;
		}
	}

	/* 1. 站长草莓格纹蕾丝名片（默认沉稳不动，顺从全局大卡片缩放开关） */
	.mj-shop-badge {
		position: relative;
		z-index: 2;
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots), var(--v01-paper-grain);
		background-size: 16px 16px, 180px 180px;
		border: 1.5px dashed var(--v01-lace-outer);
		border-radius: 14px;
		box-shadow: var(--mj-shadow-paper);
		text-align: center;
		transition:
			transform 0.36s cubic-bezier(0.16, 1, 0.3, 1),
			box-shadow 0.24s ease,
			border-color 0.22s ease;
	}

	.mj-shop-badge:hover,
	.mj-shop-badge:focus-within,
	.mj-shop-badge.has-secret {
		z-index: 26;
	}

	.mj-shop-badge:hover {
		border-color: var(--mj-accent);
		box-shadow: var(--mj-shadow-hover);
	}

	/* 站长名片一键切换：7 号完整花房标本展板样式 */
	.mj-shop-badge.is-herbarium {
		border: 1.5px solid var(--v01-herb-border);
		border-radius: 10px;
	}

	.mj-shop-badge.is-herbarium:hover {
		border-color: var(--v01-herb-sage);
	}

	.mj-shop-badge.is-herbarium .mj-board-header {
		border-radius: 8.5px 8.5px 0 0;
		background-color: var(--v01-herb-linen);
		background-image: var(--v01-paper-grain);
		border-bottom: 1.5px dashed var(--v01-herb-border);
	}

	.mj-shop-badge.is-herbarium .mj-header-lace-hem {
		display: none;
	}

	.mj-shop-badge.is-herbarium .mj-rope-line {
		stroke: var(--v01-herb-brass);
		stroke-width: 1.65;
		stroke-dasharray: 2.5 1.2;
	}

	.mj-shop-badge.is-herbarium .mj-polaroid-avatar-wrap {
		border: 1.5px solid var(--v01-herb-border);
		border-radius: 5px;
		box-shadow:
			inset 0 0 0 2.5px var(--mj-paper),
			inset 0 0 0 3.5px color-mix(in srgb, var(--v01-herb-sage) 36%, transparent),
			0 6px 14px -8px rgba(72, 62, 42, 0.24);
	}

	.mj-shop-badge.is-herbarium .mj-polaroid-photo-btn {
		border: 1px solid color-mix(in srgb, var(--v01-herb-sage) 44%, transparent);
		border-radius: 3px;
	}

	.mj-shop-badge.is-herbarium .mj-photo-eyelet {
		border-color: var(--v01-herb-brass);
	}

	.mj-shop-badge.is-herbarium .mj-bio-ribbon {
		border-radius: 5px;
		background-color: color-mix(in srgb, var(--v01-herb-sage-soft) 68%, var(--mj-paper));
		background-image: none;
		border-color: color-mix(in srgb, var(--v01-herb-sage) 48%, transparent);
		color: var(--v01-herb-sage-ink);
	}

	.mj-shop-badge.is-herbarium .mj-bio-dot {
		width: 5px;
		height: 5px;
		border-radius: 75% 12% 75% 12%;
		background: var(--v01-herb-sage);
	}

	.mj-shop-badge.is-herbarium .mj-badge-intro {
		border-bottom-color: color-mix(in srgb, var(--v01-herb-brass) 58%, transparent);
	}

	.mj-shop-badge.is-herbarium .mj-social-btn {
		border-radius: 5px;
		border: 1.25px solid color-mix(in srgb, var(--v01-herb-brass) 45%, transparent);
	}

	.mj-shop-badge.is-herbarium .mj-social-btn:hover {
		border-color: var(--soc-color);
	}

	.mj-sign-leaf {
		display: inline-block;
		width: 5px;
		height: 5px;
		margin-right: 3px;
		vertical-align: middle;
		border-radius: 75% 12% 75% 12%;
		background: var(--v01-herb-sage);
	}

	/* 右上角迷你展板切换按钮（糖纸 ⇄ 花房） */
	.mj-board-style-toggle {
		position: absolute;
		top: 7px;
		right: 8px;
		z-index: 20;
		display: inline-flex;
		align-items: center;
		gap: 0.22rem;
		padding: 0.16rem 0.44rem;
		border-radius: 999px;
		border: 1px dashed var(--v01-lace-outer);
		background: color-mix(in srgb, var(--mj-paper) 92%, transparent);
		color: var(--mj-ink-2);
		font-size: 0.65rem;
		font-weight: 700;
		line-height: 1.2;
		cursor: pointer;
		transition:
			border-color 0.18s ease,
			border-style 0.18s ease,
			color 0.18s ease,
			transform 0.22s var(--v01-spring);
	}

	.mj-board-style-toggle:hover {
		border-style: dotted;
		border-color: var(--v01-herb-sage);
		color: var(--v01-herb-sage-ink);
		transform: scale(1.04);
	}

	.mj-shop-badge.is-herbarium .mj-board-style-toggle {
		border-color: var(--v01-herb-border);
		color: var(--v01-herb-sage-ink);
	}

	.mj-shop-badge.is-herbarium .mj-board-style-toggle:hover {
		border-color: var(--mj-accent);
		color: var(--mj-accent-ink);
	}

	.mj-herb-corner-tape {
		position: absolute;
		width: 40px;
		height: 12px;
		border-radius: 2px;
		opacity: 0.9;
		pointer-events: none;
		z-index: 4;
	}

	.mj-herb-corner-tape.is-left {
		top: 8px;
		left: 8px;
		transform: rotate(-22deg);
		background-image: var(--v01-tape-sage-svg);
		background-size: 14px 14px;
	}

	.mj-herb-corner-tape.is-right {
		bottom: 8px;
		right: 10px;
		transform: rotate(-16deg);
		background-image: var(--v01-tape-petal-svg);
		background-size: 14px 14px;
	}

	.mj-board-nail {
		position: absolute;
		top: 8px;
		left: 50%;
		transform: translateX(-50%);
		width: 14px;
		height: 14px;
		border-radius: 999px;
		background: var(--v01-herb-linen);
		border: 3px solid var(--v01-herb-brass);
		box-shadow: 0 1px 3px rgba(64, 42, 30, 0.22);
		z-index: 16;
		pointer-events: none;
	}

	.mj-board-botanical {
		position: absolute;
		bottom: 4px;
		pointer-events: none;
		z-index: 2;
	}

	.mj-board-botanical.is-l { left: 6px; }
	.mj-board-botanical.is-r { right: 6px; }

	/* 上半部草莓马卡龙细格纹墙 + 精简扇贝蕾丝底边 */
	.mj-board-header {
		position: relative;
		padding: 18px 0 0;
		border-radius: 12px 12px 0 0;
		margin-bottom: 64px;
		height: 114px;
		background-color: color-mix(in srgb, var(--mj-pink-tint) 75%, var(--mj-paper));
		background-image: var(--v01-gingham-pink);
		background-size: 16px 16px;
		border-bottom: 1.5px dashed var(--v01-lace-outer);
		transition: background-color 0.22s ease, border-color 0.22s ease;
	}

	.mj-header-lace-hem {
		position: absolute;
		left: 0;
		right: 0;
		bottom: -10px;
		height: 11px;
		background-image: var(--v01-lace-scallop-down);
		background-repeat: repeat-x;
		background-size: 20px 11px;
		pointer-events: none;
		z-index: 3;
	}

	.mj-cork-corner-tape {
		width: 42px;
		height: 13px;
		opacity: 0.88;
	}

	.mj-cork-corner-tape.is-left {
		top: 8px;
		left: 8px;
		transform: rotate(-22deg);
	}

	/* 手绘扁平蝴蝶结丝带扣 */
	.mj-bow-clasp {
		position: absolute;
		top: 4px;
		left: 50%;
		transform: translateX(-50%);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		z-index: 16;
		pointer-events: none;
	}

	.mj-avatar-pendulum {
		position: relative;
		z-index: 12;
		width: 120px;
		margin: 0 auto;
		transform-origin: 50% 1px;
		will-change: transform;
	}

	.mj-avatar-pendulum:hover {
		animation: mjAvatarSwing 1.05s cubic-bezier(0.25, 0.46, 0.45, 0.94) 1;
	}

	@keyframes mjAvatarSwing {
		0% { transform: rotate(0deg); }
		20% { transform: rotate(4.2deg); }
		42% { transform: rotate(-3.1deg); }
		64% { transform: rotate(1.7deg); }
		84% { transform: rotate(-0.7deg); }
		100% { transform: rotate(0deg); }
	}

	.mj-avatar-strings {
		display: block;
		width: 120px;
		height: 28px;
		margin: 0 auto -7px;
		position: relative;
		z-index: 14;
		pointer-events: none;
		overflow: visible;
	}

	.mj-rope-line {
		stroke: var(--v01-ribbon-stroke);
		stroke-width: 1.8;
		stroke-linecap: round;
	}

	.mj-rope-twist {
		stroke: var(--mj-paper);
		stroke-width: 1;
		stroke-dasharray: 2.5 3.5;
		stroke-linecap: round;
	}

	.mj-board-body {
		position: relative;
		z-index: 1;
		padding: 0 1.1rem 1.18rem;
	}

	.mj-polaroid-avatar-wrap {
		position: relative;
		z-index: 12;
		width: 112px;
		margin: 0 auto;
		padding: 9px 7px 6px;
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		border: 1.5px dashed var(--v01-lace-outer);
		border-radius: 8px;
		box-shadow:
			0 2px 4px rgba(84, 48, 56, 0.1),
			0 8px 16px -8px rgba(84, 48, 56, 0.2);
	}

	.mj-photo-eyelet {
		position: absolute;
		top: 2.5px;
		width: 5px;
		height: 5px;
		border-radius: 999px;
		background: var(--mj-bg);
		border: 1.4px solid var(--v01-ribbon-stroke);
		z-index: 15;
		pointer-events: none;
	}

	.mj-photo-eyelet.is-left { left: 15px; }
	.mj-photo-eyelet.is-right { right: 15px; }

	.mj-polaroid-photo-btn {
		display: block;
		width: 96px;
		height: 96px;
		padding: 0;
		border: none;
		border-radius: 5px;
		overflow: hidden;
		cursor: pointer;
		background: var(--mj-paper-inset);
		transition: transform 0.2s var(--v01-spring);
	}

	.mj-polaroid-photo-btn:hover img {
		transform: scale(1.06);
	}

	.mj-polaroid-photo-btn:active {
		transform: scale(0.95);
	}

	.mj-polaroid-photo-btn.is-bouncing {
		animation: mjOmikujiShake 0.48s ease;
	}

	.mj-polaroid-photo-btn img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
		transition: transform 0.32s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-polaroid-sign {
		display: block;
		margin-top: 4px;
		font-family: var(--mj-font-mono);
		font-size: 0.6rem;
		font-weight: 600;
		letter-spacing: 0.04em;
		color: var(--mj-ink-3);
		line-height: 1.25;
		user-select: none;
	}

	.mj-secret-bubble {
		position: absolute;
		bottom: -8px;
		left: 50%;
		transform: translateX(-50%);
		white-space: nowrap;
		padding: 0.32rem 0.68rem;
		border-radius: 999px;
		border: 1.5px dashed var(--mj-accent);
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe);
		color: var(--mj-accent-ink);
		font-size: 0.72rem;
		font-weight: 700;
		box-shadow: var(--mj-shadow-float);
		z-index: 24;
		pointer-events: none;
	}

	.mj-avatar-confetti {
		position: absolute;
		top: 45%;
		left: 50%;
		pointer-events: none;
		z-index: 22;
	}

	.mj-avatar-confetti span {
		position: absolute;
		width: 8px;
		height: 8px;
		border-radius: 999px;
		animation: mjSparkleBurst 0.62s cubic-bezier(0.22, 1, 0.36, 1) forwards;
	}

	.mj-badge-name-row {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		margin-bottom: 0.45rem;
	}

	.mj-badge-name {
		margin: 0;
		font-family: var(--mj-font-display);
		font-size: 1.16rem;
		font-weight: 700;
		color: var(--mj-ink);
	}

	.mj-owner-seal {
		padding: 0.08rem 0.36rem;
		font-size: 0.66rem;
		line-height: 1.15;
		border-style: dashed;
	}

	.mj-bio-ribbon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.38rem;
		padding: 0.24rem 0.78rem;
		margin-bottom: 0.65rem;
		border-radius: 999px;
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe), var(--v01-sugar-dots-dense);
		background-size: auto, 10px 10px;
		border: 1.5px dashed color-mix(in srgb, var(--mj-accent) 62%, transparent);
		color: var(--mj-accent-ink);
		font-family: var(--mj-font-body);
		font-size: 0.74rem;
		font-weight: 600;
		letter-spacing: 0.02em;
	}

	.mj-bio-dot {
		width: 4px;
		height: 4px;
		border-radius: 999px;
		background: var(--mj-accent);
		opacity: 0.78;
		flex-shrink: 0;
	}

	.mj-badge-intro {
		margin: 0 0 0.85rem;
		padding-bottom: 0.78rem;
		border-bottom: 1.5px dotted var(--v01-lace-inner);
		font-size: 0.8rem;
		line-height: 1.66;
		color: var(--mj-ink-2);
	}

	/* 圆形双层蕾丝虚线社交图标按钮（零纯色块悬停！） */
	.mj-stamp-socials {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.44rem;
	}

	.mj-social-item {
		position: relative;
		display: inline-flex;
	}

	.mj-social-btn {
		--soc-color: var(--mj-accent);
		--soc-ink: var(--mj-accent-ink);
		--soc-stripe: var(--v01-candy-stripe);
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2.34rem;
		height: 2.34rem;
		border-radius: 999px;
		border: 1.5px dashed color-mix(in srgb, var(--soc-color) 62%, var(--mj-border-strong));
		background-color: var(--mj-paper);
		color: var(--soc-ink);
		text-decoration: none;
		transition:
			transform 0.24s var(--v01-spring),
			border-color 0.16s ease,
			border-style 0.16s ease,
			box-shadow 0.2s ease;
	}

	.mj-social-btn[data-social="mail"],
	.mj-sp-ico[data-social="mail"] {
		--soc-color: var(--mj-pink);
		--soc-ink: var(--mj-pink-ink);
		--soc-stripe: var(--v01-candy-stripe);
	}

	.mj-social-btn[data-social="github"] {
		--soc-color: var(--mj-lavender);
		--soc-ink: var(--mj-lavender-ink);
		--soc-stripe: var(--v01-candy-stripe-lavender);
	}

	.mj-social-btn[data-social="bilibili"] {
		--soc-color: #e47c9d;
		--soc-ink: #b13d64;
		--soc-stripe: var(--v01-candy-stripe);
	}

	.mj-social-btn[data-social="youtube"] {
		--soc-color: #e26d6d;
		--soc-ink: #b33c3c;
		--soc-stripe: var(--v01-candy-stripe);
	}

	.mj-social-btn[data-social="qq"],
	.mj-sp-ico[data-social="qq"] {
		--soc-color: var(--mj-sky);
		--soc-ink: var(--mj-sky-ink);
		--soc-stripe: var(--v01-candy-stripe-sky);
	}

	:global(html.dark) .mj-social-btn[data-social="bilibili"] {
		--soc-color: #f39ab6;
		--soc-ink: #f8b7cc;
	}

	:global(html.dark) .mj-social-btn[data-social="youtube"] {
		--soc-color: #f28d8d;
		--soc-ink: #f8b0b0;
	}

	.mj-social-ico {
		position: relative;
		z-index: 1;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		transition: transform 0.24s var(--v01-spring);
	}

	.mj-social-btn.has-simple-tip::after {
		content: attr(data-tip);
		position: absolute;
		bottom: calc(100% + 7px);
		left: 50%;
		transform: translate(-50%, 3px);
		padding: 0.16rem 0.54rem;
		border-radius: 999px;
		border: 1.5px dashed var(--soc-color);
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		color: var(--mj-ink);
		font-size: 0.68rem;
		font-weight: 700;
		white-space: nowrap;
		box-shadow: var(--mj-shadow-sm);
		opacity: 0;
		pointer-events: none;
		z-index: 18;
		transition: opacity 0.15s ease, transform 0.16s ease;
	}

	.mj-social-btn:hover,
	.mj-social-btn:focus-visible,
	.mj-social-item.is-open .mj-social-btn {
		transform: scale(1.06);
		border-style: dotted;
		border-color: var(--soc-color);
		background-image: var(--soc-stripe);
		color: var(--soc-ink);
		box-shadow: 0 2px 6px rgba(84, 58, 42, 0.08);
	}

	.mj-social-btn:hover .mj-social-ico,
	.mj-social-btn:focus-visible .mj-social-ico,
	.mj-social-item.is-open .mj-social-ico {
		transform: scale(1.08);
	}

	.mj-social-btn.has-simple-tip:hover::after,
	.mj-social-btn.has-simple-tip:focus-visible::after {
		opacity: 1;
		transform: translate(-50%, 0);
	}

	.mj-social-btn:active {
		transform: scale(0.95);
	}

	/* Email / QQ 悬停弹出糖纸气泡卡片 */
	.mj-social-popover {
		position: absolute;
		bottom: calc(100% + 9px);
		z-index: 40;
		opacity: 0;
		pointer-events: none;
		transform: translateY(6px) scale(0.96);
		transition:
			opacity 0.18s cubic-bezier(0.16, 1, 0.3, 1),
			transform 0.18s cubic-bezier(0.16, 1, 0.3, 1);
	}

	.mj-social-popover.align-left {
		left: -6px;
		transform-origin: bottom left;
	}

	.mj-social-popover.align-right {
		right: -6px;
		transform-origin: bottom right;
	}

	.mj-social-popover.align-center {
		left: 50%;
		transform: translate(-50%, 6px) scale(0.96);
		transform-origin: bottom center;
	}

	.mj-social-item.is-open .mj-social-popover,
	.mj-social-item:focus-within .mj-social-popover {
		opacity: 1;
		pointer-events: auto;
		transform: translateY(0) scale(1);
	}

	.mj-social-item.is-open .mj-social-popover.align-center,
	.mj-social-item:focus-within .mj-social-popover.align-center {
		transform: translate(-50%, 0) scale(1);
	}

	.mj-social-popover::after {
		content: "";
		position: absolute;
		top: 100%;
		left: -10px;
		right: -10px;
		height: 14px;
	}

	.mj-social-popover-card {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 0.34rem;
		padding: 0.36rem 0.44rem 0.36rem 0.58rem;
		border-radius: 12px;
		border: 1.5px dashed var(--v01-lace-outer);
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		box-shadow: var(--mj-shadow-float);
		white-space: nowrap;
		user-select: text;
		-webkit-user-select: text;
	}

	.mj-sp-ico {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--soc-ink, var(--mj-accent-ink));
		flex-shrink: 0;
		user-select: none;
	}

	.mj-sp-text {
		font-family: var(--mj-font-mono);
		font-size: 0.72rem;
		font-weight: 600;
		color: var(--mj-ink);
		letter-spacing: 0.01em;
		padding: 0 0.12rem;
		cursor: text;
		user-select: text;
		-webkit-user-select: text;
	}

	.mj-sp-action {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.62rem;
		height: 1.62rem;
		border-radius: 999px;
		border: 1px dashed var(--v01-lace-inner);
		background: var(--mj-paper);
		color: var(--mj-ink-2);
		cursor: pointer;
		flex-shrink: 0;
		transition: color 0.15s ease, border-color 0.15s ease, transform 0.2s var(--v01-spring);
	}

	.mj-sp-action:hover {
		border-style: dotted;
		border-color: var(--mj-accent);
		background-image: var(--v01-candy-stripe);
		color: var(--mj-accent-ink);
		transform: scale(1.06);
	}

	.mj-sp-action.is-copied {
		border-color: var(--mj-mint);
		background-image: var(--v01-candy-stripe-mint);
		color: var(--mj-mint-ink);
	}

	.mj-sp-action.is-primary {
		border-color: color-mix(in srgb, var(--mj-accent) 60%, transparent);
		background-image: var(--v01-candy-stripe);
		color: var(--mj-accent-ink);
	}

	.mj-sp-arrow {
		position: absolute;
		bottom: -5px;
		width: 9px;
		height: 9px;
		background: var(--mj-paper);
		border-right: 1.5px dashed var(--v01-lace-outer);
		border-bottom: 1.5px dashed var(--v01-lace-outer);
		transform: rotate(45deg);
		pointer-events: none;
	}

	.mj-sp-arrow.align-left { left: 20px; }
	.mj-sp-arrow.align-right { right: 20px; }
	.mj-sp-arrow.align-center { left: 50%; transform: translateX(-50%) rotate(45deg); }

	/* 2. 常驻小站公告便利贴（暖柠檬横线便签纸：去掉强行虚线花边，回归自然纸边） */
	.mj-postit-note {
		position: relative;
		padding: 1.32rem 1.15rem 1.15rem;
		border-radius: 6px 6px 20px 6px;
		border: 1px solid color-mix(in srgb, var(--mj-lemon) 46%, var(--mj-border));
		background-color: var(--mj-lemon-note);
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
		box-shadow: var(--mj-shadow-paper);
	}

	.mj-postit-note::after {
		content: "";
		position: absolute;
		right: 0;
		bottom: 0;
		width: 18px;
		height: 18px;
		border-top-left-radius: 5px;
		background: color-mix(in srgb, var(--mj-lemon) 34%, var(--mj-lemon-note));
		border-top: 1px solid color-mix(in srgb, var(--mj-lemon) 54%, var(--mj-border));
		border-left: 1px solid color-mix(in srgb, var(--mj-lemon) 54%, var(--mj-border));
		clip-path: polygon(0 0, 100% 0, 0 100%);
		pointer-events: none;
	}

	.mj-postit-note:hover {
		border-color: color-mix(in srgb, var(--mj-lemon) 68%, var(--mj-border-strong));
	}

	.mj-postit-tape {
		top: -10px;
		left: 50%;
		transform: translateX(-50%);
		width: 70px;
		height: 18px;
	}

	.mj-postit-head {
		position: relative;
		z-index: 1;
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 0.48rem;
	}

	.mj-postit-title {
		font-family: var(--mj-font-display);
		font-size: 0.94rem;
		font-weight: 700;
		color: var(--mj-lemon-ink);
		letter-spacing: 0.03em;
	}

	.mj-postit-blossom {
		display: block;
		flex-shrink: 0;
	}

	/* 严格 1:1 行高横线对齐，严禁偏移 */
	.mj-postit-body {
		--note-lh: 26px;
		position: relative;
		z-index: 1;
		margin: 0 0 0.85rem;
		font-size: 0.825rem;
		line-height: var(--note-lh);
		color: var(--mj-ink);
		white-space: pre-line;
		background-image: repeating-linear-gradient(
			to bottom,
			transparent 0,
			transparent calc(var(--note-lh) - 1px),
			var(--mj-lemon-line) calc(var(--note-lh) - 1px),
			var(--mj-lemon-line) var(--note-lh)
		);
		background-position: 0 0;
	}

	.mj-postit-cta {
		position: relative;
		z-index: 1;
		gap: 0.38rem;
		width: 100%;
		height: 2.24rem;
		border-radius: 999px;
		color: var(--mj-seal-ink);
		font-size: 0.82rem;
		font-weight: 700;
		text-decoration: none;
	}

	/* 4. 线圈小台历（非粉色主题卡：去掉外圈花边与格纹眉条，突出 6 枚实体双色线圈与干净纸页） */
	.mj-desk-calendar {
		position: relative;
		margin-top: 8px;
		border-radius: 13px;
		border: 1px solid var(--mj-border);
		background-color: var(--mj-paper);
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
		box-shadow: var(--mj-shadow-paper);
	}

	.mj-desk-calendar:hover {
		border-color: var(--mj-border-strong);
	}

	/* 顶部 6 枚草莓粉/薄荷绿粉彩双色线圈 */
	.mj-cal-coils {
		position: absolute;
		top: -10px;
		left: 16px;
		right: 16px;
		display: flex;
		justify-content: space-between;
		pointer-events: none;
		z-index: 6;
	}

	.mj-cal-coil {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		width: 12px;
	}

	.mj-coil-wire {
		display: block;
		width: 7.5px;
		height: 15px;
		border-radius: 999px;
		border: 2px solid var(--v01-coil-pink);
		background: transparent;
		position: relative;
		z-index: 2;
	}

	.mj-cal-coil.is-mint .mj-coil-wire {
		border-color: var(--v01-coil-mint);
	}

	.mj-coil-hole {
		display: block;
		width: 7px;
		height: 7px;
		margin-top: -4px;
		border-radius: 999px;
		background: var(--mj-bg);
		border: 1.5px solid var(--v01-lace-outer);
		z-index: 1;
	}

	.mj-cal-topbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.74rem 0.9rem 0.54rem;
		border-radius: 12px 12px 0 0;
		background-color: color-mix(in srgb, var(--mj-paper-warm) 82%, var(--mj-paper));
		border-bottom: 1px solid var(--mj-border);
	}

	.mj-stamp-card-title {
		font-family: var(--mj-font-display);
		font-size: 0.88rem;
		font-weight: 700;
		color: var(--mj-ink);
	}

	.mj-cal-tabs {
		display: inline-flex;
		padding: 2px;
		border-radius: 999px;
		background-color: var(--mj-paper);
		border: 1px solid var(--mj-border);
	}

	.mj-cal-tab {
		padding: 0.12rem 0.54rem;
		border-radius: 999px;
		border: 1px dotted transparent;
		background: transparent;
		color: var(--mj-ink-2);
		font-size: 0.68rem;
		font-weight: 700;
		cursor: pointer;
		transition: color 0.14s ease, border-color 0.14s ease;
	}

	.mj-cal-tab.is-active {
		border-color: var(--mj-accent);
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe);
		color: var(--mj-accent-ink);
	}

	.mj-cal-sheet {
		padding: 0.68rem 0.88rem 0.82rem;
	}

	.mj-cal-today-strip {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		margin-bottom: 0.62rem;
		padding-bottom: 0.55rem;
		border-bottom: 1.5px dotted var(--v01-lace-inner);
	}

	.mj-today-date-box {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
	}

	.mj-today-day {
		font-family: var(--mj-font-mono);
		font-size: 1.5rem;
		font-weight: 800;
		line-height: 1;
		color: var(--mj-ink);
		letter-spacing: -0.02em;
	}

	.mj-today-meta {
		display: flex;
		flex-direction: column;
		gap: 1px;
		font-size: 0.67rem;
		font-weight: 600;
		line-height: 1.25;
		color: var(--mj-ink-3);
	}

	.mj-today-wd-row {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
	}

	.mj-cal-flower {
		display: inline-block;
		flex-shrink: 0;
	}

	.mj-cal-stat-badge {
		display: inline-flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 1px;
		padding: 0.22rem 0.56rem;
		border-radius: 9px;
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		border: 1px dashed var(--v01-lace-inner);
		font-size: 0.63rem;
		color: var(--mj-ink-3);
		line-height: 1.2;
	}

	.mj-cal-stat-badge strong {
		font-family: var(--mj-font-mono);
		font-size: 0.74rem;
		color: var(--mj-accent-ink);
	}

	.mj-heatmap-grid {
		display: grid;
		grid-template-columns: repeat(15, minmax(0, 1fr));
		gap: 3px;
		padding: 0.44rem;
		border-radius: 9px;
		background-color: color-mix(in srgb, var(--mj-paper-warm) 65%, var(--mj-paper));
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		border: 1px dashed var(--v01-lace-inner);
	}

	.mj-heat-col {
		display: grid;
		grid-template-rows: repeat(7, 1fr);
		gap: 3px;
	}

	.mj-heat-cell {
		aspect-ratio: 1 / 1;
		width: 100%;
		padding: 0;
		border: 1px solid color-mix(in srgb, var(--mj-border) 78%, transparent);
		border-radius: 999px;
		cursor: pointer;
		transition: transform 0.18s var(--v01-spring), border-color 0.14s ease;
	}

	.mj-heat-cell:hover:not(:disabled) {
		transform: scale(1.28);
		border-color: var(--mj-accent-ink);
	}

	.mj-heat-cell.is-future { opacity: 0.25; cursor: default; }
	.mj-heat-cell.lv-0, .mj-heat-legend i.lv-0 {
		background: var(--mj-paper);
	}
	.mj-heat-cell.lv-1, .mj-heat-legend i.lv-1 {
		border-color: transparent;
		background: color-mix(in srgb, var(--mj-accent) 46%, var(--mj-paper));
	}
	.mj-heat-cell.lv-2, .mj-heat-legend i.lv-2 {
		border-color: transparent;
		background: color-mix(in srgb, var(--mj-accent) 76%, var(--mj-paper));
	}
	.mj-heat-cell.lv-3, .mj-heat-cell.lv-4, .mj-heat-legend i.lv-3 {
		border-color: transparent;
		background: var(--mj-accent);
	}

	.mj-heat-footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.45rem;
		margin-top: 0.52rem;
		font-size: 0.68rem;
		color: var(--mj-ink-3);
	}

	.mj-heat-status {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.mj-heat-legend {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		flex-shrink: 0;
	}

	.mj-heat-legend i {
		display: inline-block;
		width: 8px;
		height: 8px;
		border-radius: 999px;
		border: 1px solid color-mix(in srgb, var(--mj-border) 78%, transparent);
	}

	.mj-month-box {
		padding: 0.45rem;
		border-radius: 9px;
		background-color: color-mix(in srgb, var(--mj-paper-warm) 65%, var(--mj-paper));
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		border: 1px dashed var(--v01-lace-inner);
	}

	.mj-month-label {
		text-align: center;
		font-family: var(--mj-font-display);
		font-size: 0.78rem;
		font-weight: 700;
		margin-bottom: 0.4rem;
		color: var(--mj-ink);
	}

	.mj-week-header,
	.mj-month-grid {
		display: grid;
		grid-template-columns: repeat(7, 1fr);
		gap: 2px;
		text-align: center;
	}

	.mj-week-header span {
		font-size: 0.64rem;
		color: var(--mj-ink-3);
		padding-bottom: 0.2rem;
	}

	.mj-day-cell {
		position: relative;
		height: 1.55rem;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border-radius: 999px;
		font-size: 0.7rem;
		color: var(--mj-ink-2);
	}

	.mj-day-cell.has-entry {
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe);
		color: var(--mj-accent-ink);
		font-weight: 700;
		border: 1px dashed color-mix(in srgb, var(--mj-accent) 55%, transparent);
	}

	.mj-day-cell.is-today {
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe);
		border: 1.8px dotted var(--mj-seal);
		color: var(--mj-seal-ink);
		font-weight: 800;
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--mj-seal) 18%, transparent);
	}

	.mj-day-dot {
		position: absolute;
		bottom: 2px;
		width: 3.5px;
		height: 3.5px;
		border-radius: 999px;
		background: currentColor;
	}
</style>
