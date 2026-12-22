<script lang="ts">
import { onMount, untrack } from "svelte";
import {
	formatPrivateMusicSec,
	privateMusic,
	toChatMusicTrack,
} from "./chatPrivateMusic.svelte";
import { CHAT_MOBILE_MEDIA_QUERY } from "./chatViewport";
import MusicHistorySection from "./music/MusicHistorySection.svelte";
import MusicPlayerHeader from "./music/MusicPlayerHeader.svelte";
import MusicPlaylistContextMenu from "./music/MusicPlaylistContextMenu.svelte";
import MusicPlaylistsSection from "./music/MusicPlaylistsSection.svelte";
import MusicRotationModal from "./music/MusicRotationModal.svelte";
import MusicSearchSection from "./music/MusicSearchSection.svelte";
import MusicTrackContextMenu from "./music/MusicTrackContextMenu.svelte";
import { resolveMusicThumbUrl } from "./music/musicHelpers";
import {
	MusicPanelController,
	setMusicPanelContext,
} from "./music/musicPanelState.svelte";
import SingleLineLyric from "./SingleLineLyric.svelte";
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

export function openCurrentPlayContextMenu(
	coords: {
		clientX: number;
		clientY: number;
		trigger: "contextmenu" | "longpress";
		anchorEl?: HTMLElement | null;
	},
	source: "player" | "mini-player" = "player",
): void {
	mp.openCurrentPlayContextMenu(coords, source);
}

onMount(() => mp.mountLifecycle());

// 歌单与历史共用列表行距，跨手机断点时同步虚拟滚动估算
$effect(() => {
	const el = musicPanelEl;
	if (!el) return;
	const phoneQuery = window.matchMedia(CHAT_MOBILE_MEDIA_QUERY);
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

  {#if privateMusic.activeData && (privateMusic.isPlaying || privateMusic.isLoading || Boolean(privateMusic.audioError) || privateMusic.currentTimeSec > 0)}
    {@const pvTrack = privateMusic.activeData}
    {@const pvChatTrack = toChatMusicTrack(pvTrack)}
    {@const pvThumb = resolveMusicThumbUrl(pvTrack.cover, 96)}
    {@const pvDuration = privateMusic.effectiveDuration}
    {@const pvProgress = pvDuration > 0 ? Math.min(1, Math.max(0, privateMusic.currentTimeSec / pvDuration)) : 0}
    {@const pvTopText = privateMusic.audioError
      ? privateMusic.audioError
      : privateMusic.isLoading && !privateMusic.isPlaying
        ? `正在加载《${pvTrack.title}》…`
        : privateMusic.isPlaying && privateMusic.activeLyricText
          ? privateMusic.activeLyricText
          : pvTrack.title}
    <!-- 进度线固定在外层，长按只改变歌曲栏底色，手势区仅延伸背景。 -->
    <div class="chat-private-preview-dock relative shrink-0 border-t border-[var(--chat-divider-color)] bg-[var(--skin-surface,#ffffff)]/92">
      <div class="absolute left-0 right-0 top-0 z-10 h-[2px] bg-black/6 dark:bg-white/10 overflow-hidden pointer-events-none" aria-hidden="true">
        <div
          class="h-full bg-(--primary) transition-[width] duration-200"
          style="width: {pvProgress * 100}%;"
        ></div>
      </div>
      <div
        class="chat-private-preview-bar relative px-3 py-2 flex items-center gap-2.5"
        role="region"
        aria-label={`正在私密播放：${pvTrack.title}`}
        oncontextmenu={(e) => mp.handleTrackRowContextMenu(e, pvChatTrack)}
        onpointerdown={(e) => {
          if (e.target instanceof Element && e.target.closest("button")) return;
          mp.handleTrackRowPointerDown(e, pvChatTrack);
        }}
        onpointermove={(e) => mp.handleTrackRowPointerMove(e)}
        onpointerup={() => mp.cancelTrackLongPress()}
        onpointercancel={() => mp.cancelTrackLongPress()}
        onpointerleave={() => mp.cancelTrackLongPress()}
      >
        <div class="w-9 h-9 rounded-lg overflow-hidden shrink-0 bg-(--primary)/12 border border-black/5 dark:border-white/10 flex items-center justify-center relative">
          {#if pvThumb}
            <img src={pvThumb} alt="" decoding="async" class="w-full h-full object-cover" />
          {:else}
            <span class="text-xs text-(--primary)">♪</span>
          {/if}
        </div>

        <div class="min-w-0 flex-1">
          <div class="flex items-center min-w-0">
            <SingleLineLyric
              text={pvTopText}
              isLyric={Boolean(!privateMusic.audioError && privateMusic.isPlaying && privateMusic.activeLyricText)}
              timing={privateMusic.activeLyricTiming}
              class="text-[12.5px] font-bold leading-snug {privateMusic.audioError ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--deep-text)]'}"
            />
          </div>
          <div class="text-[11.5px] text-[var(--chat-meta-color)] truncate mt-0.5 flex items-center gap-1.5 tabular-nums">
            <span class="truncate">{pvTrack.title} - {pvTrack.artist || "未知歌手"}</span>
            {#if pvDuration > 0}
              <span class="shrink-0 opacity-80">· {formatPrivateMusicSec(privateMusic.currentTimeSec)} / {formatPrivateMusicSec(pvDuration)}</span>
            {/if}
          </div>
        </div>

        <button
          type="button"
          class="chat-queue-icon-btn w-8! h-8! rounded-lg! shrink-0 text-(--primary) bg-(--primary)/12 hover:bg-(--primary)/20!"
          aria-label={privateMusic.isPlaying ? `暂停私密试听 ${pvTrack.title}` : `播放私密试听 ${pvTrack.title}`}
          onclick={() => void privateMusic.toggleActivePlay()}
        >
          {#if privateMusic.isLoading && !privateMusic.isPlaying}
            <svg class="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2.5" opacity="0.25" />
              <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
            </svg>
          {:else if privateMusic.isPlaying}
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <rect x="6" y="4.5" width="4" height="15" rx="1.4" />
              <rect x="14" y="4.5" width="4" height="15" rx="1.4" />
            </svg>
          {:else}
            <svg class="w-4 h-4 ml-0.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <polygon points="6 4 20 12 6 20 6 4" />
            </svg>
          {/if}
        </button>

        <button
          type="button"
          class="chat-queue-icon-btn w-8! h-8! rounded-lg! shrink-0 text-[var(--chat-meta-color)] hover:text-[var(--deep-text)]"
          aria-label="结束私密试听"
          onclick={() => privateMusic.resetSessionState()}
        >
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
    </div>
  {/if}

  <MusicRotationModal />
  <MusicTrackContextMenu />
  <MusicPlaylistContextMenu />
</aside>
