<script lang="ts">
import { onDestroy } from "svelte";
import { normalizeServerUrl } from "./services/format";

interface Props {
	open: boolean;
	apiUrl: string;
	authKind: "waline" | "guest" | null;
	token: string;
	userKey: string;
	isAdmin?: boolean;
	matrixId?: string;
	onSwitchToWaline?: () => void;
}

type State =
	| "loading"
	| "ready"
	| "active"
	| "disconnected"
	| "admin"
	| "guest"
	| "unverified"
	| "unavailable";

type Details = {
	state: State;
	matrixId?: string;
	username?: string;
	homeserver?: string;
};

type Result = Details & { ok: boolean; code?: string };

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 256;
const DEFAULT_HOMESERVER = "https://matrix.lengxiqwq.com";
const CLIENTS = [
	{ name: "Cinny", href: "https://app.cinny.in/" },
	{ name: "Element", href: "https://app.element.io/" },
	{ name: "FluffyChat", href: "https://fluffychat.im/web/" },
	{ name: "更多", href: "https://matrix.org/ecosystem/clients/" },
] as const;

const ERROR_MESSAGES: Record<string, string> = {
	sign_in: "Waline 登录已失效，请重新登录。",
	waline_required: "请先使用 Waline 账号登录。",
	admin_managed: "站长账号由服务端托管，不支持在此修改密码。",
	unverified: "暂时无法确认 Matrix 账号状态，请稍后重试。",
	unavailable: "服务暂时不可用，请稍后再试。",
	password_policy: "请设置 8~256 位、非纯空格的 Matrix 专用密码。",
	current_password: "连接失败，请检查当前的 Matrix 密码是否正确。",
	busy: "正在处理上一次操作，请稍后再试。",
};

const ids = $props.id();
const eyeButtonClass =
	"chat-dialog-inline-action absolute end-0 top-0 h-full w-9 flex items-center justify-center rounded-lg bg-transparent border-none cursor-pointer text-(--content-meta) hover:text-(--primary) transition-colors";
const copyButtonClass =
	"chat-dialog-inline-action shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium bg-black/5 dark:bg-white/8 text-[var(--deep-text)] hover:text-(--primary) border-none cursor-pointer transition-colors";
const clientChipClass =
	"inline-flex items-center justify-center rounded-lg px-2.5 py-1 text-xs font-medium no-underline bg-black/5 dark:bg-white/8 text-[var(--deep-text)] hover:bg-(--primary)/12 hover:text-(--primary) transition-colors whitespace-nowrap";

const {
	open,
	apiUrl,
	authKind,
	token,
	userKey,
	isAdmin = false,
	matrixId = "",
	onSwitchToWaline,
}: Props = $props();

let details = $state<Details>({ state: "loading" });
let busy = $state(false);
let error = $state("");
let info = $state("");
let editOpen = $state(false);
let recoveryMode = $state<"reset" | "reconnect">("reset");
let newPassword = $state("");
let logoutOtherDevices = $state(false);
let currentPassword = $state("");
let showPassword = $state(false);
let showCurrentPassword = $state(false);
let copiedField = $state<"matrixId" | "homeserver" | null>(null);
let copyTimer: number | null = null;
let operation: AbortController | null = null;
let reloadSeq = $state(0);

const displayMatrixId = $derived(details.matrixId || matrixId || "");
const displayHomeserver = $derived(details.homeserver || DEFAULT_HOMESERVER);
const passwordValid = $derived(
	Array.from(newPassword).length >= MIN_PASSWORD_LENGTH &&
		newPassword.length <= MAX_PASSWORD_LENGTH &&
		Boolean(newPassword.trim()),
);

const statusBadge = $derived.by(() => {
	switch (details.state) {
		case "active":
			return {
				label: "已开通",
				cls: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
			};
		case "ready":
			return {
				label: "未设置密码",
				cls: "bg-black/6 dark:bg-white/10 text-(--content-meta)",
			};
		case "disconnected":
			return {
				label: "网页连接已失效",
				cls: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
			};
		case "admin":
			return {
				label: "站长托管",
				cls: "bg-(--primary)/12 text-(--primary)",
			};
		case "loading":
			return {
				label: "读取中…",
				cls: "bg-black/6 dark:bg-white/10 text-(--content-meta)",
			};
		default:
			return null;
	}
});

onDestroy(() => {
	if (copyTimer !== null) {
		window.clearTimeout(copyTimer);
		copyTimer = null;
	}
});

async function callApi(
	path: string,
	body?: Record<string, unknown>,
	signal?: AbortSignal,
): Promise<Result> {
	const url = `${normalizeServerUrl(apiUrl)}/api/auth/matrix/${path}`;
	const response = await fetch(url, {
		method: body ? "POST" : "GET",
		headers: {
			Authorization: `Bearer ${token}`,
			...(body ? { "Content-Type": "application/json" } : {}),
		},
		...(body ? { body: JSON.stringify(body) } : {}),
		signal,
		cache: "no-store",
		redirect: "error",
		credentials: "omit",
	});
	const data = (await response.json().catch(() => null)) as Result | null;
	if (!data) {
		return { ok: false, state: "unavailable", code: "unavailable" };
	}
	return data;
}

function clearSecrets() {
	newPassword = "";
	currentPassword = "";
	logoutOtherDevices = false;
	showPassword = false;
	showCurrentPassword = false;
}

$effect(() => {
	const _seq = reloadSeq;
	if (!open) return;
	if (authKind !== "waline" || !token || !userKey) {
		details = { state: "guest", homeserver: DEFAULT_HOMESERVER };
		return;
	}
	if (isAdmin) {
		details = {
			state: "admin",
			matrixId: matrixId || "@lengxiqwq:matrix.lengxiqwq.com",
			username: "lengxiqwq",
			homeserver: DEFAULT_HOMESERVER,
		};
		return;
	}
	if (!apiUrl) {
		details = { state: "unavailable", homeserver: DEFAULT_HOMESERVER };
		return;
	}

	const controller = new AbortController();
	details = {
		state: "loading",
		...(matrixId ? { matrixId } : {}),
		homeserver: DEFAULT_HOMESERVER,
	};
	error = "";

	void callApi("status", undefined, controller.signal)
		.then((result) => {
			if (controller.signal.aborted) return;
			if (!result.ok) {
				error = ERROR_MESSAGES[result.code || ""] || ERROR_MESSAGES.unavailable;
				details = { state: "unavailable", homeserver: DEFAULT_HOMESERVER };
				return;
			}
			details = result;
		})
		.catch(() => {
			if (!controller.signal.aborted) {
				details = { state: "unavailable", homeserver: DEFAULT_HOMESERVER };
			}
		});

	return () => {
		controller.abort();
		operation?.abort();
		clearSecrets();
		editOpen = false;
		recoveryMode = "reset";
		busy = false;
		info = "";
		error = "";
	};
});

async function submitPassword(event: SubmitEvent) {
	event.preventDefault();
	if (busy || !open || !passwordValid) return;
	const wasReady = details.state === "ready";
	const wasDisconnected = details.state === "disconnected";
	const controller = new AbortController();
	operation = controller;
	busy = true;
	error = "";
	info = "";
	try {
		const result = await callApi(
			"password",
			{
				newPassword,
				...(details.state !== "ready" ? { logoutOtherDevices } : {}),
			},
			controller.signal,
		);
		if (controller.signal.aborted) return;
		if (!result.ok) throw new Error(result.code || "unavailable");
		details = result;
		editOpen = false;
		info = wasReady
			? "已开通！现在可以用上面的服务器和账号登录 Matrix 客户端了。"
			: wasDisconnected
				? "Matrix 密码已重设，网页端同步已恢复。"
				: "Matrix 密码已更新。";
	} catch (err) {
		if (!controller.signal.aborted) {
			const code = err instanceof Error ? err.message : "unavailable";
			error = ERROR_MESSAGES[code] || ERROR_MESSAGES.unavailable;
		}
	} finally {
		if (!controller.signal.aborted) {
			busy = false;
			clearSecrets();
		}
	}
}

async function submitReconnect(event: SubmitEvent) {
	event.preventDefault();
	if (busy || !open || !currentPassword) return;
	const controller = new AbortController();
	operation = controller;
	busy = true;
	error = "";
	info = "";
	try {
		const result = await callApi(
			"reconnect",
			{ currentPassword },
			controller.signal,
		);
		if (controller.signal.aborted) return;
		if (!result.ok) throw new Error(result.code || "unavailable");
		details = result;
		info = "网页端同步已恢复连接。";
	} catch (err) {
		if (!controller.signal.aborted) {
			const code = err instanceof Error ? err.message : "unavailable";
			error = ERROR_MESSAGES[code] || ERROR_MESSAGES.unavailable;
		}
	} finally {
		if (!controller.signal.aborted) {
			busy = false;
			clearSecrets();
		}
	}
}

async function copyText(field: "matrixId" | "homeserver", value: string) {
	if (!value) return;
	try {
		await navigator.clipboard.writeText(value);
		copiedField = field;
		if (copyTimer !== null) window.clearTimeout(copyTimer);
		copyTimer = window.setTimeout(() => {
			copiedField = null;
			copyTimer = null;
		}, 1800);
	} catch {
		info = "未能自动复制，请手动选中复制。";
	}
}
</script>

{#snippet passwordEye(shown: boolean)}
  <svg class="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" aria-hidden="true">
    {#if shown}
      <path d="M13.875 18.825A10.05 10.05 0 0 1 12 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 0 1 1.563-3.029m5.858.908a3 3 0 1 1 4.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18" />
    {:else}
      <path d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z" />
      <path d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
    {/if}
  </svg>
{/snippet}

{#snippet passwordForm(submitLabel: string, showLogoutOption: boolean, onCancel?: () => void)}
  <form novalidate onsubmit={submitPassword}>
    <div class="chat-profile-row">
      <label for={`${ids}-password`} class="chat-profile-row-label">
        {details.state === "ready" ? "密码" : "新密码"}
      </label>
      <div class="relative min-w-0 flex-1">
        <input
          id={`${ids}-password`}
          type={showPassword ? "text" : "password"}
          class="chat-auth-input chat-profile-inline-input w-full min-w-0 pr-9!"
          autocomplete="new-password"
          aria-describedby={`${ids}-password-hint`}
          maxlength={MAX_PASSWORD_LENGTH}
          bind:value={newPassword}
        />
        <button
          type="button"
          onclick={() => { showPassword = !showPassword; }}
          aria-label={showPassword ? "隐藏密码" : "显示密码"}
          class={eyeButtonClass}
        >
          {@render passwordEye(showPassword)}
        </button>
      </div>
    </div>

    <div class="chat-profile-setting-block">
      <p id={`${ids}-password-hint`} class="chat-profile-setting-desc m-0 text-[11px] text-(--content-meta)">
        至少 8 个字符，请使用与 Waline 不同的独立密码。
      </p>
      {#if showLogoutOption}
        <label class="flex items-center gap-2 text-[11px] text-(--content-meta) cursor-pointer select-none">
          <input
            type="checkbox"
            class="accent-(--primary) rounded cursor-pointer"
            bind:checked={logoutOtherDevices}
          />
          <span>同时退出其他客户端的登录（网页端会保持在线）</span>
        </label>
      {/if}

      <div class="flex items-center gap-2">
        <button
          type="submit"
          class="btn-regular flex-1 h-9 rounded-xl text-xs font-medium active:scale-95 transition-all cursor-pointer border-none disabled:opacity-50 disabled:cursor-not-allowed"
          disabled={busy || !passwordValid}
        >
          {busy ? "正在保存…" : submitLabel}
        </button>
        {#if onCancel}
          <button
            type="button"
            class="btn-regular h-9 px-3 rounded-xl text-xs font-medium cursor-pointer border-none"
            disabled={busy}
            onclick={onCancel}
          >
            取消
          </button>
        {/if}
      </div>
    </div>
  </form>
{/snippet}

<section class="space-y-1.5" data-clarity-mask="true">
  <div class="flex items-center justify-between gap-2">
    <div class="chat-settings-section-title m-0!">Matrix 客户端</div>
    {#if statusBadge}
      <span class="rounded-full px-2 py-0.5 text-[10px] font-medium {statusBadge.cls}">
        {statusBadge.label}
      </span>
    {/if}
  </div>

  <div class="chat-profile-list-card">
    {#if details.state === "guest"}
      {#if displayMatrixId}
        <div class="chat-profile-row">
          <span class="chat-profile-row-label">聊天身份</span>
          <div class="chat-profile-row-value-wrap h-auto!">
            <span class="chat-profile-row-value font-mono text-[13px]! md:text-xs! select-all break-all">{displayMatrixId}</span>
            <button type="button" class={copyButtonClass} onclick={() => void copyText("matrixId", displayMatrixId)}>
              {copiedField === "matrixId" ? "已复制 ✓" : "复制"}
            </button>
          </div>
        </div>
      {/if}
      <div class="chat-profile-setting-block">
        <p class="chat-profile-setting-desc m-0 text-[11px] text-(--content-meta) leading-relaxed">
          访客在本站使用独立聊天身份。登录 Waline 后，可为 Waline 账号设置 Matrix 密码，在外部客户端登录。
        </p>
        {#if onSwitchToWaline}
          <button
            type="button"
            class="btn-regular w-full h-8.5 rounded-xl text-xs font-medium active:scale-95 transition-all cursor-pointer border-none mt-1"
            onclick={onSwitchToWaline}
          >
            切换 / 登录 Waline 账号
          </button>
        {/if}
      </div>
    {:else}
      <div class="chat-profile-row">
        <span class="chat-profile-row-label">客户端</span>
        <div class="flex flex-wrap items-center gap-1.5 min-w-0">
          {#each CLIENTS as client (client.name)}
            <a
              class={clientChipClass}
              href={client.href}
              target="_blank"
              rel="noopener noreferrer"
            >
              {client.name}
            </a>
          {/each}
        </div>
      </div>

      <div class="chat-profile-row">
        <span class="chat-profile-row-label">服务器</span>
        <div class="chat-profile-row-value-wrap h-auto!">
          <span class="chat-profile-row-value font-mono text-[13px]! md:text-xs! select-all break-all">
            {displayHomeserver}
          </span>
          <button
            type="button"
            class={copyButtonClass}
            onclick={() => void copyText("homeserver", displayHomeserver)}
            aria-label="复制 Matrix 服务器地址"
          >
            {copiedField === "homeserver" ? "已复制 ✓" : "复制"}
          </button>
        </div>
      </div>

      {#if displayMatrixId}
        <div class="chat-profile-row">
          <span class="chat-profile-row-label">账号</span>
          <div class="chat-profile-row-value-wrap h-auto!">
            <span class="chat-profile-row-value font-mono text-[13px]! md:text-xs! select-all break-all">
              {displayMatrixId}
            </span>
            <button
              type="button"
              class={copyButtonClass}
              onclick={() => void copyText("matrixId", displayMatrixId)}
              aria-label="复制 Matrix 账号"
            >
              {copiedField === "matrixId" ? "已复制 ✓" : "复制"}
            </button>
          </div>
        </div>
      {/if}

      {#if details.state === "admin"}
        <div class="chat-profile-setting-block">
          <p class="chat-profile-setting-desc m-0 text-[11px] text-(--content-meta) leading-relaxed">
            站长账号由服务端管理员凭据托管，不支持在此修改密码。
          </p>
        </div>
      {:else if details.state === "ready"}
        {@render passwordForm("设置密码并开通", false)}
      {:else if details.state === "active"}
        <div class="chat-profile-setting-row">
          <div class="min-w-0 flex-1">
            <div class="chat-profile-setting-title text-xs font-medium text-(--btn-content)">
              客户端与网页端已同步
            </div>
            <div class="chat-profile-setting-desc text-[11px] text-(--content-meta) mt-0.5 leading-relaxed">
              登录客户端时服务器填 matrix.lengxiqwq.com，账号填上面的 Matrix ID 或用户名。
            </div>
          </div>
          {#if !editOpen}
            <button
              type="button"
              class="btn-regular shrink-0 h-8 px-2.5 rounded-lg text-[11px] font-medium cursor-pointer border-none"
              onclick={() => {
                error = "";
                info = "";
                clearSecrets();
                editOpen = true;
              }}
            >
              修改密码
            </button>
          {/if}
        </div>
        {#if editOpen}
          {@render passwordForm("保存新密码", true, () => {
            editOpen = false;
            clearSecrets();
            error = "";
          })}
        {/if}
      {:else if details.state === "disconnected"}
        <div class="chat-profile-setting-block">
          <p class="chat-profile-setting-desc m-0 text-[11px] text-amber-600 dark:text-amber-400 leading-relaxed">
            网页端连接已失效（可能在其他客户端登出了所有设备）。可直接重设 Matrix 密码恢复，或输入当前密码重新连接。
          </p>
          <div class="flex items-center gap-2 pt-0.5">
            <button
              type="button"
              class="chat-dialog-inline-action text-[11px] font-medium px-2.5 py-1 rounded-lg border-none cursor-pointer transition-colors {recoveryMode === 'reset' ? 'bg-(--primary) text-white' : 'bg-black/5 dark:bg-white/8 text-(--content-meta)'}"
              onclick={() => {
                recoveryMode = "reset";
                error = "";
                clearSecrets();
              }}
            >
              重设密码恢复
            </button>
            <button
              type="button"
              class="chat-dialog-inline-action text-[11px] font-medium px-2.5 py-1 rounded-lg border-none cursor-pointer transition-colors {recoveryMode === 'reconnect' ? 'bg-(--primary) text-white' : 'bg-black/5 dark:bg-white/8 text-(--content-meta)'}"
              onclick={() => {
                recoveryMode = "reconnect";
                error = "";
                clearSecrets();
              }}
            >
              用当前密码重连
            </button>
          </div>
        </div>
        {#if recoveryMode === "reset"}
          {@render passwordForm("重设密码并恢复连接", true)}
        {:else}
          <form novalidate onsubmit={submitReconnect}>
            <div class="chat-profile-row">
              <label for={`${ids}-current`} class="chat-profile-row-label">当前密码</label>
              <div class="relative min-w-0 flex-1">
                <input
                  id={`${ids}-current`}
                  type={showCurrentPassword ? "text" : "password"}
                  class="chat-auth-input chat-profile-inline-input w-full min-w-0 pr-9!"
                  autocomplete="current-password"
                  placeholder="输入当前 Matrix 密码"
                  maxlength={MAX_PASSWORD_LENGTH}
                  bind:value={currentPassword}
                />
                <button
                  type="button"
                  onclick={() => { showCurrentPassword = !showCurrentPassword; }}
                  aria-label={showCurrentPassword ? "隐藏密码" : "显示密码"}
                  class={eyeButtonClass}
                >
                  {@render passwordEye(showCurrentPassword)}
                </button>
              </div>
            </div>
            <div class="chat-profile-setting-block">
              <button
                type="submit"
                class="btn-regular w-full h-9 rounded-xl text-xs font-medium active:scale-95 transition-all cursor-pointer border-none disabled:opacity-50 disabled:cursor-not-allowed"
                disabled={busy || !currentPassword}
              >
                {busy ? "正在重连…" : "重新连接网页端"}
              </button>
            </div>
          </form>
        {/if}
      {:else}
        <div class="chat-profile-setting-row">
          <p class="chat-profile-setting-desc text-[11px] text-(--content-meta) m-0 leading-relaxed">
            {details.state === "loading"
              ? "正在读取 Matrix 账号状态…"
              : "暂时无法读取 Matrix 客户端状态，网页聊天不受影响。"}
          </p>
          {#if details.state !== "loading"}
            <button
              type="button"
              class="btn-regular shrink-0 h-7.5 px-2.5 rounded-lg text-[11px] font-medium cursor-pointer border-none"
              onclick={() => { reloadSeq += 1; }}
            >
              重试
            </button>
          {/if}
        </div>
      {/if}

      {#if error || info}
        <div class="chat-profile-setting-block">
          <p class="m-0 text-xs {error ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400'}" role="status">
            {error || info}
          </p>
        </div>
      {/if}
    {/if}
  </div>
</section>
