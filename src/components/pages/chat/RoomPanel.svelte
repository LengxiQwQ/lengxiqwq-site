<script lang="ts">
import { onMount, tick } from "svelte";
import Icon from "@/components/common/Icon.svelte";
import type { ChatRoomMeta, InterconnectSite } from "@/types/chatConfig";
import ChatAvatar, {
	canCorsDownscaleAvatar,
	downscaleImgElementInPlace,
	getDownscaledAvatarUrl,
	hasAvatarLoadFailed,
} from "./ChatAvatar.svelte";
import ChatModal from "./ChatModal.svelte";
import ChatTooltip from "./ChatTooltip.svelte";
import {
	getLocalSiteChatBadge,
	isExternalMatrixIdentity,
	isLocalMatrixAccountKey,
	resolveExternalOrigin,
	resolveOriginalAvatarTarget,
	stripSiteSuffix,
} from "./chatClient";
import {
	clampContextMenuPosition,
	clearLongPressFeedback,
	isCoarseOrMobileViewport,
	isCompactMobileViewport,
	isEditableContextTarget,
	isTouchContextMenuEvent,
	notifyChatContextMenuOpen,
	startLongPressFeedback,
} from "./chatContextMenu";
import { openChatAvatarLightbox } from "./chatLightbox";
import type {
	ChatDesktopNotificationMode,
	ChatMentionCandidate,
	ChatOnlineMember,
	ChatSessionUser,
	ChatSpectatorRecord,
	ChatUserDetailSeed,
	ConnectionState,
} from "./chatTypes";
import RoomPanelContextMenu, {
	type RoomPanelContextMenuState,
} from "./RoomPanelContextMenu.svelte";
import { createVirtualWindowMemo } from "./virtualWindow";

interface Props {
	rooms: ChatRoomMeta[];
	currentRoom: string;
	onlineMembers: ChatOnlineMember[];
	observers?: ChatOnlineMember[];
	spectatorHistory?: ChatSpectatorRecord[];
	mentionMembers?: ChatMentionCandidate[];
	totalOnlineCount: number;
	totalChatterCount?: number;
	currentUser: ChatSessionUser | null;
	selfMuted?: boolean;
	selfPrivateListening?: boolean;
	connectionState: ConnectionState;
	isWindowFocused?: boolean;
	interconnectSites?: InterconnectSite[];
	desktopNotificationEnabled?: boolean;
	desktopNotificationMode?: ChatDesktopNotificationMode;
	desktopNotificationPermission?: NotificationPermission;
	roomUnreadCounts?: Record<string, number>;
	roomAvatars?: Record<string, string>;
	siteAvatar?: string;
	onRoomSelect?: (roomId: string) => void;
	onCloseSplitRoom?: () => void;
	onOpenUserProfile?: (seed: ChatUserDetailSeed) => void;
	onMention?: (name: string, userKey?: string) => void;
	onNotify?: (msg: string, tone?: "default" | "error" | "success") => void;
	onOpenProfile?: () => void;
	onOpenAuth?: () => void;
	onToggleDesktopNotification?: () => void;
}

const {
	rooms = [{ id: "chat", name: "闲聊", subtitle: "随便聊聊日常与折腾" }],
	currentRoom = "chat",
	onlineMembers = [],
	observers = [],
	spectatorHistory = [],
	mentionMembers = [],
	totalOnlineCount = 0,
	totalChatterCount = 0,
	currentUser = null,
	selfMuted = true,
	selfPrivateListening = false,
	connectionState = "idle",
	isWindowFocused = true,
	interconnectSites = [],
	desktopNotificationEnabled = false,
	desktopNotificationMode = "off",
	desktopNotificationPermission = "default" as NotificationPermission,
	roomUnreadCounts = {},
	roomAvatars = {},
	siteAvatar = "",
	onRoomSelect,
	onCloseSplitRoom,
	onOpenUserProfile,
	onMention,
	onNotify,
	onOpenProfile,
	onOpenAuth,
	onToggleDesktopNotification,
}: Props = $props();

const observerCount = $derived(observers.length);
const isCurrentUserAdmin = $derived(Boolean(currentUser?.isAdmin));

let showSpectatorModal = $state(false);

$effect(() => {
	if (!isCurrentUserAdmin) {
		showSpectatorModal = false;
	}
});

/** 互联房间（跨站联邦聊天）的房间 id */
const INTERCONNECT_ROOM_IDS = new Set(["interconnect"]);
const localSiteName = $derived(getLocalSiteChatBadge(interconnectSites));

const isCurrentInterconnect = $derived(INTERCONNECT_ROOM_IDS.has(currentRoom));

let failedRoomAvatars = $state<Record<string, boolean>>({});

const effectiveNotificationMode = $derived.by<ChatDesktopNotificationMode>(
	() => {
		if (desktopNotificationMode) return desktopNotificationMode;
		return desktopNotificationEnabled ? "all" : "off";
	},
);

const isNotificationActive = $derived(
	Boolean(
		effectiveNotificationMode !== "off" &&
			desktopNotificationPermission === "granted",
	),
);

const notificationTooltip = $derived.by(() => {
	if (desktopNotificationPermission === "denied") {
		return "通知权限受阻";
	}
	if (effectiveNotificationMode === "all") {
		return "全部消息";
	}
	if (effectiveNotificationMode === "mention") {
		return "仅提及";
	}
	return "通知关闭";
});

const notificationIcon = $derived.by(() => {
	if (effectiveNotificationMode === "all") {
		return "mingcute:bell-ringing-line";
	}
	if (effectiveNotificationMode === "mention") {
		return "mingcute:notification-newdot-line";
	}
	return "mingcute:notification-off-line";
});

function isExternalMember(member: {
	source?: string;
	userKey?: string;
	badge?: string;
}): boolean {
	return isExternalMatrixIdentity(member);
}

function compareSiteOnlineMembers(
	a: ChatOnlineMember,
	b: ChatOnlineMember,
): number {
	return (
		Number(Boolean(b.isAdmin)) - Number(Boolean(a.isAdmin)) ||
		Number(isLocalMatrixAccountKey(b.userKey)) -
			Number(isLocalMatrixAccountKey(a.userKey)) ||
		Number(Boolean(currentUser?.userKey && b.userKey === currentUser.userKey)) -
			Number(
				Boolean(currentUser?.userKey && a.userKey === currentUser.userKey),
			) ||
		Number(b.roomId === currentRoom) - Number(a.roomId === currentRoom) ||
		Number(b.isFocused !== false) - Number(a.isFocused !== false) ||
		Number(b.authType === "waline" || b.userKey.startsWith("waline:")) -
			Number(a.authType === "waline" || a.userKey.startsWith("waline:")) ||
		a.name.localeCompare(b.name, "zh-CN")
	);
}

function compareExternalOnlineMembers(
	a: ChatOnlineMember,
	b: ChatOnlineMember,
): number {
	return (
		Number(b.isFocused !== false) - Number(a.isFocused !== false) ||
		a.name.localeCompare(b.name, "zh-CN")
	);
}

/** 互联茶室模式：本站在线成员（全站通用） */
const siteOnlineMembers = $derived(
	onlineMembers
		.filter((m) => !isExternalMember(m))
		.sort(compareSiteOnlineMembers),
);

/** 互联茶室模式：其他网站/外部在线成员 */
const externalOnlineMembers = $derived(
	onlineMembers
		.filter((m) => isExternalMember(m))
		.sort(compareExternalOnlineMembers),
);

/** 本站普通房间模式：纯净本站在线成员（彻底排除外部互联成员，包含全站在线成员） */
const normalOnlineMembers = $derived(
	onlineMembers
		.filter((m) => !isExternalMember(m))
		.sort(compareSiteOnlineMembers),
);

const interconnectRooms = $derived(
	rooms.filter((room) => INTERCONNECT_ROOM_IDS.has(room.id)),
);

const siteRooms = $derived(
	rooms.filter(
		(room) =>
			!INTERCONNECT_ROOM_IDS.has(room.id) &&
			room.id !== "assistant" &&
			(!room.adminOnly || isCurrentUserAdmin),
	),
);

const featureRooms = $derived(
	rooms.filter(
		(room) =>
			room.id === "assistant" && (!room.adminOnly || isCurrentUserAdmin),
	),
);

const offlineMembers = $derived.by(() => {
	const currentOnlineList = isCurrentInterconnect
		? [...siteOnlineMembers, ...externalOnlineMembers]
		: normalOnlineMembers;
	const onlineKeys = new Set(currentOnlineList.map((m) => m.userKey));

	return mentionMembers
		.filter((m) => {
			if (m.online || onlineKeys.has(m.userKey)) return false;
			if (isCurrentInterconnect && m.leftRoom) return false;
			// 严格隔离：处于本站普通房间时，不展示任何外部互联茶友
			if (!isCurrentInterconnect && isExternalMember(m)) return false;
			return true;
		})
		.slice()
		.sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0));
});

const leftRoomMembers = $derived.by(() => {
	if (!isCurrentInterconnect) return [];
	const onlineKeys = new Set([
		...siteOnlineMembers.map((m) => m.userKey),
		...externalOnlineMembers.map((m) => m.userKey),
	]);

	return mentionMembers
		.filter(
			(m) => !m.online && !onlineKeys.has(m.userKey) && Boolean(m.leftRoom),
		)
		.slice()
		.sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0));
});

const VIRTUAL_OFFLINE_THRESHOLD = 10;
const VIRTUAL_OFFLINE_OVERSCAN = 6;
const VIRTUAL_OFFLINE_STEP = 4;
const OFFLINE_ROW_H = 50;
const OFFLINE_PAGE_SIZE = 50;
const OFFLINE_LOAD_THRESHOLD_PX = 260;
const offlineWindowMemo = createVirtualWindowMemo<ChatMentionCandidate>();

let offlineLoadedCount = $state(OFFLINE_PAGE_SIZE);
let lastOfflineLoadCheck = 0;

$effect(() => {
	currentRoom;
	offlineLoadedCount = OFFLINE_PAGE_SIZE;
	lastOfflineLoadCheck = 0;
});

const visibleOfflineMembers = $derived(
	offlineMembers.slice(0, offlineLoadedCount),
);

let memberScrollEl: HTMLDivElement | null = $state(null);
let combinedScrollEl: HTMLDivElement | null = $state(null);
let offlineListEl: HTMLDivElement | null = $state(null);
let memberScrollTop = $state(0);
let memberViewportH = $state(600);
let offlineSectionOffset = $state(0);
let offlineRowPitch = $state(OFFLINE_ROW_H);
let memberScrollRaf: number | null = null;

function measureOfflineOffset() {
	if (!offlineListEl) return;
	offlineSectionOffset = offlineListEl.offsetTop;
	offlineRowPitch =
		Number.parseFloat(
			getComputedStyle(offlineListEl).getPropertyValue(
				"--chat-offline-row-pitch",
			),
		) || OFFLINE_ROW_H;
}

function maybeLoadMoreOfflineMembers(scrollEl: HTMLElement) {
	if (offlineLoadedCount >= offlineMembers.length) return;
	const now = performance.now();
	if (now - lastOfflineLoadCheck < 150) return;
	lastOfflineLoadCheck = now;
	const { scrollTop, scrollHeight, clientHeight } = scrollEl;
	if (scrollHeight - (scrollTop + clientHeight) < OFFLINE_LOAD_THRESHOLD_PX) {
		offlineLoadedCount = Math.min(
			offlineMembers.length,
			offlineLoadedCount + OFFLINE_PAGE_SIZE,
		);
	}
}

function syncMemberMetrics() {
	const scrollEl = combinedScrollEl || memberScrollEl;
	if (!scrollEl) return;
	memberScrollTop = scrollEl.scrollTop;
	maybeLoadMoreOfflineMembers(scrollEl);
}

function handleMemberScroll() {
	if (memberScrollRaf !== null) return;
	memberScrollRaf = requestAnimationFrame(() => {
		memberScrollRaf = null;
		syncMemberMetrics();
	});
}

const ROOM_PANEL_MENU_SOURCE_ID = "room-panel-contextmenu";

let contextMenu = $state<RoomPanelContextMenuState | null>(null);
let contextMenuAnchorEl = $state<HTMLElement | null>(null);
let memberLongPressTimer: ReturnType<typeof setTimeout> | null = null;
let memberLongPressStart = { x: 0, y: 0 };
let suppressNextMemberClick = false;
let suppressMemberClickTimer: number | null = null;

function cancelMemberLongPress() {
	clearLongPressFeedback();
	if (memberLongPressTimer) {
		clearTimeout(memberLongPressTimer);
		memberLongPressTimer = null;
	}
}

function handleMemberClickCapture(e: MouseEvent) {
	if (!suppressNextMemberClick) return;
	suppressNextMemberClick = false;
	if (suppressMemberClickTimer !== null) {
		window.clearTimeout(suppressMemberClickTimer);
		suppressMemberClickTimer = null;
	}
	e.preventDefault();
	e.stopPropagation();
}

function openMemberMenu(
	params: {
		displayName: string;
		subtitle: string;
		avatar?: string;
		userKey: string;
		isSelf: boolean;
		profileSeed: ChatUserDetailSeed;
	},
	clientX: number,
	clientY: number,
	anchorEl: HTMLElement | null,
	trigger: "contextmenu" | "longpress",
) {
	notifyChatContextMenuOpen(ROOM_PANEL_MENU_SOURCE_ID);
	const { x, y } = clampContextMenuPosition(clientX, clientY, 212, 200);
	contextMenuAnchorEl = anchorEl;
	contextMenu = {
		kind: "member",
		rawX: clientX,
		rawY: clientY,
		x,
		y,
		trigger,
		...params,
	};
}

function handleMemberContextMenu(
	e: MouseEvent,
	params: {
		displayName: string;
		subtitle: string;
		avatar?: string;
		userKey: string;
		isSelf: boolean;
		profileSeed: ChatUserDetailSeed;
	},
) {
	if (
		isCompactMobileViewport() ||
		isTouchContextMenuEvent(e) ||
		suppressNextMemberClick
	) {
		e.preventDefault();
		e.stopPropagation();
		return;
	}
	if (e.shiftKey || isEditableContextTarget(e.target)) return;
	e.preventDefault();
	e.stopPropagation();
	openMemberMenu(
		params,
		e.clientX,
		e.clientY,
		e.currentTarget as HTMLElement | null,
		"contextmenu",
	);
}

function handleMemberPointerDown(
	e: PointerEvent,
	params: {
		displayName: string;
		subtitle: string;
		avatar?: string;
		userKey: string;
		isSelf: boolean;
		profileSeed: ChatUserDetailSeed;
	},
) {
	if (!e.isPrimary) return;
	const allowLongPress =
		e.pointerType === "touch" || (isCoarseOrMobileViewport() && e.button === 0);
	if (!allowLongPress) return;
	cancelMemberLongPress();
	memberLongPressStart = { x: e.clientX, y: e.clientY };
	const cx = e.clientX;
	const cy = e.clientY;
	const anchorEl = e.currentTarget as HTMLElement | null;
	startLongPressFeedback(anchorEl);
	memberLongPressTimer = setTimeout(() => {
		memberLongPressTimer = null;
		clearLongPressFeedback(anchorEl);
		suppressNextMemberClick = true;
		if (suppressMemberClickTimer !== null) {
			window.clearTimeout(suppressMemberClickTimer);
		}
		suppressMemberClickTimer = window.setTimeout(() => {
			suppressNextMemberClick = false;
			suppressMemberClickTimer = null;
		}, 450);
		try {
			navigator.vibrate?.(12);
		} catch {}
		openMemberMenu(params, cx, cy, anchorEl, "longpress");
	}, 360);
}

function handleMemberPointerMove(e: PointerEvent) {
	if (!memberLongPressTimer) return;
	if (
		Math.abs(e.clientX - memberLongPressStart.x) > 10 ||
		Math.abs(e.clientY - memberLongPressStart.y) > 10
	) {
		cancelMemberLongPress();
	}
}

function handleRoomContextMenu(e: MouseEvent, room: ChatRoomMeta) {
	if (
		isCompactMobileViewport() ||
		isTouchContextMenuEvent(e) ||
		e.shiftKey ||
		isEditableContextTarget(e.target)
	) {
		return;
	}
	e.preventDefault();
	e.stopPropagation();
	notifyChatContextMenuOpen(ROOM_PANEL_MENU_SOURCE_ID);
	const { x, y } = clampContextMenuPosition(e.clientX, e.clientY, 224, 130);
	contextMenuAnchorEl = e.currentTarget as HTMLElement | null;
	contextMenu = {
		kind: "room",
		rawX: e.clientX,
		rawY: e.clientY,
		x,
		y,
		room,
		isCurrent: currentRoom === room.id,
	};
}

function handleSelfFooterContextMenu(e: MouseEvent) {
	if (!currentUser) return;
	if (
		isCompactMobileViewport() ||
		isTouchContextMenuEvent(e) ||
		suppressNextMemberClick
	) {
		e.preventDefault();
		e.stopPropagation();
		return;
	}
	if (e.shiftKey || isEditableContextTarget(e.target)) return;
	e.preventDefault();
	e.stopPropagation();
	notifyChatContextMenuOpen(ROOM_PANEL_MENU_SOURCE_ID);
	const { x, y } = clampContextMenuPosition(e.clientX, e.clientY, 224, 210);
	contextMenuAnchorEl = e.currentTarget as HTMLElement | null;
	const selfBadge = resolveMemberRoleBadge(currentUser);
	contextMenu = {
		kind: "self",
		rawX: e.clientX,
		rawY: e.clientY,
		x,
		y,
		trigger: "contextmenu",
		displayName: currentUser.name,
		subtitle: currentUser.status || selfBadge.label,
		avatar: currentUser.avatar,
		profileSeed: {
			userKey: currentUser.userKey,
			name: currentUser.name,
			avatar: currentUser.avatar,
			isAdmin: currentUser.isAdmin,
			isRegistered: currentUser.isRegistered,
			status: currentUser.status,
			customBadges: currentUser.customBadges,
		},
	};
}

onMount(() => {
	syncMemberMetrics();
	return () => {
		cancelMemberLongPress();
		if (suppressMemberClickTimer !== null) {
			window.clearTimeout(suppressMemberClickTimer);
			suppressMemberClickTimer = null;
		}
		if (memberScrollRaf !== null) {
			window.cancelAnimationFrame(memberScrollRaf);
			memberScrollRaf = null;
		}
	};
});

$effect(() => {
	rooms.length;
	siteOnlineMembers.length;
	externalOnlineMembers.length;
	observers.length;
	isCurrentInterconnect;
	connectionState;
	offlineListEl;
	void tick().then(() => {
		measureOfflineOffset();
	});
});

$effect(() => {
	const el = combinedScrollEl;
	if (!el) return;
	const observer = new ResizeObserver(() => {
		if (el.clientHeight > 0) memberViewportH = el.clientHeight;
		if (!el.closest("[data-chat-inspector-resizing]")) {
			measureOfflineOffset();
		}
	});
	observer.observe(el);
	return () => observer.disconnect();
});

const offlineVirtual = $derived.by(() => {
	const list = visibleOfflineMembers;
	const len = list.length;
	const rowH = offlineRowPitch;
	if (len <= VIRTUAL_OFFLINE_THRESHOLD) {
		return offlineWindowMemo(list, `${len}:0:${len}:${rowH}`, () => ({
			items: list,
			start: 0,
			topSpacerPx: 0,
			bottomSpacerPx: 0,
		}));
	}
	const viewH = Math.max(240, memberViewportH);
	const relTop = Math.max(0, memberScrollTop - offlineSectionOffset);
	const rawStart = Math.floor(relTop / rowH) - VIRTUAL_OFFLINE_OVERSCAN;
	const start = Math.max(
		0,
		Math.floor(rawStart / VIRTUAL_OFFLINE_STEP) * VIRTUAL_OFFLINE_STEP,
	);
	const visibleCount =
		Math.ceil(viewH / rowH) +
		VIRTUAL_OFFLINE_OVERSCAN * 2 +
		VIRTUAL_OFFLINE_STEP;
	const end = Math.min(len, start + visibleCount);
	return offlineWindowMemo(list, `${len}:${start}:${end}:${rowH}`, () => ({
		items: list.slice(start, end),
		start,
		topSpacerPx: start * rowH,
		bottomSpacerPx: Math.max(0, (len - end) * rowH),
	}));
});

const connLabel = $derived(
	connectionState === "connected"
		? "已连接"
		: connectionState === "reconnecting"
			? "重连中"
			: connectionState === "offline"
				? "已断开"
				: "连接中",
);

function resolveMemberRoleBadge(user: {
	isAdmin?: boolean;
	authType?: "waline" | "guest" | string;
	userKey?: string;
	badge?: string;
	badgeType?: "host" | "accent" | "tag";
}): { label: string; type: "host" | "accent" | "tag" } | null {
	if (user.isAdmin) return { label: "站长", type: "host" };
	if (user.authType === "waline" || user.userKey?.startsWith("waline:")) {
		return { label: user.badge || "认证", type: "accent" };
	}
	if (isLocalMatrixAccountKey(user.userKey)) {
		const badge = (user.badge || "").trim();
		const isServerDomainBadge =
			badge.toLowerCase().includes("lengxiqwq.com") ||
			/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(badge);
		if (
			badge &&
			!isServerDomainBadge &&
			badge !== "冷汐茶室" &&
			badge !== "冷汐的杂货铺" &&
			badge !== "互联茶友" &&
			badge !== "本站" &&
			badge !== "访客"
		) {
			return { label: badge, type: user.badgeType || "accent" };
		}
		return null;
	}
	if (user.badge && user.badgeType) {
		return { label: user.badge, type: user.badgeType };
	}
	return { label: "访客", type: "tag" };
}

const roomNameById = $derived(
	new Map(rooms.map((room) => [room.id, room.name] as const)),
);
const interconnectRoomName = $derived(
	roomNameById.get("interconnect") || "互联聊天室",
);

/** 在线成员的副标题：状态 · 当前所在房间 */
function formatOnlineLine(
	member: ChatOnlineMember,
	isFocused = true,
	includeCustomStatus = true,
): string {
	const targetRoomId = member.roomId || "chat";
	const roomName =
		roomNameById.get(targetRoomId) ||
		(targetRoomId === "interconnect"
			? interconnectRoomName
			: targetRoomId === "chat"
				? "闲聊"
				: targetRoomId);
	const candidateStatus =
		currentUser && member.userKey === currentUser.userKey
			? (currentUser.status ?? member.status)
			: member.status;
	const rawStatus =
		includeCustomStatus && candidateStatus ? candidateStatus.trim() : "";
	const status =
		rawStatus && rawStatus !== "在线" && rawStatus !== "离开"
			? rawStatus
			: isFocused
				? "在线"
				: "离开";
	return `${status} · ${roomName}`;
}

function isMemberListening(member: ChatOnlineMember): boolean {
	if (currentUser && member.userKey === currentUser.userKey) {
		return !selfMuted;
	}
	return member.isMuted === false;
}

function isMemberPrivateListening(member: ChatOnlineMember): boolean {
	if (currentUser && member.userKey === currentUser.userKey) {
		return selfPrivateListening;
	}
	return member.isPrivateListening === true;
}

function isMemberFocused(member: ChatOnlineMember): boolean {
	if (currentUser && member.userKey === currentUser.userKey) {
		return isWindowFocused;
	}
	return member.isFocused !== false;
}

function previewAvatar(
	avatarUrl: string | undefined,
	name: string,
	triggerEl: HTMLElement | null,
) {
	const target = resolveOriginalAvatarTarget(
		avatarUrl,
		undefined,
		name,
		hasAvatarLoadFailed,
	);
	if (!target.src) return;
	void openChatAvatarLightbox(target.src, {
		fallbackSrc: target.fallbackSrc,
		triggerEl,
	});
}

let now = $state(Date.now());
$effect(() => {
	const syncNow = () => {
		if (!document.hidden) {
			now = Date.now();
		}
	};
	const timer = setInterval(syncNow, 30000);
	document.addEventListener("visibilitychange", syncNow);
	return () => {
		clearInterval(timer);
		document.removeEventListener("visibilitychange", syncNow);
	};
});

function formatOfflineTime(ts?: number): string {
	if (!ts || !Number.isFinite(ts) || ts <= 0) return "离线";
	const diff = Math.max(0, now - ts);
	if (diff < 60_000) return "刚刚离线";
	if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前离线`;
	if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前离线`;
	const d = new Date(ts);
	return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} 离线`;
}
</script>

<div class="flex flex-col h-full w-full select-none min-h-0">
  <!-- 面板顶栏 -->
  <div class="chat-panel-header">
    <div class="chat-drawer-heading font-bold text-sm text-[var(--deep-text)] dark:text-white/90 flex items-center gap-2">
      {#if onCloseSplitRoom}
        <button
          type="button"
          class="chat-tool-btn chat-split-room-close shrink-0"
          aria-label="收起房间与成员"
          onclick={onCloseSplitRoom}
        >
          <svg class="w-[1.15rem] h-[1.15rem]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
            <path d="m6 6 12 12M18 6 6 18" />
          </svg>
        </button>
      {/if}
      <svg class="w-4 h-4 text-[var(--primary)] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
      <span>房间与成员</span>
    </div>
    <div class="flex items-center gap-1.5 shrink-0">
      {#if isCurrentUserAdmin}
        <ChatTooltip text="旁观者记录" position="bottom" align="right">
          <button
            type="button"
            class="chat-tool-btn w-7! h-7! relative"
            aria-label="查看旁观者记录"
            onclick={() => (showSpectatorModal = true)}
          >
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
            {#if observerCount > 0}
              <span class="absolute -top-0.5 -right-0.5 min-w-3.5 h-3.5 px-0.5 rounded-full bg-[var(--primary)] text-white text-[9px] font-bold leading-none flex items-center justify-center">
                {observerCount > 99 ? "99+" : observerCount}
              </span>
            {/if}
          </button>
        </ChatTooltip>
      {/if}
      <span
        class="chat-connection-status text-[12px] md:text-[0.6875rem] px-2 py-0.5 rounded-full font-medium"
        data-state={connectionState}
        role="status"
      >
        {connLabel}
      </span>
    </div>
  </div>

  <div class="chat-room-content custom-scrollbar" bind:this={combinedScrollEl} onscroll={handleMemberScroll}>
  <!-- 房间列表：按来源分组（互联房间 / 本站房间） -->
  <div class="p-2.5 shrink-0">
    {#if interconnectRooms.length > 0}
      <div class="chat-section-title">互联房间</div>
      <div class="flex flex-col gap-1 mt-0.5">
        {#each interconnectRooms as room (room.id)}
          {@render roomItem(room)}
        {/each}
      </div>
    {/if}
    {#if siteRooms.length > 0}
      <div class="chat-section-title {interconnectRooms.length > 0 ? 'mt-1.5' : ''}">本站</div>
      <div class="flex flex-col gap-1 mt-0.5">
        {#each siteRooms as room (room.id)}
          {@render roomItem(room)}
        {/each}
      </div>
    {/if}
    {#if featureRooms.length > 0}
      <div class="chat-section-title {interconnectRooms.length > 0 || siteRooms.length > 0 ? 'mt-1.5' : ''}">功能</div>
      <div class="flex flex-col gap-1 mt-0.5">
        {#each featureRooms as room (room.id)}
          {@render roomItem(room)}
        {/each}
      </div>
    {/if}
  </div>

  {#snippet roomItem(room: ChatRoomMeta)}
    {@const unread = currentRoom !== room.id ? (roomUnreadCounts?.[room.id] ?? 0) : 0}
    {@const rawRoomAvatar = (roomAvatars?.[room.id] || room.avatar || (!INTERCONNECT_ROOM_IDS.has(room.id) ? siteAvatar : "") || "").trim()}
    {@const hasRoomAvatar = Boolean(rawRoomAvatar) && !failedRoomAvatars[rawRoomAvatar]}
    <button
      type="button"
      class="chat-room-item {currentRoom === room.id ? 'active' : ''} text-left w-full border-none"
      onclick={() => onRoomSelect?.(room.id)}
      oncontextmenu={(e) => handleRoomContextMenu(e, room)}
    >
      {#if hasRoomAvatar}
        <img
          src={getDownscaledAvatarUrl(rawRoomAvatar) || rawRoomAvatar}
          alt={room.name}
          class="chat-room-thumbnail w-9 h-9 md:w-8 md:h-8 rounded-lg object-cover shrink-0 ring-1 ring-black/10 dark:ring-white/15"
          loading="eager"
          fetchpriority="low"
          decoding="async"
              crossorigin={!getDownscaledAvatarUrl(rawRoomAvatar) && canCorsDownscaleAvatar(rawRoomAvatar) ? "anonymous" : undefined}
              onload={(event) => downscaleImgElementInPlace(event.currentTarget, rawRoomAvatar)}

          onerror={() => {
            failedRoomAvatars = { ...failedRoomAvatars, [rawRoomAvatar]: true };
          }}
        />
      {:else}
        <span class="chat-room-thumbnail w-9 h-9 md:w-8 md:h-8 rounded-lg flex items-center justify-center bg-black/5 dark:bg-white/10 font-mono text-sm font-bold opacity-70 shrink-0">#</span>
      {/if}
      <div class="flex-1 min-w-0 flex flex-col">
        <div class="flex items-center gap-1 min-w-0">
          <span class="chat-room-item-name truncate leading-tight">{room.id === "assistant" ? room.name : `#${room.name}`}</span>
          {#if room.adminOnly && room.id !== "assistant"}
            <span class="shrink-0 rounded px-1 py-0.2 text-[10px] font-medium bg-amber-500/15 text-amber-700 dark:text-amber-300">私密</span>
          {/if}
        </div>
        {#if room.subtitle}
          <span class="text-[12px] md:text-[0.65rem] text-[var(--chat-meta-color)] font-normal truncate leading-tight mt-0.5">
            {room.subtitle}
          </span>
        {/if}
      </div>
      {#if unread > 0}
        <span class="px-1.5 py-0.2 rounded-full bg-red-500 text-white text-[0.625rem] font-bold shrink-0">
          {unread > 99 ? "99+" : unread}
        </span>
      {:else if currentRoom === room.id}
        <span class="text-[12px] md:text-[0.6875rem] text-[var(--chat-meta-color)]">
          {INTERCONNECT_ROOM_IDS.has(room.id) && totalChatterCount && totalChatterCount > 0
            ? `${totalOnlineCount}/${totalChatterCount}`
            : totalOnlineCount}
        </span>
      {/if}
    </button>
  {/snippet}

  <div class="chat-divider"></div>

  <!-- 成员名录：在线成员 + 离线成员 -->
  <div
    bind:this={memberScrollEl}
    class="chat-room-members px-2.5 py-1.5 space-y-3"
  >
    {#if isCurrentInterconnect}
      <!-- 互联茶室模式：直接平铺“本站在线”、“其他站点”、“离线成员” -->

      <!-- 1. 本站在线 -->
      <section>
        <div class="chat-section-title flex items-center justify-between pr-1">
          <span>本站在线</span>
          <span class="text-[12px] md:text-[0.6875rem] font-normal text-[var(--chat-meta-color)]">
            {siteOnlineMembers.length + observerCount} 人
          </span>
        </div>

        {#if siteOnlineMembers.length + observerCount === 0}
          <div class="px-2 py-3 text-center text-xs text-[var(--chat-meta-color)]">
            {#if connectionState === "connected"}
              暂无本地已登录在线成员~
            {:else}
              正在同步成员列表...
            {/if}
          </div>
        {:else}
          <div class="space-y-1 mt-0.5">
            {#each siteOnlineMembers as member (member.userKey)}
              {@render memberItem(member, true, false)}
            {/each}
            {#if observers.length > 0}
              {#each observers as obs (obs.userKey)}
                {@render observerItem(obs)}
              {/each}
            {/if}
          </div>
        {/if}
      </section>

      <!-- 2. 其他站点在线 -->
      {#if externalOnlineMembers.length > 0}
        <section class="pt-1 border-t border-[var(--chat-divider-color)]">
          <div class="chat-section-title flex items-center justify-between pr-1">
            <span>其他站点</span>
            <span class="text-[12px] md:text-[0.6875rem] font-normal text-[var(--chat-meta-color)]">
              {externalOnlineMembers.length} 人
            </span>
          </div>

          <div class="space-y-1 mt-0.5">
            {#each externalOnlineMembers as member (member.userKey)}
              {@render memberItem(member, true, true)}
            {/each}
          </div>
        </section>
      {/if}

      <!-- 3. 离线成员（本站与互联站点合并，统一按上次离线时间排序） -->
      {#if offlineMembers.length > 0}
        <section class="pt-1 border-t border-[var(--chat-divider-color)]">
          <div class="chat-section-title flex items-center justify-between pr-1">
            <span>离线成员</span>
            <span class="text-[12px] md:text-[0.6875rem] font-normal text-[var(--chat-meta-color)]">
              {offlineMembers.length} 人
            </span>
          </div>

          <div
            bind:this={offlineListEl}
            class="chat-offline-list mt-0.5"
            style="contain: layout style;"
          >
            {#if offlineVirtual.topSpacerPx > 0}
              <div style="height: {offlineVirtual.topSpacerPx}px; flex-shrink: 0;" aria-hidden="true"></div>
            {/if}
            {#each offlineVirtual.items as member, idx (member.userKey)}
              {@render memberItem(member, false, isExternalMember(member), offlineVirtual.start + idx >= 12)}
            {/each}
            {#if offlineVirtual.bottomSpacerPx > 0}
              <div style="height: {offlineVirtual.bottomSpacerPx}px; flex-shrink: 0;" aria-hidden="true"></div>
            {/if}
          </div>
        </section>
      {/if}

      <!-- 4. 已离开房间 -->
      {#if leftRoomMembers.length > 0}
        <section class="pt-1 border-t border-[var(--chat-divider-color)]">
          <div class="chat-section-title flex items-center justify-between pr-1">
            <span>已离开房间</span>
            <span class="text-[12px] md:text-[0.6875rem] font-normal text-[var(--chat-meta-color)]">
              {leftRoomMembers.length} 人
            </span>
          </div>

          <div class="space-y-1 mt-0.5">
            {#each leftRoomMembers as member, idx (member.userKey)}
              {@render memberItem(member, false, isExternalMember(member), idx >= 12)}
            {/each}
          </div>
        </section>
      {/if}

    {:else}
      <!-- 本站普通房间模式（如闲聊）：纯净的“在线成员”和“离线成员” -->
      <section>
        <div class="chat-section-title flex items-center justify-between pr-1">
          <span>在线成员</span>
          <span class="text-[12px] md:text-[0.6875rem] font-normal text-[var(--chat-meta-color)]">
            {normalOnlineMembers.length + observerCount} 人
          </span>
        </div>

        {#if normalOnlineMembers.length + observerCount === 0}
          <div class="px-2 py-4 text-center text-xs text-[var(--chat-meta-color)]">
            {#if connectionState === "connected"}
              暂无已登录在线成员，发句话或点首歌露个面吧~
            {:else}
              正在同步成员列表...
            {/if}
          </div>
        {:else}
          <div class="space-y-1 mt-0.5">
            {#each normalOnlineMembers as member (member.userKey)}
              {@render memberItem(member, true, false)}
            {/each}
            {#if observers.length > 0}
              {#each observers as obs (obs.userKey)}
                {@render observerItem(obs)}
              {/each}
            {/if}
          </div>
        {/if}
      </section>

      {#if offlineMembers.length > 0}
        <section class="pt-1 border-t border-[var(--chat-divider-color)]">
          <div class="chat-section-title flex items-center justify-between pr-1">
            <span>离线成员</span>
            <span class="text-[12px] md:text-[0.6875rem] font-normal text-[var(--chat-meta-color)]">
              {offlineMembers.length} 人
            </span>
          </div>

          <div
            bind:this={offlineListEl}
            class="chat-offline-list mt-0.5"
            style="contain: layout style;"
          >
            {#if offlineVirtual.topSpacerPx > 0}
              <div style="height: {offlineVirtual.topSpacerPx}px; flex-shrink: 0;" aria-hidden="true"></div>
            {/if}
            {#each offlineVirtual.items as member, idx (member.userKey)}
              {@render memberItem(member, false, false, offlineVirtual.start + idx >= 12)}
            {/each}
            {#if offlineVirtual.bottomSpacerPx > 0}
              <div style="height: {offlineVirtual.bottomSpacerPx}px; flex-shrink: 0;" aria-hidden="true"></div>
            {/if}
          </div>
        </section>
      {/if}
    {/if}
  </div>
  </div>

  {#snippet audioStatusIcons(listening: boolean, privateListening: boolean)}
    {#if listening || privateListening}
      <span class="shrink-0 inline-flex items-center gap-1 pr-0.5 text-[var(--chat-meta-color)] opacity-65">
        {#if listening}
          <span
            class="inline-flex items-center justify-center"
            aria-label="正在收听广播"
          >
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" />
            </svg>
          </span>
        {/if}
        {#if privateListening}
          <span
            class="inline-flex items-center justify-center"
            aria-label="私密收听中"
          >
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 1c-4.97 0-9 4.03-9 9v7c0 1.66 1.34 3 3 3h3v-8H5v-2c0-3.87 3.13-7 7-7s7 3.13 7 7v2h-4v8h3c1.66 0 3-1.34 3-3v-7c0-4.97-4.03-9-9-9z" />
            </svg>
          </span>
        {/if}
      </span>
    {/if}
  {/snippet}

  {#snippet memberItem(member: ChatOnlineMember | ChatMentionCandidate, isOnline: boolean, isExternal = false, lazyAvatar = false)}
    {@const roleBadge = resolveMemberRoleBadge(member)}
    {@const listening = isOnline ? isMemberListening(member as ChatOnlineMember) : false}
    {@const privateListening = isOnline ? isMemberPrivateListening(member as ChatOnlineMember) : false}
    {@const isFocused = isOnline ? isMemberFocused(member as ChatOnlineMember) : false}
    {@const presenceMode = member.presenceMode}
    {@const isFallbackOnline = isOnline && (isExternal || isLocalMatrixAccountKey(member.userKey)) && presenceMode === "fallback"}
    {@const dotClass = isFallbackOnline ? "chat-online-dot--fallback" : isFocused ? "" : "chat-online-dot--away"}
    {@const dotTitle = isFallbackOnline ? "在线" : isFocused ? "在线" : "离开"}
    {@const origin = isExternal ? resolveExternalOrigin(member, interconnectSites) : null}
    {@const displayName = origin ? origin.cleanName : (stripSiteSuffix(member.name) || member.name)}
    {@const siteName = origin?.chatBadge || origin?.siteName || origin?.host || "外部站点"}
    {@const offlineTime = isOnline ? "" : formatOfflineTime((member as ChatMentionCandidate).lastSeenAt)}
    {@const rawExtStatus = isExternal && isOnline && member.status ? member.status.trim() : ""}
    {@const extStatus = rawExtStatus && rawExtStatus !== "在线" && rawExtStatus !== "离开" ? rawExtStatus : (isFallbackOnline || isFocused ? "在线" : "离开")}
    {@const subtitle = isCurrentInterconnect
      ? (isExternal
          ? (isOnline
              ? `${extStatus} · ${siteName}`
              : `${offlineTime} · ${siteName}`)
          : (isOnline
              ? formatOnlineLine(member as ChatOnlineMember, isFocused || isFallbackOnline)
              : `${offlineTime} · ${localSiteName}`))
      : (isOnline
          ? formatOnlineLine(member as ChatOnlineMember, isFocused || isFallbackOnline)
          : offlineTime)}
    {@const memberProfileSeed: ChatUserDetailSeed = {
      userKey: member.userKey,
      authType: member.authType || (member.userKey.startsWith("waline:") ? "waline" : isLocalMatrixAccountKey(member.userKey) ? "matrix" : "guest"),
      name: displayName,
      avatar: member.avatar,
      url: member.url,
      site: member.site,
      siteUrl: member.siteUrl,
      badge: isExternal ? (member.badge || "互联茶友") : (roleBadge?.label || member.badge || ""),
      badgeType: isExternal ? "tag" : (roleBadge?.type || "tag"),
      customBadges: member.customBadges,
      isAdmin: member.isAdmin,
      online: isOnline,
      isMuted: !listening,
      isPrivateListening: privateListening,
      isFocused,
      presenceMode,
      status: member.status,
      bio: isExternal ? (member.bio || `来自 ${origin?.siteName || interconnectRoomName}`) : member.bio,
      location: member.location,
    }}
    {@const memberMenuParams = {
      displayName,
      subtitle,
      avatar: member.avatar,
      userKey: member.userKey,
      isSelf: Boolean(currentUser?.userKey && member.userKey === currentUser.userKey),
      profileSeed: memberProfileSeed,
    }}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="chat-virtual-row chat-user-item group justify-between w-full text-left {isOnline ? '' : 'opacity-75 hover:opacity-100'}"
      oncontextmenu={(e) => handleMemberContextMenu(e, memberMenuParams)}
      onpointerdown={(e) => handleMemberPointerDown(e, memberMenuParams)}
      onpointermove={handleMemberPointerMove}
      onpointerup={cancelMemberLongPress}
      onpointercancel={cancelMemberLongPress}
      onclickcapture={handleMemberClickCapture}
    >
      <button
        type="button"
        class="chat-avatar-zoom-btn relative shrink-0"
        aria-label={`查看大图查看 ${displayName} 的头像`}
        onclick={(e) => previewAvatar(member.avatar, displayName, e.currentTarget)}
      >
        <ChatAvatar
          src={member.avatar}
          name={displayName}
          size="sm"
          grayscale={!isOnline}
          mutedTone={!isOnline}
          lazy={lazyAvatar || isExternal}
          ring
        />
        {#if isOnline}
          <span
            aria-label={dotTitle}
            class="chat-online-dot {dotClass} absolute -bottom-0.5 -right-0.5 border-[1.5px] border-white/80 dark:border-neutral-900/80 pointer-events-none"
          ></span>
        {/if}
      </button>

      <button
        type="button"
        class="flex items-center justify-between gap-2 min-w-0 flex-1 text-left border-none bg-transparent p-0 cursor-pointer"
        aria-label={`查看 ${displayName} 的个人资料`}
        onclick={() => onOpenUserProfile?.(memberProfileSeed)}
      >
        <div class="min-w-0 flex flex-col flex-1">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="truncate font-medium text-[var(--deep-text)] dark:text-white/90 group-hover:text-[var(--primary)] transition-colors">
              {displayName}
            </span>
            {#if !isExternal && roleBadge}
              <span class="chat-role-badge chat-role-badge--{roleBadge.type}">
                {roleBadge.label}
              </span>
            {/if}
            {#if member.customBadges && member.customBadges.length > 0}
              {#each member.customBadges as b (b.text)}
                <span
                  class="chat-role-badge chat-role-badge--{b.color}"
                  style={b.color === 'site' && origin?.site?.color ? `--site-badge-color: ${origin.site.color};` : undefined}
                >
                  {b.text}
                </span>
              {/each}
            {/if}
          </div>
          <span class="text-[12px] md:text-[0.6875rem] text-[var(--chat-meta-color)] truncate md:-mt-0.5">
            {subtitle}
          </span>
        </div>

        {@render audioStatusIcons(listening, privateListening)}
      </button>
    </div>
  {/snippet}

  {#snippet observerInfoContent(displayName: string, subtitle: string, listening: boolean, privateListening: boolean, clickable: boolean)}
    <div class="min-w-0 flex flex-col flex-1">
      <div class="flex items-center gap-1.5 min-w-0">
        <span class="truncate font-medium text-[var(--deep-text)] dark:text-white/90 {clickable ? 'group-hover:text-[var(--primary)]' : ''} transition-colors">
          {displayName}
        </span>
      </div>
      <span class="text-[12px] md:text-[0.6875rem] text-[var(--chat-meta-color)] truncate -mt-0.5">
        {subtitle}
      </span>
    </div>

    {@render audioStatusIcons(listening, privateListening)}
  {/snippet}

  {#snippet observerItemInner(displayName: string, subtitle: string, isFocused: boolean, listening: boolean, privateListening: boolean, clickable: boolean, obs?: ChatOnlineMember | null, onOpenInfo?: () => void)}
    {@const obsName = obs?.userKey || obs?.name || displayName}
    <button
      type="button"
      class="chat-avatar-zoom-btn relative shrink-0"
      aria-label={`查看大图查看 ${displayName} 的头像`}
      onclick={(e) => previewAvatar(obs?.avatar, obsName, e.currentTarget)}
    >
      <ChatAvatar
        src={obs?.avatar}
        name={obsName}
        size="sm"
        ring
      />
      <span
        aria-label={isFocused ? "在线" : "离开"}
        class="chat-online-dot {isFocused ? '' : 'chat-online-dot--away'} absolute -bottom-0.5 -right-0.5 border-[1.5px] border-white/80 dark:border-neutral-900/80 pointer-events-none"
      ></span>
    </button>

    {#if clickable && onOpenInfo}
      <button
        type="button"
        class="flex items-center justify-between gap-2 min-w-0 flex-1 text-left border-none bg-transparent p-0 cursor-pointer"
        aria-label="查看旁观者信息"
        onclick={onOpenInfo}
      >
        {@render observerInfoContent(displayName, subtitle, listening, privateListening, true)}
      </button>
    {:else}
      <div class="flex items-center justify-between gap-2 min-w-0 flex-1">
        {@render observerInfoContent(displayName, subtitle, listening, privateListening, false)}
      </div>
    {/if}
  {/snippet}

  {#snippet observerItem(obs: ChatOnlineMember | null)}
    {@const displayName = "旁观者"}
    {@const targetRoom = obs?.roomId || "chat"}
    {@const roomName =
      roomNameById.get(targetRoom) ||
      (targetRoom === "interconnect"
        ? interconnectRoomName
        : targetRoom === "chat"
          ? "闲聊"
          : targetRoom)}
    {@const visitLabel = obs?.visitCount && obs.visitCount > 1 ? `第 ${obs.visitCount} 次来访` : "初次到访"}
    {@const subtitle = isCurrentUserAdmin ? `${visitLabel} · ${roomName}` : roomName}
    {@const isFocused = obs ? obs.isFocused !== false : true}
    {@const listening = obs ? obs.isMuted === false : false}
    {@const privateListening = obs ? obs.isPrivateListening === true : false}
    {#if obs}
      {#if isCurrentUserAdmin}
        <div class="chat-user-item group justify-between w-full text-left">
          {@render observerItemInner(displayName, subtitle, isFocused, listening, privateListening, true, obs, () =>
            onOpenUserProfile?.({
              userKey: obs.userKey,
              authType: "guest",
              name: displayName,
              avatar: obs.avatar || "",
              badge: "旁观",
              badgeType: "tag",
              isAdmin: false,
              online: true,
              status: visitLabel,
              bio: obs.bio || "正在只读浏览聊天室",
              location: obs.location,
              roomId: obs.roomId,
              device: obs.device,
              connectedAt: obs.connectedAt,
              isFocused: obs.isFocused,
              isMuted: obs.isMuted,
              isPrivateListening: obs.isPrivateListening,
              visitCount: obs.visitCount || 1,
              totalVisits: obs.visitCount || 1,
              firstSeenAt: obs.firstSeenAt || obs.connectedAt,
              totalDurationSec: obs.totalDurationSec,
              totalDurationFormatted: obs.totalDurationFormatted,
            }))}
        </div>
      {:else}
        <div class="chat-user-item justify-between w-full text-left select-none cursor-default">
          {@render observerItemInner(displayName, subtitle, isFocused, listening, privateListening, false, obs)}
        </div>
      {/if}
    {/if}
  {/snippet}

  {#snippet spectatorHistoryItem(item: ChatSpectatorRecord)}
    {@const timeLabel = formatOfflineTime(item.connectedAt)}
    {@const targetRoom = item.lastRoom || "chat"}
    {@const roomName =
      roomNameById.get(targetRoom) ||
      (targetRoom === "interconnect"
        ? interconnectRoomName
        : targetRoom === "chat"
          ? "闲聊"
          : targetRoom)}
    {@const visitLabel = item.visitCount && item.visitCount > 1 ? `第 ${item.visitCount} 次来访` : "初次到访"}
    {@const subtitle = isCurrentUserAdmin ? `${timeLabel} · ${visitLabel}` : timeLabel}
    {#if isCurrentUserAdmin}
    <button
      type="button"
      class="chat-user-item group justify-between w-full text-left border-none bg-transparent cursor-pointer opacity-70 hover:opacity-100 transition-opacity"
      aria-label="查看历史旁观者名片"
      onclick={() =>
        onOpenUserProfile?.({
          userKey: `${item.id}:${item.connectedAt}`,
          authType: "guest",
          name: "历史访客",
          avatar: "",
          badge: "历史访客",
          badgeType: "tag",
          isAdmin: false,
          online: false,
          status: `已离线 · ${visitLabel}`,
          bio: `曾游历房间：${item.roomsVisited?.map((r) => roomNameById.get(r) || (r === "interconnect" ? interconnectRoomName : r === "chat" ? "闲聊" : r)).join("、") || roomName}`,
          location: item.location || "未知归属地",
          roomId: targetRoom,
          device: item.os || "未知系统",
          connectedAt: item.connectedAt,
          disconnectedAt: item.disconnectedAt,
          durationFormatted: item.durationFormatted,
          roomsVisited: item.roomsVisited,
          visitCount: item.visitCount || 1,
          totalVisits: item.totalVisits || item.visitCount || 1,
          firstSeenAt: item.firstSeenAt || item.connectedAt,
          totalDurationSec: item.totalDurationSec,
          totalDurationFormatted: item.totalDurationFormatted,
          isFocused: false,
          isMuted: !item.listenedMusic,
        })}
    >
      <div class="flex items-center gap-2.5 min-w-0 flex-1">
        <div class="relative shrink-0">
          <ChatAvatar
            src=""
            name={`spectator-${item.id || item.userKey || "history"}`}
            size="sm"
            class="opacity-75"
            ring
          />
          <span class="w-2 h-2 rounded-full bg-neutral-400 absolute -bottom-0.5 -right-0.5 border-[1.5px] border-white/80 dark:border-neutral-900/80"></span>
        </div>

        <div class="min-w-0 flex flex-col">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="truncate font-medium text-[var(--deep-text)] dark:text-white/90 group-hover:text-[var(--primary)] transition-colors">
              旁观者
            </span>
            <span class="text-[0.625rem] text-[var(--chat-meta-color)] opacity-60 truncate">
              {item.os || ""}
            </span>
          </div>
          <span class="text-[12px] md:text-[0.6875rem] text-[var(--chat-meta-color)] truncate -mt-0.5">
            {subtitle}
          </span>
        </div>
      </div>

      {#if item.listenedMusic}
        <span
          class="text-[var(--primary)] opacity-70 shrink-0 inline-flex items-center justify-center pr-0.5"
          aria-label="曾收听广播"
        >
          <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M9 18V5l12-2v13" />
            <circle cx="6" cy="18" r="3" />
            <circle cx="18" cy="16" r="3" />
          </svg>
        </span>
      {/if}
    </button>
    {/if}
  {/snippet}

  <!-- 底部：当前登录 / 访客身份卡片（点击头像或昵称整块区域打开个人资料弹窗） -->
  <div class="chat-self-footer shrink-0">
    {#if currentUser}
      {@const selfBadge = resolveMemberRoleBadge(currentUser)}
      <button
        type="button"
        class="flex items-center gap-2.5 flex-1 min-w-0 text-left bg-transparent border-none p-2 -m-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
        aria-label="编辑个人资料"
        onclick={() => onOpenProfile?.()}
        oncontextmenu={handleSelfFooterContextMenu}
      >
        <div class="relative shrink-0">
          <ChatAvatar
            src={currentUser.avatar}
            name={currentUser.name}
            size="sm"
            class="chat-self-avatar"
            ring
          />
          {#if connectionState === "connected"}
            <span
              aria-label={isWindowFocused ? "在线" : "离开"}
              class="chat-online-dot {isWindowFocused ? '' : 'chat-online-dot--away'} absolute bottom-0 right-0 border-2 border-white/80 dark:border-neutral-900/80"
            ></span>
          {:else}
            <span
              aria-label={connLabel}
              class="chat-online-dot chat-online-dot--fallback absolute bottom-0 right-0 border-2 border-white/80 dark:border-neutral-900/80"
            ></span>
          {/if}
        </div>
        <div class="flex flex-col min-w-0 flex-1">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="text-[14px] md:text-xs font-bold text-[var(--deep-text)] dark:text-white/90 truncate">
              {currentUser.name}
            </span>
            <span class="chat-role-badge chat-role-badge--{selfBadge.type}">
              {selfBadge.label}
            </span>
            {#if currentUser.customBadges && currentUser.customBadges.length > 0}
              {#each currentUser.customBadges as b (b.text)}
                <span class="chat-role-badge chat-role-badge--{b.color}">
                  {b.text}
                </span>
              {/each}
            {/if}
          </div>
          <span class="text-[12px] md:text-[0.6875rem] text-[var(--chat-meta-color)] truncate">
            {currentUser.status || "点击设置状态..."}
          </span>
        </div>
      </button>

      <ChatTooltip text={notificationTooltip} position="top" align="right">
        <button
          type="button"
          class="chat-tool-btn w-9! h-9! md:w-7! md:h-7! shrink-0 {isNotificationActive ? 'text-[var(--chat-accent-text)]' : ''}"
          aria-label={`浏览器推送 · ${notificationTooltip}`}
          onclick={() => onToggleDesktopNotification?.()}
        >
          <Icon icon={notificationIcon} class="w-4.5 h-4.5 md:w-4 md:h-4" />
        </button>
      </ChatTooltip>
    {:else}
      <ChatAvatar src="" name="旁观" size="md" />
      <div class="flex flex-col min-w-0 flex-1">
        <span class="text-[13px] md:text-xs font-semibold text-[var(--deep-text)] truncate">未登录（旁观）</span>
        <span class="text-[12px] md:text-[0.6875rem] text-[var(--chat-meta-color)] truncate">登录后即可发言与点歌</span>
      </div>
      <ChatTooltip text={notificationTooltip} position="top" align="right">
        <button
          type="button"
          class="chat-tool-btn w-7! h-7! shrink-0 {isNotificationActive ? 'text-[var(--chat-accent-text)]' : ''}"
          aria-label={`浏览器推送 · ${notificationTooltip}`}
          onclick={() => onToggleDesktopNotification?.()}
        >
          <Icon icon={notificationIcon} class="w-4 h-4" />
        </button>
      </ChatTooltip>
      <button
        type="button"
        class="chat-queue-toggle-btn shrink-0"
        onclick={() => onOpenAuth?.()}
      >
        登录
      </button>
    {/if}
  </div>

  {#if isCurrentUserAdmin}
    <ChatModal
      open={showSpectatorModal}
      title="旁观者记录"
      subtitle={`当前在线 ${observerCount} 人 · 历史记录 ${spectatorHistory.length} 条`}
      size="sm"
      mobile="full"
      onClose={() => (showSpectatorModal = false)}
    >
      <div class="p-3 space-y-3 overflow-y-auto overscroll-contain custom-scrollbar flex-1 min-h-0 md:max-h-[65vh]">
        <section>
          <div class="chat-section-title flex items-center justify-between pr-1">
            <span>当前在线旁观</span>
            <span class="text-[12px] md:text-[0.6875rem] font-normal text-[var(--chat-meta-color)]">
              {observerCount} 人
            </span>
          </div>
          {#if observers.length > 0}
            <div class="space-y-1 mt-1">
              {#each observers as obs (obs.userKey)}
                {@render observerItem(obs)}
              {/each}
            </div>
          {:else}
            <div class="px-2 py-3 text-center text-xs text-[var(--chat-meta-color)]">
              当前暂无在线旁观者
            </div>
          {/if}
        </section>

        <section class="pt-2 border-t border-[var(--chat-divider-color)]">
          <div class="chat-section-title flex items-center justify-between pr-1">
            <span>旁观历史</span>
            <span class="text-[12px] md:text-[0.6875rem] font-normal text-[var(--chat-meta-color)]">
              {spectatorHistory.length} 条
            </span>
          </div>
          {#if spectatorHistory.length > 0}
            <div class="mt-1 space-y-1">
              {#each spectatorHistory as item (item.id + '_' + item.connectedAt)}
                {@render spectatorHistoryItem(item)}
              {/each}
            </div>
          {:else}
            <div class="px-2 py-4 text-center text-xs text-[var(--chat-meta-color)]">
              暂无旁观历史记录
            </div>
          {/if}
        </section>
      </div>
    </ChatModal>
  {/if}

  {#if contextMenu}
    <RoomPanelContextMenu
      sourceId={ROOM_PANEL_MENU_SOURCE_ID}
      menu={contextMenu}
      anchorEl={contextMenuAnchorEl}
      onClose={() => {
        contextMenu = null;
        contextMenuAnchorEl = null;
      }}
      onMention={onMention
        ? (name, userKey) => {
            onCloseSplitRoom?.();
            onMention(name, userKey);
          }
        : undefined}
      {onOpenProfile}
      {onOpenUserProfile}
      onPreviewAvatar={(av, name) => previewAvatar(av, name, null)}
      {onRoomSelect}
      {onNotify}
    />
  {/if}
</div>
