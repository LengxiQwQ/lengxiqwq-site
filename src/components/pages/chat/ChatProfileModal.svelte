<script lang="ts">
import { onDestroy, tick } from "svelte";
import Icon from "@/components/common/Icon.svelte";
import ChatAvatar from "./ChatAvatar.svelte";
import ChatAvatarCropModal from "./ChatAvatarCropModal.svelte";
import ChatModal from "./ChatModal.svelte";
import {
	checkEmailDeliverability,
	normalizeServerUrl,
	resolveCurrentUserEmail,
	sanitizeChatUrl,
} from "./chatClient";
import { positionChatFloating } from "./chatFloating";
import {
	chatPushUnavailableReason,
	requestNotificationPermission,
} from "./chatPush";
import {
	countChatStatusCharacters,
	fitsMatrixStatus,
	MAX_CHAT_STATUS_CHARACTERS,
} from "./chatStatus";
import {
	CHAT_STATUS_PRESETS,
	type ChatDesktopNotificationMode,
	type ChatProfileDraft,
	type ChatSessionUser,
} from "./chatTypes";
import MatrixClientLogin from "./MatrixClientLogin.svelte";
import { tryUseChat } from "./stores/chatContext.svelte";

const chatCtx = tryUseChat();

type EditableField = "nickname" | "bio" | "url";

interface Props {
	open: boolean;
	currentUser: ChatSessionUser | null;
	chatServerUrl?: string;
	auth?: { kind: "waline" | "guest"; token: string } | null;
	walineServerUrl?: string;
	roomId?: string;
	desktopNotificationMode?: ChatDesktopNotificationMode;
	desktopNotificationPermission?: NotificationPermission;
	onChangeDesktopNotificationMode?: (mode: ChatDesktopNotificationMode) => void;
	notificationSaving?: boolean;
	notificationTesting?: boolean;
	notificationTestSeconds?: number;
	notificationNeedsMigration?: boolean;
	onTestNotification?: () => void;
	onSave: (draft: Partial<ChatProfileDraft>) => void;
	pendingStatus?: string;
	statusSyncMessage?: string;
	onOpenSelfDetail?: () => void;
	onClose: () => void;
	onLogout?: () => void;
}

const {
	open,
	currentUser = null,
	chatServerUrl = "",
	auth = null,
	walineServerUrl = "",
	roomId = "",
	desktopNotificationMode = "off",
	desktopNotificationPermission = "default" as NotificationPermission,
	onChangeDesktopNotificationMode,
	notificationSaving = false,
	notificationTesting = false,
	notificationTestSeconds = 0,
	notificationNeedsMigration = false,
	onTestNotification,
	onSave,
	pendingStatus,
	statusSyncMessage,
	onOpenSelfDetail,
	onClose,
	onLogout,
}: Props = $props();

const walineProfileUrl = $derived.by(() => {
	const base = normalizeServerUrl(walineServerUrl);
	return base ? `${base}/ui/profile?lng=zh-CN` : "";
});

let draftNickname = $state("");
let draftStatus = $state("");
let draftBio = $state("");
let draftUrl = $state("");
let draftAvatar = $state("");
let draftNotifyEmail = $state(true);

let editingField = $state<EditableField | null>(null);
let editingValue = $state("");
let statusPickerOpen = $state(false);
let customStatus = $state("");
let composingStatus = $state(false);
const customStatusId = $props.id();
const trimmedCustomStatus = $derived(customStatus.trim());
const customStatusLength = $derived(
	countChatStatusCharacters(trimmedCustomStatus),
);
const customStatusFitsMatrix = $derived(fitsMatrixStatus(trimmedCustomStatus));
const canSaveCustomStatus = $derived(
	customStatusLength > 0 &&
		customStatusLength <= MAX_CHAT_STATUS_CHARACTERS &&
		customStatusFitsMatrix &&
		!composingStatus,
);
let avatarModalOpen = $state(false);
let activeInputEl = $state<HTMLInputElement | null>(null);
let statusTriggerEl = $state<HTMLButtonElement | null>(null);
let statusMenuEl = $state<HTMLDivElement | null>(null);
let wasOpen = false;
let emailCopied = $state(false);
let emailCopyTimer: number | null = null;

onDestroy(() => {
	if (emailCopyTimer !== null) {
		window.clearTimeout(emailCopyTimer);
		emailCopyTimer = null;
	}
});

const roleBadge = $derived.by(() => {
	if (!currentUser) {
		return { label: "访客", type: "tag" as const };
	}
	if (currentUser.isAdmin) {
		return { label: "站长", type: "host" as const };
	}
	if (currentUser.authType === "waline") {
		return { label: "认证", type: "accent" as const };
	}
	return { label: "访客", type: "tag" as const };
});

const isIsolatedGuest = $derived(
	Boolean(
		currentUser?.authType === "guest" &&
			(currentUser?.isolated || currentUser?.userKey.startsWith("guest:iso_")),
	),
);

const userEmail = $derived.by(() => resolveCurrentUserEmail(currentUser));
const emailDeliverability = $derived.by(() =>
	checkEmailDeliverability(userEmail),
);
const isEmailUndeliverable = $derived(!emailDeliverability.deliverable);
const isNotifyDisabled = $derived(isIsolatedGuest || isEmailUndeliverable);

const notificationUnavailable = $derived(chatPushUnavailableReason());
const isNotificationSupported = $derived(notificationUnavailable === null);
const isPushPermissionDenied = $derived(
	desktopNotificationPermission === "denied",
);
const isPushDisabled = $derived(
	!isNotificationSupported || isPushPermissionDenied,
);
const effectiveNotificationMode = $derived<ChatDesktopNotificationMode>(
	isPushDisabled ? "off" : desktopNotificationMode,
);

const safeDisplayUrl = $derived(sanitizeChatUrl(draftUrl, false));

const accountIdentityText = $derived.by(() => {
	if (!currentUser) return "";
	if (currentUser.authType === "waline") return "Waline 已认证";
	return isIsolatedGuest ? "临时访客" : "访客身份";
});

const selfOnline = $derived(
	chatCtx?.room.onlineMembers.find(
		(member) => member.userKey === currentUser?.userKey,
	),
);
const selfLocation = $derived(selfOnline?.location ?? currentUser?.location);
const selfMatrixId = $derived.by(() => {
	if (!currentUser) return "";
	const direct = (selfOnline?.matrixId || currentUser.matrixId || "").trim();
	if (direct) return direct;
	if (currentUser.matrixUser) {
		const server =
			(currentUser.matrixServer || "").trim() || "matrix.lengxiqwq.com";
		return `@${currentUser.matrixUser}:${server}`;
	}
	if (roomId === "interconnect" && currentUser.isAdmin) {
		return "@lengxiqwq:matrix.lengxiqwq.com";
	}
	return "";
});

$effect(() => {
	if (!open) {
		wasOpen = false;
		editingField = null;
		editingValue = "";
		statusPickerOpen = false;
		avatarModalOpen = false;
		emailCopied = false;
		return;
	}
	if (!currentUser) return;
	const justOpened = !wasOpen;
	wasOpen = true;
	if (justOpened || editingField !== "nickname") {
		draftNickname = currentUser.name;
	}
	draftStatus = pendingStatus ?? currentUser.status ?? "";
	if (justOpened || editingField !== "bio") {
		draftBio = currentUser.bio || "";
	}
	if (justOpened || editingField !== "url") {
		draftUrl = currentUser.url || "";
	}
	draftAvatar = currentUser.avatar || "";
	draftNotifyEmail = isNotifyDisabled
		? false
		: currentUser.notifyEmail !== false;
});

$effect(() => {
	if (!open || avatarModalOpen || statusPickerOpen || editingField === null)
		return;

	const handleKeydown = (event: KeyboardEvent) => {
		if (event.isComposing || event.key !== "Escape") return;
		if (editingField !== null) {
			event.preventDefault();
			event.stopPropagation();
			cancelEdit();
		}
	};

	document.addEventListener("keydown", handleKeydown, { capture: true });
	return () => {
		document.removeEventListener("keydown", handleKeydown, { capture: true });
	};
});

$effect(() => {
	if (!open || !statusPickerOpen || avatarModalOpen) return;

	const handlePointerDown = (event: PointerEvent) => {
		const target = event.target;
		if (!(target instanceof Node)) return;
		if (statusMenuEl?.contains(target) || statusTriggerEl?.contains(target)) {
			return;
		}
		statusPickerOpen = false;
	};

	const handleKeydown = (event: KeyboardEvent) => {
		if (event.isComposing || event.key !== "Escape") return;
		event.preventDefault();
		event.stopPropagation();
		statusPickerOpen = false;
		statusTriggerEl?.focus({ preventScroll: true });
	};

	document.addEventListener("pointerdown", handlePointerDown, {
		capture: true,
	});
	document.addEventListener("keydown", handleKeydown, { capture: true });
	return () => {
		document.removeEventListener("pointerdown", handlePointerDown, {
			capture: true,
		});
		document.removeEventListener("keydown", handleKeydown, { capture: true });
	};
});

function commitProfile(patch: Partial<ChatProfileDraft>) {
	if (!currentUser) return;
	const nextNickname =
		(patch.nickname ?? draftNickname).trim().slice(0, 16) || currentUser.name;
	const nextStatus = patch.status ?? draftStatus;
	const nextBio = (patch.bio ?? draftBio).trim().slice(0, 80);
	const nextUrl = (patch.url ?? draftUrl).trim().slice(0, 200);
	const nextNotifyEmail = isNotifyDisabled
		? false
		: (patch.notifyEmail ?? draftNotifyEmail);

	draftNickname = nextNickname;
	draftStatus = nextStatus;
	draftBio = nextBio;
	draftUrl = nextUrl;
	draftNotifyEmail = nextNotifyEmail;

	if (typeof patch.avatar === "string")
		draftAvatar = patch.avatar.trim().slice(0, 400);
	onSave(patch);
}

async function startEdit(field: EditableField) {
	statusPickerOpen = false;
	editingField = field;
	if (field === "nickname") editingValue = draftNickname;
	else if (field === "bio") editingValue = draftBio;
	else editingValue = draftUrl;
	await tick();
	activeInputEl?.focus({ preventScroll: true });
	if (field === "nickname" || field === "url") {
		activeInputEl?.select();
	}
}

function cancelEdit() {
	editingField = null;
	editingValue = "";
}

function confirmEdit(): boolean {
	if (!editingField || !currentUser) return false;
	const field = editingField;
	if (field === "nickname") {
		const next = editingValue.trim().slice(0, 16) || currentUser.name;
		if (next !== draftNickname) {
			commitProfile({ nickname: next });
		}
	} else if (field === "bio") {
		const next = editingValue.trim().slice(0, 80);
		if (next !== draftBio) {
			commitProfile({ bio: next });
		}
	} else if (field === "url") {
		const next = editingValue.trim().slice(0, 200);
		if (next !== draftUrl) {
			commitProfile({ url: next });
		}
	}
	editingField = null;
	editingValue = "";
	return true;
}

function handleInlineKeydown(event: KeyboardEvent) {
	if (event.isComposing) return;
	if (event.key === "Enter") {
		event.preventDefault();
		confirmEdit();
	} else if (event.key === "Escape") {
		event.preventDefault();
		event.stopPropagation();
		cancelEdit();
	}
}

function toggleStatusPicker() {
	if (editingField) cancelEdit();
	if (!statusPickerOpen) {
		customStatus = draftStatus;
		composingStatus = false;
	}
	statusPickerOpen = !statusPickerOpen;
}

function saveCustomStatus(event: SubmitEvent) {
	event.preventDefault();
	if (!canSaveCustomStatus) return;
	commitProfile({ status: trimmedCustomStatus });
	statusPickerOpen = false;
}

function handleStatusSelect(preset: string) {
	const next = draftStatus === preset ? "" : preset;
	if (next !== draftStatus) {
		commitProfile({ status: next });
	}
	statusPickerOpen = false;
}

async function handleSelectNotificationMode(mode: ChatDesktopNotificationMode) {
	if (isPushDisabled) return;
	if (
		mode !== "off" &&
		typeof Notification !== "undefined" &&
		Notification.permission === "default"
	) {
		await requestNotificationPermission();
	}
	onChangeDesktopNotificationMode?.(mode);
}

async function copyUserEmail() {
	if (!userEmail || typeof navigator === "undefined" || !navigator.clipboard)
		return;
	try {
		await navigator.clipboard.writeText(userEmail);
		emailCopied = true;
		if (emailCopyTimer !== null) window.clearTimeout(emailCopyTimer);
		emailCopyTimer = window.setTimeout(() => {
			emailCopied = false;
			emailCopyTimer = null;
		}, 1800);
	} catch {
		// Ignore clipboard permission errors
	}
}
</script>

{#snippet pencilIcon(sizeClass = "size-3")}
  <svg class={sizeClass} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
    <path d="m15 5 4 4" />
  </svg>
{/snippet}

{#snippet checkIcon()}
  <svg class="size-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M20 6 9 17l-5-5" />
  </svg>
{/snippet}

{#snippet closeIcon()}
  <svg class="size-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </svg>
{/snippet}

{#snippet idCardIcon()}
  <svg class="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="2" y="4" width="20" height="16" rx="2.5" />
    <circle cx="8.5" cy="11" r="2.2" />
    <path d="M5.5 16.5c.6-1.6 1.8-2.3 3-2.3s2.4.7 3 2.3" />
    <line x1="14" y1="10" x2="18.5" y2="10" />
    <line x1="14" y1="14" x2="17.5" y2="14" />
  </svg>
{/snippet}

<ChatModal
  open={open && Boolean(currentUser)}
  title="个人中心"
  mobile="full"
  subtitle="资料修改实时同步，偏好设置自动保存"
  ariaLabel="个人中心"
  size="lg"
  dialogClass="chat-profile-dialog"
  {onClose}
>
  {#if currentUser}
    <div class="relative flex-1 min-h-0 flex flex-col overflow-hidden">
      <div class="flex-1 min-h-0 flex flex-col md:grid md:grid-cols-[minmax(0,56%)_minmax(0,44%)] md:grid-rows-[minmax(0,1fr)] overflow-y-auto md:overflow-hidden custom-scrollbar">
        <!-- 左栏（主栏）：身份名片、全部公开资料与账号信息 -->
        <div class="w-full min-w-0 shrink-0 md:min-h-0 md:flex md:flex-col border-b md:border-b-0 md:border-r border-(--chat-divider-color)">
          <div class="md:flex-1 md:min-h-0 md:overflow-y-auto custom-scrollbar p-4 sm:p-5 space-y-4">
          <!-- 1. 身份名片（头像 + 昵称 + 状态） -->
          <section class="chat-profile-hero">
            <div class="flex items-center gap-3 sm:gap-3.5 min-w-0">
              <button
                type="button"
                class="chat-profile-avatar-btn shrink-0"
                aria-label="更换或裁剪头像"
                onclick={() => {
                  cancelEdit();
                  statusPickerOpen = false;
                  avatarModalOpen = true;
                }}
              >
                <ChatAvatar
                  src={draftAvatar.trim()}
                  name={draftNickname || currentUser.name}
                  alt="当前头像"
                  size="lg"
                  ring
                  class="w-[4.25rem]! h-[4.25rem]! text-lg!"
                />
                <span class="chat-profile-avatar-badge" aria-hidden="true">
                  {@render pencilIcon("size-2.5")}
                </span>
              </button>

              <div class="min-w-0 flex-1 space-y-1.5">
                <div class="chat-profile-name-slot">
                  {#if editingField === "nickname"}
                    <div class="flex items-center gap-1.5 w-full min-w-0">
                      <input
                        bind:this={activeInputEl}
                        type="text"
                        maxlength={16}
                        bind:value={editingValue}
                        placeholder="输入展示昵称"
                        aria-label="展示昵称"
                        class="chat-auth-input chat-profile-inline-input flex-1 min-w-0"
                        onkeydown={handleInlineKeydown}
                      />
                      <button
                        type="button"
                        class="chat-profile-confirm-btn"
                        aria-label="保存昵称"
                        onclick={confirmEdit}
                      >
                        {@render checkIcon()}
                      </button>
                      <button
                        type="button"
                        class="chat-profile-cancel-btn"
                        aria-label="取消编辑昵称"
                        onclick={cancelEdit}
                      >
                        {@render closeIcon()}
                      </button>
                    </div>
                  {:else}
                    <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
                      <span class="text-[17px] md:text-base font-bold text-[var(--deep-text)] truncate">
                        {draftNickname || currentUser.name}
                      </span>
                      <button
                        type="button"
                        class="chat-profile-pencil-btn"
                        aria-label="编辑昵称"
                        onclick={() => void startEdit("nickname")}
                      >
                        {@render pencilIcon()}
                      </button>
                      <span class="chat-role-badge chat-role-badge--{roleBadge.type}">
                        {roleBadge.label}
                      </span>
                      {#if currentUser.customBadges && currentUser.customBadges.length > 0}
                        {#each currentUser.customBadges as b, idx (`${b.text}:${idx}`)}
                          <span class="chat-role-badge chat-role-badge--{b.color}">{b.text}</span>
                        {/each}
                      {/if}
                    </div>
                  {/if}
                </div>

                <div class="flex items-center gap-2 flex-wrap">
                  <button
                    bind:this={statusTriggerEl}
                    type="button"
                    class="chat-profile-status-pill max-w-full min-w-0 {draftStatus ? 'is-active' : ''}"
                    aria-expanded={statusPickerOpen}
                    aria-haspopup="dialog"
                    onclick={toggleStatusPicker}
                  >
                    <span class="chat-profile-status-dot" aria-hidden="true"></span>
                    <span class="min-w-0 truncate">{draftStatus || "在线 · 设置状态"}</span>
                    <svg
                      class="size-3 opacity-70 transition-transform duration-150 {statusPickerOpen ? 'rotate-180' : ''}"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2.2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>

            {#if statusSyncMessage}
              <p class="m-0 text-xs text-[var(--chat-meta-color)]" role="status">{statusSyncMessage}</p>
            {/if}
          </section>

          <!-- 2. 公开资料（与头像/昵称/状态共同归于左栏） -->
          <section class="space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <div class="chat-settings-section-title m-0!">
                <span>公开资料</span>
              </div>
              {#if onOpenSelfDetail}
                <button
                  type="button"
                  class="chat-dialog-inline-action inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--chat-accent-text)] bg-(--primary)/10 hover:bg-(--primary)/18 border-none cursor-pointer transition-colors"
                  onclick={() => {
                    if (editingField) confirmEdit();
                    statusPickerOpen = false;
                    onOpenSelfDetail?.();
                  }}
                >
                  {@render idCardIcon()}
                  <span>预览公开名片</span>
                </button>
              {/if}
            </div>

            <div class="chat-profile-list-card">
              <!-- 个性签名 -->
              <div class="chat-profile-row">
                <span class="chat-profile-row-label">个性签名</span>
                {#if editingField === "bio"}
                  <div class="chat-profile-row-editor">
                    <div class="relative flex-1 min-w-0">
                      <input
                        bind:this={activeInputEl}
                        type="text"
                        maxlength={80}
                        bind:value={editingValue}
                        placeholder="写一句简短介绍，别人点开你的头像时可见"
                        aria-label="个性签名"
                        class="chat-auth-input chat-profile-inline-input w-full pr-12!"
                        onkeydown={handleInlineKeydown}
                      />
                      <span class="chat-profile-char-count tabular-nums">
                        {editingValue.length}/80
                      </span>
                    </div>
                    <button
                      type="button"
                      class="chat-profile-confirm-btn"
                      aria-label="保存个性签名"
                      onclick={confirmEdit}
                    >
                      {@render checkIcon()}
                    </button>
                    <button
                      type="button"
                      class="chat-profile-cancel-btn"
                      aria-label="取消编辑个性签名"
                      onclick={cancelEdit}
                    >
                      {@render closeIcon()}
                    </button>
                  </div>
                {:else}
                  <div class="chat-profile-row-value-wrap chat-profile-row-value-wrap--multiline">
                    {#if draftBio}
                      <span class="chat-profile-row-value chat-profile-row-value--multiline">{draftBio}</span>
                    {:else}
                      <span class="chat-profile-row-placeholder">未设置个性签名</span>
                    {/if}
                    <button
                      type="button"
                      class="chat-profile-pencil-btn"
                      aria-label="编辑个性签名"
                      onclick={() => void startEdit("bio")}
                    >
                      {@render pencilIcon()}
                    </button>
                  </div>
                {/if}
              </div>

              <!-- 个人主页 -->
              <div class="chat-profile-row">
                <span class="chat-profile-row-label">个人主页</span>
                {#if editingField === "url"}
                  <div class="chat-profile-row-editor">
                    <input
                      bind:this={activeInputEl}
                      type="url"
                      maxlength={200}
                      bind:value={editingValue}
                      placeholder="https://your-site.com"
                      aria-label="个人主页"
                      class="chat-auth-input chat-profile-inline-input flex-1 min-w-0"
                      onkeydown={handleInlineKeydown}
                    />
                    <button
                      type="button"
                      class="chat-profile-confirm-btn"
                      aria-label="保存个人主页"
                      onclick={confirmEdit}
                    >
                      {@render checkIcon()}
                    </button>
                    <button
                      type="button"
                      class="chat-profile-cancel-btn"
                      aria-label="取消编辑个人主页"
                      onclick={cancelEdit}
                    >
                      {@render closeIcon()}
                    </button>
                  </div>
                {:else}
                  <div class="chat-profile-row-value-wrap">
                    {#if safeDisplayUrl}
                      <a
                        href={safeDisplayUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        class="chat-profile-row-link"
                      >
                        {safeDisplayUrl}
                      </a>
                    {:else if draftUrl}
                      <span class="chat-profile-row-value">{draftUrl}</span>
                    {:else}
                      <span class="chat-profile-row-placeholder">未填写个人主页</span>
                    {/if}
                    <button
                      type="button"
                      class="chat-profile-pencil-btn"
                      aria-label="编辑个人主页"
                      onclick={() => void startEdit("url")}
                    >
                      {@render pencilIcon()}
                    </button>
                  </div>
                {/if}
              </div>
            </div>
          </section>

          <!-- 3. 账号信息卡片 -->
          <section class="space-y-1.5">
            <div class="chat-settings-section-title m-0!">
              <span>账号信息</span>
            </div>
            <div class="chat-profile-list-card">
              <div class="chat-profile-row">
                <span class="chat-profile-row-label">登录身份</span>
                <div class="chat-profile-row-value-wrap">
                  <span class="chat-profile-row-value truncate">
                    {accountIdentityText}{selfLocation ? ` · ${selfLocation}` : ""}
                  </span>
                </div>
              </div>

              <div class="chat-profile-row">
                <span class="chat-profile-row-label">绑定邮箱</span>
                <div class="chat-profile-row-value-wrap">
                  {#if isIsolatedGuest}
                    <span class="chat-profile-row-placeholder">临时身份未绑定</span>
                  {:else if userEmail}
                    <span class="chat-profile-row-value truncate">{userEmail}</span>
                    <div class="flex items-center gap-1.5 shrink-0">
                      {#if isEmailUndeliverable}
                        <span class="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium bg-red-500/10 text-red-500 dark:text-red-400">
                          不可送达
                        </span>
                      {/if}
                      <button
                        type="button"
                        class="chat-dialog-inline-action shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium bg-black/5 dark:bg-white/8 text-[var(--deep-text)] hover:text-(--primary) border-none cursor-pointer transition-colors"
                        onclick={() => void copyUserEmail()}
                        aria-label="复制绑定邮箱"
                      >
                        {emailCopied ? "已复制 ✓" : "复制"}
                      </button>
                    </div>
                  {:else}
                    <span class="chat-profile-row-placeholder">未填写邮箱</span>
                  {/if}
                </div>
              </div>
            </div>
          </section>

          <MatrixClientLogin
            {open}
            apiUrl={chatServerUrl}
            authKind={auth?.kind ?? null}
            token={auth?.kind === "waline" ? auth.token : ""}
            userKey={currentUser.userKey}
            isAdmin={Boolean(currentUser.isAdmin)}
            matrixId={selfMatrixId}
            onSwitchToWaline={
              auth?.kind !== "waline" && chatCtx
                ? () => {
                    onClose();
                    chatCtx.session.openAuthModal();
                  }
                : undefined
            }
          />
          </div>

          <!-- 桌面端左栏底部账号操作 -->
          {#if onLogout || walineProfileUrl}
            <div class="hidden md:flex shrink-0 flex-wrap items-center justify-between gap-2 mx-5 pt-3 pb-5 border-t border-(--chat-divider-color)/70">
              {#if walineProfileUrl}
                <a
                  href={walineProfileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  class="btn-regular h-8.5 px-3 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1 no-underline min-w-0"
                >
                  <span class="truncate">{currentUser.authType === "waline" ? "Waline 个人中心" : "前往 Waline 平台"}</span>
                  <span class="text-[11px] opacity-80 shrink-0">↗</span>
                </a>
              {:else}
                <span></span>
              {/if}

              {#if onLogout}
                <button
                  type="button"
                  class="btn-regular h-8.5 px-3 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 text-red-500 hover:text-red-600 hover:bg-red-500/10 active:scale-95 transition-all cursor-pointer border-none min-w-0"
                  onclick={() => {
                    onLogout();
                    onClose();
                  }}
                >
                  <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                    <polyline points="16 17 21 12 16 7" />
                    <line x1="21" y1="12" x2="9" y2="12" />
                  </svg>
                  <span class="truncate">退出登录</span>
                </button>
              {/if}
            </div>
          {/if}
        </div>

        <!-- 右栏（辅栏）：消息提醒 + 聊天偏好 -->
        <div class="chat-profile-fields w-full md:min-h-0 md:overflow-y-auto custom-scrollbar p-4 sm:p-5 space-y-4">
          <!-- 1. 消息提醒 -->
          <section class="space-y-1.5">
            <div class="chat-settings-section-title m-0!">
              <span>消息提醒</span>
            </div>

            <div class="chat-profile-list-card">
              <!-- 离线邮件提醒 -->
              <div class="chat-profile-setting-row">
                <div class="min-w-0 flex-1">
                  <div class="chat-profile-setting-title text-xs font-medium text-(--btn-content)">离线 @ 与回复邮件提醒</div>
                  <div class="chat-profile-setting-desc text-[11px] text-(--content-meta) mt-0.5 leading-relaxed">
                    {#if isIsolatedGuest}
                      独立临时身份未经邮箱所有权验证，已禁用离线邮件提醒，防止误发邮件
                    {:else if isEmailUndeliverable}
                      <span class="text-red-500 dark:text-red-400 font-medium inline-block">
                        当前邮箱 {userEmail ? `(${userEmail})` : ""} 为不可送达地址（{emailDeliverability.reason || "无法送达"}），已禁用邮件提醒
                      </span>
                    {:else}
                      不在线时有人 @ 或回复你，将发送摘要至邮箱账号
                    {/if}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isNotifyDisabled ? false : draftNotifyEmail}
                  aria-label="切换离线 @ 邮件提醒"
                  disabled={isNotifyDisabled}
                  class="chat-profile-switch-btn p-0 border-none bg-transparent shrink-0 {isNotifyDisabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'}"
                  onclick={() => {
                    if (isNotifyDisabled) return;
                    commitProfile({ notifyEmail: !draftNotifyEmail });
                  }}
                >
                  <span class="chat-switch-track {!isNotifyDisabled && draftNotifyEmail ? 'checked' : ''}" aria-hidden="true">
                    <span class="chat-switch-thumb"></span>
                  </span>
                </button>
              </div>

              <!-- 浏览器推送 -->
              <div class="chat-profile-setting-block {isPushDisabled ? 'is-disabled' : ''}">
                <div class="flex min-h-6 sm:min-h-7 flex-wrap sm:flex-nowrap items-center justify-between gap-2">
                  <div class="chat-profile-setting-title text-xs font-medium text-(--btn-content) flex items-center gap-1.5 min-w-0">
                    <span class={isPushDisabled ? "opacity-65" : ""}>浏览器推送</span>
                    {#if notificationSaving}
                      <span class="inline-flex size-3 items-center justify-center shrink-0" role="status">
                        <span class="size-3 border-2 border-current border-r-transparent rounded-full motion-safe:animate-spin" aria-hidden="true"></span>
                        <span class="sr-only">正在同步提醒档位</span>
                      </span>
                    {/if}
                    {#if isPushPermissionDenied}
                      <span class="text-[10px] font-normal px-1.5 py-0.5 rounded-full bg-red-500/10 text-red-500 dark:text-red-400 border border-red-500/20 shrink-0">
                        权限受阻
                      </span>
                    {:else if !isNotificationSupported}
                      <span class="text-[10px] font-normal px-1.5 py-0.5 rounded-full bg-black/8 dark:bg-white/10 text-(--content-meta) border border-black/8 dark:border-white/10 shrink-0">
                        当前不可用
                      </span>
                    {/if}
                  </div>
                  {#if !isPushDisabled && desktopNotificationPermission === "granted" && effectiveNotificationMode !== "off"}
                    {#if !notificationSaving && !notificationTesting && notificationTestSeconds === 0}
                      <button
                        type="button"
                        class="chat-dialog-inline-action min-h-7 shrink-0 whitespace-nowrap text-[11px] text-(--primary) hover:underline cursor-pointer bg-transparent border-none p-0"
                        onclick={() => onTestNotification?.()}
                      >发送测试推送</button>
                    {:else}
                      <span class="inline-flex min-h-7 shrink-0 items-center whitespace-nowrap text-[11px] text-(--content-meta)">
                        发送测试推送{#if notificationTestSeconds > 0}
                          <span class="ml-0.5 tabular-nums">（{notificationTestSeconds} 秒）</span>
                        {/if}
                      </span>
                    {/if}
                  {/if}
                </div>

                {#if isPushPermissionDenied}
                  <div class="chat-profile-push-notice is-error text-[11px] text-red-500 dark:text-red-400 leading-tight">
                    通知已被拦截，请点击地址栏网站权限图标设为允许
                  </div>
                {/if}

                <div
                  class="grid grid-cols-3 gap-0.5 sm:gap-0.5 rounded-lg border border-black/5 bg-black/5 p-0.5 dark:border-white/10 dark:bg-white/5 {isPushDisabled ? 'opacity-50 cursor-not-allowed select-none' : ''}"
                  aria-disabled={isPushDisabled ? "true" : undefined}
                >
                  <button
                    type="button"
                    disabled={isPushDisabled}
                    class="chat-profile-notification-option flex min-h-7 items-center justify-center gap-1 rounded-md px-1 text-xs font-medium whitespace-nowrap transition-all border-none
                      {isPushDisabled
                        ? 'bg-black/8 dark:bg-white/10 text-(--content-meta) cursor-not-allowed'
                        : effectiveNotificationMode === 'off'
                          ? 'bg-[var(--primary)] text-white shadow-xs font-semibold cursor-pointer'
                          : 'bg-transparent text-(--btn-content) opacity-75 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer'}"
                    aria-pressed={effectiveNotificationMode === "off"}
                    onclick={() => handleSelectNotificationMode("off")}
                  >
                    <Icon icon="mingcute:notification-off-line" class="size-3.5 sm:size-3 shrink-0" />
                    <span>关闭</span>
                  </button>
                  <button
                    type="button"
                    disabled={isPushDisabled}
                    class="chat-profile-notification-option flex min-h-7 items-center justify-center gap-1 rounded-md px-1 text-xs font-medium whitespace-nowrap transition-all border-none
                      {isPushDisabled
                        ? 'bg-transparent text-(--content-meta) cursor-not-allowed'
                        : effectiveNotificationMode === 'mention'
                          ? 'bg-[var(--primary)] text-white shadow-xs font-semibold cursor-pointer'
                          : 'bg-transparent text-(--btn-content) opacity-75 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer'}"
                    aria-pressed={effectiveNotificationMode === "mention"}
                    onclick={() => handleSelectNotificationMode("mention")}
                  >
                    <Icon icon="mingcute:notification-newdot-line" class="size-3.5 sm:size-3 shrink-0" />
                    <span>仅提及</span>
                  </button>
                  <button
                    type="button"
                    disabled={isPushDisabled}
                    class="chat-profile-notification-option flex min-h-7 items-center justify-center gap-1 rounded-md px-1 text-xs font-medium whitespace-nowrap transition-all border-none
                      {isPushDisabled
                        ? 'bg-transparent text-(--content-meta) cursor-not-allowed'
                        : effectiveNotificationMode === 'all'
                          ? 'bg-[var(--primary)] text-white shadow-xs font-semibold cursor-pointer'
                          : 'bg-transparent text-(--btn-content) opacity-75 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer'}"
                    aria-pressed={effectiveNotificationMode === "all"}
                    onclick={() => handleSelectNotificationMode("all")}
                  >
                    <Icon icon="mingcute:bell-ringing-line" class="size-3.5 sm:size-3 shrink-0" />
                    <span>全部消息</span>
                  </button>
                </div>

                {#if !isNotificationSupported}
                  <p class="chat-profile-push-notice is-warning text-[11px] text-amber-700 dark:text-amber-400 leading-tight m-0">{notificationUnavailable}</p>
                {:else if !isPushPermissionDenied && notificationNeedsMigration}
                  <p class="chat-profile-push-notice text-[11px] text-(--content-meta) m-0">重新选择提醒档位，即可启用离开网页后仍能收到的浏览器推送。</p>
                {/if}
              </div>
            </div>
          </section>

          <!-- 3. 聊天偏好 -->
          {#if chatCtx?.session}
            {@const session = chatCtx.session}
            <section class="space-y-1.5">
              <div class="chat-settings-section-title m-0!">
                <span>聊天偏好</span>
              </div>

              <div class="chat-profile-list-card">
                <!-- 发送快捷键 -->
                <div class="chat-profile-setting-block">
                  <div class="flex items-center justify-between gap-2">
                    <div class="chat-profile-setting-title text-xs font-medium text-(--btn-content)">
                      发送快捷键
                    </div>
                    <span class="text-[11px] text-(--content-meta)">
                      {session.sendKeyMode === "ctrl-enter" ? "Enter 换行" : "Shift+Enter 换行"}
                    </span>
                  </div>
                  <div class="grid grid-cols-2 gap-0.5 rounded-lg border border-black/5 bg-black/5 p-0.5 dark:border-white/10 dark:bg-white/5">
                    <button
                      type="button"
                      class="chat-profile-notification-option flex min-h-7 items-center justify-center rounded-md px-2 text-xs font-medium whitespace-nowrap transition-all border-none cursor-pointer
                        {session.sendKeyMode === 'enter'
                          ? 'bg-[var(--primary)] text-white shadow-xs font-semibold'
                          : 'bg-transparent text-(--btn-content) opacity-75 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/5'}"
                      aria-pressed={session.sendKeyMode === "enter"}
                      onclick={() => session.setSendKeyMode("enter")}
                    >
                      Enter 发送
                    </button>
                    <button
                      type="button"
                      class="chat-profile-notification-option flex min-h-7 items-center justify-center rounded-md px-2 text-xs font-medium whitespace-nowrap transition-all border-none cursor-pointer
                        {session.sendKeyMode === 'ctrl-enter'
                          ? 'bg-[var(--primary)] text-white shadow-xs font-semibold'
                          : 'bg-transparent text-(--btn-content) opacity-75 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/5'}"
                      aria-pressed={session.sendKeyMode === "ctrl-enter"}
                      onclick={() => session.setSendKeyMode("ctrl-enter")}
                    >
                      Ctrl+Enter 发送
                    </button>
                  </div>
                </div>

                <!-- 被提及时提示音 -->
                <div class="chat-profile-setting-row">
                  <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-2">
                      <span class="chat-profile-setting-title text-xs font-medium text-(--btn-content)">被提及时提示音</span>
                      <button
                        type="button"
                        class="chat-dialog-inline-action text-[11px] text-(--primary) hover:underline bg-transparent border-none cursor-pointer p-0"
                        onclick={() => session.playMentionSound(true)}
                      >
                        试听
                      </button>
                    </div>
                    <div class="chat-profile-setting-desc text-[11px] text-(--content-meta) mt-0.5 leading-relaxed">
                      收到 @ 提及或回复消息时播放轻柔页内提示音
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={session.mentionSoundEnabled}
                    aria-label="切换被提及时提示音"
                    class="chat-profile-switch-btn p-0 border-none bg-transparent shrink-0 cursor-pointer"
                    onclick={() => session.setMentionSoundEnabled(!session.mentionSoundEnabled)}
                  >
                    <span class="chat-switch-track {session.mentionSoundEnabled ? 'checked' : ''}" aria-hidden="true">
                      <span class="chat-switch-thumb"></span>
                    </span>
                  </button>
                </div>

                <!-- 线程回复默认打开方式 -->
                <div class="chat-profile-setting-block">
                  <div class="flex items-center justify-between gap-2">
                    <div class="chat-profile-setting-title text-xs font-medium text-(--btn-content)">
                      线程回复默认打开方式
                    </div>
                  </div>
                  <div class="grid grid-cols-2 gap-0.5 rounded-lg border border-black/5 bg-black/5 p-0.5 dark:border-white/10 dark:bg-white/5">
                    <button
                      type="button"
                      class="chat-profile-notification-option flex min-h-7 items-center justify-center rounded-md px-2 text-xs font-medium whitespace-nowrap transition-all border-none cursor-pointer
                        {session.threadDisplayMode === 'panel'
                          ? 'bg-[var(--primary)] text-white shadow-xs font-semibold'
                          : 'bg-transparent text-(--btn-content) opacity-75 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/5'}"
                      aria-pressed={session.threadDisplayMode === "panel"}
                      onclick={() => session.setThreadDisplayMode("panel")}
                    >
                      分栏查看
                    </button>
                    <button
                      type="button"
                      class="chat-profile-notification-option flex min-h-7 items-center justify-center rounded-md px-2 text-xs font-medium whitespace-nowrap transition-all border-none cursor-pointer
                        {session.threadDisplayMode === 'modal'
                          ? 'bg-[var(--primary)] text-white shadow-xs font-semibold'
                          : 'bg-transparent text-(--btn-content) opacity-75 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/5'}"
                      aria-pressed={session.threadDisplayMode === "modal"}
                      onclick={() => session.setThreadDisplayMode("modal")}
                    >
                      窗口显示
                    </button>
                  </div>
                </div>
              </div>
            </section>
          {/if}
        </div>
      </div>

      <!-- 移动端底部账号操作栏（桌面端已收纳进左栏底部） -->
      {#if onLogout || walineProfileUrl}
        <div class="chat-profile-actions md:hidden shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-(--chat-divider-color)">
          <div class="chat-profile-secondary-actions flex items-center gap-2 shrink-0">
            {#if walineProfileUrl}
              <a
                href={walineProfileUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="btn-regular h-9 px-3 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 no-underline min-w-0"
              >
                <span class="truncate">{currentUser.authType === "waline" ? "Waline 个人中心" : "前往 Waline 平台"}</span>
                <span class="text-[11px] opacity-80 shrink-0">↗</span>
              </a>
            {/if}
            {#if onLogout}
              <button
                type="button"
                class="btn-regular h-9 px-3 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 text-red-500 hover:text-red-600 hover:bg-red-500/10 active:scale-95 transition-all cursor-pointer border-none min-w-0"
                onclick={() => {
                  onLogout();
                  onClose();
                }}
              >
                <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                  <polyline points="16 17 21 12 16 7" />
                  <line x1="21" y1="12" x2="9" y2="12" />
                </svg>
                <span class="truncate">退出登录</span>
              </button>
            {/if}
          </div>
        </div>
      {/if}
    </div>

    {#if open && statusPickerOpen}
      <div
        bind:this={statusMenuEl}
        data-chat-floating
        data-no-sheet-drag
        use:positionChatFloating={{
          reference: statusTriggerEl,
          placement: "bottom-start",
          strategy: "fixed",
          gap: 6,
          fitViewport: true,
          forceOpen: true,
        }}
        class="chat-status-dropdown"
        role="dialog"
        aria-label="设置在线状态"
      >
        <div class="p-3 space-y-2.5">
          <form class="space-y-1.5" onsubmit={saveCustomStatus}>
            <div class="flex items-center justify-between gap-2">
              <label for={customStatusId} class="text-xs font-medium text-[var(--chat-meta-color)]">
                自定义状态
              </label>
              {#if draftStatus}
                <button
                  type="button"
                  class="chat-dialog-inline-action text-xs font-medium text-(--primary) bg-transparent border-none cursor-pointer p-0 hover:underline"
                  onclick={() => handleStatusSelect("")}
                >
                  清除状态
                </button>
              {/if}
            </div>
            <div class="flex min-w-0 items-center gap-1.5">
              <input
                id={customStatusId}
                type="text"
                class="chat-auth-input chat-profile-inline-input min-w-0 flex-1"
                bind:value={customStatus}
                placeholder="输入当前心情或状态…"
                aria-describedby={customStatusId + "-length"}
                aria-invalid={customStatusLength > MAX_CHAT_STATUS_CHARACTERS || !customStatusFitsMatrix}
                oncompositionstart={() => (composingStatus = true)}
                oncompositionend={() => (composingStatus = false)}
                onkeydown={(event) => {
                  if (event.key === "Enter" && (event.isComposing || composingStatus)) event.preventDefault();
                }}
              />
              <button
                type="submit"
                class="chat-send-btn h-8! px-3.5! rounded-lg! text-xs! font-medium shrink-0 disabled:cursor-default disabled:opacity-50"
                disabled={!canSaveCustomStatus}
              >
                保存
              </button>
            </div>
            <p id={customStatusId + "-length"} class="m-0 text-[11px] text-[var(--chat-meta-color)] tabular-nums">
              {customStatusLength} / {MAX_CHAT_STATUS_CHARACTERS}
              {#if customStatusLength > MAX_CHAT_STATUS_CHARACTERS}
                · 最多 {MAX_CHAT_STATUS_CHARACTERS} 个字符
              {:else if !customStatusFitsMatrix}
                · 复杂表情占用空间较多，请缩短状态
              {/if}
            </p>
          </form>

          <div class="space-y-1.5">
            <div class="text-xs font-medium text-[var(--chat-meta-color)]">预设状态</div>
            <div class="chat-profile-status-chips custom-scrollbar">
              {#each CHAT_STATUS_PRESETS as preset (preset)}
                <button
                  type="button"
                  class="chat-profile-status-chip {draftStatus === preset ? 'is-selected' : ''}"
                  aria-pressed={draftStatus === preset}
                  onclick={() => handleStatusSelect(preset)}
                >
                  {preset}
                </button>
              {/each}
            </div>
          </div>
        </div>
      </div>
    {/if}

    <ChatAvatarCropModal
      open={open && avatarModalOpen}
      currentAvatar={draftAvatar.trim()}
      userName={draftNickname || currentUser.name}
      {chatServerUrl}
      {auth}
      onApplyAvatar={(url) => commitProfile({ avatar: url })}
      onResetDefault={() => commitProfile({ avatar: "" })}
      onClose={() => (avatarModalOpen = false)}
    />
  {/if}
</ChatModal>
