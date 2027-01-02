export type CardScaleMode = "off" | "on";
export type CardShadowMode = "deep" | "subtle" | "off";
export type MiniScaleMode = "on" | "off";

export interface MacaronMotionPrefs {
	cardScale: CardScaleMode;
	cardShadow: CardShadowMode;
	miniScale: MiniScaleMode;
}

export const DEFAULT_MOTION_PREFS: MacaronMotionPrefs = {
	cardScale: "off",
	cardShadow: "deep",
	miniScale: "off",
};

export const MOTION_PREFS_STORAGE_KEY = "lengxi-macaron-motion-prefs-v2";
export const MOTION_PREFS_CHANGE_EVENT = "lengxi:macaron-motion-prefs-change";

function isValidCardScale(v: unknown): v is CardScaleMode {
	return v === "off" || v === "on";
}

function isValidCardShadow(v: unknown): v is CardShadowMode {
	return v === "deep" || v === "subtle" || v === "off";
}

function isValidMiniScale(v: unknown): v is MiniScaleMode {
	return v === "on" || v === "off";
}

export function readMotionPrefs(): MacaronMotionPrefs {
	if (typeof window === "undefined") return { ...DEFAULT_MOTION_PREFS };
	try {
		const raw = localStorage.getItem(MOTION_PREFS_STORAGE_KEY);
		if (!raw) return { ...DEFAULT_MOTION_PREFS };
		const parsed = JSON.parse(raw) as Partial<MacaronMotionPrefs>;
		return {
			cardScale: isValidCardScale(parsed.cardScale)
				? parsed.cardScale
				: DEFAULT_MOTION_PREFS.cardScale,
			cardShadow: isValidCardShadow(parsed.cardShadow)
				? parsed.cardShadow
				: DEFAULT_MOTION_PREFS.cardShadow,
			miniScale: isValidMiniScale(parsed.miniScale)
				? parsed.miniScale
				: DEFAULT_MOTION_PREFS.miniScale,
		};
	} catch {
		return { ...DEFAULT_MOTION_PREFS };
	}
}

export function applyMotionPrefsToDom(prefs: MacaronMotionPrefs): void {
	if (typeof document === "undefined") return;
	const el = document.documentElement;
	el.setAttribute("data-mj-card-scale", prefs.cardScale);
	el.setAttribute("data-mj-card-shadow", prefs.cardShadow);
	el.setAttribute("data-mj-mini-scale", prefs.miniScale);
}

export function clearMotionPrefsFromDom(): void {
	if (typeof document === "undefined") return;
	const el = document.documentElement;
	el.removeAttribute("data-mj-card-scale");
	el.removeAttribute("data-mj-card-shadow");
	el.removeAttribute("data-mj-mini-scale");
}

export function saveMotionPrefs(next: MacaronMotionPrefs): void {
	applyMotionPrefsToDom(next);
	if (typeof window === "undefined") return;
	try {
		localStorage.setItem(MOTION_PREFS_STORAGE_KEY, JSON.stringify(next));
	} catch {}
	window.dispatchEvent(
		new CustomEvent<MacaronMotionPrefs>(MOTION_PREFS_CHANGE_EVENT, {
			detail: next,
		}),
	);
}
