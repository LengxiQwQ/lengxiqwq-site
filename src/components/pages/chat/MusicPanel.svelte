<script lang="ts">
import { onMount, untrack } from "svelte";
import MusicHistorySection from "./music/MusicHistorySection.svelte";
import MusicPlayerHeader from "./music/MusicPlayerHeader.svelte";
import MusicPlaylistsSection from "./music/MusicPlaylistsSection.svelte";
import MusicRotationModal from "./music/MusicRotationModal.svelte";
import MusicSearchSection from "./music/MusicSearchSection.svelte";
import MusicTrackContextMenu from "./music/MusicTrackContextMenu.svelte";
import {
	MusicPanelController,
	setMusicPanelContext,
} from "./music/musicPanelState.svelte";
import { useChat } from "./stores/chatContext.svelte";

interface Props {
	onClose?: () => void;
}

const { onClose }: Props = $props();

const chat = useChat();
const mp = setMusicPanelContext(new MusicPanelController(chat));

let musicPanelEl: HTMLElement | null = $state(null);

export function toggleListenControl(): void {
	mp.toggleListen();
}

export function startListeningControl(): void {
	if (!mp.isListening) mp.startOrResumeAudio();
}

export function pauseListeningControl(): void {
	if (mp.isListening || mp.listenIntent) mp.muteLocally();
}

export function openPlayerTab(): void {
	mp.activeTab = "player";
}

onMount(() => mp.mountLifecycle());

// 歌单与历史共用列表行距，跨手机断点时同步虚拟滚动估算
$effect(() => {
	const el = musicPanelEl;
	if (!el) return;
	const phoneQuery = window.matchMedia("(width < 768px)");
	const syncRowH = () => {
		const nextH =
			Number.parseFloat(
				getComputedStyle(el).getPropertyValue("--chat-track-row-pitch"),
			) || mp.desktopPlaylistRowHeight;
		if (nextH > 0 && nextH !== mp.playlistRowHeight) {
			mp.playlistRowHeight = nextH;
		}
	};
	syncRowH();
	phoneQuery.addEventListener("change", syncRowH);
	return () => phoneQuery.removeEventListener("change", syncRowH);
});

$effect(() => mp.syncAudioElement(chat.music.chatAudio));

$effect(() => {
	const loudness = mp.volume;
	mp.player?.setVolume(loudness);
});

$effect(() => {
	mp.syncCurrentPlayToPlayer();
});

$effect(() => mp.syncUserFavorites());
$effect(() => mp.syncCurrentTrackFavoriteStatus());

$effect(() => {
	mp.syncEnqueuingAndSwitching();
});

$effect(() => {
	mp.syncRotationExtraQueue();
});

// 点播优先防打扰切换：首次加载无点播且有轮播时默认展示轮播；自己点歌必切到点播；
// 别人点歌仅在 0 → >0 且用户未手动切轮播、未向下翻看轮播列表时自动切换；点播播完归零不自动切回轮播
let hasInitializedQueueTab = false;
let prevRequestQueueLen = 0;

$effect(() => {
	const qLen = mp.queue.length;
	const rLen = mp.rotationQueue.length;
	if (!hasInitializedQueueTab && (qLen > 0 || rLen > 0)) {
		hasInitializedQueueTab = true;
		if (!untrack(() => mp.hasUserManuallySwitchedQueueTab)) {
			mp.queueTab = qLen > 0 ? "request" : "rotation";
		}
	} else if (qLen > prevRequestQueueLen) {
		const myUserKey = untrack(() => chat.session.currentUser?.userKey);
		const addedByMe = Boolean(
			myUserKey &&
				mp.queue
					.slice(prevRequestQueueLen)
					.some((item) => item.requesterKey === myUserKey),
		);
		if (addedByMe) {
			mp.queueTab = "request";
		} else if (
			prevRequestQueueLen === 0 &&
			!untrack(() => mp.hasUserManuallySwitchedQueueTab) &&
			!untrack(() => mp.isUserBrowsingRotation)
		) {
			mp.queueTab = "request";
		}
	}
	prevRequestQueueLen = qLen;
});

$effect(() => {
	mp.syncExternalRequests();
});

$effect(() => {
	mp.syncPlaylistAuthReset();
});

$effect(() => {
	mp.syncPlaylistFilterDebounce();
});

$effect(() => {
	mp.syncSearchClearWhenEmpty();
});

$effect(() => {
	if (
		mp.rotationExpanded &&
		(mp.roomId !== mp.rotationDialogRoom ||
			mp.chatServerUrl !== mp.rotationDialogServer)
	) {
		mp.closeRotationSettings();
	}
});

$effect(() => {
	void mp.roomId;
	void mp.chatServerUrl;
	void mp.personalPlaylistAuth;
	void chat.music.playlistRefreshSeq;
	if (mp.activeTab === "playlist") {
		void mp.loadPlaylists();
	}
});

$effect(() => {
	if (mp.activeTab === "history") {
		const tab = mp.historyFilterType;
		void mp.historySort;
		void mp.selectedRequesterKey;
		void mp.roomId;
		untrack(() => {
			void mp.loadHistoryPage(tab, false);
		});
	}
});

$effect(() => {
	mp.syncPlaybackStatusToEngine();
});
</script>

<aside
  bind:this={musicPanelEl}
  class="chat-music-panel flex flex-col h-full w-full min-h-0 overflow-hidden select-none"
  aria-label="点歌台"
>
  <MusicPlayerHeader {onClose} />

  {#if mp.activeTab === "search"}
    <MusicSearchSection />
  {:else if mp.activeTab === "playlist"}
    <MusicPlaylistsSection />
  {:else if mp.activeTab === "history"}
    <MusicHistorySection />
  {/if}

  <MusicRotationModal />
  <MusicTrackContextMenu />
</aside>
