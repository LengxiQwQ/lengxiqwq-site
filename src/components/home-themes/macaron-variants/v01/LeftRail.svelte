<script lang="ts">
import { onMount } from "svelte";
import MacaronIcon from "../../macaron/MacaronIcon.svelte";
import type { MusicBridgeSnapshot } from "../../macaron/musicStore.svelte";
import {
	copyTextToClipboard,
	getSocialHref,
	isExternalSocialLink,
	mapSocialIcon,
	openDirectMail,
	openDirectQQ,
} from "../../macaron/socialContact";
import type {
	MacaronActivityEntry,
	MacaronAnnouncementData,
	MacaronProfileData,
	MacaronProfileLink,
} from "../../macaron/types";
import { playZakkaSfx } from "../../macaron/zakkaSfx";
import MusicPlayer from "./MusicPlayer.svelte";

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

// 连点 5 次头像触发小笼包撒花彩蛋
let avatarClicks = $state(0);
let avatarSecretActive = $state(false);
let avatarBurstKey = $state(0);
let avatarClickResetTimer: ReturnType<typeof setTimeout> | null = null;
let avatarSecretTimer: ReturnType<typeof setTimeout> | null = null;

// Email / QQ 悬停糖纸气泡（200ms 宽限期）
let openSocialPopover = $state<string | null>(null);
let copiedSocialKey = $state<string | null>(null);
let popoverHideTimer: ReturnType<typeof setTimeout> | null = null;
let copiedResetTimer: ReturnType<typeof setTimeout> | null = null;

// 更新台历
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
	const onVisibilityChange = () => {
		if (document.hidden) {
			clearPopoverHideTimer();
			openSocialPopover = null;
		}
	};
	const onPointerDown = (e: PointerEvent) => {
		if (!openSocialPopover) return;
		const target = e.target as HTMLElement | null;
		if (!target?.closest(".av01-social-item")) {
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

<aside class="av01-left-rail" aria-label="站长名片、音乐盒与更新台历">
	<div class="av01-left-top">
		<!-- 1. 草莓奶油格纹布面站长名片（墙挂钟摆摇晃拍立得头像，头像旁零多余吉祥物！） -->
		<section
			class="av01-profile-board"
			class:has-elevated={avatarSecretActive || openSocialPopover !== null}
			aria-label="站长名片"
		>
			<!-- 上半部：草莓奶油格纹布面钉板 + 扇贝蕾丝底沿 + 缎带蝴蝶结扣 -->
			<div class="av01-gingham-pinboard">
				<span class="mj-tape mj-tape-lemon av01-board-tape is-left" aria-hidden="true"></span>
				<span class="mj-tape mj-tape-mint av01-board-tape is-right" aria-hidden="true"></span>

				<!-- 缎带蝴蝶结扣（精准位于挂绳支点） -->
				<span class="av01-satin-clasp" aria-hidden="true">
					<svg viewBox="0 0 42 22" width="38" height="20">
						<path d="M21 11 C14 3.5, 4.5 4.8, 6.2 11 C4.5 17.2, 14 18.5, 21 11 Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.5" stroke-linejoin="round" />
						<path d="M21 11 C28 3.5, 37.5 4.8, 35.8 11 C37.5 17.2, 28 18.5, 21 11 Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.5" stroke-linejoin="round" />
						<path d="M18.5 13.5 L14.5 20.5 M23.5 13.5 L27.5 20.5" stroke="var(--av01-ribbon-stroke)" stroke-width="1.4" stroke-linecap="round" />
						<circle cx="21" cy="11" r="3.1" fill="var(--av01-cream-gold)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.4" />
					</svg>
				</span>

				<!-- 墙挂钟摆摇晃拍立得相框（两侧细缝心形眼孔） -->
				<div class="av01-pendulum">
					<svg class="av01-pendulum-strings" viewBox="0 0 124 30" aria-hidden="true">
						<path d="M 62 2 L 22 28 M 62 2 L 102 28" class="av01-twine-base" fill="none" />
						<path d="M 62 2 L 22 28 M 62 2 L 102 28" class="av01-twine-stripe" fill="none" />
					</svg>

					<div class="av01-polaroid-frame">
						<!-- 左右手缝迷你心形穿线孔 -->
						<svg class="av01-heart-eyelet is-l" viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
							<path d="M6 10.2S1.8 7.5 1.8 4.4A2.3 2.3 0 0 1 6 3a2.3 2.3 0 0 1 4.2 1.4C10.2 7.5 6 10.2 6 10.2Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.2" />
						</svg>
						<svg class="av01-heart-eyelet is-r" viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
							<path d="M6 10.2S1.8 7.5 1.8 4.4A2.3 2.3 0 0 1 6 3a2.3 2.3 0 0 1 4.2 1.4C10.2 7.5 6 10.2 6 10.2Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.2" />
						</svg>

						<button
							type="button"
							class="av01-photo-btn"
							class:is-bouncing={avatarSecretActive}
							aria-label="点击站长头像（连续点 5 次有彩蛋）"
							onclick={handleAvatarTap}
						>
							<img src={profile.avatar} alt={profile.name} width="96" height="96" loading="lazy" decoding="async" />
						</button>

						<span class="av01-polaroid-caption" aria-hidden="true">LengxiQwQ</span>

						{#if avatarSecretActive}
							<div class="av01-secret-bubble" role="status">
								被你点出小笼包彩蛋啦 OωO
							</div>
							{#key avatarBurstKey}
								<div class="av01-avatar-confetti" aria-hidden="true">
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

				<!-- 布面钉板底部扇贝蕾丝荷叶边 -->
				<span class="av01-pinboard-lace" aria-hidden="true"></span>
			</div>

			<div class="av01-profile-body">
				<div class="av01-name-row">
					<h2 class="av01-owner-name">{profile.name}</h2>
					<span class="mj-seal-chip is-dashed av01-owner-seal">店长</span>
				</div>

				<div class="av01-bio-ribbon">
					<i class="av01-bio-seed" aria-hidden="true"></i>
					<span>{profile.bio}</span>
					<i class="av01-bio-seed" aria-hidden="true"></i>
				</div>

				<p class="av01-intro">{profile.intro}</p>

				<!-- 5 枚蕾丝虚线糖纸社交按钮（保留完整 Email / QQ 气泡复制与直连） -->
				<div class="av01-socials">
					{#each profile.links as link, idx (link.name)}
						{@const socialKey = mapSocialIcon(link.icon)}
						{@const external = isExternalSocialLink(link)}
						{@const hasPopover = Boolean(link.copyText)}
						{@const isFirst = idx === 0}
						{@const isLast = idx === profile.links.length - 1}
						{@const alignClass = isFirst ? "align-left" : isLast ? "align-right" : "align-center"}
						<div
							class="av01-social-item"
							role="group"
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
								class="av01-social-btn"
								class:has-simple-tip={!hasPopover}
								data-social={socialKey}
								data-tip={!hasPopover ? link.name : undefined}
								aria-label={link.name}
								onclick={(e) => handlePrimarySocialClick(e, link)}
							>
								<span class="av01-social-ico">
									<MacaronIcon name={socialKey} size={19} />
								</span>
							</a>

							{#if hasPopover}
								<div
									class={`av01-social-popover ${alignClass}`}
									role="dialog"
									aria-label={`${link.name} 联系方式`}
								>
									<div class="av01-sp-card">
										<span class="av01-sp-ico" data-social={socialKey}>
											<MacaronIcon name={socialKey} size={15} />
										</span>
										<span class="av01-sp-text mj-tabular">{link.copyText}</span>
										<button
											type="button"
											class="av01-sp-action"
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
												class="av01-sp-action is-primary"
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
												class="av01-sp-action is-primary"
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
										<span class={`av01-sp-arrow ${alignClass}`} aria-hidden="true"></span>
									</div>
								</div>
							{/if}
						</div>
					{/each}
				</div>
			</div>
		</section>

		<!-- 2. 常驻小站公告便利贴（1:1 严格行高横线对齐，不可关闭） -->
		<section class="av01-postit-note" aria-label="站点公告">
			<span class="mj-tape mj-tape-pink av01-postit-tape" aria-hidden="true"></span>

			<div class="av01-postit-head">
				<span class="av01-postit-title">小站公告</span>
				<svg class="av01-postit-flower" viewBox="0 0 28 24" width="24" height="20" aria-hidden="true">
					<path d="M5 17 C7 12, 12 11, 14 13 C11 16, 8 18, 5 17 Z" fill="var(--av01-leaf-fill)" stroke="var(--av01-leaf-stroke)" stroke-width="1.2" stroke-linejoin="round" />
					<g transform="translate(18 11)">
						<circle cx="0" cy="-4.6" r="2.9" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.15" />
						<circle cx="4.3" cy="-1.4" r="2.9" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.15" />
						<circle cx="2.7" cy="3.7" r="2.9" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.15" />
						<circle cx="-2.7" cy="3.7" r="2.9" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.15" />
						<circle cx="-4.3" cy="-1.4" r="2.9" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.15" />
						<circle cx="0" cy="0" r="2.2" fill="var(--av01-cream-gold)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.05" />
					</g>
				</svg>
			</div>

			<p class="av01-postit-body">{announcement.content}</p>

			{#if announcement.link?.enable}
				<a
					href={announcement.link.url}
					class="av01-lace-btn av01-postit-cta"
					onclick={() => playZakkaSfx("chime")}
				>
					<MacaronIcon name="tea" size={14} />
					<span>{announcement.link.text}</span>
					<MacaronIcon name="arrow-right" size={14} />
				</a>
			{/if}
		</section>
	</div>

	<!-- 吸顶随行区：草莓蕾丝八音盒 + 双线圈更新台历 -->
	<div class="av01-left-sticky">
		<MusicPlayer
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

		<!-- 双色粉彩线圈糖纸小台历 -->
		<section class="av01-calendar" aria-label="站点更新日历">
			<div class="av01-cal-coils" aria-hidden="true">
				{#each [0, 1, 2, 3, 4, 5] as ring (ring)}
					<span class="av01-cal-coil" class:is-mint={ring % 2 === 1}>
						<i class="av01-coil-wire"></i>
						<i class="av01-coil-hole"></i>
					</span>
				{/each}
			</div>

			<div class="av01-cal-topbar">
				<span class="av01-cal-heading">更新台历</span>
				<div class="av01-cal-tabs" role="tablist">
					<button
						type="button"
						role="tab"
						aria-selected={calendarTab === "heatmap"}
						class="av01-cal-tab"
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
						class="av01-cal-tab"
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

			<div class="av01-cal-sheet">
				<div class="av01-cal-today">
					<div class="av01-today-box">
						<strong class="av01-today-day mj-tabular">{todayInfo.day}</strong>
						<div class="av01-today-meta">
							<span class="mj-tabular">{todayInfo.ym}</span>
							<span class="av01-today-wd">{todayInfo.weekday}</span>
						</div>
					</div>
					<div class="av01-cal-stat mj-tabular">
						<span>近15周</span>
						<strong>{recentTotalEntries} 篇</strong>
					</div>
				</div>

				{#if calendarTab === "heatmap"}
					<div class="av01-heatmap-grid" role="img" aria-label="近 15 周更新集章记录">
						{#each heatmapWeeks as week, wIdx (wIdx)}
							<div class="av01-heat-col">
								{#each week as cell (cell.date)}
									<button
										type="button"
										class={`av01-heat-cell lv-${cell.level}`}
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
					<div class="av01-heat-footer">
						<span class="av01-heat-status mj-tabular">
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
						<span class="av01-heat-legend" aria-hidden="true">
							<i class="lv-0"></i><i class="lv-1"></i><i class="lv-2"></i><i class="lv-3"></i>
						</span>
					</div>
				{:else}
					<div class="av01-month-box">
						<div class="av01-month-label">{monthCalendar.label}</div>
						<div class="av01-week-header">
							{#each ["日", "一", "二", "三", "四", "五", "六"] as wd (wd)}
								<span>{wd}</span>
							{/each}
						</div>
						<div class="av01-month-grid">
							{#each monthCalendar.cells as c, idx (idx)}
								{#if c.day === null}
									<span></span>
								{:else}
									<span
										class="av01-day-cell mj-tabular"
										class:is-today={c.isToday}
										class:has-entry={c.count > 0}
										title={c.count > 0 ? `${c.dateKey}：更新 ${c.count} 条` : undefined}
									>
										{c.day}
										{#if c.count > 0}
											<i class="av01-day-dot" aria-hidden="true"></i>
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
	.av01-left-rail {
		display: flex;
		flex-direction: column;
		gap: 1.5rem;
		padding-top: 0.25rem;
		height: 100%;
	}

	.av01-left-top {
		display: flex;
		flex-direction: column;
		gap: 1.55rem;
	}

	.av01-left-sticky {
		position: sticky;
		top: calc(var(--mj-nav-h) + 1.15rem);
		display: flex;
		flex-direction: column;
		gap: 1.55rem;
	}

	@media (max-width: 959px) {
		.av01-left-rail { height: auto; }
		.av01-left-sticky { position: static; top: auto; }
	}

	/* 1. 草莓格纹布面钉板站长名片 */
	.av01-profile-board {
		position: relative;
		z-index: 2;
		background-color: var(--av01-paper);
		background-image: var(--av01-cotton-grain);
		background-size: 180px 180px;
		border: 1px solid color-mix(in srgb, var(--av01-lace-stroke) 65%, var(--mj-border));
		border-radius: 15px;
		box-shadow: var(--av01-shadow-card);
		text-align: center;
		transition: box-shadow 0.24s ease, border-color 0.22s ease;
	}

	.av01-profile-board:focus-within,
	.av01-profile-board.has-elevated {
		z-index: 26;
	}

	.av01-profile-board:hover {
		border-color: var(--mj-accent);
		box-shadow: var(--av01-shadow-hover);
	}

	.av01-gingham-pinboard {
		position: relative;
		padding: 13px 0 0;
		height: 114px;
		margin-bottom: 62px;
		border-radius: 14px 14px 0 0;
		background-color: var(--av01-paper-blush);
		background-image: var(--av01-gingham-strawberry);
		background-size: 18px 18px;
		border-bottom: 1px dashed var(--av01-stitch-muted);
	}

	.av01-pinboard-lace {
		position: absolute;
		left: 0;
		right: 0;
		bottom: -9px;
		height: 9px;
		background-image: var(--av01-scallop-bottom);
		background-repeat: repeat-x;
		background-size: 20px 9px;
		pointer-events: none;
		z-index: 2;
	}

	.av01-board-tape {
		width: 42px;
		height: 13px;
		opacity: 0.9;
	}
	.av01-board-tape.is-left { top: 8px; left: 8px; transform: rotate(-22deg); }
	.av01-board-tape.is-right { top: 10px; right: 8px; transform: rotate(19deg); }

	.av01-satin-clasp {
		position: absolute;
		top: 5px;
		left: 50%;
		transform: translateX(-50%);
		display: inline-flex;
		z-index: 16;
		pointer-events: none;
	}

	.av01-pendulum {
		position: relative;
		z-index: 12;
		width: 124px;
		margin: 0 auto;
		transform-origin: 50% 2px;
		will-change: transform;
	}

	.av01-pendulum:hover {
		animation: av01PendulumSwing 1.05s cubic-bezier(0.25, 0.46, 0.45, 0.94) 1;
	}

	@keyframes av01PendulumSwing {
		0% { transform: rotate(0deg); }
		20% { transform: rotate(4.4deg); }
		44% { transform: rotate(-3.2deg); }
		66% { transform: rotate(1.7deg); }
		85% { transform: rotate(-0.7deg); }
		100% { transform: rotate(0deg); }
	}

	.av01-pendulum-strings {
		display: block;
		width: 124px;
		height: 30px;
		margin: 0 auto -7px;
		position: relative;
		z-index: 14;
		pointer-events: none;
		overflow: visible;
	}

	.av01-twine-base {
		stroke: var(--av01-ribbon-stroke);
		stroke-width: 1.9;
		stroke-linecap: round;
	}

	.av01-twine-stripe {
		stroke: var(--av01-paper);
		stroke-width: 1;
		stroke-dasharray: 2.5 3.5;
		stroke-linecap: round;
	}

	.av01-polaroid-frame {
		position: relative;
		z-index: 12;
		width: 114px;
		margin: 0 auto;
		padding: 10px 8px 7px;
		background-color: var(--av01-paper);
		border: 1.3px dashed color-mix(in srgb, var(--av01-ribbon-stroke) 64%, var(--mj-border-strong));
		border-radius: 10px;
		box-shadow:
			0 2px 5px rgba(108, 62, 74, 0.1),
			0 9px 18px -8px rgba(108, 62, 74, 0.22);
	}

	.av01-heart-eyelet {
		position: absolute;
		top: 2px;
		z-index: 15;
		pointer-events: none;
	}
	.av01-heart-eyelet.is-l { left: 13px; }
	.av01-heart-eyelet.is-r { right: 13px; }

	.av01-photo-btn {
		display: block;
		width: 96px;
		height: 96px;
		padding: 0;
		border: 1px solid var(--mj-border);
		border-radius: 6px;
		overflow: hidden;
		cursor: pointer;
		background: var(--av01-paper-inset);
		transition: transform 0.2s var(--av01-spring);
	}

	.av01-photo-btn:hover img { transform: scale(1.06); }
	.av01-photo-btn:active { transform: scale(0.95); }
	.av01-photo-btn.is-bouncing { animation: mjOmikujiShake 0.48s ease; }

	.av01-photo-btn img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
		transition: transform 0.32s var(--av01-ease);
	}

	.av01-polaroid-caption {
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

	.av01-secret-bubble {
		position: absolute;
		bottom: -10px;
		left: 50%;
		transform: translateX(-50%);
		white-space: nowrap;
		padding: 0.3rem 0.66rem;
		border-radius: 8px;
		border: 1.5px dashed var(--mj-accent);
		background-color: color-mix(in srgb, var(--mj-accent-soft) 72%, var(--av01-paper));
		color: var(--mj-accent-ink);
		font-size: 0.72rem;
		font-weight: 700;
		box-shadow: var(--av01-shadow-float);
		z-index: 24;
		pointer-events: none;
	}

	.av01-avatar-confetti {
		position: absolute;
		top: 45%;
		left: 50%;
		pointer-events: none;
		z-index: 22;
	}

	.av01-avatar-confetti span {
		position: absolute;
		width: 8px;
		height: 8px;
		border-radius: 999px;
		animation: mjSparkleBurst 0.62s var(--av01-ease) forwards;
	}

	.av01-profile-body {
		padding: 0 1.1rem 1.2rem;
	}

	.av01-name-row {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		margin-bottom: 0.45rem;
	}

	.av01-owner-name {
		margin: 0;
		font-family: var(--mj-font-display);
		font-size: 1.16rem;
		font-weight: 700;
		color: var(--mj-ink);
	}

	.av01-owner-seal {
		padding: 0.08rem 0.38rem;
		font-size: 0.66rem;
		line-height: 1.15;
	}

	.av01-bio-ribbon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.38rem;
		padding: 0.24rem 0.74rem;
		margin-bottom: 0.65rem;
		border-radius: 8px;
		background-color: color-mix(in srgb, var(--mj-accent-soft) 64%, var(--av01-paper));
		border: 1px dashed color-mix(in srgb, var(--mj-accent) 44%, var(--mj-border));
		color: var(--mj-accent-ink);
		font-size: 0.74rem;
		font-weight: 600;
	}

	.av01-bio-seed {
		width: 4.5px;
		height: 4.5px;
		border-radius: 999px;
		background: var(--av01-berry-seed);
		flex-shrink: 0;
	}

	.av01-intro {
		margin: 0 0 0.85rem;
		padding-bottom: 0.78rem;
		border-bottom: 1px dashed var(--av01-stitch-muted);
		font-size: 0.8rem;
		line-height: 1.66;
		color: var(--mj-ink-2);
	}

	/* 社交图标组 */
	.av01-socials {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.44rem;
	}

	.av01-social-item {
		position: relative;
		display: inline-flex;
	}

	.av01-social-btn {
		--soc-color: var(--mj-accent);
		--soc-ink: var(--mj-accent-ink);
		--soc-soft: var(--mj-accent-soft);
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2.34rem;
		height: 2.34rem;
		border-radius: 999px;
		border: 1.5px dashed color-mix(in srgb, var(--soc-color) 56%, var(--mj-border-strong));
		background-color: var(--av01-paper);
		color: var(--soc-ink);
		text-decoration: none;
		transition:
			border-color 0.18s ease,
			background-color 0.18s ease,
			box-shadow 0.2s ease,
			transform 0.22s var(--av01-spring);
	}

	.av01-social-btn[data-social="mail"],
	.av01-sp-ico[data-social="mail"] {
		--soc-color: var(--mj-pink);
		--soc-ink: var(--mj-pink-ink);
		--soc-soft: var(--mj-pink-soft);
	}
	.av01-social-btn[data-social="github"] {
		--soc-color: var(--mj-lavender);
		--soc-ink: var(--mj-lavender-ink);
		--soc-soft: var(--mj-lavender-soft);
	}
	.av01-social-btn[data-social="bilibili"] {
		--soc-color: #e47c9d;
		--soc-ink: #b13d64;
		--soc-soft: var(--mj-pink-soft);
	}
	.av01-social-btn[data-social="youtube"] {
		--soc-color: #e26d6d;
		--soc-ink: #b33c3c;
		--soc-soft: var(--mj-pink-soft);
	}
	.av01-social-btn[data-social="qq"],
	.av01-sp-ico[data-social="qq"] {
		--soc-color: var(--mj-sky);
		--soc-ink: var(--mj-sky-ink);
		--soc-soft: var(--mj-sky-soft);
	}

	:global(html.dark) .av01-social-btn[data-social="bilibili"] { --soc-color: #f39ab6; --soc-ink: #f8b7cc; }
	:global(html.dark) .av01-social-btn[data-social="youtube"] { --soc-color: #f28d8d; --soc-ink: #f8b0b0; }

	.av01-social-ico { display: inline-flex; }

	.av01-social-btn.has-simple-tip::after {
		content: attr(data-tip);
		position: absolute;
		bottom: calc(100% + 7px);
		left: 50%;
		transform: translate(-50%, 3px);
		padding: 0.16rem 0.52rem;
		border-radius: 6px;
		border: 1.2px dashed var(--soc-color);
		background-color: var(--av01-paper);
		color: var(--soc-ink);
		font-size: 0.68rem;
		font-weight: 700;
		white-space: nowrap;
		box-shadow: var(--mj-shadow-sm);
		opacity: 0;
		pointer-events: none;
		z-index: 18;
		transition: opacity 0.15s ease, transform 0.18s ease;
	}

	.av01-social-btn:hover,
	.av01-social-btn:focus-visible,
	.av01-social-item.is-open .av01-social-btn {
		border-color: var(--soc-color);
		background-color: color-mix(in srgb, var(--soc-soft) 78%, var(--av01-paper));
		box-shadow: 0 0 0 2.5px color-mix(in srgb, var(--soc-soft) 72%, transparent);
		transform: scale(1.05);
	}

	.av01-social-btn.has-simple-tip:hover::after,
	.av01-social-btn.has-simple-tip:focus-visible::after {
		opacity: 1;
		transform: translate(-50%, 0);
	}

	.av01-social-popover {
		position: absolute;
		bottom: calc(100% + 9px);
		z-index: 40;
		opacity: 0;
		pointer-events: none;
		transform: translateY(6px) scale(0.96);
		transition: opacity 0.18s ease, transform 0.18s var(--av01-ease);
	}

	.av01-social-popover.align-left { left: -6px; transform-origin: bottom left; }
	.av01-social-popover.align-right { right: -6px; transform-origin: bottom right; }
	.av01-social-popover.align-center {
		left: 50%;
		transform: translate(-50%, 6px) scale(0.96);
		transform-origin: bottom center;
	}

	.av01-social-item.is-open .av01-social-popover,
	.av01-social-item:focus-within .av01-social-popover {
		opacity: 1;
		pointer-events: auto;
		transform: translateY(0) scale(1);
	}

	.av01-social-item.is-open .av01-social-popover.align-center,
	.av01-social-item:focus-within .av01-social-popover.align-center {
		transform: translate(-50%, 0) scale(1);
	}

	.av01-social-popover::after {
		content: "";
		position: absolute;
		top: 100%;
		left: -10px;
		right: -10px;
		height: 14px;
	}

	.av01-sp-card {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 0.34rem;
		padding: 0.38rem 0.46rem 0.38rem 0.6rem;
		border-radius: 11px;
		border: 1.4px dashed var(--av01-stitch);
		background-color: var(--av01-paper);
		box-shadow: var(--av01-shadow-float);
		white-space: nowrap;
		user-select: text;
	}

	.av01-sp-ico {
		display: inline-flex;
		color: var(--soc-ink, var(--mj-accent-ink));
		flex-shrink: 0;
	}

	.av01-sp-text {
		font-family: var(--mj-font-mono);
		font-size: 0.72rem;
		font-weight: 600;
		color: var(--mj-ink);
		padding: 0 0.12rem;
		cursor: text;
	}

	.av01-sp-action {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.62rem;
		height: 1.62rem;
		border-radius: 999px;
		border: none;
		background: var(--mj-paper-warm);
		color: var(--mj-ink-2);
		cursor: pointer;
		flex-shrink: 0;
		transition: color 0.16s ease, background-color 0.16s ease;
	}

	.av01-sp-action:hover { background: var(--mj-accent-soft); color: var(--mj-accent-ink); }
	.av01-sp-action.is-copied { background: var(--mj-mint-soft); color: var(--mj-mint-ink); }
	.av01-sp-action.is-primary { background: color-mix(in srgb, var(--mj-accent-soft) 72%, var(--av01-paper)); color: var(--mj-accent-ink); }

	.av01-sp-arrow {
		position: absolute;
		bottom: -5px;
		width: 9px;
		height: 9px;
		background: var(--av01-paper);
		border-right: 1.2px dashed var(--av01-stitch);
		border-bottom: 1.2px dashed var(--av01-stitch);
		transform: rotate(45deg);
		pointer-events: none;
	}
	.av01-sp-arrow.align-left { left: 20px; }
	.av01-sp-arrow.align-right { right: 20px; }
	.av01-sp-arrow.align-center { left: 50%; transform: translateX(-50%) rotate(45deg); }

	/* 2. 常驻柠檬公告便利贴（严格 1:1 横线对齐，不可关闭） */
	.av01-postit-note {
		position: relative;
		padding: 1.32rem 1.15rem 1.15rem;
		border-radius: 8px 8px 22px 8px;
		border: 1px solid color-mix(in srgb, var(--mj-lemon) 50%, var(--mj-border));
		background-color: var(--mj-lemon-note);
		background-image: var(--av01-cotton-grain);
		background-size: 180px 180px;
		box-shadow: var(--av01-shadow-card);
		transition: border-color 0.2s ease, box-shadow 0.24s ease;
	}

	.av01-postit-note:hover {
		border-color: color-mix(in srgb, var(--mj-lemon) 76%, var(--mj-border-strong));
		box-shadow: var(--av01-shadow-hover);
	}

	.av01-postit-note::after {
		content: "";
		position: absolute;
		right: 0;
		bottom: 0;
		width: 19px;
		height: 19px;
		border-top-left-radius: 5px;
		background: color-mix(in srgb, var(--mj-lemon) 36%, var(--mj-lemon-note));
		border-top: 1px solid color-mix(in srgb, var(--mj-lemon) 54%, var(--mj-border));
		border-left: 1px solid color-mix(in srgb, var(--mj-lemon) 54%, var(--mj-border));
		clip-path: polygon(0 0, 100% 0, 0 100%);
		pointer-events: none;
	}

	.av01-postit-tape {
		top: -10px;
		left: 50%;
		transform: translateX(-50%);
		width: 72px;
		height: 18px;
	}

	.av01-postit-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 0.48rem;
	}

	.av01-postit-title {
		font-family: var(--mj-font-display);
		font-size: 0.94rem;
		font-weight: 700;
		color: var(--mj-lemon-ink);
		letter-spacing: 0.03em;
	}

	.av01-postit-flower { display: block; flex-shrink: 0; }

	/* 严格 1:1 line-height 与横线周期对齐 */
	.av01-postit-body {
		--note-lh: 26px;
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

	.av01-postit-cta {
		gap: 0.38rem;
		width: 100%;
		height: 2.26rem;
		color: var(--mj-seal-ink);
		font-size: 0.82rem;
		font-weight: 700;
	}

	/* 3. 双色线圈台历 */
	.av01-calendar {
		position: relative;
		padding-top: 8px;
		border-radius: 15px;
		border: 1px solid color-mix(in srgb, var(--av01-lace-stroke) 65%, var(--mj-border));
		background-color: var(--av01-paper);
		background-image: var(--av01-cotton-grain);
		background-size: 180px 180px;
		box-shadow: var(--av01-shadow-card);
	}

	.av01-cal-coils {
		position: absolute;
		top: -11px;
		left: 16px;
		right: 16px;
		display: flex;
		justify-content: space-between;
		pointer-events: none;
		z-index: 4;
	}

	.av01-cal-coil {
		display: flex;
		flex-direction: column;
		align-items: center;
	}

	.av01-coil-wire {
		width: 10px;
		height: 15px;
		border: 2.4px solid var(--mj-pink);
		border-bottom: none;
		border-radius: 999px 999px 0 0;
	}

	.av01-cal-coil.is-mint .av01-coil-wire {
		border-color: var(--mj-mint);
	}

	.av01-coil-hole {
		width: 7px;
		height: 7px;
		margin-top: -2px;
		border-radius: 999px;
		background: var(--av01-bg);
		border: 1.5px solid var(--mj-border-strong);
	}

	.av01-cal-topbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.72rem 0.9rem 0.52rem;
		border-bottom: 1px dashed var(--av01-stitch-muted);
		background-color: color-mix(in srgb, var(--av01-paper-blush) 65%, var(--av01-paper));
		border-radius: 14px 14px 0 0;
	}

	.av01-cal-heading {
		font-family: var(--mj-font-display);
		font-size: 0.88rem;
		font-weight: 700;
		color: var(--mj-ink);
	}

	.av01-cal-tabs {
		display: inline-flex;
		gap: 2px;
		padding: 2px;
		border-radius: 8px;
		background: var(--av01-paper);
		border: 1px solid var(--mj-border);
	}

	.av01-cal-tab {
		padding: 0.16rem 0.5rem;
		border-radius: 6px;
		border: none;
		background: transparent;
		color: var(--mj-ink-3);
		font-size: 0.7rem;
		font-weight: 700;
		cursor: pointer;
		transition: background-color 0.16s ease, color 0.16s ease;
	}

	.av01-cal-tab.is-active {
		background-color: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
	}

	.av01-cal-sheet {
		padding: 0.72rem 0.86rem 0.86rem;
	}

	.av01-cal-today {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding-bottom: 0.6rem;
		margin-bottom: 0.62rem;
		border-bottom: 1px dotted var(--av01-stitch-muted);
	}

	.av01-today-box {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.av01-today-day {
		font-family: var(--mj-font-mono);
		font-size: 1.6rem;
		font-weight: 800;
		line-height: 1;
		color: var(--mj-accent-ink);
	}

	.av01-today-meta {
		display: flex;
		flex-direction: column;
		font-size: 0.68rem;
		color: var(--mj-ink-3);
		line-height: 1.3;
	}

	.av01-today-wd {
		font-weight: 700;
		color: var(--mj-ink-2);
	}

	.av01-cal-stat {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		padding: 0.22rem 0.52rem;
		border-radius: 7px;
		background: color-mix(in srgb, var(--mj-mint-soft) 68%, var(--av01-paper));
		border: 1px dashed color-mix(in srgb, var(--mj-mint) 48%, transparent);
		font-size: 0.62rem;
		color: var(--mj-mint-ink);
	}

	.av01-cal-stat strong {
		font-size: 0.76rem;
	}

	.av01-heatmap-grid {
		display: grid;
		grid-template-columns: repeat(15, minmax(0, 1fr));
		gap: 3px;
		margin-bottom: 0.5rem;
	}

	.av01-heat-col {
		display: flex;
		flex-direction: column;
		gap: 3px;
	}

	.av01-heat-cell {
		width: 100%;
		aspect-ratio: 1 / 1;
		padding: 0;
		border-radius: 3px;
		border: none;
		background: var(--av01-paper-inset);
		cursor: pointer;
		transition: transform 0.14s ease;
	}

	.av01-heat-cell:hover:not(:disabled) { transform: scale(1.22); }
	.av01-heat-cell.is-future { opacity: 0.3; cursor: default; }
	.av01-heat-cell.lv-1 { background: color-mix(in srgb, var(--mj-accent) 32%, var(--av01-paper)); }
	.av01-heat-cell.lv-2 { background: color-mix(in srgb, var(--mj-accent) 56%, var(--av01-paper)); }
	.av01-heat-cell.lv-3 { background: color-mix(in srgb, var(--mj-accent) 78%, var(--av01-paper)); }
	.av01-heat-cell.lv-4 { background: var(--mj-accent); }

	.av01-heat-footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.4rem;
		font-size: 0.66rem;
		color: var(--mj-ink-3);
	}

	.av01-heat-status {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.av01-heat-legend {
		display: inline-flex;
		gap: 3px;
		flex-shrink: 0;
	}

	.av01-heat-legend i {
		width: 8px;
		height: 8px;
		border-radius: 2px;
		display: block;
	}
	.av01-heat-legend i.lv-0 { background: var(--av01-paper-inset); }
	.av01-heat-legend i.lv-1 { background: color-mix(in srgb, var(--mj-accent) 34%, var(--av01-paper)); }
	.av01-heat-legend i.lv-2 { background: color-mix(in srgb, var(--mj-accent) 62%, var(--av01-paper)); }
	.av01-heat-legend i.lv-3 { background: var(--mj-accent); }

	.av01-month-label {
		text-align: center;
		font-family: var(--mj-font-display);
		font-size: 0.78rem;
		font-weight: 700;
		color: var(--mj-ink-2);
		margin-bottom: 0.42rem;
	}

	.av01-week-header,
	.av01-month-grid {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: 3px;
		text-align: center;
	}

	.av01-week-header {
		font-size: 0.64rem;
		font-weight: 700;
		color: var(--mj-ink-3);
		margin-bottom: 0.28rem;
	}

	.av01-day-cell {
		position: relative;
		height: 1.55rem;
		border-radius: 6px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-size: 0.7rem;
		font-weight: 600;
		color: var(--mj-ink-2);
	}

	.av01-day-cell.is-today {
		background-color: var(--mj-accent-soft);
		border: 1.25px dashed var(--mj-accent);
		color: var(--mj-accent-ink);
		font-weight: 800;
	}

	.av01-day-dot {
		position: absolute;
		bottom: 2px;
		left: 50%;
		transform: translateX(-50%);
		width: 4px;
		height: 4px;
		border-radius: 999px;
		background: var(--mj-mint);
	}
</style>
