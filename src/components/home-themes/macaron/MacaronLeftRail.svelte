<script lang="ts">
import { onMount } from "svelte";
import MacaronIcon, { type MacaronIconName } from "./MacaronIcon.svelte";
import MacaronMusicPlayer from "./MacaronMusicPlayer.svelte";
import type { MusicBridgeSnapshot } from "./musicStore.svelte";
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

function mapSocialIcon(iconKey: string): MacaronIconName {
	const key = iconKey.toLowerCase();
	if (key.includes("mail")) return "mail";
	if (key.includes("github")) return "github";
	if (key.includes("bili")) return "bilibili";
	if (key.includes("youtube")) return "youtube";
	if (key.includes("qq")) return "qq";
	return "external";
}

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

async function copyToClipboard(text: string): Promise<boolean> {
	try {
		if (navigator.clipboard && window.isSecureContext) {
			await navigator.clipboard.writeText(text);
			return true;
		}
		const textarea = document.createElement("textarea");
		textarea.value = text;
		textarea.style.position = "fixed";
		textarea.style.left = "-9999px";
		textarea.style.top = "-9999px";
		document.body.appendChild(textarea);
		textarea.focus();
		textarea.select();
		const ok = document.execCommand("copy");
		document.body.removeChild(textarea);
		return ok;
	} catch {
		return false;
	}
}

async function handleCopyContact(link: MacaronProfileLink) {
	if (!link.copyText) return;
	playZakkaSfx("stamp");
	const ok = await copyToClipboard(link.copyText);
	if (ok) {
		copiedSocialKey = link.name;
		if (copiedResetTimer) clearTimeout(copiedResetTimer);
		copiedResetTimer = setTimeout(() => {
			if (copiedSocialKey === link.name) copiedSocialKey = null;
			copiedResetTimer = null;
		}, 2000);
		onCopyToast(`已复制 ${link.name}：${link.copyText}`);
	} else {
		onCopyToast(`${link.name}：${link.copyText}`);
	}
}

function triggerDirectMail(link: MacaronProfileLink) {
	try {
		const decoded = link.encodedEmail
			? atob(link.encodedEmail)
			: link.copyText || "";
		if (decoded) {
			window.location.href = `mailto:${decoded}`;
		}
	} catch {
		if (link.copyText) {
			window.location.href = `mailto:${link.copyText}`;
		}
	}
}

async function triggerDirectQQ(link: MacaronProfileLink, e?: MouseEvent) {
	const qq = link.qqNumber || link.copyText || "";
	if (link.isQmUrl && link.url) {
		window.open(link.url, "_blank", "noopener,noreferrer");
		return;
	}
	if (!qq) return;

	const isMobile =
		/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
			navigator.userAgent,
		);
	if (!isMobile) {
		e?.preventDefault();
		playZakkaSfx("stamp");
		const ok = await copyToClipboard(qq);
		if (ok) {
			copiedSocialKey = link.name;
			if (copiedResetTimer) clearTimeout(copiedResetTimer);
			copiedResetTimer = setTimeout(() => {
				if (copiedSocialKey === link.name) copiedSocialKey = null;
				copiedResetTimer = null;
			}, 2000);
		}
		window.location.href = `tencent://message/?uin=${qq}&Site=在线客服&Menu=yes`;
		onCopyToast(
			`已复制 QQ 号（${qq}），由于电脑版 QQ 限制，请在 QQ 搜索栏粘贴添加好友`,
		);
	} else {
		void copyToClipboard(qq);
		if (!e) {
			window.location.href = `mqqapi://card/show_pslcard?src_type=internal&version=1&uin=${qq}&card_type=person&source=sharecard`;
		}
	}
}

function handlePrimarySocialClick(e: MouseEvent, link: MacaronProfileLink) {
	if (link.isMailto) {
		e.preventDefault();
		triggerDirectMail(link);
		return;
	}
	if (link.isQQ && !link.isQmUrl && link.qqNumber) {
		void triggerDirectQQ(link, e);
	}
}

function getSocialHref(link: MacaronProfileLink): string {
	if (link.isMailto) return "#";
	if (link.isQQ && !link.isQmUrl && link.qqNumber) {
		return `mqqapi://card/show_pslcard?src_type=internal&version=1&uin=${link.qqNumber}&card_type=person&source=sharecard`;
	}
	return link.url;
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
	<!-- 顶部随页面滚走区：站长名片 + 常驻小站公告 -->
	<div class="mj-left-top">
		<!-- 1. 站长拍立得名片（保留顶部扁平夹子，去掉下方横线槽） -->
		<section
			class="mj-shop-badge"
			class:has-secret={avatarSecretActive || openSocialPopover !== null}
			aria-label="站长名片"
		>
			<span class="mj-flat-clip" aria-hidden="true"></span>
			<div class="mj-polaroid-avatar-wrap">
				<button
					type="button"
					class="mj-polaroid-photo-btn"
					class:is-bouncing={avatarSecretActive}
					aria-label="点击站长头像（连续点 5 次有彩蛋）"
					onclick={handleAvatarTap}
				>
					<img src={profile.avatar} alt={profile.name} width="96" height="96" />
				</button>
				<img
					src="/assets/decor/stickers/peek-cat.webp"
					alt=""
					class="mj-badge-peek"
					width="46"
					height="42"
					aria-hidden="true"
				/>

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

			<div class="mj-badge-name-row">
				<h2 class="mj-badge-name">{profile.name}</h2>
				<span class="mj-owner-seal" aria-label="杂货铺店长">店长</span>
			</div>

			<!-- 复古凸字标签机贴条 -->
			<div class="mj-dymo-label">{profile.bio}</div>

			<p class="mj-badge-intro">{profile.intro}</p>

			<!-- 5 枚社交入口：放大内部矢量图标、不放大外框、无歪头；Email / QQ 悬停弹出可复制或直连 -->
			<div class="mj-stamp-socials">
				{#each profile.links as link, idx (link.name)}
					{@const socialKey = mapSocialIcon(link.icon)}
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
							target={
								link.isMailto || (link.isQQ && !link.isQmUrl)
									? undefined
									: "_blank"
							}
							rel={
								link.isMailto || (link.isQQ && !link.isQmUrl)
									? "me"
									: "me noopener noreferrer"
							}
							class="mj-social-btn"
							class:has-simple-tip={!hasPopover}
							data-social={socialKey}
							data-tip={!hasPopover ? link.name : undefined}
							aria-label={link.name}
							onclick={(e) => handlePrimarySocialClick(e, link)}
						>
							<span class="mj-social-ico">
								<MacaronIcon name={socialKey} size={23} />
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
												triggerDirectMail(link);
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
		</section>

		<!-- 2. 常驻小站公告便利贴（不可关闭） -->
		<section class="mj-postit-note" aria-label="站点公告">
			<span class="mj-tape mj-tape-pink mj-postit-tape" aria-hidden="true"></span>

			<div class="mj-postit-head">
				<span class="mj-postit-title">小站公告</span>
			</div>

			<p class="mj-postit-body">{announcement.content}</p>

			{#if announcement.link?.enable}
				<a
					href={announcement.link.url}
					class="mj-postit-cta"
					onclick={() => playZakkaSfx("chime")}
				>
					<MacaronIcon name="tea" size={14} />
					<span>{announcement.link.text}</span>
					<MacaronIcon name="arrow-right" size={14} />
				</a>
			{/if}
		</section>
	</div>

	<!-- 吸顶随行区：往下滚动到音乐播放器时自动定住（音乐播放器 + 更新日历） -->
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

		<section class="mj-stamp-card" aria-label="站点更新日历">
			<div class="mj-stamp-card-head">
				<span class="mj-stamp-card-title">更新日历</span>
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
						热力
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

			{#if calendarTab === "heatmap"}
				<div class="mj-heatmap-grid" role="img" aria-label="近 15 周更新热力">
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
					<span class="mj-tabular">
						{#if hoveredCell}
							{hoveredCell.date} · {hoveredCell.count > 0 ? `更新 ${hoveredCell.count} 条` : "无更新"}
						{:else}
							近 15 周更新记录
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
		</section>
	</div>
</aside>

<style>
	.mj-left-rail {
		display: flex;
		flex-direction: column;
		gap: 1.45rem;
		padding-top: 0.72rem;
		height: 100%;
	}

	.mj-left-top {
		display: flex;
		flex-direction: column;
		gap: 1.45rem;
	}

	.mj-left-sticky {
		position: sticky;
		top: calc(var(--mj-nav-h) + 1.15rem);
		display: flex;
		flex-direction: column;
		gap: 1.35rem;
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

	/* 1. 站长拍立得名片（保留顶夹，去掉下方横线槽，端正 0° 摆放） */
	.mj-shop-badge {
		position: relative;
		z-index: 2;
		padding: 1.38rem 1.15rem 1.18rem;
		background: var(--mj-paper);
		border: 1.5px solid var(--mj-border-strong);
		border-radius: 10px;
		box-shadow: var(--mj-shadow-paper);
		text-align: center;
		transition:
			transform 0.24s cubic-bezier(0.22, 1, 0.36, 1),
			box-shadow 0.24s ease,
			border-color 0.2s ease;
	}

	.mj-shop-badge:hover,
	.mj-shop-badge:focus-within,
	.mj-shop-badge.has-secret {
		z-index: 25;
	}

	.mj-shop-badge:hover {
		transform: translateY(-3px);
		border-color: color-mix(in srgb, var(--mj-accent) 45%, var(--mj-border-strong));
		box-shadow: var(--mj-shadow-hover);
	}

	.mj-shop-badge:hover :global(.mj-flat-clip) {
		transform: translateX(-50%) translateY(-1.5px);
	}

	.mj-polaroid-avatar-wrap {
		position: relative;
		z-index: 12;
		width: 112px;
		margin: 0 auto 0.78rem;
		padding: 7px 7px 18px;
		background: #fffdf9;
		border: 1px solid var(--mj-border);
		border-radius: 4px;
		box-shadow: 0 4px 10px -5px rgba(72, 48, 38, 0.16);
		transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
	}

	:global(html.dark) .mj-polaroid-avatar-wrap {
		background: #2f2838;
	}

	.mj-shop-badge:hover .mj-polaroid-avatar-wrap {
		transform: translateY(-2px);
	}

	.mj-polaroid-photo-btn {
		display: block;
		width: 96px;
		height: 96px;
		padding: 0;
		border: none;
		border-radius: 3px;
		overflow: hidden;
		cursor: pointer;
		background: var(--mj-paper-inset);
		transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-polaroid-photo-btn:hover img {
		transform: scale(1.05);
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

	.mj-badge-peek {
		position: absolute;
		right: -13px;
		bottom: -5px;
		width: 45px;
		height: auto;
		filter: var(--mj-sticker-shadow);
		pointer-events: none;
		transition: transform 0.24s ease;
	}

	.mj-shop-badge:hover .mj-badge-peek {
		transform: translateY(-2px);
	}

	.mj-secret-bubble {
		position: absolute;
		bottom: -8px;
		left: 50%;
		transform: translateX(-50%);
		white-space: nowrap;
		padding: 0.32rem 0.68rem;
		border-radius: 999px;
		background: var(--mj-accent-solid);
		color: var(--mj-on-accent);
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
		border-radius: 2px;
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
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0.08rem 0.34rem;
		border-radius: 4px;
		border: 1.5px solid var(--mj-seal);
		color: var(--mj-seal-ink);
		font-family: var(--mj-font-display);
		font-size: 0.66rem;
		font-weight: 700;
		line-height: 1.15;
	}

	/* 复古凸字标签机贴条 */
	.mj-dymo-label {
		display: inline-block;
		padding: 0.2rem 0.72rem;
		margin-bottom: 0.62rem;
		border-radius: 3px;
		background: #473936;
		color: #fdf6ec;
		font-family: var(--mj-font-mono);
		font-size: 0.72rem;
		font-weight: 600;
		letter-spacing: 0.04em;
		box-shadow: 0 2px 4px rgba(56, 40, 34, 0.14);
	}

	:global(html.dark) .mj-dymo-label {
		background: #3d3145;
		color: #f8e8ee;
	}

	.mj-badge-intro {
		margin: 0 0 0.92rem;
		font-size: 0.8rem;
		line-height: 1.66;
		color: var(--mj-ink-2);
	}

	/* 社交图标区（按钮不放大、内部图标饱满放大、无歪头，支持 Email / QQ 悬停弹出） */
	.mj-stamp-socials {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.44rem;
		padding-top: 0.15rem;
	}

	.mj-social-item {
		position: relative;
		display: inline-flex;
	}

	.mj-social-btn {
		--soc-color: var(--mj-accent);
		--soc-ink: var(--mj-accent-ink);
		--soc-soft: var(--mj-accent-soft);
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2.35rem;
		height: 2.35rem;
		border-radius: 10px;
		border: 1px solid var(--mj-border-strong);
		background: var(--mj-paper-warm);
		color: var(--mj-ink-2);
		text-decoration: none;
		box-shadow: none;
		transition:
			transform 0.24s cubic-bezier(0.34, 1.56, 0.64, 1),
			background-color 0.16s ease,
			border-color 0.16s ease,
			color 0.16s ease,
			box-shadow 0.2s ease;
	}

	.mj-social-btn[data-social="mail"],
	.mj-sp-ico[data-social="mail"] {
		--soc-color: var(--mj-pink);
		--soc-ink: var(--mj-pink-ink);
		--soc-soft: var(--mj-pink-soft);
	}

	.mj-social-btn[data-social="github"] {
		--soc-color: var(--mj-lavender);
		--soc-ink: var(--mj-lavender-ink);
		--soc-soft: var(--mj-lavender-soft);
	}

	.mj-social-btn[data-social="bilibili"] {
		--soc-color: #e47c9d;
		--soc-ink: #b13d64;
		--soc-soft: #fdecf2;
	}

	.mj-social-btn[data-social="youtube"] {
		--soc-color: #e26d6d;
		--soc-ink: #b33c3c;
		--soc-soft: #fdebeb;
	}

	.mj-social-btn[data-social="qq"],
	.mj-sp-ico[data-social="qq"] {
		--soc-color: var(--mj-sky);
		--soc-ink: var(--mj-sky-ink);
		--soc-soft: var(--mj-sky-soft);
	}

	:global(html.dark) .mj-social-btn[data-social="bilibili"] {
		--soc-color: #f39ab6;
		--soc-ink: #f8b7cc;
		--soc-soft: rgba(243, 154, 182, 0.16);
	}

	:global(html.dark) .mj-social-btn[data-social="youtube"] {
		--soc-color: #f28d8d;
		--soc-ink: #f8b0b0;
		--soc-soft: rgba(242, 141, 141, 0.16);
	}

	.mj-social-ico {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		transition: transform 0.24s cubic-bezier(0.34, 1.56, 0.64, 1);
	}

	.mj-social-btn.has-simple-tip::after {
		content: attr(data-tip);
		position: absolute;
		bottom: calc(100% + 7px);
		left: 50%;
		transform: translate(-50%, 3px);
		padding: 0.18rem 0.5rem;
		border-radius: 6px;
		border: 1px solid var(--mj-border-strong);
		background: var(--mj-paper);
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
		border-color: color-mix(in srgb, var(--soc-color) 75%, var(--mj-border));
		background: var(--soc-soft);
		color: var(--soc-ink);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--soc-color) 18%, transparent);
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
		background: color-mix(in srgb, var(--soc-color) 22%, var(--mj-paper));
	}

	/* Email / QQ 悬停弹出气泡卡片（可选择文字、一键复制或直接发邮件/唤起 QQ） */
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

	/* 底部隐形安全桥梁，跨越按钮与气泡之间的空隙不掉焦 */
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
		padding: 0.34rem 0.42rem 0.34rem 0.56rem;
		border-radius: 10px;
		border: 1.5px solid var(--mj-border-strong);
		background: var(--mj-paper);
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
		width: 1.6rem;
		height: 1.6rem;
		border-radius: 7px;
		border: 1px solid transparent;
		background: var(--mj-paper-warm);
		color: var(--mj-ink-2);
		cursor: pointer;
		flex-shrink: 0;
		transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;
	}

	.mj-sp-action:hover {
		background: var(--mj-accent-soft);
		border-color: color-mix(in srgb, var(--mj-accent) 40%, transparent);
		color: var(--mj-accent-ink);
	}

	.mj-sp-action.is-copied {
		background: var(--mj-mint-soft);
		border-color: color-mix(in srgb, var(--mj-mint) 48%, transparent);
		color: var(--mj-mint-ink);
	}

	.mj-sp-action.is-primary {
		background: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
	}

	.mj-sp-action.is-primary:hover {
		background: var(--mj-accent-solid);
		border-color: var(--mj-accent-solid);
		color: var(--mj-on-accent);
	}

	.mj-sp-arrow {
		position: absolute;
		bottom: -5px;
		width: 9px;
		height: 9px;
		background: var(--mj-paper);
		border-right: 1.5px solid var(--mj-border-strong);
		border-bottom: 1.5px solid var(--mj-border-strong);
		transform: rotate(45deg);
		pointer-events: none;
	}

	.mj-sp-arrow.align-left {
		left: 20px;
	}

	.mj-sp-arrow.align-right {
		right: 20px;
	}

	.mj-sp-arrow.align-center {
		left: 50%;
		transform: translateX(-50%) rotate(45deg);
	}

	/* 2. 端正扁平折角奶油柠檬便利贴（横线精准绑定在正文行高上，文字与线条像素级对齐） */
	.mj-postit-note {
		position: relative;
		padding: 1.32rem 1.15rem 1.15rem;
		border-radius: 4px 4px 20px 4px;
		border: 1px solid color-mix(in srgb, var(--mj-lemon) 58%, var(--mj-border));
		background-color: var(--mj-lemon-note);
		box-shadow: var(--mj-shadow-paper);
		transition:
			transform 0.24s cubic-bezier(0.22, 1, 0.36, 1),
			box-shadow 0.24s ease,
			border-color 0.2s ease;
	}

	.mj-postit-note::after {
		content: "";
		position: absolute;
		right: 0;
		bottom: 0;
		width: 18px;
		height: 18px;
		border-top-left-radius: 5px;
		background: color-mix(in srgb, var(--mj-lemon) 38%, var(--mj-lemon-note));
		border-top: 1px solid color-mix(in srgb, var(--mj-lemon) 62%, var(--mj-border));
		border-left: 1px solid color-mix(in srgb, var(--mj-lemon) 62%, var(--mj-border));
		clip-path: polygon(0 0, 100% 0, 0 100%);
		pointer-events: none;
		transition: transform 0.22s ease;
	}

	.mj-postit-note:hover {
		transform: translateY(-3px);
		box-shadow: var(--mj-shadow-hover);
	}

	.mj-postit-note:hover::after {
		transform: scale(1.1);
	}

	.mj-postit-tape {
		top: -10px;
		left: 50%;
		transform: translateX(-50%);
		width: 68px;
		height: 18px;
	}

	.mj-postit-head {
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

	.mj-postit-body {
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

	.mj-postit-cta {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.38rem;
		width: 100%;
		height: 2.2rem;
		border-radius: 6px;
		border: 1.5px dashed var(--mj-seal);
		background: color-mix(in srgb, var(--mj-paper) 70%, var(--mj-pink-soft));
		color: var(--mj-seal-ink);
		font-size: 0.82rem;
		font-weight: 700;
		text-decoration: none;
		transition: background-color 0.16s ease, transform 0.16s ease;
	}

	.mj-postit-cta:hover {
		background: var(--mj-accent-solid);
		border-style: solid;
		border-color: var(--mj-accent-solid);
		color: var(--mj-on-accent);
		transform: translateY(-1px);
		gap: 0.52rem;
	}

	/* 4. 更新日历（从右侧迁入左侧吸顶区，与音乐播放器同行） */
	.mj-stamp-card {
		position: relative;
		padding: 0.95rem 1rem;
		border-radius: 10px;
		border: 1.5px solid var(--mj-border-strong);
		background: var(--mj-paper);
		box-shadow: var(--mj-shadow-paper);
		transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.24s ease;
	}

	.mj-stamp-card:hover {
		transform: translateY(-2px);
		box-shadow: var(--mj-shadow-hover);
	}

	.mj-stamp-card::before,
	.mj-stamp-card::after {
		content: "";
		position: absolute;
		top: 50%;
		width: 12px;
		height: 12px;
		border-radius: 999px;
		background: var(--mj-bg);
		border: 1.5px solid var(--mj-border-strong);
		transform: translateY(-50%);
	}

	.mj-stamp-card::before { left: -7px; }
	.mj-stamp-card::after { right: -7px; }

	.mj-stamp-card-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 0.65rem;
	}

	.mj-stamp-card-title {
		font-family: var(--mj-font-display);
		font-size: 0.9rem;
		font-weight: 700;
		color: var(--mj-ink);
	}

	.mj-cal-tabs {
		display: inline-flex;
		padding: 2px;
		border-radius: 999px;
		background: var(--mj-paper-inset);
		border: 1px solid var(--mj-border);
	}

	.mj-cal-tab {
		padding: 0.12rem 0.5rem;
		border-radius: 999px;
		border: none;
		background: transparent;
		color: var(--mj-ink-3);
		font-size: 0.69rem;
		font-weight: 700;
		cursor: pointer;
	}

	.mj-cal-tab.is-active {
		background: var(--mj-paper);
		color: var(--mj-accent-ink);
		box-shadow: var(--mj-shadow-sm);
	}

	.mj-heatmap-grid {
		display: grid;
		grid-template-columns: repeat(15, minmax(0, 1fr));
		gap: 3px;
		padding: 0.38rem;
		border-radius: 8px;
		background: var(--mj-paper-warm);
		border: 1px dashed var(--mj-border-strong);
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
		border: none;
		border-radius: 999px;
		cursor: pointer;
		transition: transform 0.12s ease;
	}

	.mj-heat-cell:hover:not(:disabled) {
		transform: scale(1.25);
	}

	.mj-heat-cell.is-future { opacity: 0.24; cursor: default; }
	.mj-heat-cell.lv-0, .mj-heat-legend i.lv-0 { background: var(--mj-paper-inset); }
	.mj-heat-cell.lv-1, .mj-heat-legend i.lv-1 { background: color-mix(in srgb, var(--mj-accent) 34%, var(--mj-paper)); }
	.mj-heat-cell.lv-2, .mj-heat-legend i.lv-2 { background: color-mix(in srgb, var(--mj-accent) 62%, var(--mj-paper)); }
	.mj-heat-cell.lv-3, .mj-heat-cell.lv-4, .mj-heat-legend i.lv-3 { background: var(--mj-accent); }

	.mj-heat-footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-top: 0.5rem;
		font-size: 0.69rem;
		color: var(--mj-ink-3);
	}

	.mj-heat-legend {
		display: inline-flex;
		gap: 3px;
	}

	.mj-heat-legend i {
		display: inline-block;
		width: 8px;
		height: 8px;
		border-radius: 999px;
	}

	.mj-month-box {
		padding: 0.45rem;
		border-radius: 8px;
		background: var(--mj-paper-warm);
		border: 1px dashed var(--mj-border-strong);
	}

	.mj-month-label {
		text-align: center;
		font-family: var(--mj-font-display);
		font-size: 0.78rem;
		font-weight: 700;
		margin-bottom: 0.4rem;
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
		background: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
		font-weight: 700;
	}

	.mj-day-cell.is-today {
		background: var(--mj-accent-solid);
		color: var(--mj-on-accent);
		font-weight: 700;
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
