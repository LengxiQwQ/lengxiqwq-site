<script lang="ts">
import { onMount, tick, untrack } from "svelte";
import type { ChatRoomMeta, InterconnectSite } from "@/types/chatConfig";
import { isChatMockMode } from "./chatMockData";
import { privateMusic } from "./chatPrivateMusic.svelte";
import { installChatKeyboardViewport } from "./chatViewport";
import { updatePlaybackDiagnostic } from "./musicTrace";
import type { ChatMusicTrack } from "./musicTypes";
import { normalizeServerUrl } from "./services/format";
import { resolveChatShell } from "./shells/registry";
import {
	type ChatRuntimeConfig,
	setChatContext,
} from "./stores/chatContext.svelte";
import { ChatEngine } from "./stores/chatEngine.svelte";
import { ChatMusicStore } from "./stores/chatMusicStore.svelte";
import { ChatRoomStore } from "./stores/chatRoomStore.svelte";
import { ChatSessionStore } from "./stores/chatSession.svelte";
import { ChatThemeStore } from "./stores/chatTheme.svelte";

interface Props {
	chatServerUrl?: string;
	walineServerUrl?: string;
	playlistOutApiUrl?: string;
	rooms?: ChatRoomMeta[];
	enableImageUpload?: boolean;
	stickerPackUrls?: string[];
	musicTracks?: ChatMusicTrack[];
	initialMusicVolume?: number;
	interconnectSites?: InterconnectSite[];
	siteAvatar?: string;
}

const {
	chatServerUrl = "",
	walineServerUrl = "",
	playlistOutApiUrl = "https://playlistout-api.lengxiqwq.com",
	rooms = [{ id: "chat", name: "闲聊", subtitle: "随便聊聊日常与折腾" }],
	enableImageUpload = true,
	stickerPackUrls = [
		"/assets/stickers/qq",
		"/assets/stickers/bmoji",
		"/assets/stickers/miku",
	],
	musicTracks = [],
	initialMusicVolume = 0.8,
	interconnectSites = [],
	siteAvatar = "",
}: Props = $props();

const mockMode = isChatMockMode();

const config: ChatRuntimeConfig = {
	get chatServerUrl() {
		return mockMode ? "" : chatServerUrl;
	},
	get normalizedChatServer() {
		return mockMode ? "" : normalizeServerUrl(chatServerUrl);
	},
	get walineServerUrl() {
		return mockMode ? "" : walineServerUrl;
	},
	get playlistOutApiUrl() {
		return playlistOutApiUrl;
	},
	get rooms() {
		return rooms;
	},
	get enableImageUpload() {
		return enableImageUpload;
	},
	get stickerPackUrls() {
		return stickerPackUrls;
	},
	get musicTracks() {
		return musicTracks;
	},
	get initialMusicVolume() {
		return initialMusicVolume;
	},
	get interconnectSites() {
		return interconnectSites;
	},
	get siteAvatar() {
		return siteAvatar;
	},
};

const theme = new ChatThemeStore();
const session = new ChatSessionStore();
const room = new ChatRoomStore(untrack(() => rooms));
const music = new ChatMusicStore(untrack(() => initialMusicVolume));
const engine = new ChatEngine(config, theme, session, room, music);

setChatContext({ config, theme, session, room, music, engine });

const OWNER_ASSISTANT_ROOM: ChatRoomMeta = {
	id: "assistant",
	name: "冷汐的 AI 小助理",
	subtitle: "AI 对话与资料查询",
	adminOnly: true,
};

const ActiveShell = $derived(resolveChatShell(theme.layoutPreset));

$effect(() => {
	room.rooms = session.currentUser?.isAdmin
		? [...rooms, OWNER_ASSISTANT_ROOM]
		: rooms;
});

$effect(() => {
	if (!session.currentUser?.isAdmin && room.currentRoom === "assistant") {
		room.roomMessageCache.delete("assistant");
		engine.selectRoom(rooms[0]?.id || "chat");
	}
});

$effect(() => {
	if (session.currentUser?.isAdmin) {
		void engine.refreshSpectatorHistory();
	} else {
		room.spectatorHistory = [];
	}
});

$effect(() => {
	void session.currentUser?.userKey;
	void music.mobilePlaybackStatus.isMuted;
	void privateMusic.isPlaying;
	void privateMusic.isMuted;
	void privateMusic.volume;
	void session.connectionState;
	void room.currentRoom;
	engine.reportAudioState();
});

$effect(() => {
	void room.currentRoom;
	void session.currentUser?.userKey;
	void session.connectionState;
	void session.isEffectiveFocused;
	engine.reportFocusState();
});

$effect(() => theme.preloadPanelBackgrounds());

$effect(() => {
	if (session.mobileDrawer !== "none") {
		theme.panelBgReady = true;
	}
	if (session.mobileDrawer === "music") {
		engine.ensureMusicPanelLoaded();
	}
	if (session.mobileDrawer === "room") {
		engine.runSecondaryStartup();
	}
});

$effect(() => {
	if (session.externalPlaylistRequest || music.musicState?.current) {
		engine.ensureMusicPanelLoaded();
	}
});

$effect(() => {
	if (music.musicPanelRef && engine.pendingOpenPlayerTab) {
		engine.pendingOpenPlayerTab = false;
		music.musicPanelRef.openPlayerTab?.();
	}
});

$effect(() => {
	if (!music.pendingSongListen) return;
	const { room: targetRoom, playUid } = music.pendingSongListen;
	if (
		targetRoom !== room.currentRoom ||
		music.musicState?.current?.uid !== playUid
	) {
		music.pendingSongListen = null;
	} else if (music.musicPanelRef) {
		music.pendingSongListen = null;
		void tick().then(() => {
			if (
				targetRoom === room.currentRoom &&
				music.musicState?.current?.uid === playUid
			) {
				music.musicPanelRef?.startListeningControl?.();
			}
		});
	}
});

$effect(() => {
	if (session.showAuthModal) {
		session.showUserDetailModal = false;
		session.showProfileModal = false;
		session.showRoomInfoModal = false;
		session.showStatsModal = false;
		session.centerViewMode = "chat";
		session.splitRoomOpen = false;
		engine.ensureModalLoaded("auth");
	}
});

$effect(() => {
	if (session.showPollCreateModal) engine.ensureModalLoaded("poll");
});
$effect(() => {
	if (session.showProfileModal) engine.ensureModalLoaded("profile");
});
$effect(() => {
	if (session.showUserDetailModal) engine.ensureModalLoaded("userDetail");
});
$effect(() => {
	if (session.showRoomInfoModal) engine.ensureModalLoaded("roomInfo");
});
$effect(() => {
	if (session.showStatsModal) engine.ensureModalLoaded("statsModal");
});
$effect(() => {
	if (session.centerViewMode === "stats") engine.ensureModalLoaded("statsView");
});
$effect(() => {
	const placement = session.inspectorPlacement;
	if (placement === "split" || placement === "center") {
		engine.ensureModalLoaded("inspector");
	} else if (placement === "modal") {
		engine.ensureModalLoaded("threadModal");
	}
});
$effect(() => {
	if (session.sourceModalMessage) engine.ensureModalLoaded("sourceModal");
});

$effect(() => {
	updatePlaybackDiagnostic(
		music.musicState?.current ?? null,
		music.localAudioDiagnostic,
		room.activeMeta.name,
		session.connectionState === "connected",
	);
});

$effect(() => {
	if (
		music.rotationAction?.offer &&
		!music.musicState?.rotationQueue?.some(
			(item) => (item.entryId ?? item.id) === music.rotationAction?.entryId,
		)
	) {
		music.rotationOfferOpen = true;
	}
});

$effect(() => {
	const userKey = session.currentUser?.userKey;
	if (mockMode || !engine.hasAppMounted || !userKey) return;
	untrack(() => {
		session.syncPushForUser(config.normalizedChatServer, userKey);
	});
});

onMount(() => {
	// 全站主题由宿主统一维护，聊天工作区挂载时仅标记自身水合就绪以切走首帧占位骨架
	const chatPageEl = document.getElementById("chat-page");
	chatPageEl?.setAttribute("data-chat-hydrated", "true");

	// 弹窗、灯箱关闭时可能以脚本恢复焦点，沿用触发操作的输入方式。
	const root = document.documentElement;
	const onPointer = () => root.toggleAttribute("data-chat-pointer", true);
	const onKeyboard = (event: KeyboardEvent) => {
		if (
			!event.isComposing &&
			!event.metaKey &&
			!event.ctrlKey &&
			!event.altKey
		) {
			root.removeAttribute("data-chat-pointer");
		}
	};
	window.addEventListener("pointerdown", onPointer, true);
	window.addEventListener("keydown", onKeyboard, true);

	const cleanupViewport = installChatKeyboardViewport();
	const cleanupEngine = engine.mount();
	return () => {
		window.removeEventListener("pointerdown", onPointer, true);
		window.removeEventListener("keydown", onKeyboard, true);
		root.removeAttribute("data-chat-pointer");
		chatPageEl?.removeAttribute("data-chat-hydrated");
		cleanupEngine();
		cleanupViewport();
	};
});
</script>

<ActiveShell forceSplitLayout={theme.layoutPreset === "focus"} />
