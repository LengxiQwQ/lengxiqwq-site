<script lang="ts">
import { onMount } from "svelte";
import "../skins/registerAllRetainedSkins";
import {
	buildHeatmapWeeks,
	buildMonthCalendar,
	countRecentHeatmapEntries,
	getTodayInfo,
} from "../services/calendarModel";
import { themeRuntime } from "../services/themeRuntime.svelte";
import VhsCoverAvatarBoard from "../skins/cyber-vapor/VhsCoverAvatarBoard.svelte";
import {
	getAllMacaronSkins,
	getMacaronSkinConfig,
} from "../skins/macaronSkinRegistry.svelte";
import PortholeAvatarBoard from "../skins/ocean-soda/PortholeAvatarBoard.svelte";
import GinghamAvatarBoard from "../skins/strawberry-lace/GinghamAvatarBoard.svelte";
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
import { stickyBottomRail } from "./stickyBottomRail";
import type {
	MacaronActivityEntry,
	MacaronAnnouncementData,
	MacaronProfileData,
	MacaronProfileLink,
	MacaronTrack,
} from "./types";
import { playZakkaSfx } from "./zakkaSfx";

interface Props {
	profile: MacaronProfileData;
	announcement: MacaronAnnouncementData;
	activityMap: Record<string, MacaronActivityEntry>;
	musicState: MusicBridgeSnapshot;
	initialPlaylist?: MacaronTrack[];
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
	initialPlaylist = [],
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

// 彩蛋：连点站长头像 5 次触发小笼包撒花彩蛋；滑过头像时完整播放自然余韵摇摆，不因移出而中途急停
let avatarClicks = $state(0);
let avatarSecretActive = $state(false);
let avatarBurstKey = $state(0);
let avatarSwinging = $state(false);
let avatarClickResetTimer: ReturnType<typeof setTimeout> | null = null;
let avatarSecretTimer: ReturnType<typeof setTimeout> | null = null;

function triggerAvatarSwing() {
	if (avatarSwinging) return;
	if (
		typeof window !== "undefined" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	) {
		return;
	}
	avatarSwinging = true;
}

// 社交图标悬停气泡（支持 Email / QQ 的 200ms 宽限期与独立复制/直发选择）
let openSocialPopover = $state<string | null>(null);
let copiedSocialKey = $state<string | null>(null);
let popoverHideTimer: ReturnType<typeof setTimeout> | null = null;
let copiedResetTimer: ReturnType<typeof setTimeout> | null = null;

// 左侧吸顶区：站点更新日历（热力 ⇄ 本月日历，逻辑统一由 L1 calendarModel 驱动）
let calendarTab = $state<"heatmap" | "month">("heatmap");
let hoveredCell = $state<{
	date: string;
	count: number;
	titles: string[];
} | null>(null);

const allSkins = getAllMacaronSkins();
const heatmapWeeks = $derived(buildHeatmapWeeks(activityMap, 15));
const monthCalendar = $derived(buildMonthCalendar(activityMap));
const todayInfo = getTodayInfo();
const recentTotalEntries = $derived(countRecentHeatmapEntries(heatmapWeeks));

// 切皮肤时清理未触发 animationend 的摇摆状态，避免切回后卡死
$effect(() => {
	void themeRuntime.skin;
	avatarSwinging = false;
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
		const skinToast =
			getMacaronSkinConfig(themeRuntime.skin).avatarEasterEggToast ??
			"隐藏彩蛋触发！送你一屉热腾腾的小笼包 OωO";
		onCopyToast(skinToast);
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
		if (!target?.closest(".mj-social-item")) {
			clearPopoverHideTimer();
			openSocialPopover = null;
		}
	};
	const onKeyDown = (e: KeyboardEvent) => {
		if (e.key === "Escape" && openSocialPopover) {
			clearPopoverHideTimer();
			openSocialPopover = null;
		}
	};
	const onSwupReplace = () => {
		clearPopoverHideTimer();
		openSocialPopover = null;
	};
	document.addEventListener("visibilitychange", onVisibilityChange);
	document.addEventListener("pointerdown", onPointerDown);
	document.addEventListener("keydown", onKeyDown);
	document.addEventListener("swup:content:replace", onSwupReplace);
	return () => {
		document.removeEventListener("visibilitychange", onVisibilityChange);
		document.removeEventListener("pointerdown", onPointerDown);
		document.removeEventListener("keydown", onKeyDown);
		document.removeEventListener("swup:content:replace", onSwupReplace);
		if (avatarClickResetTimer) clearTimeout(avatarClickResetTimer);
		if (avatarSecretTimer) clearTimeout(avatarSecretTimer);
		clearPopoverHideTimer();
		if (copiedResetTimer) clearTimeout(copiedResetTimer);
	};
});
</script>

<aside class="mj-left-rail" use:stickyBottomRail aria-label="站长名片、音乐与更新日历">
	<!-- 顶部随页面滚走区：站长草莓格纹蕾丝名片 + 常驻小站公告 -->
	<div class="mj-left-top">
		<!-- 1. 站长名片展板（减法精简版：奶油格纹底板 + 对角双和纸胶带 + 原木衣夹摇摆拍立得） -->
		<section
			class="mj-shop-badge"
			class:has-secret={avatarSecretActive || openSocialPopover !== null}
			aria-label="站长名片"
		>
			{#each allSkins as skin (skin.skinId)}
				<div class="mj-skin-profile-slot" data-skin-only={skin.skinId}>
					{#if skin.skinId === "strawberry-lace"}
						<GinghamAvatarBoard
							{profile}
							{avatarSecretActive}
							{avatarBurstKey}
							onAvatarTap={handleAvatarTap}
						/>
					{:else if skin.skinId === "ocean-soda"}
						<PortholeAvatarBoard
							{profile}
							{avatarSecretActive}
							{avatarBurstKey}
							onAvatarTap={handleAvatarTap}
						/>
					{:else if skin.skinId === "cyber-vapor"}
						<VhsCoverAvatarBoard
							{profile}
							{avatarSecretActive}
							{avatarBurstKey}
							onAvatarTap={handleAvatarTap}
						/>
					{:else}
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div class="mj-board-header" onmouseenter={triggerAvatarSwing}>
							<!-- 左上莓粉斜纹 + 右下薄荷斜纹两条手账和纸胶带贴纸 -->
							<span class="mj-board-washi is-left" aria-hidden="true"></span>
							<span class="mj-board-washi is-right" aria-hidden="true"></span>

							<!-- 扁平手绘原木衣夹（居中夹住头像挂绳支点，顶角留白透气） -->
							<span class="mj-bake-clothespin" aria-hidden="true">
								<svg viewBox="0 0 22 30" width="17" height="23" fill="none">
									<rect x="6" y="1.5" width="10" height="25" rx="3" fill="var(--v01-bake-wood)" stroke="var(--v01-bake-wood-stroke)" stroke-width="1.45" />
									<line x1="11" y1="3" x2="11" y2="25" stroke="var(--v01-bake-wood-deep)" stroke-width="1.15" />
									<rect x="4.5" y="11" width="13" height="4.2" rx="1.6" fill="var(--v01-bake-butter-soft)" stroke="var(--v01-bake-wood-stroke)" stroke-width="1.2" />
									<circle cx="11" cy="21" r="1.4" fill="var(--v01-bake-berry)" />
								</svg>
							</span>

							<div
								class="mj-avatar-pendulum"
								class:is-swinging={avatarSwinging}
								onanimationend={(e) => {
									if (e.target === e.currentTarget) {
										avatarSwinging = false;
									}
								}}
							>
								<svg
									class="mj-avatar-strings"
									viewBox="0 0 120 30"
									aria-hidden="true"
								>
									<path
										d="M 60 2 L 22 28 M 60 2 L 98 28"
										class="mj-rope-line"
										fill="none"
									/>
								</svg>

								<div class="mj-polaroid-avatar-wrap">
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
						</div>
					{/if}
				</div>
			{/each}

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

		<!-- 2. 常驻小站公告便利贴（真实 45° 裁切纸页折角 + 柔和奶油纸面 + 顶部和纸胶带，不可关闭） -->
		<section class="mj-postit-note" aria-label="站点公告">
			<span class="mj-tape mj-tape-pink mj-postit-tape" aria-hidden="true"></span>

			<div class="mj-postit-paper">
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

				<!-- 真实纸页右下角翻折角（与 clip-path 45° 切口严丝合缝） -->
				<svg class="mj-postit-dogear" viewBox="0 0 22 22" width="22" height="22" aria-hidden="true">
					<path d="M1 22 L1 5 Q1 1 5 1 L22 1 L1 22 Z" fill="rgba(72, 52, 34, 0.08)" transform="translate(-1.5 -1)" />
					<path
						d="M1 21.5 L1 5.5 Q1 1.5 5 1.5 L21.5 1.5 Z"
						fill="var(--mj-postit-fold-fill)"
						stroke="var(--mj-postit-fold-stroke)"
						stroke-width="1.15"
						stroke-linejoin="round"
					/>
				</svg>
			</div>
		</section>
	</div>

	<!-- 吸顶随行区：音乐盒 + 草莓糖点双线圈小台历 -->
	<div class="mj-left-sticky">
		<MacaronMusicPlayer
			{musicState}
			{initialPlaylist}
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
			<!-- 顶部 6 枚精准居中 SVG 双色装订环（草莓粉 & 薄荷绿交替，零亚像素错位） -->
			<div class="mj-cal-coils" aria-hidden="true">
				{#each [0, 1, 2, 3, 4, 5] as ring (ring)}
					<span class="mj-cal-coil" class:is-mint={ring % 2 === 1}>
						<svg viewBox="0 0 16 26" width="16" height="26" fill="none">
							<circle cx="8" cy="19" r="3.4" fill="var(--mj-bg)" stroke="var(--mj-border-strong)" stroke-width="1.4" />
							<path
								d="M5.4 17.5V6.2a2.6 2.6 0 0 1 5.2 0v11.3"
								stroke="currentColor"
								stroke-width="2.1"
								stroke-linecap="round"
							/>
							<path
								d="M6.8 5.2a1.4 1.4 0 0 1 2.4 0"
								stroke="var(--mj-paper)"
								stroke-width="1"
								stroke-linecap="round"
								opacity="0.72"
							/>
						</svg>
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
								{#each week as cell, dIdx (cell.date)}
									<button
										type="button"
										class={`mj-heat-cell lv-${cell.level}`}
										class:is-future={cell.future}
										disabled={cell.future}
										tabindex={wIdx === heatmapWeeks.length - 1 && dIdx === 0 ? 0 : -1}
										aria-label={`${cell.date}：${cell.count} 条记录`}
										onmouseenter={() => (hoveredCell = cell)}
										onfocus={() => (hoveredCell = cell)}
										onmouseleave={() => (hoveredCell = null)}
										onblur={() => (hoveredCell = null)}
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
		padding-top: 0;
		height: fit-content;
	}

	.mj-left-top {
		display: flex;
		flex-direction: column;
		gap: 1.55rem;
	}

	.mj-left-sticky {
		position: static;
		top: auto;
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

	/* 1. 站长法式烘焙 × 花房双花融合名片 */
	.mj-shop-badge {
		position: relative;
		z-index: 2;
		background-color: var(--mj-paper);
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
		border: 1px solid color-mix(in srgb, var(--v01-bake-caramel) 36%, var(--mj-border));
		border-radius: 15px;
		box-shadow: var(--mj-shadow-paper);
		text-align: center;
		transition:
			box-shadow 0.24s ease,
			border-color 0.22s ease;
	}

	.mj-shop-badge:hover,
	.mj-shop-badge:focus-within,
	.mj-shop-badge.has-secret {
		z-index: 26;
	}

	.mj-shop-badge:hover {
		border-color: color-mix(in srgb, var(--v01-bake-caramel) 62%, var(--mj-border-strong));
		box-shadow: var(--mj-shadow-hover);
	}

	.mj-board-header {
		position: relative;
		padding: 13px 0 0;
		border-radius: 14px 14px 0 0;
		margin-bottom: 60px;
		height: 116px;
		background-color: var(--mj-paper-warm);
		background-image: var(--v01-bake-gingham);
		background-size: 20px 20px;
		border-bottom: 1.5px dashed color-mix(in srgb, var(--v01-bake-caramel) 46%, var(--mj-border));
	}

	.mj-bake-clothespin {
		position: absolute;
		top: 2px;
		left: 50%;
		transform: translateX(-50%);
		z-index: 18;
		pointer-events: none;
		filter: drop-shadow(0 2px 3px rgba(72, 46, 26, 0.16));
	}

	.mj-board-washi {
		position: absolute;
		width: 38px;
		height: 11px;
		border-radius: 2px;
		opacity: 0.86;
		pointer-events: none;
		z-index: 4;
	}

	.mj-board-washi.is-left {
		top: 9px;
		left: 8px;
		transform: rotate(-22deg);
		background: repeating-linear-gradient(
			-45deg,
			color-mix(in srgb, var(--v01-bake-berry) 54%, transparent) 0 4px,
			color-mix(in srgb, var(--mj-paper) 88%, transparent) 4px 8px
		);
	}

	.mj-board-washi.is-right {
		top: 9px;
		right: 8px;
		transform: rotate(22deg);
		background: repeating-linear-gradient(
			45deg,
			color-mix(in srgb, var(--mj-mint) 50%, transparent) 0 4px,
			color-mix(in srgb, var(--mj-paper) 88%, transparent) 4px 8px
		);
	}

	.mj-avatar-pendulum {
		position: relative;
		z-index: 12;
		width: 120px;
		margin: 0 auto;
		transform-origin: 50% 2px;
	}

	.mj-avatar-pendulum.is-swinging {
		will-change: transform;
		animation: mjAvatarSwing 1.45s cubic-bezier(0.25, 0.46, 0.45, 0.94) 1;
	}

	@keyframes mjAvatarSwing {
		0% { transform: rotate(0deg); }
		16% { transform: rotate(5deg); }
		36% { transform: rotate(-3.6deg); }
		56% { transform: rotate(2.2deg); }
		74% { transform: rotate(-1.1deg); }
		88% { transform: rotate(0.45deg); }
		100% { transform: rotate(0deg); }
	}

	.mj-avatar-strings {
		display: block;
		width: 120px;
		height: 30px;
		margin: 0 auto -7px;
		position: relative;
		z-index: 14;
		pointer-events: none;
		overflow: visible;
	}

	.mj-rope-line {
		stroke: color-mix(in srgb, var(--v01-bake-caramel) 78%, var(--mj-border-strong));
		stroke-width: 1.5;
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
		padding: 8px 7px 6px;
		background-color: var(--mj-paper);
		border: 1px solid color-mix(in srgb, var(--v01-bake-caramel) 42%, var(--mj-border));
		border-radius: 9px;
		box-shadow: 0 5px 14px -6px rgba(84, 52, 34, 0.18);
	}

	.mj-polaroid-photo-btn {
		display: block;
		width: 96px;
		height: 96px;
		padding: 0;
		border: 1px solid var(--mj-border);
		border-radius: 7px;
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
		color: var(--v01-bake-caramel);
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
		border-radius: 8px;
		border: 1.5px dashed var(--mj-accent);
		background-color: color-mix(in srgb, var(--mj-accent-soft) 68%, var(--mj-paper));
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
		padding: 0.24rem 0.72rem;
		margin-bottom: 0.65rem;
		border-radius: 7px;
		background-color: color-mix(in srgb, var(--v01-bake-berry-soft) 72%, var(--mj-paper));
		border: 1px dashed color-mix(in srgb, var(--v01-bake-berry) 46%, var(--mj-border));
		color: var(--v01-bake-berry-ink);
		font-family: var(--mj-font-body);
		font-size: 0.74rem;
		font-weight: 600;
		letter-spacing: 0.02em;
	}

	.mj-bio-dot {
		width: 4.5px;
		height: 4.5px;
		border-radius: 999px;
		background: var(--v01-bake-butter);
		opacity: 0.85;
		flex-shrink: 0;
	}

	.mj-badge-intro {
		margin: 0 0 0.85rem;
		padding-bottom: 0.78rem;
		border-bottom: 1px dashed var(--mj-border);
		font-size: 0.8rem;
		line-height: 1.66;
		color: var(--mj-ink-2);
	}

	/* 圆形虚线社交图标按钮（统一零阴影、柔彩底、全员一致缩放手感） */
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
		--soc-soft: var(--mj-accent-soft);
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2.34rem;
		height: 2.34rem;
		border-radius: 999px;
		border: 1.5px dashed color-mix(in srgb, var(--soc-color) 54%, var(--mj-border-strong));
		background-color: var(--mj-paper);
		color: var(--soc-ink);
		text-decoration: none;
		box-shadow: none;
		transition:
			transform 0.2s var(--v01-ease),
			border-color 0.18s ease,
			background-color 0.18s ease,
			color 0.18s ease;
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
		--soc-soft: var(--mj-pink-soft);
	}

	.mj-social-btn[data-social="youtube"] {
		--soc-color: #e26d6d;
		--soc-ink: #b33c3c;
		--soc-soft: var(--mj-pink-soft);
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
	}

	.mj-social-btn.has-simple-tip::after {
		content: attr(data-tip);
		position: absolute;
		bottom: calc(100% + 7px);
		left: 50%;
		transform: translate(-50%, 3px);
		padding: 0.16rem 0.5rem;
		border-radius: 6px;
		border: 1px solid var(--mj-border-strong);
		background-color: var(--mj-paper);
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
		transform: scale(1.04);
		border-style: dotted;
		border-width: 2px;
		border-color: var(--soc-color);
		background-color: color-mix(in srgb, var(--soc-soft) 68%, var(--mj-paper));
		color: var(--soc-ink);
		box-shadow: none;
	}

	.mj-social-btn.has-simple-tip:hover::after,
	.mj-social-btn.has-simple-tip:focus-visible::after {
		opacity: 1;
		transform: translate(-50%, 0);
	}

	.mj-social-btn:active {
		transform: scale(0.96);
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
		border: 1px solid var(--mj-border-strong);
		background-color: var(--mj-paper);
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
		border: none;
		background: var(--mj-paper-warm);
		color: var(--mj-ink-2);
		box-shadow: none;
		cursor: pointer;
		flex-shrink: 0;
		transition: color 0.18s ease, background-color 0.18s ease, transform 0.2s var(--v01-ease);
	}

	.mj-sp-action:hover,
	.mj-sp-action:focus-visible {
		background-color: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
		transform: scale(1.04);
		box-shadow: none;
	}

	.mj-sp-action:active {
		transform: scale(0.96);
	}

	.mj-sp-action.is-copied {
		background-color: var(--mj-mint-soft);
		color: var(--mj-mint-ink);
	}

	.mj-sp-action.is-primary {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 72%, var(--mj-paper));
		color: var(--mj-accent-ink);
	}

	.mj-sp-arrow {
		position: absolute;
		bottom: -5px;
		width: 9px;
		height: 9px;
		background: var(--mj-paper);
		border-right: 1px solid var(--mj-border-strong);
		border-bottom: 1px solid var(--mj-border-strong);
		transform: rotate(45deg);
		pointer-events: none;
	}

	.mj-sp-arrow.align-left { left: 20px; }
	.mj-sp-arrow.align-right { right: 20px; }
	.mj-sp-arrow.align-center { left: 50%; transform: translateX(-50%) rotate(45deg); }

	/* 2. 常驻小站公告便利贴（真实 45° 裁切纸页折角 + 温润奶油纸面，柔和平衡左右视觉重心） */
	.mj-postit-note {
		--mj-postit-fold-fill: color-mix(in srgb, var(--mj-lemon-soft) 64%, var(--mj-paper-warm));
		--mj-postit-fold-stroke: color-mix(in srgb, var(--mj-lemon) 42%, var(--mj-border-strong));
		position: relative;
		filter: drop-shadow(0 3px 8px rgba(84, 58, 42, 0.08));
	}

	:global(html.dark) .mj-postit-note {
		--mj-postit-fold-fill: color-mix(in srgb, var(--mj-lemon) 18%, var(--mj-paper));
		--mj-postit-fold-stroke: color-mix(in srgb, var(--mj-lemon) 34%, var(--mj-border-strong));
		filter: drop-shadow(0 5px 12px rgba(4, 2, 8, 0.44));
	}

	.mj-postit-paper {
		position: relative;
		padding: 1.28rem 1.15rem 1.3rem;
		border-radius: 10px 10px 0 10px;
		border: 1px solid color-mix(in srgb, var(--mj-lemon) 32%, var(--mj-border));
		background-color: color-mix(in srgb, var(--mj-lemon-note) 30%, var(--mj-paper));
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
		clip-path: polygon(0 0, 100% 0, 100% calc(100% - 21px), calc(100% - 21px) 100%, 0 100%);
		transition: border-color 0.2s ease;
	}

	:global(html.dark) .mj-postit-paper {
		background-color: color-mix(in srgb, var(--mj-lemon) 6%, var(--mj-paper));
		border-color: color-mix(in srgb, var(--mj-lemon) 24%, var(--mj-border));
	}

	.mj-postit-note:hover .mj-postit-paper {
		border-color: color-mix(in srgb, var(--mj-lemon) 52%, var(--mj-border-strong));
	}

	.mj-postit-dogear {
		position: absolute;
		right: 0;
		bottom: 0;
		display: block;
		pointer-events: none;
		z-index: 4;
	}

	.mj-postit-tape {
		top: -9px;
		left: 50%;
		transform: translateX(-50%);
		width: 68px;
		height: 17px;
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
		position: relative;
		display: inline-block;
		padding: 0 0.28rem 0.08rem;
		font-family: var(--mj-font-display);
		font-size: 0.92rem;
		font-weight: 700;
		color: var(--mj-ink);
		letter-spacing: 0.03em;
		z-index: 1;
	}

	.mj-postit-title::after {
		content: "";
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0.06rem;
		height: 0.38rem;
		border-radius: 3px;
		background: color-mix(in srgb, var(--mj-lemon) 28%, transparent);
		z-index: -1;
	}

	.mj-postit-blossom {
		display: block;
		flex-shrink: 0;
		opacity: 0.88;
	}

	/* 严格 1:1 行高横线对齐，温润浅线不抢眼 */
	.mj-postit-body {
		--note-lh: 26px;
		position: relative;
		z-index: 1;
		margin: 0 0 0.85rem;
		font-size: 0.82rem;
		line-height: var(--note-lh);
		color: var(--mj-ink-2);
		white-space: pre-line;
		background-image: repeating-linear-gradient(
			to bottom,
			transparent 0,
			transparent calc(var(--note-lh) - 1px),
			color-mix(in srgb, var(--mj-lemon) 18%, var(--mj-grid-line)) calc(var(--note-lh) - 1px),
			color-mix(in srgb, var(--mj-lemon) 18%, var(--mj-grid-line)) var(--note-lh)
		);
		background-position: 0 0;
	}

	.mj-postit-cta {
		position: relative;
		z-index: 1;
		gap: 0.38rem;
		width: 100%;
		height: 2.24rem;
		border-radius: 8px;
		color: var(--mj-seal-ink);
		font-size: 0.82rem;
		font-weight: 700;
		text-decoration: none;
	}

	/* 4. 线圈小台历（干净纸页 + 6 枚双色实体装订环） */
	.mj-desk-calendar {
		position: relative;
		margin-top: 8px;
		border-radius: 14px;
		border: 1px solid var(--mj-border);
		background-color: var(--mj-paper);
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
		box-shadow: var(--mj-shadow-paper);
	}

	.mj-desk-calendar:hover {
		border-color: var(--mj-border-strong);
	}

	/* 顶部 6 枚精准居中 SVG 双色装订环（孔位稳落于台历眉条顶部，严丝合缝零错位） */
	.mj-cal-coils {
		position: absolute;
		top: -11px;
		left: 18px;
		right: 18px;
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		pointer-events: none;
		z-index: 6;
	}

	.mj-cal-coil {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 16px;
		height: 26px;
		color: var(--v01-coil-pink);
	}

	.mj-cal-coil.is-mint {
		color: var(--v01-coil-mint);
	}

	.mj-cal-coil svg {
		display: block;
	}

	.mj-cal-topbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 1.02rem 0.9rem 0.56rem;
		border-radius: 13px 13px 0 0;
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
		gap: 2px;
		padding: 2px;
		border-radius: 8px;
		background-color: var(--mj-paper);
		border: 1px solid var(--mj-border);
	}

	.mj-cal-tab {
		padding: 0.14rem 0.56rem;
		border-radius: 6px;
		border: none;
		background: transparent;
		color: var(--mj-ink-2);
		font-size: 0.68rem;
		font-weight: 700;
		box-shadow: none;
		cursor: pointer;
		transition:
			color 0.18s ease,
			background-color 0.18s ease,
			transform 0.22s var(--v01-ease);
	}

	.mj-cal-tab:hover,
	.mj-cal-tab:focus-visible {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 68%, var(--mj-paper));
		color: var(--mj-accent-ink);
		transform: scale(1.025);
		box-shadow: none;
	}

	.mj-cal-tab.is-active {
		background-color: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
		box-shadow: none;
	}

	.mj-cal-tab:active {
		transform: scale(0.97);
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
		border-bottom: 1px solid var(--mj-border);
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
		background-color: var(--mj-paper-warm);
		border: 1px solid var(--mj-border);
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
		border: 1px solid var(--mj-border);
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
		border: 1px solid var(--mj-border);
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
		border-radius: 6px;
		font-size: 0.7rem;
		color: var(--mj-ink-2);
	}

	.mj-day-cell.has-entry {
		background-color: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
		font-weight: 700;
		border: none;
	}

	.mj-day-cell.is-today {
		background-color: var(--mj-pink-soft);
		border: 1.5px solid var(--mj-seal);
		color: var(--mj-seal-ink);
		font-weight: 800;
		box-shadow: none;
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