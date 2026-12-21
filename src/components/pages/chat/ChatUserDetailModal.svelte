<script lang="ts">
import { onDestroy, untrack } from "svelte";
import { interconnectSites as defaultInterconnectSites } from "@/config/interconnectConfig";
import type { InterconnectSite } from "@/types/chatConfig";
import AiAssistantAdminPanel from "./AiAssistantAdminPanel.svelte";
import {
	getAiAssistantPublicInfo,
	getCachedAiAssistantIdentity,
	matchesAiAssistantSeed,
	peekCachedAiAssistantIdentity,
	probeAiAssistantPublicQuota,
} from "./aiAssistantAdminClient";
import type {
	AiAssistantPublicInfo,
	AiAssistantUsageMetric,
} from "./aiAssistantAdminTypes";
import ChatAvatar, {
	canCorsDownscaleAvatar,
	downscaleImgElementInPlace,
	getDownscaledAvatarUrl,
	hasAvatarLoadFailed,
} from "./ChatAvatar.svelte";
import ChatModal from "./ChatModal.svelte";
import ChatStickerImage from "./ChatStickerImage.svelte";
import ChatUserDetailSkeleton from "./ChatUserDetailSkeleton.svelte";
import {
	fetchUserDetailMessages,
	fetchUserDetailProfile,
	fetchUserDetailTracks,
	isExternalMatrixIdentity,
	isLocalMatrixAccountKey,
	readStoredWalineToken,
	resolveExternalOrigin,
	resolveOriginalAvatarTarget,
	sanitizeChatUrl,
	saveMemberBadges,
	stripSiteSuffix,
	userDetailCache,
} from "./chatClient";
import { openChatAvatarLightbox } from "./chatLightbox";
import { resolveReactionDisplay } from "./chatReactions";
import type {
	ChatCustomBadge,
	ChatMessageRecord,
	ChatOnlineMember,
	ChatSessionUser,
	ChatUserDetailProfile,
	ChatUserDetailSeed,
	ChatUserRecentMessage,
	ChatUserRequestedTrackItem,
	ChatUserTopArtistItem,
	ChatUserTopTrackItem,
	MusicHistoryLogEntry,
	PlaylistSummary,
} from "./chatTypes";
import type { ChatMusicTrack } from "./musicTypes";
import { formatPlatformLabel } from "./playlistClient";
import {
	buildStickerLookup,
	formatChatReplyPreview,
	getChatAttachmentKind,
	getChatAttachmentLabel,
	getChatReplyAttachmentKind,
	loadStickerPacks,
	resolveExternalOrLocalSticker,
	type StickerItem,
} from "./stickerLoader";

interface Props {
	open: boolean;
	seed: ChatUserDetailSeed | null;
	roomId: string;
	interconnectRoomName?: string;
	chatServerUrl: string;
	currentUser: ChatSessionUser | null;
	onlineMembers: ChatOnlineMember[];
	messages: ChatMessageRecord[];
	musicHistoryLogs?: MusicHistoryLogEntry[];
	interconnectSites?: InterconnectSite[];
	stickerMap?: Map<string, StickerItem>;
	walineToken?: string;
	onClose: () => void;
	onMention: (name: string, userKey?: string) => void;
	onEditSelf: () => void;
	onEnqueueTrack?: (track: ChatMusicTrack, anchor?: HTMLElement) => void;
	onOpenPlaylist?: (
		playlistId: string,
		summary?: Partial<PlaylistSummary>,
	) => void;
	onJumpToMessage?: (msgUid: string) => void;
	onUpdateMemberBadges?: (
		targetUserKey: string,
		badges: ChatCustomBadge[],
	) => Promise<boolean> | boolean;
	onToast?: (
		message: string,
		tone?: "default" | "error" | "success" | "share",
	) => void;
}

const TRACK_PAGE_SIZE = 50;
const MESSAGE_PAGE_SIZE = 20;

const {
	open,
	seed,
	roomId,
	interconnectRoomName = "互联聊天室",
	chatServerUrl,
	currentUser = null,
	onlineMembers = [],
	messages = [],
	musicHistoryLogs = [],
	interconnectSites = [],
	stickerMap: propStickerMap,
	walineToken,
	onClose,
	onMention,
	onEditSelf,
	onEnqueueTrack,
	onOpenPlaylist,
	onJumpToMessage,
	onUpdateMemberBadges,
	onToast,
}: Props = $props();

let remoteProfile = $state<ChatUserDetailProfile | null>(null);
let remoteTracks = $state<ChatUserRequestedTrackItem[]>([]);
let remoteHasMore = $state(false);
let remoteNextBeforeId = $state(0);
let isLoading = $state(false);
let profileLoadFailed = $state(false);
// 本地消息只覆盖当前窗口。首次加载时预留位置，后台刷新时保留服务器返回过的资料。
const profilePending = $derived(isLoading && !remoteProfile);
let isLoadingMore = $state(false);
let tracksLoadFailed = $state(false);
let localVisibleLimit = $state(TRACK_PAGE_SIZE);
let remoteMessages = $state<ChatUserRecentMessage[]>([]);
let remoteMessagesHasMore = $state(false);
let remoteMessagesNextBeforeTs = $state(0);
let remoteMessagesNextBeforeId = $state(0);
let isLoadingMoreMessages = $state(false);
let messagesLoadFailed = $state(false);
let localMessageVisibleLimit = $state(MESSAGE_PAGE_SIZE);
let trackTab = $state<"recent" | "top">("recent");
let localDetailTab = $state<"messages" | "tracks" | "playlists" | "badges">(
	"messages",
);
let externalDetailTab = $state<"messages" | "tracks" | "badges" | "ai">(
	"messages",
);
let userSwitchedExternalTab = false;
let publicAiInfo = $state<AiAssistantPublicInfo | null>(null);
let publicAiLoading = $state(false);
let publicAiScope: AbortController | null = null;
let publicAiProbing = $state(false);
let publicAiError = $state("");
let resolvedAiIdentity = $state<{ userKey: string; botId: string } | null>(
	null,
);
let isCheckingAiIdentity = $state(false);
const verifiedAiBotId = $derived.by(() => {
	if (!open || !seed) return "";
	const targetKey = seed.userKey ?? "";
	const targetMatrixId = seed.matrixId ?? null;
	if (
		!targetKey ||
		(targetKey.trim().startsWith("matrix:") && targetKey.includes("#"))
	) {
		return "";
	}
	if (resolvedAiIdentity && resolvedAiIdentity.userKey === targetKey) {
		return resolvedAiIdentity.botId;
	}
	const token = (walineToken || readStoredWalineToken()).trim();
	const cached = peekCachedAiAssistantIdentity(chatServerUrl, token);
	if (
		cached?.available &&
		cached.botId &&
		matchesAiAssistantSeed(cached.botId, targetKey, targetMatrixId)
	) {
		return cached.botId;
	}
	return "";
});
const isPendingAiIdentityCheck = $derived(
	Boolean(
		open &&
			seed &&
			!verifiedAiBotId &&
			isCheckingAiIdentity &&
			isLocalMatrixAccountKey(seed.userKey, seed.matrixId),
	),
);
let copiedValue = $state("");
let copyTimer: number | null = null;
let bodyContainerEl: HTMLDivElement | null = $state(null);
let lockedMinHeight = $state(0);
let fallbackStickerMap = $state<Map<string, StickerItem>>(new Map());
const effectiveStickerMap = $derived(
	propStickerMap && propStickerMap.size > 0
		? propStickerMap
		: fallbackStickerMap,
);

$effect(() => {
	if (
		!open ||
		(propStickerMap && propStickerMap.size > 0) ||
		fallbackStickerMap.size > 0
	)
		return;
	let cancelled = false;
	void loadStickerPacks(undefined, chatServerUrl).then((packs) => {
		if (!cancelled && packs.length > 0) {
			fallbackStickerMap = buildStickerLookup(packs);
		}
	});
	return () => {
		cancelled = true;
	};
});

const relayOriginInfo = $derived.by(() => {
	const raw = seed?.userKey || "";
	const match = raw.match(/#relay:([^:#]+):([^#]+)$/i);
	if (!match) return null;
	return {
		siteKey: match[1],
		userId: match[2],
	};
});

function matchesLocalMatrixId(
	u:
		| {
				userKey?: string;
				isAdmin?: boolean;
				matrixId?: string | null;
				matrixUser?: string | null;
		  }
		| null
		| undefined,
	rawMatrixId: string,
): boolean {
	if (
		!u?.userKey ||
		u.userKey.startsWith("matrix:") ||
		u.userKey.startsWith("@")
	) {
		return false;
	}
	if (u.matrixId === rawMatrixId) return true;
	if (u.matrixUser && `@${u.matrixUser}:matrix.lengxiqwq.com` === rawMatrixId) {
		return true;
	}
	if (
		(Boolean(u.isAdmin) || u.userKey === "waline:1") &&
		rawMatrixId === "@lengxiqwq:matrix.lengxiqwq.com"
	) {
		return true;
	}
	return false;
}

const resolvedLocalMember = $derived.by(() => {
	const rawKey = seed?.userKey || "";
	if (!rawKey || (!rawKey.startsWith("matrix:") && !rawKey.startsWith("@"))) {
		return null;
	}
	const bare = rawKey.startsWith("matrix:")
		? rawKey.slice("matrix:".length)
		: rawKey;
	if (!bare || bare.includes("#")) return null;
	const rawMatrixId = bare.startsWith("@") ? bare : `@${bare}`;
	if (matchesLocalMatrixId(currentUser, rawMatrixId)) {
		return currentUser;
	}
	return (
		onlineMembers.find((m) => matchesLocalMatrixId(m, rawMatrixId)) ?? null
	);
});

const effectiveUserKey = $derived(
	remoteProfile?.userKey || resolvedLocalMember?.userKey || seed?.userKey || "",
);

const matrixUserId = $derived.by(() => {
	if (!effectiveUserKey) return "";
	const base = effectiveUserKey.split("#")[0] || effectiveUserKey;
	if (base.startsWith("matrix:")) {
		return base.slice("matrix:".length);
	}
	if (base.startsWith("@") && base.includes(":")) {
		return base;
	}
	return "";
});

const isExternalUser = $derived.by(() => {
	if (matrixUserId) return true;
	if (!effectiveUserKey) return false;
	if (
		remoteProfile &&
		(remoteProfile.authType as string) !== "matrix" &&
		!effectiveUserKey.startsWith("matrix:") &&
		!effectiveUserKey.startsWith("@")
	) {
		return false;
	}
	if (resolvedLocalMember) return false;
	return seed ? isExternalMatrixIdentity(seed) : false;
});

const isSpectator = $derived.by(() => {
	if (!seed?.userKey) return false;
	return (
		seed.userKey.startsWith("spectator") ||
		seed.userKey.startsWith("observer") ||
		seed.userKey.startsWith("spec_") ||
		seed.badge === "旁观" ||
		seed.badge === "历史访客"
	);
});

const isAiAdminMode = $derived(
	Boolean(
		open &&
			currentUser?.isAdmin &&
			verifiedAiBotId &&
			seed &&
			(matrixUserId || isExternalUser),
	),
);

function formatConnectedDuration(ts?: number): string {
	if (!ts) return "刚刚进入";
	const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
	if (diffSec < 60) return `已停留 ${diffSec} 秒`;
	const diffMin = Math.floor(diffSec / 60);
	if (diffMin < 60) return `已在线 ${diffMin} 分钟`;
	const diffHour = Math.floor(diffMin / 60);
	return `已在线 ${diffHour} 小时 ${diffMin % 60} 分钟`;
}

function formatSecondsDuration(sec?: number): string {
	if (!sec || sec < 0) return "0 秒";
	if (sec < 60) return `${sec} 秒`;
	if (sec < 3600) return `${Math.floor(sec / 60)} 分钟 ${sec % 60} 秒`;
	return `${Math.floor(sec / 3600)} 小时 ${Math.floor((sec % 3600) / 60)} 分钟`;
}

function formatFullDate(ts?: number): string {
	if (!ts) return "未知时间";
	const d = new Date(ts);
	const yyyy = d.getFullYear();
	const mm = String(d.getMonth() + 1).padStart(2, "0");
	const dd = String(d.getDate()).padStart(2, "0");
	const hh = String(d.getHours()).padStart(2, "0");
	const min = String(d.getMinutes()).padStart(2, "0");
	return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

// 每条日志代表这个人的一次点歌；日志里的 requestCount 是全站次数。
function aggregateRequestedTracks(
	logs: ChatUserRequestedTrackItem[],
): ChatUserRequestedTrackItem[] {
	const tracks = new Map<string, ChatUserRequestedTrackItem>();
	for (const log of logs) {
		const key = log.track.id;
		const previous = tracks.get(key);
		if (!previous) {
			tracks.set(key, { ...log, requestCount: 1 });
		} else {
			previous.requestCount += 1;
			if (log.requestedAt > previous.requestedAt) {
				previous.track = log.track;
				previous.requestedAt = log.requestedAt;
				previous.logId = log.logId;
			}
		}
	}
	return [...tracks.values()].sort((a, b) => b.requestedAt - a.requestedAt);
}

const fallbackData = $derived.by<{
	profile: ChatUserDetailProfile;
	allTracks: ChatUserRequestedTrackItem[];
	topTracks: ChatUserTopTrackItem[];
	topArtists: ChatUserTopArtistItem[];
	recentMessages: ChatUserRecentMessage[];
} | null>(() => {
	if (!seed) return null;
	if (isSpectator) {
		const isOnline = seed.online !== false;
		const spectatorProfile: ChatUserDetailProfile = {
			userKey: seed.userKey,
			name: seed.name || (isOnline ? "旁观者" : "历史访客"),
			avatar: seed.avatar || "",
			authType: "guest",
			badge: isOnline ? "旁观" : "历史访客",
			badgeType: "tag",
			status: seed.status || (isOnline ? "只读旁观" : "已离线"),
			bio: seed.bio || (isOnline ? "正在只读浏览聊天室" : "曾访问聊天室"),
			location: seed.location || "",
			online: isOnline,
			isFocused: isOnline ? seed.isFocused !== false : false,
			lastSeenAt: seed.disconnectedAt || seed.connectedAt || Date.now(),
		};
		return {
			profile: spectatorProfile,
			allTracks: [],
			topTracks: [],
			topArtists: [],
			recentMessages: [],
		};
	}
	const targetKey = effectiveUserKey || seed.userKey;
	const onlineMatch = onlineMembers.find(
		(m) => m.userKey === targetKey || m.userKey === seed.userKey,
	);
	const isSelf = Boolean(
		currentUser?.userKey &&
			currentUser.userKey === targetKey &&
			!isExternalUser &&
			!matrixUserId &&
			!targetKey.startsWith("matrix:") &&
			!targetKey.startsWith("@"),
	);
	const selfUser = isSelf ? currentUser : null;
	const userMessages = messages.filter(
		(m) =>
			m.kind === "user" &&
			(m.userKey === targetKey || m.userKey === seed.userKey),
	);
	const latestMsg = userMessages[userMessages.length - 1];

	const authType: "waline" | "guest" =
		onlineMatch?.authType ??
		selfUser?.authType ??
		(targetKey.startsWith("waline:") ? "waline" : (seed.authType ?? "guest"));
	const isAdmin = Boolean(
		onlineMatch?.isAdmin ??
			selfUser?.isAdmin ??
			seed.isAdmin ??
			latestMsg?.isAdmin,
	);
	const badge = isAdmin
		? "站长"
		: seed.badge ||
			onlineMatch?.badge ||
			(authType === "waline" ? "认证" : "访客");
	const badgeType = isAdmin
		? "host"
		: seed.badgeType ||
			onlineMatch?.badgeType ||
			(authType === "waline" ? "accent" : "tag");

	const userLogs = musicHistoryLogs.filter(
		(l) => l.requesterKey === targetKey || l.requesterKey === seed.userKey,
	);
	const allTracks = aggregateRequestedTracks(
		userLogs.map((log) => ({
			logId: log.id,
			track: log.track,
			requestedAt: log.requestedAt,
			requestCount: 1,
		})),
	);

	const topMap = new Map<string, ChatUserTopTrackItem>();
	const artistMap = new Map<string, number>();
	for (const log of userLogs) {
		const prev = topMap.get(log.track.id);
		if (prev) {
			prev.requestCount += 1;
			if (log.requestedAt > prev.lastRequestedAt) {
				prev.lastRequestedAt = log.requestedAt;
			}
		} else {
			topMap.set(log.track.id, {
				track: log.track,
				requestCount: 1,
				lastRequestedAt: log.requestedAt,
			});
		}
		const artist = (log.track.artist || "").trim();
		if (artist && artist !== "未知歌手") {
			artistMap.set(artist, (artistMap.get(artist) ?? 0) + 1);
		}
	}

	const topTracks = Array.from(topMap.values())
		.sort(
			(a, b) =>
				b.requestCount - a.requestCount ||
				b.lastRequestedAt - a.lastRequestedAt,
		)
		.slice(0, 50);

	const topArtists = Array.from(artistMap.entries())
		.sort((a, b) => b[1] - a[1])
		.slice(0, 3)
		.map(([artist, count]) => ({ artist, count }));

	const recentMessages = [...userMessages].reverse().map(toRecentMessage);

	return {
		profile: {
			userKey: targetKey,
			authType,
			name:
				onlineMatch?.name ||
				selfUser?.name ||
				seed.name ||
				latestMsg?.name ||
				"房友",
			avatar:
				onlineMatch?.avatar ||
				selfUser?.avatar ||
				seed.avatar ||
				latestMsg?.avatar ||
				"",
			url:
				onlineMatch?.url || selfUser?.url || seed.url || latestMsg?.url || "",
			badge,
			badgeType,
			customBadges:
				onlineMatch?.customBadges ??
				selfUser?.customBadges ??
				seed.customBadges ??
				latestMsg?.customBadges ??
				[],
			isAdmin,
			online: Boolean(onlineMatch ?? seed.online),
			isFocused: onlineMatch
				? onlineMatch.isFocused !== false
				: seed.isFocused !== false,
			presenceMode: onlineMatch?.presenceMode ?? seed.presenceMode,
			status: cleanCustomStatus(
				onlineMatch?.status || selfUser?.status || seed.status,
			),
			bio: onlineMatch?.bio ?? selfUser?.bio ?? seed.bio ?? "",
			location:
				onlineMatch?.location ?? selfUser?.location ?? seed.location ?? "",
			firstSeenAt: userMessages[0]?.createdAt || 0,
			lastSeenAt: onlineMatch ? Date.now() : latestMsg?.createdAt || 0,
			matrixUser:
				onlineMatch?.matrixUser ||
				selfUser?.matrixUser ||
				seed.matrixUser ||
				(isAdmin ? "lengxiqwq" : null),
			matrixId:
				onlineMatch?.matrixId ||
				selfUser?.matrixId ||
				seed.matrixId ||
				(isAdmin ? "@lengxiqwq:matrix.lengxiqwq.com" : null),
			matrixServer:
				onlineMatch?.matrixServer ||
				selfUser?.matrixServer ||
				seed.matrixServer ||
				"matrix.lengxiqwq.com",
			stats: {
				messageCount: userMessages.length,
				songRequestCount: userLogs.length,
			},
			recentTracks: allTracks.slice(0, TRACK_PAGE_SIZE),
			tracksHasMore: allTracks.length > TRACK_PAGE_SIZE,
			tracksNextBeforeId: 0,
			topTracks,
			topArtists,
			recentMessages,
			playlists: [],
		},
		allTracks,
		topTracks,
		topArtists,
		recentMessages,
	};
});

const profile = $derived(remoteProfile ?? fallbackData?.profile ?? null);

const selfSite = $derived(
	interconnectSites.find((s) => s.isSelf) ||
		defaultInterconnectSites.find((s) => s.isSelf),
);

const localMatrixInfo = $derived.by<{
	username: string;
	matrixId: string;
	server: string;
} | null>(() => {
	if (isExternalUser || matrixUserId || isSpectator) return null;

	const targetKey = profile?.userKey || seed?.userKey || "";
	if (!targetKey || (roomId !== "interconnect" && roomId !== "chat")) {
		return null;
	}

	const pMatrixId = remoteProfile?.matrixId || profile?.matrixId;
	const pMatrixUser = remoteProfile?.matrixUser || profile?.matrixUser;
	const pMatrixServer = remoteProfile?.matrixServer || profile?.matrixServer;

	const onlineMatch = onlineMembers.find((m) => m.userKey === targetKey);
	const omMatrixId = onlineMatch?.matrixId;
	const omMatrixUser = onlineMatch?.matrixUser;
	const omMatrixServer = onlineMatch?.matrixServer;

	const sMatrixId = seed?.matrixId;
	const sMatrixUser = seed?.matrixUser;
	const sMatrixServer = seed?.matrixServer;

	const isAdmin = Boolean(
		profile?.isAdmin ||
			seed?.isAdmin ||
			onlineMatch?.isAdmin ||
			(currentUser?.isAdmin && currentUser?.userKey === targetKey) ||
			targetKey === "waline:1",
	);

	let matrixId = pMatrixId || omMatrixId || sMatrixId || "";
	let username = pMatrixUser || omMatrixUser || sMatrixUser || "";
	let server = pMatrixServer || omMatrixServer || sMatrixServer || "";

	if (isAdmin) {
		if (!username) username = "lengxiqwq";
		if (!server) server = "matrix.lengxiqwq.com";
		if (!matrixId) matrixId = `@${username}:${server}`;
	} else {
		if (!server) {
			if (matrixId?.includes(":")) {
				server = matrixId.split(":")[1] || "matrix.lengxiqwq.com";
			} else {
				server = "matrix.lengxiqwq.com";
			}
		}
		if (!matrixId && username) {
			matrixId = `@${username}:${server}`;
		}
	}

	if (!username && matrixId) {
		username = matrixId.split(":")[0].replace(/^@/, "");
	}
	if (!server && matrixId?.includes(":")) {
		server = matrixId.split(":")[1] || "matrix.lengxiqwq.com";
	}

	if (!username && !matrixId) {
		if (isLoading && roomId === "interconnect") {
			return {
				username: "同步中...",
				matrixId: "",
				server: "matrix.lengxiqwq.com",
			};
		}
		return null;
	}

	return {
		username: username || "待分配",
		matrixId:
			matrixId ||
			(username ? `@${username}:${server || "matrix.lengxiqwq.com"}` : ""),
		server: server || "matrix.lengxiqwq.com",
	};
});

let managedBadges = $state<ChatCustomBadge[]>([]);
let isSavingBadges = $state(false);
let badgeSaveNotice = $state("");
let managedInitUserKey = "";
let managedSyncedRemote = false;
let managedDirty = false;
let badgeNoticeTimer: number | null = null;

const badgeTargetUserKey = $derived(profile?.userKey || seed?.userKey || "");

$effect(() => {
	if (!open) {
		managedInitUserKey = "";
		managedSyncedRemote = false;
		managedDirty = false;
		badgeSaveNotice = "";
		return;
	}
	if (!badgeTargetUserKey) return;
	const sourceBadges =
		remoteProfile?.customBadges ??
		profile?.customBadges ??
		seed?.customBadges ??
		[];
	if (managedInitUserKey !== badgeTargetUserKey) {
		managedInitUserKey = badgeTargetUserKey;
		managedSyncedRemote = Boolean(remoteProfile);
		managedDirty = false;
		managedBadges = sourceBadges.map((b) => ({ ...b }));
		badgeSaveNotice = "";
	} else if (remoteProfile && !managedSyncedRemote && !managedDirty) {
		managedSyncedRemote = true;
		managedBadges = (remoteProfile.customBadges || []).map((b) => ({ ...b }));
	}
});

const effectiveCustomBadges = $derived.by<ChatCustomBadge[]>(() => {
	return profile?.customBadges ?? [];
});

async function handleSaveBadges() {
	if (!badgeTargetUserKey || !currentUser?.isAdmin) {
		return;
	}
	const sanitized: ChatCustomBadge[] = managedBadges
		.map((b) => ({
			text: (b.text || "").trim().slice(0, 20),
			color:
				b.color === "gold" || b.color === "site" ? b.color : ("gray" as const),
		}))
		.filter((b) => Boolean(b.text))
		.slice(0, 3);

	isSavingBadges = true;
	badgeSaveNotice = "";
	try {
		let ok = false;
		if (onUpdateMemberBadges) {
			ok = await onUpdateMemberBadges(badgeTargetUserKey, sanitized);
		} else {
			const token = readStoredWalineToken();
			ok = await saveMemberBadges(
				chatServerUrl,
				roomId,
				badgeTargetUserKey,
				sanitized,
				token,
			);
		}
		if (ok) {
			if (remoteProfile) {
				remoteProfile = {
					...remoteProfile,
					customBadges: sanitized,
				};
			}
			userDetailCache.delete(`${roomId}:${badgeTargetUserKey}`);
			managedDirty = false;
			managedBadges = sanitized.map((b) => ({ ...b }));
			badgeSaveNotice = "头衔已更新";
			if (badgeNoticeTimer !== null) window.clearTimeout(badgeNoticeTimer);
			badgeNoticeTimer = window.setTimeout(() => {
				if (badgeSaveNotice === "头衔已更新") {
					badgeSaveNotice = "";
				}
				badgeNoticeTimer = null;
			}, 3000);
		} else {
			badgeSaveNotice = "保存失败，请重试";
		}
	} catch {
		badgeSaveNotice = "网络异常，保存失败";
	} finally {
		isSavingBadges = false;
	}
}

onDestroy(() => {
	if (badgeNoticeTimer !== null) {
		window.clearTimeout(badgeNoticeTimer);
		badgeNoticeTimer = null;
	}
	if (copyTimer !== null) {
		window.clearTimeout(copyTimer);
		copyTimer = null;
	}
});

async function copyTextValue(value: string) {
	if (!value || typeof navigator === "undefined" || !navigator.clipboard)
		return;
	try {
		await navigator.clipboard.writeText(value);
		copiedValue = value;
		if (copyTimer !== null) window.clearTimeout(copyTimer);
		copyTimer = window.setTimeout(() => {
			copiedValue = "";
			copyTimer = null;
		}, 1800);
	} catch {
		// Ignore clipboard permission errors
	}
}

function handleAddBadge() {
	if (managedBadges.length >= 3) return;
	managedDirty = true;
	managedBadges = [...managedBadges, { text: "", color: "gold" }];
}

function handleRemoveBadge(index: number) {
	managedDirty = true;
	managedBadges = managedBadges.filter((_, i) => i !== index);
}

const isSelf = $derived(
	Boolean(
		currentUser &&
			profile &&
			currentUser.userKey === profile.userKey &&
			!isExternalUser &&
			!matrixUserId &&
			!profile.userKey.startsWith("matrix:") &&
			!profile.userKey.startsWith("@"),
	),
);
const displayedTracks = $derived.by<ChatUserRequestedTrackItem[]>(() => {
	if (remoteProfile)
		return aggregateRequestedTracks(remoteTracks).slice(0, localVisibleLimit);
	return (fallbackData?.allTracks ?? []).slice(0, localVisibleLimit);
});
const topTracks = $derived.by<ChatUserTopTrackItem[]>(() => {
	if (remoteProfile) {
		if (
			remoteHasMore &&
			remoteProfile.topTracks &&
			remoteProfile.topTracks.length > 0
		) {
			return remoteProfile.topTracks;
		}
		return aggregateRequestedTracks(remoteTracks)
			.map((item) => ({
				track: item.track,
				requestCount: item.requestCount,
				lastRequestedAt: item.requestedAt,
			}))
			.sort(
				(a, b) =>
					b.requestCount - a.requestCount ||
					b.lastRequestedAt - a.lastRequestedAt,
			)
			.slice(0, 50);
	}
	return fallbackData?.topTracks ?? [];
});
const topArtists = $derived.by<ChatUserTopArtistItem[]>(() => {
	if (remoteProfile?.topArtists) return remoteProfile.topArtists;
	return fallbackData?.topArtists ?? [];
});
const displayedMessages = $derived.by<ChatUserRecentMessage[]>(() => {
	if (remoteProfile) {
		return remoteMessages;
	}
	return (fallbackData?.recentMessages ?? []).slice(
		0,
		localMessageVisibleLimit,
	);
});
const hasMoreMessages = $derived.by<boolean>(() => {
	if (remoteProfile) return remoteMessagesHasMore;
	return (fallbackData?.recentMessages.length ?? 0) > localMessageVisibleLimit;
});
const hasMoreTracks = $derived.by<boolean>(() => {
	if (trackTab !== "recent") return false;
	if (remoteProfile)
		return (
			remoteHasMore ||
			aggregateRequestedTracks(remoteTracks).length > localVisibleLimit
		);
	return (fallbackData?.allTracks.length ?? 0) > localVisibleLimit;
});
const totalSongCount = $derived.by<number>(() => {
	if (!profile) return 0;
	if (typeof remoteProfile?.stats?.distinctTrackCount === "number") {
		return remoteProfile.stats.distinctTrackCount;
	}
	return remoteProfile
		? aggregateRequestedTracks(remoteTracks).length
		: (fallbackData?.allTracks.length ?? 0);
});

const externalUserMessages = $derived.by(() => {
	if (!seed?.userKey) return [];
	return messages.filter(
		(m) => m.kind === "user" && m.userKey === seed.userKey,
	);
});
const externalTotalMessageCount = $derived(
	remoteProfile?.stats?.messageCount ?? externalUserMessages.length,
);
const externalSongRequestCount = $derived(
	remoteProfile?.stats?.songRequestCount ?? displayedTracks.length,
);
const externalHasMessages = $derived(
	externalTotalMessageCount > 0 || displayedMessages.length > 0,
);
const externalHasTracks = $derived(
	externalSongRequestCount > 0 || displayedTracks.length > 0,
);
const externalTracksDisabled = $derived(!profilePending && !externalHasTracks);
const externalMessagesDisabled = $derived(
	!profilePending &&
		!externalHasMessages &&
		(Boolean(verifiedAiBotId) || externalHasTracks),
);

const localHasMessages = $derived(
	Boolean(
		profile && (profile.stats.messageCount > 0 || displayedMessages.length > 0),
	),
);
const localHasTracks = $derived(
	totalSongCount > 0 || displayedTracks.length > 0,
);
const localHasPlaylists = $derived(
	Boolean(profile && profile.playlists.length > 0),
);
const localTracksDisabled = $derived(!profilePending && !localHasTracks);
const localPlaylistsDisabled = $derived(!profilePending && !localHasPlaylists);
const localMessagesDisabled = $derived(
	!profilePending && !localHasMessages && (localHasTracks || localHasPlaylists),
);

// 数据加载完成后，若当前停留的标签页无内容且存在可用内容页，自动切换至可用标签页。
$effect(() => {
	if (!open || profilePending || isAiAdminMode || isSpectator) return;
	if (matrixUserId || isExternalUser) {
		if (externalDetailTab === "messages" && externalMessagesDisabled) {
			externalDetailTab = verifiedAiBotId ? "ai" : "tracks";
		} else if (externalDetailTab === "tracks" && externalTracksDisabled) {
			externalDetailTab = verifiedAiBotId ? "ai" : "messages";
		}
		return;
	}
	if (!profile) return;
	if (localDetailTab === "messages" && localMessagesDisabled) {
		localDetailTab = localHasTracks ? "tracks" : "playlists";
	} else if (localDetailTab === "tracks" && localTracksDisabled) {
		localDetailTab =
			localHasMessages || !localHasPlaylists ? "messages" : "playlists";
	} else if (localDetailTab === "playlists" && localPlaylistsDisabled) {
		localDetailTab =
			localHasMessages || !localHasTracks ? "messages" : "tracks";
	}
});

// 查看矩阵成员时预检是否为本站 AI 助手：站长切入工作台，普通成员展示公开额度与能力说明。
$effect.pre(() => {
	const targetKey = seed?.userKey ?? "";
	const targetMatrixId = seed?.matrixId ?? null;
	const isActive = open && Boolean(targetKey);
	const isRelay =
		targetKey.trim().startsWith("matrix:") && targetKey.includes("#");
	const hasMatrix =
		targetKey.trim().startsWith("matrix:") ||
		targetKey.trim().startsWith("@") ||
		Boolean(targetMatrixId?.trim());

	if (!isActive || isRelay || !hasMatrix) {
		isCheckingAiIdentity = false;
		return;
	}

	const controller = new AbortController();
	const token = (walineToken || readStoredWalineToken()).trim();
	const cached = peekCachedAiAssistantIdentity(chatServerUrl, token);
	isCheckingAiIdentity = !cached;

	void (async () => {
		try {
			const identity = await getCachedAiAssistantIdentity(
				chatServerUrl,
				token,
				controller.signal,
			);
			if (controller.signal.aborted) return;
			const matched = Boolean(
				identity.available &&
					identity.botId &&
					matchesAiAssistantSeed(identity.botId, targetKey, targetMatrixId),
			);
			resolvedAiIdentity = {
				userKey: targetKey,
				botId: matched ? identity.botId : "",
			};
		} catch {
			// 非 AI 账号或未启用管理接口时静默回退标准名片
		} finally {
			if (!controller.signal.aborted) {
				isCheckingAiIdentity = false;
			}
		}
	})();

	return () => {
		controller.abort();
	};
});

// 普通用户查看 AI 成员名片时拉取脱敏后的公开额度与能力列表。
$effect.pre(() => {
	const active = open && Boolean(verifiedAiBotId) && !isAiAdminMode;
	const botId = verifiedAiBotId;
	const serverUrl = chatServerUrl;
	publicAiScope = null;
	publicAiProbing = false;
	if (!active || !botId) {
		publicAiLoading = false;
		publicAiError = "";
		return;
	}

	if (!userSwitchedExternalTab) {
		externalDetailTab = "ai";
	}

	const controller = new AbortController();
	publicAiScope = controller;
	if (untrack(() => publicAiInfo?.botId) !== botId) publicAiInfo = null;
	publicAiLoading = true;
	publicAiError = "";

	void (async () => {
		try {
			const info = await getAiAssistantPublicInfo(
				serverUrl,
				botId,
				controller.signal,
			);
			if (controller.signal.aborted) return;
			publicAiInfo = info;
		} catch (err) {
			if (controller.signal.aborted) return;
			publicAiError =
				err instanceof Error && err.message
					? err.message
					: "AI 公开信息加载失败";
		} finally {
			if (!controller.signal.aborted) {
				publicAiLoading = false;
			}
		}
	})();

	return () => {
		controller.abort();
	};
});

async function runPublicQuotaProbe() {
	const scope = publicAiScope;
	if (publicAiProbing || !verifiedAiBotId || !scope) return;
	publicAiProbing = true;
	publicAiError = "";
	try {
		const res = await probeAiAssistantPublicQuota(chatServerUrl);
		if (scope.signal.aborted || res.info.botId !== verifiedAiBotId) return;
		publicAiInfo = res.info;
		onToast?.(
			res.cached ? "已刷新最近一次额度快照" : "实时额度检测完成",
			"success",
		);
	} catch (err) {
		if (scope.signal.aborted) return;
		const msg =
			err instanceof Error && err.message ? err.message : "额度检测失败";
		publicAiError = msg;
		onToast?.(msg, "error");
	} finally {
		if (!scope.signal.aborted) publicAiProbing = false;
	}
}

function formatPublicCompactCount(value: number | null | undefined): string {
	if (value === null || value === undefined || !Number.isFinite(value)) {
		return "—";
	}
	if (value >= 10_000) return `${(value / 1000).toFixed(1)}k`;
	return new Intl.NumberFormat("zh-CN").format(value);
}

function formatPublicMetricCompact(metric: AiAssistantUsageMetric): string {
	const used = formatPublicCompactCount(metric.used);
	if (metric.limit === null || metric.limit === undefined) {
		return used;
	}
	return `${used} / ${formatPublicCompactCount(metric.limit)}`;
}

function computePublicMetricPercent(metric: AiAssistantUsageMetric): number {
	if (typeof metric.percent === "number" && Number.isFinite(metric.percent)) {
		return Math.min(100, Math.max(0, metric.percent));
	}
	if (
		typeof metric.used === "number" &&
		typeof metric.limit === "number" &&
		metric.limit > 0
	) {
		return Math.min(
			100,
			Math.max(0, Math.round((metric.used / metric.limit) * 100)),
		);
	}
	return 0;
}

$effect.pre(() => {
	const currentOpen = open;
	const targetUserKey = seed?.userKey ?? "";
	const targetRoom = roomId === "assistant" ? "interconnect" : roomId;
	const targetServerUrl = chatServerUrl;
	const externalSkip = untrack(
		() =>
			isSpectator ||
			targetUserKey.startsWith("name:") ||
			targetUserKey === "system:fallback",
	);

	localVisibleLimit = TRACK_PAGE_SIZE;
	remoteTracks = [];
	remoteHasMore = false;
	remoteNextBeforeId = 0;
	isLoadingMore = false;
	tracksLoadFailed = false;
	remoteMessages = [];
	remoteMessagesHasMore = false;
	remoteMessagesNextBeforeTs = 0;
	remoteMessagesNextBeforeId = 0;
	isLoadingMoreMessages = false;
	messagesLoadFailed = false;
	localMessageVisibleLimit = MESSAGE_PAGE_SIZE;
	trackTab = "recent";
	localDetailTab = "messages";
	userSwitchedExternalTab = false;
	externalDetailTab = untrack(() =>
		verifiedAiBotId && !isAiAdminMode ? "ai" : "messages",
	);
	copiedValue = "";
	lockedMinHeight = 0;
	profileLoadFailed = false;

	if (!currentOpen || !targetUserKey) {
		remoteProfile = null;
		isLoading = false;
		return;
	}

	remoteProfile = null;
	if (externalSkip) {
		isLoading = false;
		return;
	}

	const detailCacheKey = `${targetRoom}:${targetUserKey}`;
	const cachedEntry = userDetailCache.get(detailCacheKey);

	if (cachedEntry) {
		const cachedUserKey = cachedEntry.profile.userKey || targetUserKey;
		const liveOnline = untrack(() =>
			onlineMembers.find(
				(m) => m.userKey === cachedUserKey || m.userKey === targetUserKey,
			),
		);
		const seedOnline = untrack(() => seed?.online);
		const seedPresence = untrack(() => seed?.presenceMode);
		const isWaline =
			cachedUserKey.startsWith("waline:") ||
			targetUserKey.startsWith("waline:");
		const mergedProfile: ChatUserDetailProfile = {
			...cachedEntry.profile,
			authType: isWaline ? "waline" : cachedEntry.profile.authType,
			badge:
				isWaline && cachedEntry.profile.badge === "访客"
					? "认证"
					: cachedEntry.profile.badge || (isWaline ? "认证" : "访客"),
			badgeType:
				isWaline && cachedEntry.profile.badgeType === "tag"
					? "accent"
					: cachedEntry.profile.badgeType || (isWaline ? "accent" : "tag"),
			name: liveOnline?.name || cachedEntry.profile.name,
			avatar: liveOnline?.avatar || cachedEntry.profile.avatar,
			url: liveOnline?.url ?? cachedEntry.profile.url,
			status: cleanCustomStatus(
				liveOnline?.status || cachedEntry.profile.status,
			),
			bio: liveOnline?.bio ?? cachedEntry.profile.bio,
			location: liveOnline?.location ?? cachedEntry.profile.location,
			online: Boolean(liveOnline ?? seedOnline),
			isFocused: liveOnline
				? liveOnline.isFocused !== false
				: cachedEntry.profile.isFocused,
			presenceMode:
				liveOnline?.presenceMode ??
				cachedEntry.profile.presenceMode ??
				seedPresence,
		};
		remoteProfile = mergedProfile;
		remoteTracks = mergedProfile.recentTracks ?? [];
		remoteHasMore = Boolean(mergedProfile.tracksHasMore);
		remoteNextBeforeId = Number(mergedProfile.tracksNextBeforeId || 0);
		remoteMessages = mergedProfile.recentMessages ?? [];
		remoteMessagesHasMore = Boolean(mergedProfile.messagesHasMore);
		remoteMessagesNextBeforeTs = Number(
			mergedProfile.messagesNextBeforeTs || 0,
		);
		remoteMessagesNextBeforeId = Number(
			mergedProfile.messagesNextBeforeId || 0,
		);
	}

	let cancelled = false;
	isLoading = true;
	void fetchUserDetailProfile(
		targetServerUrl,
		targetRoom,
		targetUserKey,
		TRACK_PAGE_SIZE,
		readStoredWalineToken(),
		MESSAGE_PAGE_SIZE,
	).then((res) => {
		if (cancelled) return;
		isLoading = false;
		profileLoadFailed = !res;
		if (res) {
			const cacheEntry = {
				profile: res,
				fetchedAt: Date.now(),
			};
			userDetailCache.set(detailCacheKey, cacheEntry);
			if (res.userKey && res.userKey !== targetUserKey) {
				userDetailCache.set(`${targetRoom}:${res.userKey}`, cacheEntry);
			}
			remoteProfile = res;
			remoteTracks = res.recentTracks ?? [];
			remoteHasMore = Boolean(res.tracksHasMore);
			remoteNextBeforeId = Number(res.tracksNextBeforeId || 0);
			remoteMessages = res.recentMessages ?? [];
			remoteMessagesHasMore = Boolean(res.messagesHasMore);
			remoteMessagesNextBeforeTs = Number(res.messagesNextBeforeTs || 0);
			remoteMessagesNextBeforeId = Number(res.messagesNextBeforeId || 0);
		}
	});
	return () => {
		cancelled = true;
	};
});

async function loadMoreTracks() {
	if (
		isLoading ||
		isLoadingMore ||
		!(remoteProfile ? remoteHasMore || hasMoreTracks : hasMoreTracks) ||
		!seed?.userKey
	) {
		return;
	}
	if (!remoteProfile || !remoteHasMore) {
		localVisibleLimit += TRACK_PAGE_SIZE;
		return;
	}
	if (remoteNextBeforeId <= 0) {
		tracksLoadFailed = true;
		return;
	}
	const targetKey = seed.userKey;
	const queryKey = remoteProfile?.userKey || targetKey;
	const rawRoom = roomId;
	const targetRoom = rawRoom === "assistant" ? "interconnect" : rawRoom;
	const targetProfile = remoteProfile;
	tracksLoadFailed = false;
	isLoadingMore = true;
	try {
		const page = await fetchUserDetailTracks(
			chatServerUrl,
			targetRoom,
			queryKey,
			remoteNextBeforeId,
			TRACK_PAGE_SIZE,
		);
		if (
			!open ||
			seed?.userKey !== targetKey ||
			roomId !== rawRoom ||
			remoteProfile !== targetProfile
		)
			return;
		if (
			!page ||
			(page.hasMore &&
				(page.nextBeforeId <= 0 || page.nextBeforeId >= remoteNextBeforeId))
		) {
			tracksLoadFailed = true;
			return;
		}
		const seenLogIds = new Set(
			remoteTracks
				.map((item) => item.logId)
				.filter((id): id is number => typeof id === "number" && id > 0),
		);
		const appended = page.items.filter(
			(item) => !item.logId || !seenLogIds.has(item.logId),
		);
		remoteTracks = [...remoteTracks, ...appended];
		remoteHasMore = page.hasMore && page.nextBeforeId > 0;
		remoteNextBeforeId = page.nextBeforeId;
	} finally {
		if (
			seed?.userKey === targetKey &&
			roomId === rawRoom &&
			remoteProfile === targetProfile
		) {
			isLoadingMore = false;
		}
	}
}

// 读取全部分页后才能统计每首歌的真实个人次数。
$effect(() => {
	if (
		open &&
		remoteProfile &&
		remoteHasMore &&
		!isLoading &&
		!isLoadingMore &&
		!tracksLoadFailed
	) {
		void loadMoreTracks();
	}
});

function handleSwitchTrackTab(nextTab: "recent" | "top") {
	if (nextTab === trackTab) return;
	const cardEl = bodyContainerEl?.closest(
		".chat-dialog-card",
	) as HTMLElement | null;
	if (cardEl) {
		const currentHeight = Math.round(cardEl.getBoundingClientRect().height);
		if (currentHeight > lockedMinHeight) {
			lockedMinHeight = currentHeight;
		}
	}
	trackTab = nextTab;
}

async function loadMoreMessages() {
	if (
		isLoading ||
		isLoadingMoreMessages ||
		!hasMoreMessages ||
		!seed?.userKey
	) {
		return;
	}
	if (!remoteProfile || !remoteMessagesHasMore) {
		localMessageVisibleLimit += MESSAGE_PAGE_SIZE;
		return;
	}
	if (remoteMessagesNextBeforeTs <= 0) {
		messagesLoadFailed = true;
		return;
	}
	const targetKey = seed.userKey;
	const queryKey = remoteProfile?.userKey || targetKey;
	const targetRoom = roomId;
	const targetProfile = remoteProfile;
	messagesLoadFailed = false;
	isLoadingMoreMessages = true;
	try {
		const page = await fetchUserDetailMessages(
			chatServerUrl,
			roomId,
			queryKey,
			remoteMessagesNextBeforeTs,
			remoteMessagesNextBeforeId,
			MESSAGE_PAGE_SIZE,
		);
		if (
			!open ||
			seed?.userKey !== targetKey ||
			roomId !== targetRoom ||
			remoteProfile !== targetProfile
		)
			return;
		if (!page) {
			messagesLoadFailed = true;
			return;
		}
		const seenUids = new Set(remoteMessages.map((item) => item.msgUid));
		const appended = page.items.filter(
			(item) => item.msgUid && !seenUids.has(item.msgUid),
		);
		remoteMessages = [...remoteMessages, ...appended];
		remoteMessagesHasMore =
			page.hasMore && page.nextBeforeTs > 0 && appended.length > 0;
		remoteMessagesNextBeforeTs = page.nextBeforeTs;
		remoteMessagesNextBeforeId = page.nextBeforeId;
	} finally {
		if (
			seed?.userKey === targetKey &&
			roomId === targetRoom &&
			remoteProfile === targetProfile
		) {
			isLoadingMoreMessages = false;
		}
	}
}

function handleScrollNearBottom(el: HTMLElement) {
	if (el.scrollHeight - el.scrollTop - el.clientHeight >= 180) return;
	if (localDetailTab === "messages") {
		if (hasMoreMessages && !isLoadingMoreMessages && !messagesLoadFailed) {
			void loadMoreMessages();
		}
		return;
	}
	if (
		localDetailTab === "tracks" &&
		trackTab === "recent" &&
		hasMoreTracks &&
		!isLoadingMore &&
		!tracksLoadFailed
	) {
		void loadMoreTracks();
	}
}

function handleExternalScrollNearBottom(el: HTMLElement) {
	if (externalDetailTab === "tracks") {
		if (!hasMoreTracks || isLoadingMore || tracksLoadFailed) return;
		if (el.scrollHeight - el.scrollTop - el.clientHeight < 180) {
			void loadMoreTracks();
		}
		return;
	}
	if (
		externalDetailTab !== "messages" ||
		!hasMoreMessages ||
		isLoadingMoreMessages ||
		messagesLoadFailed
	)
		return;
	if (el.scrollHeight - el.scrollTop - el.clientHeight < 180) {
		void loadMoreMessages();
	}
}

function formatJoinTime(ts: number): string {
	if (!ts) return "近期来访";
	const d = new Date(ts);
	const yyyy = d.getFullYear();
	const mm = String(d.getMonth() + 1).padStart(2, "0");
	const dd = String(d.getDate()).padStart(2, "0");
	return `${yyyy}-${mm}-${dd}`;
}

function cleanCustomStatus(status?: string | null): string {
	const trimmed = (status ?? "").trim();
	return trimmed === "在线" ? "" : trimmed;
}

function formatLastSeen(ts: number): string {
	if (!ts) return "离线";
	const diff = Date.now() - ts;
	if (diff < 60_000) return "刚刚活跃";
	if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前活跃`;
	if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前活跃`;
	const d = new Date(ts);
	return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} 活跃`;
}

function formatActiveStat(online: boolean, ts: number): string {
	if (online) return "在线中";
	if (!ts) return "离线";
	const diff = Date.now() - ts;
	if (diff < 60_000) return "刚刚";
	if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
	if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
	const d = new Date(ts);
	return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function formatTrackTime(ts: number): string {
	if (!ts) return "";
	const d = new Date(ts);
	const now = new Date();
	const hh = String(d.getHours()).padStart(2, "0");
	const min = String(d.getMinutes()).padStart(2, "0");
	const mm = String(d.getMonth() + 1).padStart(2, "0");
	const dd = String(d.getDate()).padStart(2, "0");
	if (d.toDateString() === now.toDateString()) {
		return `今天 ${hh}:${min}`;
	}
	if (d.getFullYear() === now.getFullYear()) {
		return `${mm}-${dd} ${hh}:${min}`;
	}
	return `${d.getFullYear()}-${mm}-${dd}`;
}

function toRecentMessage(message: ChatMessageRecord): ChatUserRecentMessage {
	return {
		msgUid: message.msgUid,
		content: message.content,
		attachmentKind: getChatAttachmentKind(message.attachments),
		attachmentLabel: getChatAttachmentLabel(
			message.attachments,
			effectiveStickerMap,
		),
		hasImage: Boolean(message.attachments?.length),
		createdAt: message.createdAt,
	};
}

const loadedAttachmentKinds = $derived(
	new Map(
		messages
			.filter((message) => message.attachments?.length)
			.map(
				(message) =>
					[message.msgUid, getChatAttachmentKind(message.attachments)] as const,
			),
	),
);

const loadedAttachmentLabels = $derived(
	new Map(
		messages
			.filter((message) => message.attachments?.length)
			.map(
				(message) =>
					[
						message.msgUid,
						getChatAttachmentLabel(message.attachments, effectiveStickerMap),
					] as const,
			),
	),
);

function formatMessageSummary(msg: ChatUserRecentMessage): string {
	const kind =
		msg.attachmentKind === undefined
			? (loadedAttachmentKinds.get(msg.msgUid) ??
				getChatReplyAttachmentKind(msg))
			: msg.attachmentKind;
	const label = msg.attachmentLabel ?? loadedAttachmentLabels.get(msg.msgUid);
	return formatChatReplyPreview(
		msg.content || "",
		effectiveStickerMap,
		kind,
		false,
		label,
	);
}

function previewAvatar(
	src: string | undefined,
	alternateSrc: string | undefined,
	name: string,
	triggerEl: HTMLElement | null,
) {
	const target = resolveOriginalAvatarTarget(
		src,
		alternateSrc,
		name,
		hasAvatarLoadFailed,
	);
	if (!target.src) return;
	void openChatAvatarLightbox(target.src, {
		fallbackSrc: target.fallbackSrc,
		triggerEl,
	});
}
</script>

<ChatModal
  open={open && Boolean(profile || matrixUserId || isExternalUser || (isSpectator && currentUser?.isAdmin))}
  title={isAiAdminMode ? "AI 助手" : "成员名片"}
  mobile="full"
  ariaLabel={isAiAdminMode ? "AI 助手名片与管理" : seed ? `${stripSiteSuffix(seed.name) || seed.name} 的个人资料` : "成员名片"}
  size="lg"
  fillHeightOnDesktop={true}
  dialogClass={isAiAdminMode ? "chat-user-detail-dialog chat-user-detail-dialog--ai" : "chat-user-detail-dialog"}
  topPriority={true}
  {lockedMinHeight}
  {onClose}
>
  {#snippet headerExtra()}
    {#if isLoading && !isAiAdminMode && !isPendingAiIdentityCheck}
      <span class="text-[11px] text-[var(--chat-meta-color)] shrink-0">同步中...</span>
    {:else if profileLoadFailed}
      <span class="text-[11px] text-[var(--chat-meta-color)]">
        {remoteProfile ? "更新失败，显示上次资料" : "同步失败，仅显示本地记录"}
      </span>
    {/if}
  {/snippet}

  {#snippet historySkeleton()}
    <div class="space-y-2" aria-busy="true" aria-label="正在加载历史记录">
      {#each [1, 2, 3, 4, 5, 6] as row (row)}
        <div class="p-3 rounded-xl bg-(--btn-regular-bg)/60 motion-safe:animate-pulse space-y-2">
          <div class="h-4 bg-black/8 dark:bg-white/8 rounded-md {row % 2 ? 'w-4/5' : 'w-3/5'}"></div>
          <div class="h-3 bg-black/6 dark:bg-white/6 rounded-md w-24"></div>
        </div>
      {/each}
    </div>
  {/snippet}

  {#snippet copyIconBtn(value: string, label: string)}
    {@const isCopied = copiedValue === value}
    <button
      type="button"
      class="inline-flex items-center justify-center w-5 h-5 rounded-md shrink-0 border-none cursor-pointer transition-colors {isCopied
        ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
        : 'bg-black/5 dark:bg-white/8 text-[var(--chat-meta-color)] hover:text-(--primary) hover:bg-black/10 dark:hover:bg-white/14'}"
      aria-label={isCopied ? `已复制${label}` : `复制${label}`}
      onclick={() => void copyTextValue(value)}
    >
      {#if isCopied}
        <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M20 6 9 17l-5-5" />
        </svg>
      {:else}
        <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </svg>
      {/if}
    </button>
  {/snippet}

  {#snippet siteOriginCard(
    matchedSite: InterconnectSite | undefined,
    fallbackSiteName: string,
    fallbackUrl?: string,
    matrixDetails?: {
      accountLabel: string;
      matrixId?: string | null;
      relayUserId?: string;
      server?: string;
      serverLabel?: string;
    },
  )}
    <!-- 归属互联茶室卡片 -->
    {@const isListedSite = Boolean(matchedSite)}
    {@const resolvedOriginName =
      matchedSite?.name || fallbackSiteName || matrixDetails?.server || "外部服务器"}
    {@const fallbackServerHref =
      !isListedSite && !fallbackUrl && matrixDetails?.server
        ? `https://${matrixDetails.server}`
        : ""}
    <div class="rounded-xl bg-(--btn-regular-bg) p-3 border border-black/5 dark:border-white/10 space-y-2.5">
      <div class="flex items-center justify-between text-xs font-semibold text-[var(--chat-meta-color)]">
        <span>归属{interconnectRoomName}</span>
        {#if matchedSite?.owner}
          <span class="text-[11px] font-normal opacity-80">
            站长: {matchedSite.owner}
          </span>
        {:else if !isListedSite}
          <span class="text-[11px] font-normal opacity-80">外部服务器</span>
        {/if}
      </div>

      <div class="flex items-center gap-2.5 bg-black/3 dark:bg-white/5 p-2.5 rounded-lg border border-black/5 dark:border-white/5">
        {#if matchedSite?.avatar}
          <img
            src={getDownscaledAvatarUrl(matchedSite.avatar, 128) || matchedSite.avatar}
            alt={matchedSite.name}
            loading="lazy"
            decoding="async"
            crossorigin={!getDownscaledAvatarUrl(matchedSite.avatar, 128) && canCorsDownscaleAvatar(matchedSite.avatar) ? "anonymous" : undefined}
            class="w-9 h-9 rounded-full object-cover shrink-0"
            onload={(event) => matchedSite?.avatar && downscaleImgElementInPlace(event.currentTarget, matchedSite.avatar, 128)}
          />
        {:else}
          <div class="w-9 h-9 rounded-full bg-(--primary)/15 text-[var(--chat-accent-text)] flex items-center justify-center font-bold text-xs shrink-0">
            {(resolvedOriginName || "站").slice(0, 1)}
          </div>
        {/if}
        <div class="min-w-0 flex-1">
          <div class="font-bold text-xs text-[var(--deep-text)] dark:text-white/90 truncate">
            {resolvedOriginName}
          </div>
          <div class="text-[11px] text-[var(--chat-meta-color)] truncate mt-0.5">
            {#if matchedSite}
              {matchedSite.desc || (matchedSite.chatName && matchedSite.chatName !== matchedSite.name ? `${matchedSite.chatName} · 互联聊天节点` : `来自 ${matchedSite.name} 互联节点`)}
            {:else if matrixDetails?.server}
              来自 {matrixDetails.server} 外部 Matrix 服务器
            {:else}
              来自 {resolvedOriginName} 外部互联节点
            {/if}
          </div>
        </div>
      </div>

      {#if matchedSite?.siteUrl || fallbackUrl || fallbackServerHref || matchedSite?.chatUrl}
        {@const safeExtSiteUrl = sanitizeChatUrl(
          matchedSite?.siteUrl || fallbackUrl || fallbackServerHref,
          false,
        )}
        {@const safeExtChatUrl = sanitizeChatUrl(matchedSite?.chatUrl, false)}
        {#if safeExtSiteUrl || safeExtChatUrl}
          <div class="flex flex-wrap items-center gap-1.5">
            {#if safeExtSiteUrl}
              <a
                href={safeExtSiteUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="flex-1 min-w-0 text-center justify-center px-2.5 py-1.5 text-xs text-[var(--chat-accent-text)] bg-(--primary)/10 hover:bg-(--primary)/20 rounded-lg no-underline font-medium transition-colors inline-flex items-center gap-1"
              >
                <span>{isListedSite ? "访问主页" : "访问服务器"}</span>
                <span class="text-[10px] opacity-75">↗</span>
              </a>
            {/if}
            {#if safeExtChatUrl && safeExtChatUrl !== safeExtSiteUrl}
              <a
                href={safeExtChatUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="flex-1 min-w-0 text-center justify-center px-2.5 py-1.5 text-xs text-[var(--chat-meta-color)] hover:text-[var(--chat-accent-text)] bg-black/5 dark:bg-white/10 hover:bg-(--primary)/15 rounded-lg no-underline font-medium transition-colors inline-flex items-center gap-1"
              >
                <span>前往茶室</span>
                <span class="text-[10px] opacity-75">↗</span>
              </a>
            {/if}
          </div>
        {/if}
      {/if}

      {#if matrixDetails}
        <div class="pt-2 border-t border-[var(--chat-divider-color)]/60 text-[11px] text-[var(--chat-meta-color)] space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <span class="shrink-0">{matrixDetails.accountLabel}</span>
            {#if matrixDetails.matrixId}
              <div class="flex items-center gap-1 min-w-0">
                <a
                  href={`https://matrix.to/#/${encodeURIComponent(matrixDetails.matrixId)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  class="text-[var(--chat-accent-text)] hover:underline truncate font-mono select-none"
                >
                  {matrixDetails.matrixId}
                </a>
                {@render copyIconBtn(matrixDetails.matrixId, matrixDetails.accountLabel)}
              </div>
            {:else}
              <span class="truncate font-mono select-none">待分配</span>
            {/if}
          </div>
          {#if matrixDetails.relayUserId}
            <div class="flex items-center justify-between gap-2">
              <span class="shrink-0">原站用户 ID</span>
              <span class="truncate font-mono">{matrixDetails.relayUserId}</span>
            </div>
          {/if}
          {#if matrixDetails.server}
            <div class="flex items-center justify-between gap-2">
              <span class="shrink-0">{matrixDetails.serverLabel || "服务器"}</span>
              <div class="flex items-center gap-1 min-w-0">
                <span class="truncate font-mono select-none">{matrixDetails.server}</span>
                {@render copyIconBtn(matrixDetails.server, "服务器")}
              </div>
            </div>
          {/if}
        </div>
      {/if}
    </div>
  {/snippet}

  {#snippet memberPreferenceCard(targetProfile: ChatUserDetailProfile | null)}
    {@const topStickers = targetProfile?.topStickers ?? []}
    {@const topReactions = targetProfile?.topReactions ?? []}
    {@const reactionsGiven = targetProfile?.stats?.reactionsGivenCount ?? 0}
    {@const reactionsReceived = targetProfile?.stats?.reactionsReceivedCount ?? 0}
    {@const topArtist = targetProfile?.topArtists?.[0] ?? null}
    {@const activePeriod = targetProfile?.activePeriod ?? null}
    {@const hasPreferenceDetails = Boolean(topStickers.length || topReactions.length || reactionsGiven || reactionsReceived || topArtist)}
    <div class="rounded-xl bg-(--btn-regular-bg) p-3 border border-black/5 dark:border-white/10 space-y-2 min-h-[calc(6rem+2px)]" aria-busy={profilePending}>
      <div class="flex items-center justify-between gap-2 text-xs font-semibold text-[var(--chat-meta-color)]">
        <span>聊天偏好</span>
        {#if activePeriod}
          <span
            class="px-1.5 py-0.5 rounded-md bg-(--primary)/10 text-[var(--chat-accent-text)] text-[10px] font-medium"
            title={`主要活跃于 ${activePeriod.range}（${activePeriod.count} 条发言）`}
          >
            {activePeriod.label}
          </span>
        {/if}
      </div>

      {#if profilePending}
        <div class="h-5 w-4/5 rounded-md bg-black/6 dark:bg-white/8 motion-safe:animate-pulse"></div>
        <div class="h-5 w-3/5 rounded-md bg-black/6 dark:bg-white/8 motion-safe:animate-pulse"></div>
      {:else if !hasPreferenceDetails}
        <!-- 与加载时两行 h-5 和中间的间距等高，适应手机和桌面不同的标题行高。 -->
        <div class="min-h-12 flex items-center text-xs text-[var(--chat-meta-color)]">
          {#if activePeriod}
            常在 {activePeriod.range} 发言
          {:else}
            {profileLoadFailed && !remoteProfile ? "暂时无法获取聊天偏好" : "互动较少，暂未形成聊天偏好"}
          {/if}
        </div>
      {/if}

      {#if topStickers.length > 0}
        <div class="flex items-center justify-between gap-2 text-xs">
          <span class="text-[11px] text-[var(--chat-meta-color)] shrink-0">最爱表情</span>
          <div class="flex items-center gap-1.5 flex-wrap justify-end min-w-0">
            {#each topStickers as item (`${item.kind}:${item.key}`)}
              {@const resolvedToken = item.kind === "token" ? resolveExternalOrLocalSticker(item.key, effectiveStickerMap) : null}
              <span
                class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-black/4 dark:bg-white/6 border border-black/5 dark:border-white/8 text-[11px] text-[var(--deep-text)]"
                title={resolvedToken?.name || item.label || item.key}
              >
                {#if item.kind === "token"}
                  {#if resolvedToken?.lottie}
                    <ChatStickerImage
                      src={`/assets/stickers/lottie/${encodeURIComponent(resolvedToken.lottie)}.gif`}
                      alt={resolvedToken.name}
                      class="w-4.5 h-4.5 object-contain shrink-0"
                      loading="lazy"
                    />
                  {:else if resolvedToken?.url}
                    <ChatStickerImage
                      src={resolvedToken.url}
                      alt={resolvedToken.name}
                      class="w-4.5 h-4.5 object-contain shrink-0"
                      loading="lazy"
                    />
                  {:else}
                    <span class="truncate max-w-16 font-mono text-[10px]">{item.key}</span>
                  {/if}
                {:else if item.kind === "image"}
                  <ChatStickerImage
                    src={item.key}
                    alt={item.label || "贴纸"}
                    class="w-4.5 h-4.5 object-contain shrink-0 rounded-sm"
                    loading="lazy"
                  />
                {:else}
                  <span class="text-sm leading-none">{item.key}</span>
                {/if}
                <span class="text-[10px] text-[var(--chat-meta-color)] tabular-nums">×{item.count}</span>
              </span>
            {/each}
          </div>
        </div>
      {/if}

      {#if topReactions.length > 0}
        <div class="flex items-center justify-between gap-2 text-xs">
          <span class="text-[11px] text-[var(--chat-meta-color)] shrink-0">最爱回应</span>
          <div class="flex items-center gap-1.5 flex-wrap justify-end min-w-0">
            {#each topReactions as item (item.key)}
              {@const disp = resolveReactionDisplay(item.key, chatServerUrl, effectiveStickerMap)}
              <span
                class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-black/4 dark:bg-white/6 border border-black/5 dark:border-white/8 text-[11px] text-[var(--deep-text)]"
                title={disp.alt}
              >
                {#if disp.type === "image" && disp.url}
                  <ChatStickerImage
                    src={disp.url}
                    alt={disp.alt}
                    class="w-4 h-4 object-contain shrink-0 rounded-sm"
                    loading="lazy"
                  />
                {:else}
                  <span class="text-xs leading-none">{disp.text || item.key}</span>
                {/if}
                <span class="text-[10px] text-[var(--chat-meta-color)] tabular-nums">×{item.count}</span>
              </span>
            {/each}
          </div>
        </div>
      {/if}

      {#if reactionsReceived > 0 || reactionsGiven > 0 || topArtist}
        <div class="pt-1.5 border-t border-(--chat-divider-color)/60 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--chat-meta-color)]">
          {#if reactionsReceived > 0}
            <span>收获回应 <strong class="text-[var(--deep-text)] tabular-nums">{reactionsReceived}</strong></span>
          {/if}
          {#if reactionsGiven > 0}
            <span>发出回应 <strong class="text-[var(--deep-text)] tabular-nums">{reactionsGiven}</strong></span>
          {/if}
          {#if topArtist}
            <span class="truncate max-w-full">常点歌手 <strong class="text-[var(--deep-text)]">{topArtist.artist}</strong></span>
          {/if}
        </div>
      {/if}
    </div>
  {/snippet}

  {#snippet badgeManagerCard(fixedBadgeLabel: string, fixedBadgeType: string, isLocalOnlyHint: boolean, siteBadgeColor?: string)}
    <div class="rounded-xl bg-(--btn-regular-bg) p-3.5 space-y-3 border border-black/5 dark:border-white/10">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 min-w-0">
          <svg class="w-3.5 h-3.5 text-amber-500 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
          </svg>
          <span class="text-xs font-bold text-[var(--deep-text)] truncate">身份头衔管理</span>
          {#if isLocalOnlyHint}
            <span class="text-[11px] text-[var(--chat-meta-color)] truncate">· 仅在本站显示</span>
          {/if}
        </div>
        <span class="text-[11px] text-[var(--chat-meta-color)] shrink-0 font-medium tabular-nums">
          {managedBadges.length}/3
        </span>
      </div>

      {#if fixedBadgeLabel}
        <div class="flex items-center justify-between text-xs py-2 px-2.5 rounded-lg bg-black/5 dark:bg-white/5 gap-2">
          <span class="text-[11px] text-[var(--chat-meta-color)]">系统固定头衔</span>
          <div class="flex items-center gap-1.5">
            <span class="chat-role-badge chat-role-badge--{fixedBadgeType}">
              {fixedBadgeLabel}
            </span>
            <span class="text-[11px] text-[var(--chat-meta-color)] opacity-75">不可修改</span>
          </div>
        </div>
      {/if}

      <div class="space-y-2">
        <div class="text-xs font-medium text-[var(--chat-meta-color)] flex items-center justify-between">
          <span>自定义头衔（最多 3 个）</span>
          {#if managedBadges.length < 3}
            <button
              type="button"
              class="text-(--primary) hover:underline flex items-center gap-0.5 text-xs font-medium bg-transparent border-none cursor-pointer p-0"
              onclick={handleAddBadge}
            >
              <span>+ 添加头衔</span>
            </button>
          {/if}
        </div>

        {#if managedBadges.length === 0}
          <div class="text-xs text-[var(--chat-meta-color)] opacity-75 py-4 text-center bg-black/5 dark:bg-white/5 rounded-lg">
            暂未添加自定义头衔，点击右上角“+ 添加头衔”即可配置。
          </div>
        {:else}
          <div class="space-y-2">
            {#each managedBadges as badge, idx (idx)}
              <div class="p-2.5 rounded-lg bg-black/5 dark:bg-white/5 space-y-2 border border-black/5 dark:border-white/5">
                <div class="flex items-center gap-2">
                  <input
                    type="text"
                    bind:value={managedBadges[idx].text}
                    maxlength={20}
                    placeholder="输入头衔（最多 20 字）"
                    class="chat-auth-input text-[13px]! py-1 px-2.5 h-8 flex-1 min-w-0"
                    oninput={() => { managedDirty = true; }}
                  />
                  <button
                    type="button"
                    class="text-neutral-400 hover:text-red-500 p-1.5 rounded transition-colors bg-transparent border-none cursor-pointer shrink-0"
                    onclick={() => handleRemoveBadge(idx)}
                    aria-label="删除此头衔"
                  >
                    <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                      <path d="M3 6h18m-2 0v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6m3 0V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                    </svg>
                  </button>
                </div>

                <div class="flex items-center justify-between text-[11px]">
                  <span class="text-[var(--chat-meta-color)]">头衔颜色</span>
                  <div class="flex items-center gap-1.5">
                    <button
                      type="button"
                      class="px-2 py-0.5 rounded text-[11px] font-medium border cursor-pointer transition-all flex items-center gap-1
                        {badge.color === 'gold'
                          ? 'chat-role-badge--gold border-amber-500/50 shadow-xs font-semibold'
                          : 'bg-transparent text-[var(--chat-meta-color)] border-transparent opacity-65 hover:opacity-100'}"
                      onclick={() => {
                        managedDirty = true;
                        managedBadges[idx].color = 'gold';
                      }}
                    >
                      <span class="w-1.5 h-1.5 rounded-full bg-amber-400 inline-block"></span>
                      <span>金色</span>
                    </button>
                    <button
                      type="button"
                      class="px-2 py-0.5 rounded text-[11px] font-medium border cursor-pointer transition-all flex items-center gap-1
                        {badge.color === 'gray'
                          ? 'chat-role-badge--gray border-neutral-400/50 shadow-xs font-semibold'
                          : 'bg-transparent text-[var(--chat-meta-color)] border-transparent opacity-65 hover:opacity-100'}"
                      onclick={() => {
                        managedDirty = true;
                        managedBadges[idx].color = 'gray';
                      }}
                    >
                      <span class="w-1.5 h-1.5 rounded-full bg-neutral-400 inline-block"></span>
                      <span>灰色</span>
                    </button>
                    <button
                      type="button"
                      class="px-2 py-0.5 rounded text-[11px] font-medium border cursor-pointer transition-all flex items-center gap-1
                        {badge.color === 'site'
                          ? 'chat-role-badge--site shadow-xs font-semibold'
                          : 'bg-transparent text-[var(--chat-meta-color)] border-transparent opacity-65 hover:opacity-100'}"
                      style={siteBadgeColor ? `--site-badge-color: ${siteBadgeColor};` : undefined}
                      onclick={() => {
                        managedDirty = true;
                        managedBadges[idx].color = 'site';
                      }}
                    >
                      <span
                        class="w-1.5 h-1.5 rounded-full inline-block"
                        style="background: {siteBadgeColor || 'var(--primary)'};"
                      ></span>
                      <span>站点色</span>
                    </button>
                  </div>
                </div>
              </div>
            {/each}
          </div>
        {/if}
      </div>

      <div class="flex items-center justify-between pt-1 gap-2">
        {#if badgeSaveNotice}
          <span class="text-[11px] {badgeSaveNotice === '头衔已更新' ? 'text-emerald-500' : 'text-red-400'} font-medium truncate">
            {badgeSaveNotice}
          </span>
        {:else}
          <span></span>
        {/if}
        <button
          type="button"
          class="chat-send-btn h-8! px-3.5! rounded-lg! text-xs! font-medium cursor-pointer shrink-0 disabled:opacity-50"
          disabled={isSavingBadges}
          onclick={handleSaveBadges}
        >
          {isSavingBadges ? "保存中..." : "保存头衔修改"}
        </button>
      </div>
    </div>
  {/snippet}

  {#if isAiAdminMode && seed}
    {@const origin = resolveExternalOrigin({ name: seed.name, userKey: seed.userKey, matrixSender: (seed as { matrixSender?: string }).matrixSender, badge: seed.badge, site: seed.site, siteUrl: seed.siteUrl, url: seed.url }, interconnectSites)}
    {@const cleanName = origin.cleanName || stripSiteSuffix(seed.name) || seed.name}
    {@const userMessages = messages.filter((m) => m.kind === "user" && m.userKey === seed.userKey)}
    {@const onlineMatch = onlineMembers.find((m) => m.userKey === seed.userKey)}
    {@const latestMsg = userMessages[userMessages.length - 1]}
    {@const isOnline = Boolean(onlineMatch ?? seed.online)}
    {@const isAway = (onlineMatch?.presenceMode ?? profile?.presenceMode ?? seed.presenceMode) !== "fallback" && (onlineMatch ? onlineMatch.isFocused === false : profile?.isFocused === false)}
    {@const externalStatus = ((remoteProfile?.userKey === seed.userKey ? remoteProfile.status : undefined) ?? onlineMatch?.status ?? seed.status ?? "").trim()}
    {@const recentMsgs = remoteProfile?.recentMessages
      ? remoteProfile.recentMessages.slice(0, 10)
      : userMessages.slice(-10).reverse().map(toRecentMessage)}
    {@const canMentionExternal = Boolean(currentUser) && (roomId === "interconnect" || roomId === "chat")}

    {#snippet aiBadgeManager()}
      {#if profilePending}
        <div class="rounded-xl bg-(--btn-regular-bg) p-3.5 space-y-3 motion-safe:animate-pulse" aria-busy="true" aria-label="正在加载头衔">
          <div class="h-4 w-24 rounded bg-black/8 dark:bg-white/8"></div>
          <div class="h-12 rounded-lg bg-black/6 dark:bg-white/8"></div>
          <div class="h-8 w-24 ml-auto rounded-lg bg-black/8 dark:bg-white/8"></div>
        </div>
      {:else}
        {@render badgeManagerCard("", "accent", true)}
      {/if}
    {/snippet}

    {#snippet aiSiteOrigin()}
      {@render siteOriginCard(origin.site || selfSite, origin.siteName || selfSite?.name || "本站", seed.url)}
    {/snippet}

    {#key seed.userKey + ":" + verifiedAiBotId}
      <AiAssistantAdminPanel
        open={open}
        isAdmin={Boolean(currentUser?.isAdmin)}
        chatServerUrl={chatServerUrl}
        walineToken={walineToken || readStoredWalineToken()}
        botId={verifiedAiBotId}
        userKey={seed.userKey}
        matrixId={seed.matrixId}
        displayName={cleanName}
        avatarUrl={seed.avatar || onlineMatch?.avatar || latestMsg?.avatar || ""}
        {isOnline}
        {isAway}
        statusText={externalStatus}
        customBadges={remoteProfile?.customBadges ?? seed.customBadges ?? []}
        pendingHistory={profilePending ? historySkeleton : undefined}
        recentMessages={recentMsgs}
        totalMessageCount={remoteProfile?.stats?.messageCount ?? userMessages.length}
        requestedTracks={displayedTracks}
        totalSongRequests={remoteProfile?.stats?.songRequestCount ?? displayedTracks.length}
        canMention={canMentionExternal}
        interconnectRoomName={interconnectRoomName}
        onEnqueueTrack={onEnqueueTrack}
        onMention={(name) => {
          onClose();
          onMention(name, seed.userKey);
        }}
        onJumpToMessage={(msgUid) => {
          onClose();
          onJumpToMessage?.(msgUid);
        }}
        onPreviewAvatar={(src, name, triggerEl) =>
          previewAvatar(src, onlineMatch?.avatar || latestMsg?.avatar, name, triggerEl)}
        badgeManager={aiBadgeManager}
        siteOrigin={aiSiteOrigin}
      />
    {/key}
  {:else if isPendingAiIdentityCheck}
    <ChatUserDetailSkeleton />
  {:else if (matrixUserId || isExternalUser) && seed}
    {@const origin = resolveExternalOrigin({ name: seed.name, userKey: seed.userKey, matrixSender: (seed as { matrixSender?: string }).matrixSender, badge: seed.badge, site: seed.site, siteUrl: seed.siteUrl, url: seed.url }, interconnectSites)}
    {@const cleanName = origin.cleanName || stripSiteSuffix(seed.name) || seed.name}
    {@const matchedSite = origin.site}
    {@const userMessages = externalUserMessages}
    {@const onlineMatch = onlineMembers.find((m) => m.userKey === seed.userKey)}
    {@const isOnline = Boolean(onlineMatch ?? seed.online)}
    {@const isAway = (onlineMatch?.presenceMode ?? profile?.presenceMode ?? seed.presenceMode) !== "fallback" && (onlineMatch ? onlineMatch.isFocused === false : profile?.isFocused === false)}
    {@const externalStatus = ((remoteProfile?.userKey === seed.userKey ? remoteProfile.status : undefined) ?? onlineMatch?.status ?? seed.status ?? "").trim()}
    {@const totalMessageCount = externalTotalMessageCount}
    {@const firstSeenAt = remoteProfile?.firstSeenAt || userMessages[0]?.createdAt || 0}
    {@const latestMsg = userMessages[userMessages.length - 1]}
    {@const lastSeenAt = onlineMatch ? Date.now() : (remoteProfile?.lastSeenAt || latestMsg?.createdAt || 0)}
    {@const availability = !isOnline ? (profilePending ? "—" : formatLastSeen(lastSeenAt)) : isAway ? "离开" : "在线"}
    {@const canMentionExternal = Boolean(currentUser) && roomId === "interconnect"}
    {@const extFullId = matrixUserId || seed.userKey}
    {@const extSongRequestCount = externalSongRequestCount}
    {@const extPresenceMode = onlineMatch?.presenceMode ?? profile?.presenceMode ?? seed.presenceMode}
    {@const extIsFallback = extPresenceMode === "fallback"}
    {@const extIsFocused = onlineMatch ? onlineMatch.isFocused !== false : (profile?.isFocused !== false)}

    <div
      class="flex-1 min-h-0 flex flex-col md:grid md:grid-cols-[minmax(16.5rem,38%)_minmax(0,62%)] lg:grid-cols-[minmax(21rem,40%)_minmax(0,60%)] md:grid-rows-[minmax(0,1fr)] overflow-y-auto md:overflow-hidden custom-scrollbar"
      onscroll={(e) => handleExternalScrollNearBottom(e.currentTarget)}
    >
      <!-- 左栏：互联成员身份、归属茶室、足迹与固定底部 @ 操作 -->
      <div class="w-full md:min-h-0 border-b md:border-b-0 md:border-r border-(--chat-divider-color) flex flex-col">
        <div class="md:flex-1 md:min-h-0 md:overflow-y-auto custom-scrollbar chat-scrollbar-stable p-4 pb-3 space-y-3">
        <div class="rounded-xl bg-(--btn-regular-bg) p-3.5 border border-black/5 dark:border-white/10 space-y-3">
          <div class="flex items-center gap-3">
            <button
              type="button"
              class="chat-avatar-zoom-btn relative shrink-0"
              aria-label={`查看大图查看 ${cleanName} 的头像`}
              onclick={(e) =>
                previewAvatar(
                  seed.avatar,
                  onlineMatch?.avatar || latestMsg?.avatar,
                  cleanName,
                  e.currentTarget,
                )}
            >
              <ChatAvatar
                src={seed.avatar}
                alternateSrc={onlineMatch?.avatar || latestMsg?.avatar}
                name={cleanName}
                size="lg"
                ring
              />
              {#if isOnline}
                {@const extModalFocused = onlineMatch ? onlineMatch.isFocused !== false : (profile?.isFocused !== false)}
                {@const extPresenceMode = onlineMatch?.presenceMode ?? profile?.presenceMode ?? seed.presenceMode}
                {@const isExtFallback = extPresenceMode === "fallback"}
                <span
                  title={isExtFallback ? "在线" : extModalFocused ? "在线" : "离开"}
                  class="chat-online-dot {isExtFallback ? 'chat-online-dot--fallback' : extModalFocused ? '' : 'chat-online-dot--away'} absolute -bottom-0.5 -right-0.5 border-[1.5px] border-white/80 dark:border-neutral-900/80 pointer-events-none"
                ></span>
              {:else}
                <span
                  title="离线"
                  class="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white dark:border-neutral-900 bg-neutral-400 pointer-events-none"
                ></span>
              {/if}
            </button>
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="text-[18px] md:text-base font-bold text-[var(--deep-text)] dark:text-white/90 break-words">
                  {cleanName}
                </span>
                {#if (remoteProfile?.customBadges ?? seed.customBadges)?.length}
                  {#each (remoteProfile?.customBadges ?? seed.customBadges ?? []) as b, idx (`${b.text}:${idx}`)}
                    <span
                      class="chat-role-badge chat-role-badge--{b.color}"
                      style={b.color === 'site' && matchedSite?.color ? `--site-badge-color: ${matchedSite.color};` : undefined}
                    >{b.text}</span>
                  {/each}
                {/if}
                {#if !(remoteProfile?.customBadges ?? seed.customBadges ?? []).some((b) => b.color === "site") && (matchedSite?.name || origin.siteName || origin.host)}
                  <span
                    class="chat-role-badge chat-role-badge--site"
                    style={matchedSite?.color ? `--site-badge-color: ${matchedSite.color};` : undefined}
                  >
                    {matchedSite?.name || origin.siteName || origin.host}
                  </span>
                {/if}
              </div>
              <div class="flex items-center gap-1.5 text-xs text-[var(--chat-meta-color)] mt-1 flex-wrap">
                {#if !externalStatus || (!isOnline || isAway) && availability !== externalStatus}
                  <span>{availability}</span>
                  {#if externalStatus}<span aria-hidden="true">·</span>{/if}
                {/if}
                {#if externalStatus}
                  <span class="min-w-0 break-words [overflow-wrap:anywhere]">{externalStatus}</span>
                {/if}
              </div>
            </div>
          </div>
        </div>

        {@render siteOriginCard(matchedSite, origin.siteName, seed.url, {
          accountLabel: relayOriginInfo ? "代发节点" : "Matrix 账号",
          matrixId: extFullId,
          relayUserId:
            relayOriginInfo && !relayOriginInfo.userId.startsWith("n_")
              ? relayOriginInfo.userId
              : undefined,
          server: origin.host || undefined,
          serverLabel: "所属服务器",
        })}

        <!-- 2x2 互动与活跃统计 -->
        <div class="grid grid-cols-2 gap-2">
          <div class="rounded-xl bg-(--btn-regular-bg) px-3 py-2.5 flex items-center justify-between gap-2 min-h-9">
            <span class="text-[11px] text-[var(--chat-meta-color)]">茶室发言</span>
            {#if profilePending}
              <span class="inline-block w-8 h-3.5 bg-black/8 dark:bg-white/8 rounded-sm animate-pulse"></span>
            {:else}
              <span class="text-xs font-bold text-[var(--deep-text)] tabular-nums">
                {totalMessageCount}
              </span>
            {/if}
          </div>
          <div class="rounded-xl bg-(--btn-regular-bg) px-3 py-2.5 flex items-center justify-between gap-2 min-h-9">
            <span class="text-[11px] text-[var(--chat-meta-color)]">累计点歌</span>
            {#if profilePending}
              <span class="inline-block w-8 h-3.5 bg-black/8 dark:bg-white/8 rounded-sm animate-pulse"></span>
            {:else}
              <span class="text-xs font-bold text-[var(--deep-text)] tabular-nums">
                {extSongRequestCount}
              </span>
            {/if}
          </div>
          <div class="rounded-xl bg-(--btn-regular-bg) px-3 py-2.5 flex items-center justify-between gap-2 min-h-9">
            <span class="text-[11px] text-[var(--chat-meta-color)]">初次来访</span>
            {#if profilePending}
              <span class="inline-block w-14 h-3.5 bg-black/8 dark:bg-white/8 rounded-sm animate-pulse"></span>
            {:else}
              <span class="text-[11px] font-bold text-[var(--deep-text)] tabular-nums truncate">
                {firstSeenAt ? formatJoinTime(firstSeenAt) : "本次会话"}
              </span>
            {/if}
          </div>
          <div class="rounded-xl bg-(--btn-regular-bg) px-3 py-2.5 flex items-center justify-between gap-2 min-h-9">
            <span class="text-[11px] text-[var(--chat-meta-color)]">最近活跃</span>
            {#if profilePending}
              <span class="inline-block w-10 h-3.5 bg-black/8 dark:bg-white/8 rounded-sm animate-pulse"></span>
            {:else}
              <span class="text-[11px] font-bold tabular-nums truncate {isOnline ? (extIsFallback ? 'text-[var(--chat-meta-color)]' : extIsFocused ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400') : 'text-[var(--deep-text)]'}">
                {isOnline ? (extIsFallback || extIsFocused ? formatActiveStat(true, lastSeenAt) : "离开") : formatActiveStat(false, lastSeenAt)}
              </span>
            {/if}
          </div>
        </div>

        {@render memberPreferenceCard(remoteProfile?.userKey === seed.userKey ? remoteProfile : null)}

        {#if verifiedAiBotId}
          <div class="rounded-xl bg-(--btn-regular-bg) p-3 border border-black/5 dark:border-white/10 space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="text-xs font-bold text-[var(--deep-text)]">今日额度</span>
                {#if publicAiInfo?.quota.dailyExhausted}
                  <span class="rounded-md bg-red-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-red-600 dark:text-red-300">
                    UTC 已熔断
                  </span>
                {/if}
              </div>
              <button
                type="button"
                class="chat-detail-row-action shrink-0"
                disabled={publicAiProbing || publicAiLoading}
                onclick={() => void runPublicQuotaProbe()}
              >
                {publicAiProbing ? "检测中…" : "检测实时额度"}
              </button>
            </div>

            {#if publicAiLoading && !publicAiInfo}
              <ChatUserDetailSkeleton section="quota" />
            {:else if publicAiInfo}
              {@const quota = publicAiInfo.quota}
              {@const quotaRows = [
                { label: "每日请求", metric: quota.dailyRequests },
                { label: "每日 Token", metric: quota.dailyTokens },
                { label: "每分 Token", metric: quota.minuteTokens },
                ...(quota.minuteRequests ? [{ label: "每分请求", metric: quota.minuteRequests }] : []),
              ]}
              <div class="space-y-2">
                {#each quotaRows as row (row.label)}
                  {@const pct = computePublicMetricPercent(row.metric)}
                  <div class="space-y-1">
                    <div class="flex items-center justify-between gap-2 text-[11px]">
                      <span class="text-[var(--chat-meta-color)]">{row.label}</span>
                      <span class="font-medium text-[var(--deep-text)] tabular-nums">{formatPublicMetricCompact(row.metric)}</span>
                    </div>
                    <div class="h-1.5 w-full rounded-full bg-black/8 dark:bg-white/10 overflow-hidden">
                      <div
                        class="h-full rounded-full transition-all duration-300 {pct >= 90 ? 'bg-red-500' : pct >= 70 ? 'bg-amber-500' : 'bg-(--primary)'}"
                        style="width: {pct}%"
                      ></div>
                    </div>
                  </div>
                {/each}
              </div>
            {:else if publicAiError}
              <div class="text-[11px] text-red-500 dark:text-red-300 leading-relaxed">
                {publicAiError}
              </div>
            {/if}
          </div>
        {/if}
        </div>

        <div class="shrink-0 px-4 pb-4 pt-2.5 md:border-t md:border-(--chat-divider-color)/60 flex items-center bg-[var(--skin-surface)]">
          <button
            type="button"
            disabled={!canMentionExternal}
            class={canMentionExternal
              ? "chat-send-btn chat-member-card-primary-btn flex-1 h-9! rounded-xl! text-xs! truncate px-3!"
              : "chat-dialog-secondary-action chat-member-card-primary-btn flex-1 h-9 rounded-xl text-xs text-[var(--chat-meta-color)] bg-black/5 dark:bg-white/5 opacity-55 cursor-not-allowed border-none select-none truncate px-3"}
            aria-label={canMentionExternal
              ? `在聊天中提及 ${cleanName}`
              : !currentUser
                ? "登录后即可提及茶友"
                : `仅${interconnectRoomName}可提及`}
            onclick={() => {
              if (!canMentionExternal) return;
              onClose();
              onMention(cleanName, seed.userKey);
            }}
          >
            {#if canMentionExternal}
              @ {cleanName}
            {:else if !currentUser}
              登录后可提及
            {:else}
              仅{interconnectRoomName}可提及
            {/if}
          </button>
        </div>
      </div>

      <!-- 右栏：最近发言 / 站长头衔管理 -->
      <div class="w-full md:min-w-0 md:min-h-0 flex flex-col">
        <div class="shrink-0 sticky top-0 z-10 bg-[var(--skin-surface)] backdrop-blur-md md:static flex items-center justify-between gap-2 px-3 py-2 md:px-4 md:py-2.5 border-b border-(--chat-divider-color)">
          <div class="chat-detail-tabs w-full md:w-auto min-w-0" role="tablist" aria-label="茶友详情标签页">
            {#if verifiedAiBotId}
              <button
                type="button"
                role="tab"
                aria-selected={externalDetailTab === "ai"}
                class="chat-detail-tab {externalDetailTab === 'ai' ? 'is-active' : ''}"
                onclick={() => {
                  userSwitchedExternalTab = true;
                  externalDetailTab = "ai";
                }}
              >
                <span>AI 能力</span>
              </button>
            {/if}
            <button
              type="button"
              role="tab"
              aria-selected={externalDetailTab === "messages"}
              disabled={externalMessagesDisabled}
              class="chat-detail-tab {externalDetailTab === 'messages' ? 'is-active' : ''}"
              onclick={() => {
                if (externalMessagesDisabled) return;
                userSwitchedExternalTab = true;
                externalDetailTab = "messages";
              }}
            >
              <span>最近发言</span>
              <span class="min-w-[3ch] text-center opacity-80 tabular-nums text-[11px]">{profilePending ? "—" : totalMessageCount}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={externalDetailTab === "tracks"}
              disabled={externalTracksDisabled}
              class="chat-detail-tab {externalDetailTab === 'tracks' ? 'is-active' : ''}"
              onclick={() => {
                if (externalTracksDisabled) return;
                userSwitchedExternalTab = true;
                externalDetailTab = "tracks";
              }}
            >
              <span>点歌历史</span>
              <span class="min-w-[3ch] text-center opacity-80 tabular-nums text-[11px]">{profilePending ? "—" : extSongRequestCount}</span>
            </button>
            {#if currentUser?.isAdmin}
              <button
                type="button"
                role="tab"
                aria-selected={externalDetailTab === "badges"}
                class="chat-detail-tab {externalDetailTab === 'badges' ? 'is-active' : ''}"
                onclick={() => {
                  userSwitchedExternalTab = true;
                  externalDetailTab = "badges";
                }}
              >
                <span>成员管理</span>
              </button>
            {/if}
          </div>
        </div>

        <div
          class="md:flex-1 md:min-h-0 md:overflow-y-auto custom-scrollbar chat-scrollbar-stable p-4"
          onscroll={(e) => handleExternalScrollNearBottom(e.currentTarget)}
        >
          {#if currentUser?.isAdmin && externalDetailTab === "badges"}
            {@render badgeManagerCard("", "tag", true, matchedSite?.color)}
          {:else if verifiedAiBotId && externalDetailTab === "ai"}
            {#if publicAiLoading && !publicAiInfo}
              <ChatUserDetailSkeleton section="capabilities" />
            {:else if publicAiInfo}
              {@const caps = publicAiInfo.capabilities}
              {@const capabilityItems = [
                { key: "chat", title: "@ 对话问答", desc: "在聊天室 @它 即可围绕当前上下文进行自然对话与解答。", enabled: caps.chat },
                { key: "music", title: "点歌台点歌", desc: "支持通过自然语言帮你搜索曲目、点歌入队或切歌。", enabled: caps.music },
                { key: "chatSummary", title: "群聊记录总结", desc: "帮你梳理近期聊天内容与讨论重点，快速跟进话题。", enabled: caps.chatSummary },
                { key: "memberLookup", title: "成员资料查询", desc: "查询茶室成员的在线状态与公开名片信息。", enabled: caps.memberLookup },
                { key: "articles", title: "站内文章检索", desc: "检索并推荐本站发布的博客文章与技术笔记。", enabled: caps.articles },
                { key: "siteChat", title: "站内闲聊频道", desc: "支持在本站 #闲聊 房间内参与互动对话。", enabled: caps.siteChat },
                { key: "historySearch", title: "历史消息检索", desc: "回溯检索更早的聊天记录以辅助回答问题。", enabled: caps.historySearch },
                { key: "streaming", title: "流式实时输出", desc: "回复内容边生成边推送，减少等待时间。", enabled: caps.streaming },
                { key: "dm", title: "Matrix 私信对话", desc: "支持通过 Matrix 私信与它单独交流。", enabled: caps.dm },
                { key: "commentAutoReply", title: "评论自动回复", desc: "支持在博客文章评论区参与自动回复互动。", enabled: caps.commentAutoReply },
                { key: "proactive", title: "主动接话", desc: "在合适的话题时机主动加入群聊互动。", enabled: caps.proactive },
              ]}
              <div class="space-y-3">
                <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                  <div class="rounded-xl bg-(--btn-regular-bg) p-2.5 border border-black/5 dark:border-white/10">
                    <div class="text-[11px] text-[var(--chat-meta-color)]">运行状态</div>
                    <div class="mt-1 font-semibold text-[var(--deep-text)] flex items-center gap-1.5">
                      <span class="size-2 rounded-full {publicAiInfo.paused ? 'bg-neutral-400' : 'bg-emerald-500'}" aria-hidden="true"></span>
                      <span>{publicAiInfo.paused ? "已暂停" : "运行中"}</span>
                    </div>
                  </div>
                  <div class="rounded-xl bg-(--btn-regular-bg) p-2.5 border border-black/5 dark:border-white/10">
                    <div class="text-[11px] text-[var(--chat-meta-color)]">任务队列</div>
                    <div class="mt-1 font-semibold text-[var(--deep-text)] tabular-nums">
                      运行 {publicAiInfo.queue.running} · 排队 {publicAiInfo.queue.queued}
                    </div>
                  </div>
                  <div class="rounded-xl bg-(--btn-regular-bg) p-2.5 border border-black/5 dark:border-white/10 col-span-2 sm:col-span-1">
                    <div class="text-[11px] text-[var(--chat-meta-color)]">使用范围</div>
                    <div class="mt-1 font-semibold text-[var(--deep-text)]">
                      {publicAiInfo.allowAllMembers ? "全员可用" : "仅授权成员"}
                    </div>
                  </div>
                </div>

                {#if publicAiInfo.modelId}
                  <div class="rounded-xl bg-(--btn-regular-bg) px-3 py-2 border border-black/5 dark:border-white/10 flex items-center justify-between gap-2 text-xs">
                    <span class="text-[var(--chat-meta-color)] shrink-0">当前模型</span>
                    <span class="font-mono text-[var(--deep-text)] truncate">{publicAiInfo.modelId}</span>
                  </div>
                {/if}

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {#each capabilityItems as cap (cap.key)}
                    <div class="rounded-xl bg-(--btn-regular-bg) p-3 border border-black/5 dark:border-white/10 space-y-1 {cap.enabled ? '' : 'opacity-55'}">
                      <div class="flex items-center justify-between gap-2">
                        <span class="text-xs font-semibold text-[var(--deep-text)]">{cap.title}</span>
                        <span class="px-1.5 py-0.5 rounded-md text-[10px] font-semibold shrink-0 {cap.enabled ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400' : 'bg-black/6 dark:bg-white/8 text-[var(--chat-meta-color)]'}">
                          {cap.enabled ? "已启用" : "未开启"}
                        </span>
                      </div>
                      <p class="m-0 text-[11px] leading-relaxed text-[var(--chat-meta-color)]">{cap.desc}</p>
                    </div>
                  {/each}
                </div>
              </div>
            {:else}
              <div class="flex flex-col items-center justify-center py-12 px-4 text-center rounded-xl bg-(--btn-regular-bg)/60">
                <div class="text-sm font-medium text-[var(--deep-text)]/80">暂未获取到 AI 能力信息</div>
                <div class="text-xs text-[var(--chat-meta-color)] mt-1">{publicAiError || "请稍后重试"}</div>
              </div>
            {/if}
          {:else if externalDetailTab === "tracks"}
            {#if profilePending}
              <div class="space-y-1.5 py-0.5" aria-busy="true" aria-label="正在加载点歌历史">
                {#each [1, 2, 3, 4] as skeletonIdx (skeletonIdx)}
                  <div class="flex items-center gap-2.5 p-2 rounded-xl bg-(--btn-regular-bg)/60 animate-pulse">
                    <div class="w-9 h-9 rounded-lg bg-black/8 dark:bg-white/8 shrink-0"></div>
                    <div class="flex-1 space-y-1.5 min-w-0">
                      <div class="h-3.5 bg-black/8 dark:bg-white/8 rounded w-2/3"></div>
                      <div class="h-2.5 bg-black/6 dark:bg-white/6 rounded w-1/3"></div>
                    </div>
                  </div>
                {/each}
              </div>
            {:else if displayedTracks.length === 0}
              <div class="flex flex-col items-center justify-center py-12 px-4 text-center rounded-xl bg-(--btn-regular-bg)/60">
                <div class="text-sm font-medium text-[var(--deep-text)]/80">{profileLoadFailed && !remoteProfile ? "暂时无法获取点歌记录" : "暂无点歌记录"}</div>
              </div>
            {:else}
              <div class="space-y-1.5" style="contain: layout style;">
                {#each displayedTracks as item, idx (item.logId ? `ext-log-${item.logId}` : `ext-local-${idx}-${item.track.id}-${item.requestedAt}`)}
                  <div class="flex items-center gap-2.5 p-2 rounded-xl bg-(--btn-regular-bg)/70 hover:bg-(--btn-regular-bg) transition-colors">
                    <span class="w-5 text-center text-[10px] font-semibold text-[var(--chat-meta-color)] tabular-nums shrink-0">
                      {idx + 1}
                    </span>
                    <div class="w-9 h-9 rounded-lg overflow-hidden shrink-0 bg-(--primary)/12 flex items-center justify-center">
                      {#if item.track.cover}
                        <img src={item.track.cover} alt="" loading="lazy" decoding="async" class="w-full h-full object-cover" />
                      {:else}
                        <span class="text-xs text-(--primary)">♪</span>
                      {/if}
                    </div>
                    <div class="min-w-0 flex-1">
                      <div class="text-xs font-semibold text-[var(--deep-text)] truncate">
                        {item.track.title}
                      </div>
                      <div class="text-[11px] text-[var(--chat-meta-color)] truncate mt-0.5">
                        {item.track.artist}
                        {#if item.requestedAt}
                          · {formatTrackTime(item.requestedAt)}
                        {/if}
                        {#if item.requestCount > 1}
                          · 点过 {remoteHasMore ? "至少 " : ""}{item.requestCount} 次
                        {/if}
                      </div>
                    </div>
                    {#if onEnqueueTrack}
                      <button
                        type="button"
                        class="chat-detail-row-action"
                        onclick={(event) => {
                          onEnqueueTrack(item.track, event.currentTarget);
                        }}
                      >
                        + 点歌
                      </button>
                    {/if}
                  </div>
                {/each}
              </div>
              <div class="pt-3 pb-1 flex items-center justify-center">
                {#if isLoadingMore}
                  <span class="text-[11px] text-[var(--chat-meta-color)]">正在加载更多点歌记录...</span>
                {:else if tracksLoadFailed}
                  <button type="button" class="btn-regular h-8 px-3.5 rounded-lg text-[11px] font-medium cursor-pointer border-none" onclick={() => void loadMoreTracks()}>
                    加载失败，点击重试
                  </button>
                {:else if hasMoreTracks}
                  <button type="button" class="btn-regular h-8 px-3.5 rounded-lg text-[11px] font-medium cursor-pointer border-none" onclick={() => void loadMoreTracks()}>
                    向下滚动或点击加载更多
                  </button>
                {:else}
                  <span class="text-[11px] text-[var(--chat-meta-color)] opacity-80">
                    已展示全部 {displayedTracks.length} 首点歌记录
                  </span>
                {/if}
              </div>
            {/if}
          {:else if profilePending}
            {@render historySkeleton()}
          {:else if displayedMessages.length === 0}
            <div class="flex flex-col items-center justify-center py-12 px-4 text-center rounded-xl bg-(--btn-regular-bg)/60">
              <div class="text-sm font-medium text-[var(--deep-text)]/80">暂无发言记录</div>
              <div class="text-xs text-[var(--chat-meta-color)] mt-1">该茶友最近还没有在茶室发过消息~</div>
            </div>
          {:else}
            <div class="space-y-2">
              {#each displayedMessages as m (m.msgUid)}
                <div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-(--btn-regular-bg)/70 hover:bg-(--btn-regular-bg) transition-colors">
                  <div class="min-w-0 flex-1 space-y-1">
                    <div class="text-xs leading-relaxed text-[var(--deep-text)] dark:text-white/90 break-words line-clamp-3">
                      {formatMessageSummary(m)}
                    </div>
                    <div class="text-[11px] text-[var(--chat-meta-color)] tabular-nums">
                      {formatTrackTime(m.createdAt)}
                    </div>
                  </div>
                  {#if onJumpToMessage}
                    <button
                      type="button"
                      class="chat-detail-row-action"
                      onclick={() => {
                        onJumpToMessage(m.msgUid);
                        onClose();
                      }}
                    >
                      定位 ↑
                    </button>
                  {/if}
                </div>
              {/each}
            </div>

            <div class="pt-3 pb-1 flex items-center justify-center">
              {#if isLoadingMoreMessages}
                <span class="text-[11px] text-[var(--chat-meta-color)]">正在加载更多发言...</span>
              {:else if messagesLoadFailed}
                <button type="button" class="btn-regular h-8 px-3.5 rounded-lg text-[11px] font-medium cursor-pointer border-none" onclick={() => void loadMoreMessages()}>
                  加载失败，点击重试
                </button>
              {:else if hasMoreMessages}
                <button
                  type="button"
                  class="btn-regular h-8 px-3.5 rounded-lg text-[11px] font-medium cursor-pointer border-none"
                  onclick={() => void loadMoreMessages()}
                >
                  向下滚动或点击加载更多
                </button>
              {:else}
                <span class="text-[11px] text-[var(--chat-meta-color)] opacity-80">
                  已展示全部 {displayedMessages.length} 条发言
                </span>
              {/if}
            </div>
          {/if}
        </div>
      </div>
    </div>
  {:else if isSpectator && seed}
    {@const isOnline = seed.online !== false}
    {@const roomTitle = seed.roomId === "interconnect" ? interconnectRoomName : seed.roomId === "chat" ? "闲聊" : (seed.roomId ? `#${seed.roomId}` : "当前房间")}
    {@const isFocused = isOnline && seed.isFocused !== false}
    {@const visits = seed.totalVisits || seed.visitCount || 1}
    {@const isReturning = visits > 1}

    <div class="flex-1 min-h-0 flex flex-col md:grid md:grid-cols-[minmax(16.5rem,38%)_minmax(0,62%)] lg:grid-cols-[minmax(21rem,40%)_minmax(0,60%)] md:grid-rows-[minmax(0,1fr)] overflow-y-auto md:overflow-hidden custom-scrollbar">
      <!-- 左栏：旁观访客名片与简明说明 -->
      <div class="w-full md:min-h-0 border-b md:border-b-0 md:border-r border-(--chat-divider-color) flex flex-col">
        <div class="md:flex-1 md:min-h-0 md:overflow-y-auto custom-scrollbar p-4 pb-3 space-y-3">
        <div class="rounded-xl bg-(--btn-regular-bg) p-3.5 border border-black/5 dark:border-white/10 space-y-3">
          <div class="flex items-center gap-3">
            <button
              type="button"
              class="chat-avatar-zoom-btn relative shrink-0"
              aria-label="查看大图查看头像"
              onclick={(e) =>
                previewAvatar(
                  seed.avatar,
                  undefined,
                  seed.userKey || seed.name || "旁观者",
                  e.currentTarget,
                )}
            >
              <ChatAvatar
                src={seed.avatar}
                name={seed.userKey || seed.name || "旁观者"}
                size="lg"
                ring
              />
              {#if isOnline}
                <span
                  class="chat-online-dot {isFocused ? '' : 'chat-online-dot--away'} absolute -bottom-0.5 -right-0.5 border-[1.5px] border-white/80 dark:border-neutral-900/80 pointer-events-none"
                ></span>
              {:else}
                <span
                  class="w-3 h-3 rounded-full bg-neutral-400 absolute -bottom-0.5 -right-0.5 border-[1.5px] border-white/80 dark:border-neutral-900/80 pointer-events-none"
                ></span>
              {/if}
            </button>
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="text-[18px] md:text-base font-bold text-[var(--deep-text)] dark:text-white/90 break-words">
                  {seed.name || (isOnline ? "旁观者" : "历史访客")}
                </span>
                <span class="chat-role-badge chat-role-badge--tag">{isOnline ? "👁️ 旁观访客" : "🕒 历史访客"}</span>
                {#if isReturning && currentUser?.isAdmin}
                  <span class="chat-role-badge chat-role-badge--accent">常客 · 第 {visits} 次</span>
                {/if}
              </div>
              <div class="flex items-center gap-1.5 text-xs text-[var(--chat-meta-color)] mt-1 flex-wrap">
                {#if isOnline}
                  <span>当前在线</span>
                  <span>·</span>
                  <span>{isFocused ? "窗口活跃" : "后台离开"}</span>
                {:else}
                  <span>已离线</span>
                  {#if seed.disconnectedAt}
                    <span>·</span>
                    <span>{formatLastSeen(seed.disconnectedAt)}</span>
                  {/if}
                {/if}
              </div>
            </div>
          </div>

          <div class="chat-user-detail-subcard px-3 py-2 text-xs text-[var(--chat-meta-color)] leading-relaxed">
            {#if isReturning}
              已累计来访 {visits} 次，总驻留 {seed.totalDurationFormatted || (seed.totalDurationSec ? formatSecondsDuration(seed.totalDurationSec) : "一段时间")}。
            {:else if isOnline}
              只读旁观中，可浏览实时消息并同步收听点歌台广播。
            {:else}
              历史访客离线足迹记录，已归档驻留时长与访问房间。
            {/if}
          </div>
        </div>
        </div>

        <div class="shrink-0 px-4 pb-4 pt-2.5 md:border-t md:border-(--chat-divider-color)/60 flex items-center bg-[var(--skin-surface)]">
          <button
            type="button"
            disabled
            class="flex-1 h-9 px-3 text-xs text-[var(--chat-meta-color)] bg-black/5 dark:bg-white/5 rounded-xl flex items-center justify-center gap-1 cursor-not-allowed opacity-55 border-none select-none"
            aria-label="旁观者未登录，暂不支持提及"
          >
            <span class="font-bold opacity-60">@</span>
            <span>未登录无法提及</span>
          </button>
        </div>
      </div>

      <!-- 右栏：访客来访足迹网格 -->
      <div class="w-full md:min-w-0 md:min-h-0 flex flex-col">
        <div class="shrink-0 flex items-center justify-between gap-2 px-4 py-2.5 border-b border-(--chat-divider-color)">
          <span class="text-xs font-bold text-[var(--deep-text)]">
            {isOnline ? "访客在线与来访信息" : "历史访问足迹"}
          </span>
          <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-(--primary)/12 text-[var(--chat-accent-text)]">
            {roomTitle}
          </span>
        </div>

        <div class="md:flex-1 md:min-h-0 md:overflow-y-auto custom-scrollbar p-4 space-y-3">
          <div class="grid grid-cols-2 gap-2.5 text-xs">
            <div class="rounded-xl bg-(--btn-regular-bg) p-3 border border-black/5 dark:border-white/10 flex flex-col justify-between">
              <span class="text-[11px] text-[var(--chat-meta-color)]">{isOnline ? "当前所在房间" : "离开前所在房间"}</span>
              <span class="font-bold text-sm text-[var(--deep-text)] dark:text-white/90 mt-1 truncate">{roomTitle}</span>
            </div>

            <div class="rounded-xl bg-(--btn-regular-bg) p-3 border border-black/5 dark:border-white/10 flex flex-col justify-between">
              <span class="text-[11px] text-[var(--chat-meta-color)]">IP 归属地</span>
              <span class="font-bold text-sm text-[var(--deep-text)] dark:text-white/90 mt-1 truncate">{seed.location || "未知归属地"}</span>
            </div>

            <div class="rounded-xl bg-(--btn-regular-bg) p-3 border border-black/5 dark:border-white/10 flex flex-col justify-between">
              <span class="text-[11px] text-[var(--chat-meta-color)]">操作系统</span>
              <span class="font-bold text-xs text-[var(--deep-text)] dark:text-white/90 mt-1 truncate">{seed.device || "未知系统"}</span>
            </div>

            <div class="rounded-xl bg-(--btn-regular-bg) p-3 border border-black/5 dark:border-white/10 flex flex-col justify-between">
              <span class="text-[11px] text-[var(--chat-meta-color)]">来访频次</span>
              <span class="font-bold text-xs {isReturning ? 'text-(--primary)' : 'text-[var(--deep-text)] dark:text-white/90'} mt-1 truncate">
                {isReturning ? `累计来访 ${visits} 次` : "初次到访 (第 1 次)"}
              </span>
            </div>

            <div class="rounded-xl bg-(--btn-regular-bg) p-3 border border-black/5 dark:border-white/10 flex flex-col justify-between">
              <span class="text-[11px] text-[var(--chat-meta-color)]">{isOnline ? "本次在线时长" : "本次停留时长"}</span>
              <span class="font-bold text-xs text-[var(--deep-text)] dark:text-white/90 mt-1 truncate">
                {#if isOnline}
                  {seed.connectedAt ? formatConnectedDuration(seed.connectedAt) : "刚刚进入"}
                {:else}
                  {seed.durationFormatted || (seed.connectedAt ? formatConnectedDuration(seed.connectedAt) : "未知")}
                {/if}
              </span>
            </div>

            <div class="rounded-xl bg-(--btn-regular-bg) p-3 border border-black/5 dark:border-white/10 flex flex-col justify-between">
              <span class="text-[11px] text-[var(--chat-meta-color)]">累计停留时长</span>
              <span class="font-bold text-xs text-[var(--deep-text)] dark:text-white/90 mt-1 truncate">
                {seed.totalDurationFormatted || (seed.totalDurationSec ? formatSecondsDuration(seed.totalDurationSec) : (seed.durationFormatted || (seed.connectedAt ? formatConnectedDuration(seed.connectedAt) : "本次即首次")))}
              </span>
            </div>

            <div class="rounded-xl bg-(--btn-regular-bg) p-3 border border-black/5 dark:border-white/10 flex flex-col justify-between">
              <span class="text-[11px] text-[var(--chat-meta-color)]">首次到访</span>
              <span class="font-bold text-xs text-[var(--deep-text)] dark:text-white/90 mt-1 truncate tabular-nums">
                {seed.firstSeenAt ? formatFullDate(seed.firstSeenAt) : "本次会话"}
              </span>
            </div>

            <div class="rounded-xl bg-(--btn-regular-bg) p-3 border border-black/5 dark:border-white/10 flex flex-col justify-between">
              <span class="text-[11px] text-[var(--chat-meta-color)]">点歌台收听</span>
              <span class="font-bold text-xs {seed.isMuted === false ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--chat-meta-color)]'} mt-1 truncate">
                {#if isOnline}
                  {seed.isMuted === false ? "正在收听广播" : "已静音"}
                {:else}
                  {seed.isMuted === false ? "曾收听广播" : "未收听广播"}
                {/if}
              </span>
            </div>

            <div class="rounded-xl bg-(--btn-regular-bg) p-3 border border-black/5 dark:border-white/10 flex flex-col justify-between col-span-2">
              <span class="text-[11px] text-[var(--chat-meta-color)]">{isOnline ? "浏览状态" : "连接状态"}</span>
              {#if isOnline}
                <span class="font-bold text-xs {isFocused ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500'} mt-1">
                  {isFocused ? "窗口活跃浏览中" : "离开 (后台)"}
                </span>
              {:else}
                <span class="font-bold text-xs text-[var(--chat-meta-color)] mt-1">
                  已离线断开
                </span>
              {/if}
            </div>
          </div>

          {#if seed.roomsVisited && seed.roomsVisited.length > 0}
            <div class="rounded-xl bg-(--btn-regular-bg) p-3 border border-black/5 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span class="text-[var(--chat-meta-color)] shrink-0">游历房间</span>
              <div class="flex flex-wrap items-center gap-1.5">
                {#each seed.roomsVisited as r (r)}
                  <span class="px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/8 text-[11px] font-medium text-[var(--deep-text)]">
                    #{r === "interconnect" ? interconnectRoomName : r === "chat" ? "闲聊" : r}
                  </span>
                {/each}
              </div>
            </div>
          {/if}
        </div>
      </div>
    </div>
  {:else if profile}
    {@const localDisplayName = stripSiteSuffix(profile.name) || profile.name}
    {@const safeProfileUrl = sanitizeChatUrl(profile.url, false)}
    {@const liveProfileOnline = onlineMembers.find((m) => m.userKey === profile.userKey)}
    {@const profileLocation = liveProfileOnline?.location ?? profile.location}
    {@const profileIsOnline = Boolean(liveProfileOnline ?? profile.online)}
    {@const profileIsFocused = liveProfileOnline ? liveProfileOnline.isFocused !== false : (profile.isFocused !== false)}
    {@const profilePresenceMode = liveProfileOnline?.presenceMode ?? profile.presenceMode}
    {@const profileIsFallback = profileIsOnline && profilePresenceMode === "fallback"}
    {@const customStatusText = cleanCustomStatus(profile.status)}
    {@const showBasePresence = !profileIsOnline || !customStatusText || (!profileIsFallback && !profileIsFocused)}

    <div
      bind:this={bodyContainerEl}
      class="flex-1 min-h-0 flex flex-col md:grid md:grid-cols-[minmax(16.5rem,38%)_minmax(0,62%)] lg:grid-cols-[minmax(21rem,40%)_minmax(0,60%)] md:grid-rows-[minmax(0,1fr)] overflow-y-auto md:overflow-hidden custom-scrollbar"
      onscroll={(e) => handleScrollNearBottom(e.currentTarget)}
    >
      <!-- 左栏：名片核心、互动四格统计与固定底部操作 -->
      <div class="w-full md:min-h-0 border-b md:border-b-0 md:border-r border-(--chat-divider-color) flex flex-col">
        <div class="md:flex-1 md:min-h-0 md:overflow-y-auto custom-scrollbar chat-scrollbar-stable p-4 pb-3 space-y-3">
        <!-- 头部名片与签名 -->
        <div class="rounded-xl bg-(--btn-regular-bg) p-3.5 space-y-2.5">
          <div class="flex items-center gap-3">
            <button
              type="button"
              class="chat-avatar-zoom-btn relative shrink-0"
              aria-label={`查看大图查看 ${localDisplayName} 的头像`}
              onclick={(e) =>
                previewAvatar(
                  profile.avatar,
                  seed?.avatar || fallbackData?.profile.avatar,
                  localDisplayName,
                  e.currentTarget,
                )}
            >
              <ChatAvatar
                src={profile.avatar}
                alternateSrc={seed?.avatar || fallbackData?.profile.avatar}
                name={localDisplayName}
                size="lg"
                ring
              />
              {#if profileIsOnline}
                <span
                  title={profileIsFallback ? "在线" : profileIsFocused ? "在线" : "离开"}
                  class="chat-online-dot {profileIsFallback ? 'chat-online-dot--fallback' : profileIsFocused ? '' : 'chat-online-dot--away'} w-3! h-3! absolute -bottom-0.5 -right-0.5 border-2 border-white dark:border-neutral-900 pointer-events-none"
                ></span>
              {:else}
                <span
                  title="离线"
                  class="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white dark:border-neutral-900 bg-neutral-400 pointer-events-none"
                ></span>
              {/if}
            </button>

            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
                <span class="text-[18px] md:text-base font-bold text-[var(--deep-text)] truncate">
                  {localDisplayName}
                </span>
                <span class="chat-role-badge chat-role-badge--{profile.badgeType}">
                  {profile.badge}
                </span>
                {#if effectiveCustomBadges.length > 0}
                  {#each effectiveCustomBadges as b, idx (`${b.text}:${idx}`)}
                    <span class="chat-role-badge chat-role-badge--{b.color}">
                      {b.text}
                    </span>
                  {/each}
                {/if}
              </div>
              <div class="text-[11px] text-[var(--chat-meta-color)] mt-1 truncate flex items-center gap-1.5 flex-wrap">
                {#if showBasePresence}
                  <span>{profileIsOnline ? (profileIsFallback || profileIsFocused ? "在线" : "离开") : profilePending ? "—" : formatLastSeen(profile.lastSeenAt)}</span>
                {/if}

                {#if customStatusText}
                  {#if showBasePresence}
                    <span class="opacity-40 select-none">·</span>
                  {/if}
                  <span>{customStatusText}</span>
                {/if}

                {#if profileLocation}
                  <span class="opacity-40 select-none">·</span>
                  <span class="inline-flex items-center gap-1 font-medium text-[var(--chat-meta-color)]">
                    <svg
                      class="w-3 h-3 shrink-0 opacity-70"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
                      <circle cx="12" cy="10" r="3" />
                    </svg>
                    <span>{profileLocation}</span>
                  </span>
                {/if}

                {#if roomId === "interconnect"}
                  <span class="opacity-40 select-none">·</span>
                  <span>来自本站</span>
                {/if}
              </div>
            </div>
          </div>

          <div class="chat-user-detail-subcard text-xs leading-relaxed text-[var(--deep-text)]/90 px-2.5 py-2 rounded-lg break-words">
            <div class="chat-member-card-bio min-h-[1lh]">
              {#if profilePending && !profile.bio?.trim()}
                <span class="inline-block align-middle h-3 w-3/4 rounded bg-black/8 dark:bg-white/8 motion-safe:animate-pulse"></span>
              {:else if profile.bio?.trim()}
                {profile.bio.trim()}
              {:else}
                <span class="text-[var(--chat-meta-color)] opacity-80">这个人很懒，还没有填写个人简介~</span>
              {/if}
            </div>
          </div>

          {#if safeProfileUrl}
            <a
              href={safeProfileUrl}
              target="_blank"
              rel="noopener noreferrer"
              class="chat-user-detail-subcard flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs text-[var(--chat-accent-text)] hover:border-(--primary)/50 transition-colors no-underline"
            >
              <span class="truncate">{safeProfileUrl}</span>
              <span class="text-[10px] shrink-0 opacity-85">访问主页 ↗</span>
            </a>
          {/if}
        </div>

        {@render siteOriginCard(
          selfSite,
          selfSite?.name || "本站",
          undefined,
          localMatrixInfo
            ? {
                accountLabel: "Matrix 账号",
                matrixId: localMatrixInfo.matrixId,
                server: localMatrixInfo.server,
                serverLabel: "服务器",
              }
            : undefined,
        )}

        <!-- 2x2 互动与活跃统计 -->
        <div class="grid grid-cols-2 gap-2">
          <div class="rounded-xl bg-(--btn-regular-bg) px-3 py-2.5 flex items-center justify-between gap-2 min-h-9">
            <span class="text-[11px] text-[var(--chat-meta-color)]">聊天发言</span>
            {#if profilePending}
              <span class="inline-block w-8 h-3.5 bg-black/8 dark:bg-white/8 rounded-sm animate-pulse"></span>
            {:else}
              <span class="text-xs font-bold text-[var(--deep-text)] tabular-nums">
                {profile.stats.messageCount}
              </span>
            {/if}
          </div>
          <div class="rounded-xl bg-(--btn-regular-bg) px-3 py-2.5 flex items-center justify-between gap-2 min-h-9">
            <span class="text-[11px] text-[var(--chat-meta-color)]">累计点歌</span>
            {#if profilePending}
              <span class="inline-block w-8 h-3.5 bg-black/8 dark:bg-white/8 rounded-sm animate-pulse"></span>
            {:else}
              <span class="text-xs font-bold text-[var(--deep-text)] tabular-nums">
                {profile.stats.songRequestCount}
              </span>
            {/if}
          </div>
          <div class="rounded-xl bg-(--btn-regular-bg) px-3 py-2.5 flex items-center justify-between gap-2 min-h-9">
            <span class="text-[11px] text-[var(--chat-meta-color)]">初次来访</span>
            {#if profilePending}
              <span class="inline-block w-14 h-3.5 bg-black/8 dark:bg-white/8 rounded-sm animate-pulse"></span>
            {:else}
              <span class="text-[11px] font-bold text-[var(--deep-text)] tabular-nums truncate">
                {formatJoinTime(profile.firstSeenAt)}
              </span>
            {/if}
          </div>
          <div class="rounded-xl bg-(--btn-regular-bg) px-3 py-2.5 flex items-center justify-between gap-2 min-h-9">
            <span class="text-[11px] text-[var(--chat-meta-color)]">最近活跃</span>
            {#if profilePending}
              <span class="inline-block w-10 h-3.5 bg-black/8 dark:bg-white/8 rounded-sm animate-pulse"></span>
            {:else}
              <span class="text-[11px] font-bold tabular-nums truncate {profileIsOnline ? (profileIsFallback ? 'text-[var(--chat-meta-color)]' : profileIsFocused ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400') : 'text-[var(--deep-text)]'}">
                {profileIsOnline ? (profileIsFallback || profileIsFocused ? formatActiveStat(true, profile.lastSeenAt) : "离开") : formatActiveStat(false, profile.lastSeenAt)}
              </span>
            {/if}
          </div>
        </div>

        {@render memberPreferenceCard(profile)}
        </div>

        <!-- 快捷主操作按钮 -->
        <div class="shrink-0 px-4 pb-4 pt-2.5 md:border-t md:border-(--chat-divider-color)/60 flex items-center bg-[var(--skin-surface)]">
          {#if isSelf}
            <button
              type="button"
              class="chat-send-btn chat-member-card-primary-btn flex-1 h-9! rounded-xl! text-xs!"
              onclick={() => {
                onClose();
                onEditSelf();
              }}
            >
              编辑我的资料
            </button>
          {:else}
            {@const isExternalProfile = Boolean(isExternalUser || matrixUserId || isExternalMatrixIdentity(profile))}
            {@const mentionDisabled = isExternalProfile && roomId !== "interconnect"}
            {@const mentionDisplayName = isExternalProfile
              ? resolveExternalOrigin({ name: profile.name, userKey: profile.userKey, badge: profile.badge, site: profile.site, siteUrl: profile.siteUrl, url: profile.url }, interconnectSites).cleanName || stripSiteSuffix(profile.name) || profile.name
              : stripSiteSuffix(profile.name) || profile.name}
            <button
              type="button"
              disabled={mentionDisabled}
              class="{mentionDisabled ? 'chat-dialog-secondary-action bg-black/5 dark:bg-white/5 text-[var(--chat-meta-color)] opacity-50 cursor-not-allowed select-none' : 'chat-send-btn'} chat-member-card-primary-btn flex-1 h-9! rounded-xl! text-xs! truncate px-3!"
              aria-label={mentionDisabled ? `仅可在${interconnectRoomName}中提及站外茶友` : `在聊天中 @${mentionDisplayName}`}
              onclick={() => {
                if (mentionDisabled) return;
                onClose();
                onMention(mentionDisplayName, profile.userKey);
              }}
            >
              {#if mentionDisabled}
                仅{interconnectRoomName}可提及
              {:else}
                @ {mentionDisplayName}
              {/if}
            </button>
          {/if}
        </div>
      </div>

      <!-- 右栏：最近发言 / 点过的歌 / 歌单 / 头衔管理 -->
      <div class="w-full md:min-w-0 md:min-h-0 flex flex-col">
        <div class="shrink-0 sticky top-0 z-10 bg-[var(--skin-surface)] backdrop-blur-md md:static flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 px-3 py-2 md:px-4 md:py-2.5 border-b border-(--chat-divider-color)">
          <div class="chat-detail-tabs w-full lg:w-auto min-w-0" role="tablist" aria-label="成员详情分类">
            <button
              type="button"
              role="tab"
              aria-selected={localDetailTab === "messages"}
              disabled={localMessagesDisabled}
              class="chat-detail-tab {localDetailTab === 'messages' ? 'is-active' : ''}"
              onclick={() => {
                if (!localMessagesDisabled) localDetailTab = "messages";
              }}
            >
              <span>最近发言</span>
              <span class="min-w-[3ch] text-center opacity-80 tabular-nums text-[11px]">
                {profilePending ? "—" : profile.stats.messageCount}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={localDetailTab === "tracks"}
              disabled={localTracksDisabled}
              class="chat-detail-tab {localDetailTab === 'tracks' ? 'is-active' : ''}"
              onclick={() => {
                if (!localTracksDisabled) localDetailTab = "tracks";
              }}
            >
              <span>点过的歌</span>
              <span class="min-w-[3ch] text-center opacity-80 tabular-nums text-[11px]">
                {profilePending ? "—" : totalSongCount}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={localDetailTab === "playlists"}
              disabled={localPlaylistsDisabled}
              class="chat-detail-tab {localDetailTab === 'playlists' ? 'is-active' : ''}"
              onclick={() => {
                if (!localPlaylistsDisabled) localDetailTab = "playlists";
              }}
            >
              <span>歌单</span>
              <span class="min-w-[3ch] text-center opacity-80 tabular-nums text-[11px]">{remoteProfile ? profile.playlists.length : "—"}</span>
            </button>
            {#if currentUser?.isAdmin}
              <button
                type="button"
                role="tab"
                aria-selected={localDetailTab === "badges"}
                class="chat-detail-tab {localDetailTab === 'badges' ? 'is-active' : ''}"
                onclick={() => (localDetailTab = "badges")}
              >
                <span>成员管理</span>
              </button>
            {/if}
          </div>

          {#if localDetailTab === "tracks"}
            <div class="grid grid-cols-2 w-full lg:inline-flex lg:w-auto items-center gap-0.5 rounded-lg bg-(--btn-regular-bg) p-0.5 shrink-0" role="tablist" aria-label="点歌视图切换">
              <button
                type="button"
                role="tab"
                aria-selected={trackTab === "recent"}
                class="px-2.5 py-1 lg:py-0.5 rounded-md text-xs lg:text-[11px] font-medium border-none cursor-pointer transition-colors {trackTab === 'recent' ? 'bg-(--primary) text-white' : 'bg-transparent text-[var(--chat-meta-color)] hover:text-[var(--deep-text)]'}"
                onclick={() => handleSwitchTrackTab("recent")}
              >
                按时间
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={trackTab === "top"}
                class="px-2.5 py-1 lg:py-0.5 rounded-md text-xs lg:text-[11px] font-medium border-none cursor-pointer transition-colors {trackTab === 'top' ? 'bg-(--primary) text-white' : 'bg-transparent text-[var(--chat-meta-color)] hover:text-[var(--deep-text)]'}"
                onclick={() => handleSwitchTrackTab("top")}
              >
                按次数
              </button>
            </div>
          {/if}
        </div>

        <div
          class="md:flex-1 md:min-h-0 md:overflow-y-auto custom-scrollbar chat-scrollbar-stable px-4 py-3 space-y-2.5"
          onscroll={(e) => handleScrollNearBottom(e.currentTarget)}
        >
          {#if localDetailTab === "tracks"}
            {#if profilePending}
              <div class="h-5 w-2/3 rounded-full bg-black/6 dark:bg-white/8 motion-safe:animate-pulse"></div>
            {:else}
              <div class="flex min-h-5 flex-wrap items-center gap-1.5">
                <span class="text-[11px] font-medium text-[var(--chat-meta-color)] mr-0.5">常点歌手</span>
                {#each topArtists as item (item.artist)}
                  <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-(--btn-regular-bg) text-[11px] font-medium text-[var(--deep-text)]">
                    <span class="truncate max-w-[9rem]">{item.artist}</span>
                    <span class="text-[10px] text-[var(--chat-accent-text)] font-semibold tabular-nums">
                      {item.count} 次
                    </span>
                  </span>
                {:else}
                  <span class="text-[11px] text-[var(--chat-meta-color)]">{profileLoadFailed && !remoteProfile ? "暂时无法获取" : "暂无点歌偏好"}</span>
                {/each}
              </div>
            {/if}

            {#if trackTab === "recent"}
              {#if profilePending}
                <div class="space-y-1.5 py-0.5" aria-busy="true" aria-label="正在同步点歌记录">
                  {#each [1, 2, 3, 4, 5] as skeletonIdx (skeletonIdx)}
                    <div class="flex items-center gap-2.5 p-2 rounded-xl bg-(--btn-regular-bg)/50 animate-pulse">
                      <span class="w-5 text-center text-[10px] text-transparent select-none shrink-0">0</span>
                      <div class="w-9 h-9 rounded-lg bg-black/8 dark:bg-white/8 shrink-0"></div>
                      <div class="min-w-0 flex-1 space-y-1.5">
                        <div class="h-3.5 bg-black/8 dark:bg-white/8 rounded-md w-3/5"></div>
                        <div class="h-2.5 bg-black/6 dark:bg-white/6 rounded-md w-2/5"></div>
                      </div>
                    </div>
                  {/each}
                </div>
              {:else if displayedTracks.length === 0}
                <div class="flex flex-col items-center justify-center py-10 px-4 text-center rounded-xl bg-(--btn-regular-bg)/60">
                  <div class="w-9 h-9 rounded-full bg-(--primary)/12 flex items-center justify-center text-sm text-(--primary) mb-2">♪</div>
                  <div class="text-xs font-medium text-[var(--deep-text)]/80">暂无点歌记录</div>
                  <div class="text-[11px] text-[var(--chat-meta-color)] mt-0.5">TA 还没有在本房间点过歌~</div>
                </div>
              {:else}
                <div class="space-y-1.5" style="contain: layout style;">
                  {#each displayedTracks as item, idx (item.logId ? `log-${item.logId}` : `local-${idx}-${item.track.id}-${item.requestedAt}`)}
                    <div class="flex items-center gap-2.5 p-2 rounded-xl bg-(--btn-regular-bg)/70 hover:bg-(--btn-regular-bg) transition-colors">
                      <span class="w-5 text-center text-[10px] font-semibold text-[var(--chat-meta-color)] tabular-nums shrink-0">
                        {idx + 1}
                      </span>
                      <div class="w-9 h-9 rounded-lg overflow-hidden shrink-0 bg-(--primary)/12 flex items-center justify-center">
                        {#if item.track.cover}
                          <img src={item.track.cover} alt="" loading="lazy" decoding="async" class="w-full h-full object-cover" />
                        {:else}
                          <span class="text-xs text-(--primary)">♪</span>
                        {/if}
                      </div>
                      <div class="min-w-0 flex-1">
                        <div class="text-xs font-semibold text-[var(--deep-text)] truncate">
                          {item.track.title}
                        </div>
                        <div class="text-[11px] text-[var(--chat-meta-color)] truncate mt-0.5">
                          {item.track.artist}
                          {#if item.requestedAt}
                            · {formatTrackTime(item.requestedAt)}
                          {/if}
                          {#if item.requestCount > 1}
                            · 点过 {remoteHasMore ? "至少 " : ""}{item.requestCount} 次
                          {/if}
                        </div>
                      </div>
                      {#if onEnqueueTrack}
                        <button
                          type="button"
                          class="chat-detail-row-action"
                          onclick={(event) => {
                            onEnqueueTrack(item.track, event.currentTarget);
                          }}
                        >
                          + 点歌
                        </button>
                      {/if}
                    </div>
                  {/each}
                </div>

                <div class="pt-2 pb-1 flex items-center justify-center">
                  {#if isLoadingMore}
                    <span class="text-[11px] text-[var(--chat-meta-color)]">正在加载更多点歌记录...</span>
                  {:else if tracksLoadFailed}
                    <button type="button" class="btn-regular h-8 px-3.5 rounded-lg text-[11px] font-medium cursor-pointer border-none" onclick={() => void loadMoreTracks()}>
                      加载失败，点击重试
                    </button>
                  {:else if hasMoreTracks}
                    <button
                      type="button"
                      class="btn-regular h-8 px-3.5 rounded-lg text-[11px] font-medium cursor-pointer border-none"
                      onclick={() => void loadMoreTracks()}
                    >
                      向下滚动或点击加载更多
                    </button>
                  {:else}
                    <span class="text-[11px] text-[var(--chat-meta-color)] opacity-80">
                      已展示全部 {displayedTracks.length} 首点歌记录
                    </span>
                  {/if}
                </div>
              {/if}
            {:else if trackTab === "top"}
              {#if profilePending}
                <div class="space-y-1.5 py-0.5" aria-busy="true" aria-label="正在同步点歌排行">
                  {#each [1, 2, 3, 4, 5] as skeletonIdx (skeletonIdx)}
                    <div class="flex items-center gap-2.5 p-2 rounded-xl bg-(--btn-regular-bg)/50 animate-pulse">
                      <span class="w-5 text-center text-[10px] text-transparent select-none shrink-0">#0</span>
                      <div class="w-9 h-9 rounded-lg bg-black/8 dark:bg-white/8 shrink-0"></div>
                      <div class="min-w-0 flex-1 space-y-1.5">
                        <div class="h-3.5 bg-black/8 dark:bg-white/8 rounded-md w-3/5"></div>
                        <div class="h-2.5 bg-black/6 dark:bg-white/6 rounded-md w-2/5"></div>
                      </div>
                    </div>
                  {/each}
                </div>
              {:else if topTracks.length === 0}
                <div class="flex flex-col items-center justify-center py-10 px-4 text-center rounded-xl bg-(--btn-regular-bg)/60">
                  <div class="w-9 h-9 rounded-full bg-(--primary)/12 flex items-center justify-center text-sm text-(--primary) mb-2">♪</div>
                  <div class="text-xs font-medium text-[var(--deep-text)]/80">暂无点歌排行</div>
                  <div class="text-[11px] text-[var(--chat-meta-color)] mt-0.5">点过的歌曲会在这里自动统计次数~</div>
                </div>
              {:else}
                <div class="space-y-1.5" style="contain: layout style;">
                  {#each topTracks as item, idx (`${item.track.id}:${idx}`)}
                    <div class="flex items-center gap-2.5 p-2 rounded-xl bg-(--btn-regular-bg)/70 hover:bg-(--btn-regular-bg) transition-colors">
                      <span class="w-5 text-center text-[10px] font-bold tabular-nums shrink-0 {idx < 3 ? 'text-[var(--chat-accent-text)]' : 'text-[var(--chat-meta-color)]'}">
                        #{idx + 1}
                      </span>
                      <div class="w-9 h-9 rounded-lg overflow-hidden shrink-0 bg-(--primary)/12 flex items-center justify-center">
                        {#if item.track.cover}
                          <img src={item.track.cover} alt="" loading="lazy" decoding="async" class="w-full h-full object-cover" />
                        {:else}
                          <span class="text-xs text-(--primary)">♪</span>
                        {/if}
                      </div>
                      <div class="min-w-0 flex-1">
                        <div class="text-xs font-semibold text-[var(--deep-text)] truncate">
                          {item.track.title}
                        </div>
                        <div class="text-[11px] text-[var(--chat-meta-color)] truncate mt-0.5">
                          {item.track.artist} · 点过 {remoteHasMore ? "至少 " : ""}{item.requestCount} 次
                        </div>
                      </div>
                      {#if onEnqueueTrack}
                        <button
                          type="button"
                          class="chat-detail-row-action"
                          onclick={(event) => {
                            onEnqueueTrack(item.track, event.currentTarget);
                          }}
                        >
                          + 点歌
                        </button>
                      {/if}
                    </div>
                  {/each}
                </div>
              {/if}
            {/if}
          {:else if localDetailTab === "messages"}
            {#if profilePending}
              {@render historySkeleton()}
            {:else if displayedMessages.length === 0}
              <div class="flex flex-col items-center justify-center py-12 px-4 text-center rounded-xl bg-(--btn-regular-bg)/60">
                <div class="text-xs font-medium text-[var(--deep-text)]/80">暂无近期发言</div>
                <div class="text-[11px] text-[var(--chat-meta-color)] mt-1">当前缓存或近期记录中没有该成员的消息~</div>
              </div>
            {:else}
              <div class="space-y-2">
                {#each displayedMessages as msg (msg.msgUid)}
                  <button
                    type="button"
                    class="w-full text-left p-3 rounded-xl bg-(--btn-regular-bg)/70 hover:bg-(--btn-regular-bg) transition-colors border-none cursor-pointer flex items-center justify-between gap-3"
                    onclick={() => {
                      onClose();
                      onJumpToMessage?.(msg.msgUid);
                    }}
                  >
                    <div class="min-w-0 flex-1 space-y-1">
                      <div class="text-xs leading-relaxed text-[var(--deep-text)]/95 break-words line-clamp-3">
                        {formatMessageSummary(msg)}
                      </div>
                      <div class="text-[11px] text-[var(--chat-meta-color)] tabular-nums">
                        {formatTrackTime(msg.createdAt)}
                      </div>
                    </div>
                    {#if onJumpToMessage}
                      <span class="chat-detail-row-action">
                        定位 ↑
                      </span>
                    {/if}
                  </button>
                {/each}
              </div>

              <div class="pt-2 pb-1 flex items-center justify-center">
                {#if isLoadingMoreMessages}
                  <span class="text-[11px] text-[var(--chat-meta-color)]">正在加载更多发言...</span>
                {:else if messagesLoadFailed}
                  <button type="button" class="btn-regular h-8 px-3.5 rounded-lg text-[11px] font-medium cursor-pointer border-none" onclick={() => void loadMoreMessages()}>
                    加载失败，点击重试
                  </button>
                {:else if hasMoreMessages}
                  <button
                    type="button"
                    class="btn-regular h-8 px-3.5 rounded-lg text-[11px] font-medium cursor-pointer border-none"
                    onclick={() => void loadMoreMessages()}
                  >
                    向下滚动或点击加载更多
                  </button>
                {:else}
                  <span class="text-[11px] text-[var(--chat-meta-color)] opacity-80">
                    已展示全部 {displayedMessages.length} 条发言
                  </span>
                {/if}
              </div>
            {/if}
          {:else if localDetailTab === "playlists"}
            {#if profilePending}
              {@render historySkeleton()}
            {:else if profile.playlists.length === 0}
              <div class="py-10 px-4 text-center rounded-xl bg-(--btn-regular-bg)/60 text-xs text-[var(--chat-meta-color)]">
                {remoteProfile ? "暂无公开歌单" : "暂时无法获取歌单"}
              </div>
            {:else}
              <div class="space-y-2">
                {#each profile.playlists as pl, idx (`${pl.id}:${idx}`)}
                  <button
                    type="button"
                    class="w-full flex items-center gap-3 p-2.5 rounded-xl bg-(--btn-regular-bg)/75 hover:bg-(--btn-regular-bg) transition-colors text-left border border-black/5 dark:border-white/8 cursor-pointer"
                    onclick={() => {
                      onClose();
                      onOpenPlaylist?.(pl.id, pl);
                    }}
                  >
                    <div class="w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-(--primary)/12 flex items-center justify-center">
                      {#if pl.coverUrl}
                        <img src={pl.coverUrl} alt="" loading="lazy" decoding="async" class="w-full h-full object-cover" />
                      {:else}
                        <span class="text-sm text-(--primary)">♪</span>
                      {/if}
                    </div>
                    <div class="min-w-0 flex-1">
                      <div class="text-xs font-semibold text-[var(--deep-text)] truncate">{pl.title}</div>
                      <div class="text-[11px] text-[var(--chat-meta-color)] truncate mt-0.5">
                        {formatPlatformLabel(pl.platform)} · {pl.trackCount} 首
                      </div>
                    </div>
                    <span class="chat-detail-row-action">查看 →</span>
                  </button>
                {/each}
              </div>
            {/if}
          {:else if localDetailTab === "badges" && currentUser?.isAdmin}
            {@render badgeManagerCard(
              profile.badge,
              profile.badgeType,
              isExternalUser || profile.userKey.startsWith("matrix:") || profile.userKey.startsWith("@"),
            )}
          {/if}
        </div>
      </div>
    </div>
  {/if}
</ChatModal>
