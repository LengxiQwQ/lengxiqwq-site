<script lang="ts">
import { onMount } from "svelte";
import { normalizeServerUrl } from "./services/format";

interface Props {
	open: boolean;
	apiUrl: string;
	walineUrl: string;
	token: string;
	userKey: string;
	matrixId?: string;
}

type State = "loading" | "unverified" | "unavailable" | "ready" | "opening" | "active" | "disconnected";
type Panel = "activate" | "password" | "reconnect" | "disconnect" | "recovery" | null;
type Details = { state: State; matrixId?: string; homeserver?: string; username?: string };
type Result = Details & { ok: boolean; code?: string; challenge?: string; verificationUrl?: string };

const { open, apiUrl, walineUrl, token, userKey, matrixId = "" }: Props = $props();
let details = $state<Details>({ state: "loading" });
let panel = $state<Panel>(null);
let waiting = $state(false);
let busy = $state(false);
let error = $state("");
let info = $state("");
let currentPassword = $state("");
let newPassword = $state("");
let repeated = $state("");
let proof = $state("");
let challenge = $state("");
let popup: Window | null = null;
let proofOrigin = "";
let popupTimer: ReturnType<typeof setInterval> | undefined;
let operation: AbortController | null = null;

const statusCopy: Record<State, string> = {
	loading: "正在检查账号…",
	unverified: "还没核实 Matrix 账号，暂不能开通。",
	unavailable: "暂未开放客户端登录，网页聊天不受影响。",
	ready: "设置专用密码后，可以在 Element、Cinny 等客户端登录。",
	opening: "上次开通未确认。可以用已设置的密码重连，或重新开通。",
	active: "客户端登录已开通，本站代发设备已连接。",
	disconnected: "本站代发设备已断开。用当前 Matrix 密码可重新连接。",
};
const errors: Record<string, string> = {
	sign_in: "Waline 登录失效了，请重新登录。",
	unverified: "没能核实这个 Matrix 账号，还不能开通。",
	unavailable: "暂时不能完成，请稍后再试。",
	verification_required: "这次验证已经失效，或不是同一个 Waline 账号，请重新验证。",
	password_policy: "请设置一个新的 Matrix 专用密码，至少 12 个字符。",
	current_password: "Matrix 密码不正确，或账号不允许密码登录。",
	disconnected: "本站桥接设备已失效，请重新连接。",
	busy: "上一次操作还没结束，请稍后再试。",
};
const visibleId = $derived(details.matrixId || matrixId);
const showConnection = $derived(["active", "disconnected", "opening"].includes(details.state));
const needsNew = $derived(panel === "activate" || panel === "password");
const canSubmit = $derived(!busy && (!needsNew || (newPassword.length >= 12 && newPassword === repeated)) &&
	(panel !== "activate" || Boolean(proof)) &&
	((panel !== "password" && panel !== "reconnect") || Boolean(currentPassword)));

async function call(path: string, body?: Record<string, string>, signal?: AbortSignal): Promise<Result> {
	const url = normalizeServerUrl(apiUrl) + "/api/auth/matrix/" + path;
	const response = await fetch(url, {
		method: body ? "POST" : "GET",
		headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
		...(body ? { body: JSON.stringify(body) } : {}),
		signal,
		cache: "no-store",
		credentials: "omit",
	});
	return (await response.json()) as Result;
}

function clearSecrets() {
	currentPassword = "";
	newPassword = "";
	repeated = "";
	challenge = "";
	proof = "";
}
function closeVerification() {
	if (popup && !popup.closed) popup.close();
	popup = null;
	if (popupTimer) clearInterval(popupTimer);
	popupTimer = undefined;
	waiting = false;
}
function hidePanel() {
	operation?.abort();
	operation = null;
	busy = false;
	closeVerification();
	clearSecrets();
	panel = null;
	error = "";
	info = "";
}
function setPanel(next: Panel) {
	hidePanel();
	panel = next;
}

$effect(() => {
	if (!open || !token || !userKey) return;
	const controller = new AbortController();
	details = { state: "loading" };
	void call("status", undefined, controller.signal).then((result) => {
		if (!controller.signal.aborted) details = result.ok ? result : { state: "unavailable" };
	}).catch(() => {
		if (!controller.signal.aborted) details = { state: "unavailable" };
	});
	return () => {
		controller.abort();
		hidePanel();
	};
});

onMount(() => {
	function receive(event: MessageEvent) {
		if (!popup || event.source !== popup || event.origin !== proofOrigin ||
			event.data?.type !== "waline-matrix-verified" || event.data.challenge !== challenge ||
			typeof event.data.proof !== "string" || event.data.proof.length > 2048) return;
		proof = event.data.proof;
		closeVerification();
		info = "身份验证通过。给你的 Matrix 账号设一个新密码吧。";
	}
	window.addEventListener("message", receive);
	return () => {
		window.removeEventListener("message", receive);
		closeVerification();
	};
});

async function begin() {
	setPanel("activate");
	// Open from the click itself so that mobile browsers allow the prompt.
	popup = window.open("about:blank", "_blank");
	if (!popup) {
		error = "浏览器拦截了验证窗口。允许这个网站打开弹窗后再试。";
		return;
	}
	const focusedWindow = popup;
	waiting = true;
	const controller = new AbortController();
	operation = controller;
	try {
		const result = await call("start", {}, controller.signal);
		if (controller.signal.aborted) return;
		if (!result.ok || !result.challenge || !result.verificationUrl) {
			throw new Error(result.code || "unavailable");
		}
		const destination = new URL(result.verificationUrl);
		proofOrigin = new URL(walineUrl).origin;
		if (destination.origin !== proofOrigin || destination.pathname !== "/api/token/matrix-reauth") {
			throw new Error("unavailable");
		}
		challenge = result.challenge;
		if (focusedWindow.closed) throw new Error("verification_required");
		focusedWindow.location.replace(destination.href);
		popupTimer = setInterval(() => {
			if (!popup?.closed) return;
			closeVerification();
			if (!proof) error = "验证窗口已关闭，可以再试一次。";
		}, 500);
	} catch (err) {
		if (controller.signal.aborted) return;
		closeVerification();
		error = errors[(err as Error).message] || errors.unavailable;
	}
}

async function submit(event: SubmitEvent) {
	event.preventDefault();
	if (!panel || !canSubmit) return;
	busy = true;
	error = "";
	info = "";
	const action = panel;
	const controller = new AbortController();
	operation = controller;
	try {
		const result = action === "activate" ? await call("activate", { challenge, proof, newPassword }, controller.signal) :
			action === "password" ? await call("password", { currentPassword, newPassword }, controller.signal) :
			await call("bridge", { action, ...(action === "reconnect" ? { currentPassword } : {}) }, controller.signal);
		if (controller.signal.aborted) return;
		if (!result.ok) throw new Error(result.code || "unavailable");
		details = result;
		panel = null;
		info = action === "activate" ? "开通了，可以用同一个 Matrix 账号登录客户端。" :
			action === "password" ? "Matrix 密码已更新。" :
			action === "reconnect" ? "本站代发设备已连接。" : "本站代发设备已断开。";
	} catch (err) {
		if (!controller.signal.aborted) error = errors[(err as Error).message] || errors.unavailable;
	} finally {
		if (!controller.signal.aborted) {
			busy = false;
			clearSecrets();
		}
	}
}

async function copy(value: string) {
	try {
		await navigator.clipboard.writeText(value);
		info = "已复制。";
	} catch {
		info = "没能自动复制，请选中文字复制。";
	}
}
</script>

<div class="matrix-login" data-clarity-mask="true">
  <div class="matrix-heading">
    <div>
      <p class="matrix-label">Matrix 客户端登录</p>
      <p class="matrix-note">{statusCopy[details.state]}</p>
    </div>
    {#if !panel && (details.state === "ready" || details.state === "opening")}
      <button type="button" class="chat-dialog-inline-action matrix-button" onclick={() => void begin()}>开通 Matrix 客户端登录</button>
    {/if}
  </div>
  {#if visibleId}
    <div class="matrix-line">
      <code>{visibleId}</code>
      <button type="button" class="chat-dialog-inline-action matrix-button" onclick={() => void copy(visibleId)} aria-label="复制 Matrix ID">复制</button>
    </div>
  {/if}
  {#if showConnection && details.homeserver}
    <div class="matrix-line">
      <span>服务器 <code>{details.homeserver}</code></span>
      <button type="button" class="chat-dialog-inline-action matrix-button" onclick={() => void copy(details.homeserver || "")} aria-label="复制 Matrix 服务器">复制</button>
    </div>
    <p class="matrix-note">在客户端选择自定义服务器，使用上面的 Matrix ID 和你自己设置的密码。别选默认的 matrix.org。</p>
    <div class="matrix-actions">
      {#if details.state === "active"}
        <button type="button" class="chat-dialog-inline-action matrix-button" onclick={() => setPanel("password")}>修改密码</button>
        <button type="button" class="chat-dialog-inline-action matrix-button" onclick={() => setPanel("disconnect")}>断开本站代发</button>
      {:else}
        <button type="button" class="chat-dialog-inline-action matrix-button" onclick={() => setPanel("reconnect")}>重新连接</button>
      {/if}
      <button type="button" class="chat-dialog-inline-action matrix-button" onclick={() => setPanel("recovery")}>忘记密码</button>
    </div>
  {/if}
  {#if panel === "recovery"}
    <p class="matrix-note">如果你在 Matrix 绑定过可收信的邮箱，且服务器支持邮件重设，可以用客户端的找回密码。没有绑定的话，请联系站长核验。Waline 登录邮箱不会自动绑定到 Matrix。</p>
    <button type="button" class="chat-dialog-inline-action matrix-button" onclick={hidePanel}>知道了</button>
  {:else if panel}
    {#if panel === "activate" && !proof}
      <div class="matrix-actions">
        <p class="matrix-note">{waiting ? "请在打开的 Waline 窗口验证，这里不需要输入 Waline 密码。" : "设置 Matrix 密码前，先验证 Waline 身份。"}</p>
        {#if !waiting}
          <button type="button" class="chat-dialog-inline-action matrix-button" onclick={() => void begin()}>重新验证</button>
        {/if}
        <button type="button" class="chat-dialog-inline-action matrix-button" onclick={hidePanel}>取消</button>
      </div>
    {:else}
      <form class="matrix-form" onsubmit={submit}>
        {#if panel === "password" || panel === "reconnect"}
          <label>
            当前 Matrix 密码
            <input type="password" class="chat-auth-input" autocomplete="current-password" maxlength="256" required bind:value={currentPassword} />
          </label>
        {/if}
        {#if needsNew}
          <label>
            新 Matrix 密码
            <input type="password" class="chat-auth-input" autocomplete="new-password" minlength="12" maxlength="256" required bind:value={newPassword} />
          </label>
          <label>
            再输入一遍
            <input type="password" class="chat-auth-input" autocomplete="new-password" minlength="12" maxlength="256" required bind:value={repeated} />
          </label>
          <p class="matrix-note">{newPassword && repeated && newPassword !== repeated ? "两次输入不一致。" : "至少 12 个字符，别和 Waline 用同一个密码。"}</p>
        {/if}
        {#if panel === "disconnect"}
          <p class="matrix-note">只断开本站用于发往互联聊天室的设备。你的 Matrix 账号和其他客户端不会被注销。</p>
        {/if}
        <div class="matrix-actions">
          <button type="submit" class="chat-dialog-inline-action matrix-button matrix-primary" disabled={!canSubmit}>
            {busy ? "正在处理…" : panel === "activate" ? "设置密码并开通" : panel === "password" ? "保存新密码" : panel === "reconnect" ? "连接本站代发" : "确认断开"}
          </button>
          <button type="button" class="chat-dialog-inline-action matrix-button" onclick={hidePanel} disabled={busy}>取消</button>
        </div>
      </form>
    {/if}
  {/if}
  {#if error || info}
    <p class:matrix-error={Boolean(error)} class="matrix-note" role="status">{error || info}</p>
  {/if}
</div>

<style>
.matrix-login{padding:.65rem .75rem;min-width:0;display:grid;gap:.45rem}
.matrix-heading,.matrix-line,.matrix-actions{display:flex;align-items:center;gap:.5rem;justify-content:space-between;flex-wrap:wrap;min-width:0}
.matrix-actions{justify-content:flex-start}
.matrix-label{font-size:.8rem;font-weight:600;color:var(--deep-text);margin:0}
.matrix-note{font-size:.75rem;line-height:1.5;color:var(--chat-meta-color);margin:0}
.matrix-error{color:var(--chat-danger-color, #b62945)}
.matrix-line{font-size:.75rem;color:var(--deep-text)}
.matrix-line code{font-size:.75rem;overflow-wrap:anywhere;min-width:0;max-width:100%}
.matrix-button{min-height:2.35rem;border-radius:.55rem;padding:.25rem .55rem;max-width:100%;white-space:normal}
.matrix-button:disabled{opacity:.5}
.matrix-primary{background:var(--skin-button-bg, var(--chat-surface-1));font-weight:600}
.matrix-form{display:grid;gap:.4rem}
.matrix-form label{display:grid;gap:.25rem;font-size:.75rem;color:var(--deep-text)}
.matrix-form input{width:100%;min-height:2.65rem}
@media(pointer:coarse){.matrix-button{min-height:2.75rem}}
</style>
