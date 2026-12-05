<script lang="ts">
import type { InterconnectSite } from "@/types/chatConfig";
import ChatModal from "./ChatModal.svelte";
import ChatThreadView from "./ChatThreadView.svelte";
import type {
	ChatMentionCandidate,
	ChatMentionEntity,
	ChatMessageRecord,
	ChatReadReceipt,
	ChatSessionUser,
	ChatUserDetailSeed,
	ImageAttachment,
	RoomMusicState,
} from "./chatTypes";
import type { ChatMusicTrack } from "./musicTypes";
import type { PlaylistAuth } from "./playlistClient";
import type { StickerItem, StickerPack } from "./stickerLoader";

interface Props {
	open: boolean;
	roomId: string;
	rootUid: string;
	initialRootMessage?: ChatMessageRecord | null;
	targetMessageUid?: string;
	onJumpToMessage?: (msgUid: string) => void;
	onSwitchToPanel?: () => void;
	roomMessages: ChatMessageRecord[];
	currentUser: ChatSessionUser | null;
	mentionCandidates: ChatMentionCandidate[];
	formatMentionLabel: (candidate: ChatMentionCandidate) => string;
	isInterconnectRoom?: boolean;
	chatServerUrl?: string;
	interconnectSites?: InterconnectSite[];
	stickerMap: Map<string, StickerItem>;
	stickerPacks?: StickerPack[];
	userNameMap?: Map<string, string>;
	userProfileMap?: Map<string, ChatUserDetailSeed>;
	readReceipts?: Record<string, ChatReadReceipt[]>;
	clockOffsetMs?: number;
	musicState?: RoomMusicState | null;
	playlistAuth?: PlaylistAuth;
	onEnqueueTrack?: (
		track: ChatMusicTrack,
		anchor?: HTMLElement,
	) => Promise<boolean> | undefined;
	onFavoriteChanged?: () => void;
	onNotify?: (msg: string, tone?: "default" | "error" | "success") => void;
	onMention?: (name: string, userKey?: string) => void;
	onClose: () => void;
	onSendMessage: (
		content: string,
		attachments: ImageAttachment[],
		mentionEntities: ChatMentionEntity[],
		replyToUid?: string,
		threadRootUid?: string,
	) => void;
	onEditMessage?: (
		msgUid: string,
		content: string,
		entities: ChatMentionEntity[],
	) => void;
	onRecallMessage?: (msgUid: string) => void;
	onDeleteMessage: (msgUid: string) => void;
	onReaction?: (msgUid: string, key: string) => void;
	onVotePoll?: (pollUid: string, answerId: string) => void;
	onEndPoll?: (pollUid: string) => void;
	onOpenUserProfile?: (seed: ChatUserDetailSeed) => void;
	onViewSource?: (message: ChatMessageRecord) => void;
	onRequireAuth: () => void;
}

const {
	open,
	roomId,
	rootUid,
	initialRootMessage = null,
	targetMessageUid = "",
	onJumpToMessage,
	onSwitchToPanel,
	roomMessages,
	currentUser,
	mentionCandidates,
	formatMentionLabel,
	isInterconnectRoom = false,
	chatServerUrl = "",
	interconnectSites = [],
	stickerMap,
	stickerPacks = [],
	userNameMap = new Map(),
	userProfileMap = new Map(),
	readReceipts = {},
	clockOffsetMs = 0,
	musicState = null,
	playlistAuth,
	onEnqueueTrack,
	onFavoriteChanged,
	onNotify,
	onMention,
	onClose,
	onSendMessage,
	onEditMessage,
	onRecallMessage,
	onDeleteMessage,
	onReaction,
	onVotePoll,
	onEndPoll,
	onOpenUserProfile,
	onViewSource,
	onRequireAuth,
}: Props = $props();

let replyCount = $state(0);

const threadSubtitle = $derived.by(() => {
	const proto = isInterconnectRoom ? "Matrix 线程 (m.thread)" : "站内讨论线程";
	return replyCount > 0
		? `${proto} · 共 ${replyCount} 条回复`
		: `${proto} · 发起首条线程回复`;
});
</script>

<ChatModal
  open={open && Boolean(rootUid)}
  title="线程回复"
  mobile="full"
  subtitle={threadSubtitle}
  size="md"
  dialogClass="chat-thread-dialog"
  fillHeightOnDesktop={true}
  {onClose}
>
  {#snippet headerActions()}
    {#if onSwitchToPanel}
      <button
        type="button"
        class="hidden md:inline-flex chat-inspector-mode-btn"
        aria-label="停靠到右侧分栏"
        onclick={onSwitchToPanel}
      >
        <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <path d="M15 3v18" />
        </svg>
        <span>分栏查看</span>
      </button>
    {/if}
  {/snippet}

  <ChatThreadView
    active={open && Boolean(rootUid)}
    variant="modal"
    {roomId}
    {rootUid}
    {initialRootMessage}
    {targetMessageUid}
    {onJumpToMessage}
    onSummaryChange={(count) => {
      replyCount = count;
    }}
    {roomMessages}
    {currentUser}
    {mentionCandidates}
    {formatMentionLabel}
    {isInterconnectRoom}
    {chatServerUrl}
    {interconnectSites}
    {stickerMap}
    {stickerPacks}
    {userNameMap}
    {userProfileMap}
    {readReceipts}
    {clockOffsetMs}
    {musicState}
    {playlistAuth}
    {onEnqueueTrack}
    {onFavoriteChanged}
    {onNotify}
    {onMention}
    {onSendMessage}
    {onEditMessage}
    {onRecallMessage}
    {onDeleteMessage}
    {onReaction}
    {onVotePoll}
    {onEndPoll}
    {onOpenUserProfile}
    {onViewSource}
    {onRequireAuth}
  />
</ChatModal>
