export interface SiteMusicControlApi {
	togglePlay?: () => void;
	stop?: () => boolean;
	playNext?: () => void;
	playPrev?: () => void;
	getState?: () => { isPlaying?: boolean };
}

type WindowWithSiteMusic = Window & {
	__fireflyMusic?: SiteMusicControlApi;
};

/** 获取当前文档唯一的博客音乐控制器（全站唯一 <audio>） */
export function getSiteMusicApi(): SiteMusicControlApi | null {
	if (typeof window === "undefined") return null;
	return (window as WindowWithSiteMusic).__fireflyMusic ?? null;
}

/**
 * 停止/暂停博客音乐（供进入聊天室点歌台或全站音频互斥协调调用，
 * 避免聊天工作区直接耦合 window.__fireflyMusic 全局对象）。
 */
export function pauseSiteMusic(): boolean {
	const api = getSiteMusicApi();
	if (!api) return false;
	if (typeof api.stop === "function") {
		return Boolean(api.stop());
	}
	if (typeof api.getState === "function" && api.getState()?.isPlaying) {
		api.togglePlay?.();
		return true;
	}
	return false;
}

export function toggleSiteMusic(): void {
	getSiteMusicApi()?.togglePlay?.();
}
