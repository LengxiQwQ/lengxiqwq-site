/**
 * 杂货铺轻音效引擎（纯 Web Audio API 合成，零外链音频，默认静音）
 * 用户在导航栏点击小风铃开启后生效，提供柔和温润的文具反馈声。
 */

const SFX_STORAGE_KEY = "lengxi-zakka-sfx";

export type ZakkaSoundType =
	| "stamp"
	| "sticker"
	| "chime"
	| "shake"
	| "paper"
	| "confetti";

let audioCtx: AudioContext | null = null;
let enabled = false;

function ensureContext(): AudioContext | null {
	if (typeof window === "undefined") return null;
	if (!audioCtx) {
		const Ctx =
			window.AudioContext ||
			(window as unknown as { webkitAudioContext?: typeof AudioContext })
				.webkitAudioContext;
		if (!Ctx) return null;
		audioCtx = new Ctx();
	}
	if (audioCtx.state === "suspended") {
		void audioCtx.resume().catch(() => {});
	}
	return audioCtx;
}

export function loadZakkaSfxEnabled(): boolean {
	if (typeof window === "undefined") return false;
	try {
		enabled = window.localStorage.getItem(SFX_STORAGE_KEY) === "true";
	} catch {
		enabled = false;
	}
	return enabled;
}

export function setZakkaSfxEnabled(next: boolean): void {
	enabled = next;
	if (typeof document !== "undefined") {
		if (next) {
			document.documentElement.setAttribute("data-mj-sfx", "on");
		} else {
			document.documentElement.removeAttribute("data-mj-sfx");
		}
	}
	if (typeof window !== "undefined") {
		try {
			window.localStorage.setItem(SFX_STORAGE_KEY, String(next));
		} catch {}
	}
	if (next) {
		playZakkaSfx("chime", true);
	}
}

export function isZakkaSfxEnabled(): boolean {
	return enabled;
}

export function playZakkaSfx(type: ZakkaSoundType, force = false): void {
	if (!enabled && !force) return;
	const ctx = ensureContext();
	if (!ctx) return;

	const now = ctx.currentTime;

	try {
		if (type === "stamp") {
			// 柔和橡胶印章「咚」声
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.type = "triangle";
			osc.frequency.setValueAtTime(165, now);
			osc.frequency.exponentialRampToValueAtTime(54, now + 0.11);
			gain.gain.setValueAtTime(0.001, now);
			gain.gain.linearRampToValueAtTime(0.18, now + 0.01);
			gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
			osc.connect(gain);
			gain.connect(ctx.destination);
			osc.start(now);
			osc.stop(now + 0.15);
		} else if (type === "sticker") {
			// 哑光贴纸轻脆「啪嗒」声
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.type = "sine";
			osc.frequency.setValueAtTime(420, now);
			osc.frequency.exponentialRampToValueAtTime(680, now + 0.055);
			gain.gain.setValueAtTime(0.001, now);
			gain.gain.linearRampToValueAtTime(0.08, now + 0.01);
			gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
			osc.connect(gain);
			gain.connect(ctx.destination);
			osc.start(now);
			osc.stop(now + 0.09);
		} else if (type === "chime") {
			// 杂货铺推门小风铃（柔和双音正弦泛音）
			const notes = [880, 1174.66];
			notes.forEach((freq, idx) => {
				const osc = ctx.createOscillator();
				const gain = ctx.createGain();
				const start = now + idx * 0.075;
				osc.type = "sine";
				osc.frequency.setValueAtTime(freq, start);
				gain.gain.setValueAtTime(0.001, start);
				gain.gain.linearRampToValueAtTime(0.07, start + 0.015);
				gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.42);
				osc.connect(gain);
				gain.connect(ctx.destination);
				osc.start(start);
				osc.stop(start + 0.45);
			});
		} else if (type === "shake") {
			// 摇晃幸运竹签筒的轻快三连脆响
			const clicks = [0, 0.07, 0.15];
			clicks.forEach((offset, idx) => {
				const osc = ctx.createOscillator();
				const gain = ctx.createGain();
				const t = now + offset;
				osc.type = "triangle";
				osc.frequency.setValueAtTime(520 + idx * 90, t);
				osc.frequency.exponentialRampToValueAtTime(240, t + 0.04);
				gain.gain.setValueAtTime(0.001, t);
				gain.gain.linearRampToValueAtTime(0.075, t + 0.006);
				gain.gain.exponentialRampToValueAtTime(0.001, t + 0.048);
				osc.connect(gain);
				gain.connect(ctx.destination);
				osc.start(t);
				osc.stop(t + 0.055);
			});
		} else if (type === "paper") {
			// 极轻翻纸/拨动索引签声
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.type = "sine";
			osc.frequency.setValueAtTime(310, now);
			osc.frequency.exponentialRampToValueAtTime(210, now + 0.045);
			gain.gain.setValueAtTime(0.001, now);
			gain.gain.linearRampToValueAtTime(0.055, now + 0.008);
			gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
			osc.connect(gain);
			gain.connect(ctx.destination);
			osc.start(now);
			osc.stop(now + 0.06);
		} else if (type === "confetti") {
			// 彩蛋撒花三音小和弦
			const chord = [659.25, 783.99, 1046.5];
			chord.forEach((freq, idx) => {
				const osc = ctx.createOscillator();
				const gain = ctx.createGain();
				const t = now + idx * 0.055;
				osc.type = "sine";
				osc.frequency.setValueAtTime(freq, t);
				gain.gain.setValueAtTime(0.001, t);
				gain.gain.linearRampToValueAtTime(0.065, t + 0.012);
				gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.34);
				osc.connect(gain);
				gain.connect(ctx.destination);
				osc.start(t);
				osc.stop(t + 0.36);
			});
		}
	} catch {
		// 静默忽略浏览器音频策略限制
	}
}
