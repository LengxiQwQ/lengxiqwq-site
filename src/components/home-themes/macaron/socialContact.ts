import type { MacaronIconName, MacaronProfileLink } from "./types";

/** 统一的站长社交平台图标映射（ZakkaGrandHero 与 MacaronLeftRail 共用） */
export function mapSocialIcon(iconKey: string): MacaronIconName {
	const key = iconKey.toLowerCase();
	if (key.includes("mail")) return "mail";
	if (key.includes("github")) return "github";
	if (key.includes("bili")) return "bilibili";
	if (key.includes("youtube")) return "youtube";
	if (key.includes("qq")) return "qq";
	return "external";
}

/** 带非安全上下文回退的通用剪贴板复制 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
	if (typeof window === "undefined" || typeof document === "undefined") {
		return false;
	}
	try {
		if (navigator.clipboard && window.isSecureContext) {
			await navigator.clipboard.writeText(text);
			return true;
		}
		const textarea = document.createElement("textarea");
		textarea.value = text;
		textarea.style.position = "fixed";
		textarea.style.left = "-9999px";
		textarea.style.top = "-9999px";
		document.body.appendChild(textarea);
		textarea.focus();
		textarea.select();
		const legacyDoc = document as Document & {
			execCommand?: (commandId: string) => boolean;
		};
		const ok = Boolean(legacyDoc.execCommand?.("copy"));
		document.body.removeChild(textarea);
		return ok;
	} catch {
		return false;
	}
}

/** 解码经 base64 混淆存储的联系邮箱，异常时回退到明文 copyText */
export function decodeContactEmail(link: MacaronProfileLink): string {
	if (link.encodedEmail) {
		try {
			return atob(link.encodedEmail);
		} catch {
			return link.copyText || "";
		}
	}
	return link.copyText || "";
}

/** 判断该社交入口是否应作为普通外链在新标签页打开 */
export function isExternalSocialLink(link: MacaronProfileLink): boolean {
	return !(link.isMailto || (link.isQQ && !link.isQmUrl));
}

/** 解析社交入口的主跳转 href（邮箱与非加群链接 QQ 由客户端按需处理） */
export function getSocialHref(link: MacaronProfileLink): string {
	if (link.isMailto) return "#";
	if (link.isQQ && !link.isQmUrl && link.qqNumber) {
		return `mqqapi://card/show_pslcard?src_type=internal&version=1&uin=${link.qqNumber}&card_type=person&source=sharecard`;
	}
	return link.url;
}

/** 唤起系统默认邮件客户端直发邮件 */
export function openDirectMail(link: MacaronProfileLink): void {
	if (typeof window === "undefined") return;
	const email = decodeContactEmail(link);
	if (email) {
		window.location.href = `mailto:${email}`;
	}
}

export interface DirectQQOptions {
	event?: MouseEvent;
	onCopied?: (qq: string) => void;
	onToast?: (msg: string) => void;
}

/** 跨桌面/移动端智能唤起 QQ 或复制 QQ 号 */
export async function openDirectQQ(
	link: MacaronProfileLink,
	options: DirectQQOptions = {},
): Promise<void> {
	if (typeof window === "undefined") return;
	const qq = link.qqNumber || link.copyText || "";
	if (link.isQmUrl && link.url) {
		window.open(link.url, "_blank", "noopener,noreferrer");
		return;
	}
	if (!qq) return;

	const isMobile =
		/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
			navigator.userAgent,
		);
	if (!isMobile) {
		options.event?.preventDefault();
		const ok = await copyTextToClipboard(qq);
		if (ok) {
			options.onCopied?.(qq);
		}
		window.location.href = `tencent://message/?uin=${qq}&Site=在线客服&Menu=yes`;
		options.onToast?.(
			`已复制 QQ 号（${qq}），由于电脑版 QQ 限制，请在 QQ 搜索栏粘贴添加好友`,
		);
	} else {
		void copyTextToClipboard(qq);
		if (!options.event) {
			window.location.href = `mqqapi://card/show_pslcard?src_type=internal&version=1&uin=${qq}&card_type=person&source=sharecard`;
		}
	}
}

/**
 * Hero 书签丝带点击快捷处理：
 * 邮箱与纯 QQ 号拦截跳转并直接复制+提示（返回 true）；其余外链放行跳转（返回 false）。
 */
export async function handleQuickCopySocialClick(
	e: MouseEvent,
	link: MacaronProfileLink,
	onToast: (msg: string) => void,
): Promise<boolean> {
	if (link.isMailto) {
		e.preventDefault();
		const email = decodeContactEmail(link);
		if (email) {
			const ok = await copyTextToClipboard(email);
			onToast(ok ? `已复制邮箱：${email}` : `邮箱：${email}`);
		}
		return true;
	}
	if (link.isQQ && !link.isQmUrl && (link.qqNumber || link.copyText)) {
		e.preventDefault();
		const qq = link.qqNumber || link.copyText || "";
		const ok = await copyTextToClipboard(qq);
		onToast(ok ? `已复制 QQ：${qq}` : `QQ：${qq}`);
		return true;
	}
	return false;
}
