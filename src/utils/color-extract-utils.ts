import {
	getFollowWallpaperHue,
	getHue,
	getPresetHueForWallpaper,
	getThemeHueMode,
	normalizeWallpaperKey,
	setHue,
	type ThemeHueMode,
} from "./setting-utils";

let currentExtractionToken = 0;
let currentHeaderThemeToken = 0;
let activeHueAnimationId: number | null = null;

/** 立即作废在途异步壁纸取色与色相过渡动画，防止旧图晚到或切入聊天室后覆盖当前状态 */
export function invalidateWallpaperColorExtraction(): void {
	currentExtractionToken += 1;
	currentHeaderThemeToken += 1;
	if (
		activeHueAnimationId !== null &&
		typeof cancelAnimationFrame === "function"
	) {
		cancelAnimationFrame(activeHueAnimationId);
		activeHueAnimationId = null;
	}
}

/**
 * 将 RGB 转换为 HSL
 * r, g, b 范围: [0, 255]
 * 返回: h in [0, 360), s in [0, 1], l in [0, 1]
 */
function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
	const rn = r / 255;
	const gn = g / 255;
	const bn = b / 255;

	const max = Math.max(rn, gn, bn);
	const min = Math.min(rn, gn, bn);
	const delta = max - min;

	let h = 0;
	let s = 0;
	const l = (max + min) / 2;

	if (delta !== 0) {
		s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);

		if (max === rn) {
			h = (gn - bn) / delta + (gn < bn ? 6 : 0);
		} else if (max === gn) {
			h = (bn - rn) / delta + 2;
		} else {
			h = (rn - gn) / delta + 4;
		}
		h = Math.round(h * 60);
	}

	return [h, s, l];
}

/**
 * 健壮地等待图片加载与解码完成，防止 Promise 永远挂起。
 * 兼容移动端 WebKit 在 display: none 容器下挂起图片网络请求的特性，
 * 必要时使用离屏 Image 实例加载以保证 100% 成功提取。
 */
async function waitForImage(
	img: HTMLImageElement,
): Promise<HTMLImageElement | null> {
	// 1. 如果已经完成加载且已有尺寸，直接返回成功
	if (img.complete && img.naturalWidth > 0) {
		return img;
	}

	// 2. 尝试使用现代浏览器支持的 img.decode()
	try {
		if (typeof img.decode === "function") {
			await img.decode();
			if (img.naturalWidth > 0) return img;
		}
	} catch {
		// decode 失败（或正在加载中）降级到事件监听 / 离屏加载
	}

	// 3. 再次检查，避免在 decode 尝试期间图片已就绪
	if (img.complete && img.naturalWidth > 0) {
		return img;
	}

	// 4. 若图片未就绪（可能因容器处于移动端 display:none 被 WebKit 挂起，或正在网络传输）：
	// 并行启动：A) DOM img 的 load 监听；B) 离屏 Image() 加载兜底；
	return new Promise<HTMLImageElement | null>((resolve) => {
		let finished = false;
		let timer: ReturnType<typeof setTimeout> | null = null;

		const done = (target: HTMLImageElement | null) => {
			if (finished) return;
			finished = true;
			if (timer) clearTimeout(timer);
			img.removeEventListener("load", onDomLoad);
			img.removeEventListener("error", onDomError);
			resolve(target && target.naturalWidth > 0 ? target : null);
		};

		const onDomLoad = () => done(img);
		const onDomError = () => done(null);

		img.addEventListener("load", onDomLoad, { once: true });
		img.addEventListener("error", onDomError, { once: true });

		// 离屏 Image 兜底：即使 DOM 节点受 CSS display:none 抑制（如移动端非首页），独立 Image 仍会正常走网络请求
		const src = img.currentSrc || img.src;
		if (src) {
			const offscreen = new Image();
			offscreen.onload = () => done(offscreen);
			offscreen.onerror = () => done(null);
			offscreen.src = src;
			if (typeof offscreen.decode === "function") {
				offscreen
					.decode()
					.then(() => done(offscreen))
					.catch(() => {});
			}
		}

		// 超时保护：移动端给予 4000ms 充足网络窗口
		timer = setTimeout(() => done(null), 4000);
	});
}

/**
 * 从 HTMLImageElement 中提取最具代表性的主色调色相 Hue (0 ~ 360)
 */
export async function extractDominantHue(
	img: HTMLImageElement,
): Promise<number> {
	const readyImg = await waitForImage(img);
	if (!readyImg?.naturalWidth || !readyImg?.naturalHeight) {
		// 若初次提取超时，但在页面停留期间图片最终加载完成，仅当该图仍是当前活跃壁纸且未进入聊天室时再重试
		if (img && (img.src || img.currentSrc)) {
			const scheduledToken = currentExtractionToken;
			const retryOnLateLoad = () => {
				img.removeEventListener("load", retryOnLateLoad);
				if (scheduledToken !== currentExtractionToken) return;
				if (
					typeof document !== "undefined" &&
					document.documentElement.hasAttribute("data-chat-page")
				) {
					return;
				}
				if (getFollowWallpaperHue() && getActiveWallpaperImg() === img) {
					void handleWallpaperChange(img, true);
				}
			};
			img.addEventListener("load", retryOnLateLoad, { once: true });
		}
		return getHue();
	}

	// 横屏（桌面端）：裁剪掉上下各 30%，取中间 40% 的视野核心大横条
	// 竖屏（移动端）：裁剪掉上下各 15%，取中间 70% 的核心视野
	const isLandscape = readyImg.naturalWidth >= readyImg.naturalHeight;
	const yStartRatio = isLandscape ? 0.3 : 0.15;
	const yEndRatio = isLandscape ? 0.7 : 0.85;

	const sx = 0;
	const sy = Math.floor(readyImg.naturalHeight * yStartRatio);
	const sw = readyImg.naturalWidth;
	const sh = Math.min(
		Math.floor(readyImg.naturalHeight * (yEndRatio - yStartRatio)),
		readyImg.naturalHeight - sy,
	);

	// 离屏 Canvas，降采样为 64x64 以兼顾极快分析速度与色彩准确性
	const sampleSize = 64;
	const canvas = document.createElement("canvas");
	canvas.width = sampleSize;
	canvas.height = sampleSize;
	const ctx = canvas.getContext("2d", { willReadFrequently: true });

	if (!ctx) return getHue();

	try {
		ctx.drawImage(readyImg, sx, sy, sw, sh, 0, 0, sampleSize, sampleSize);
		const imageData = ctx.getImageData(0, 0, sampleSize, sampleSize).data;

		// 将 360° 分为 72 个区间（每区 5°，提升精准度）
		const binCount = 72;
		const binWeights = new Float64Array(binCount);
		let validPixelCount = 0;

		for (let i = 0; i < imageData.length; i += 4) {
			const a = imageData[i + 3];
			if (a < 128) continue; // 过滤高透明像素

			const r = imageData[i];
			const g = imageData[i + 1];
			const b = imageData[i + 2];

			const [h, s, l] = rgbToHsl(r, g, b);

			// 过滤掉暗部黑杂色、高光亮白杂色以及低饱和灰色
			if (l < 0.15 || l > 0.92 || s < 0.18) {
				continue;
			}

			// 权重计算：高饱和度、适中明度（钟形分布）赋予更高主色权重
			const lightnessWeight = 1 - Math.abs(l - 0.5) * 2;
			const weight = s * lightnessWeight;

			const binIndex = Math.min(Math.floor(h / 5), binCount - 1);
			binWeights[binIndex] += weight;
			validPixelCount++;
		}

		if (validPixelCount === 0) {
			return getHue();
		}

		// 环形滑动窗口（±15°，即 ±3 个 bin）：解决 0°/360° 红粉交界断裂及相邻色相聚集问题
		const windowSize = 3;
		let maxScore = -1;
		let bestHue = 0;

		for (let i = 0; i < binCount; i++) {
			let score = 0;
			let weightedHueDiffSum = 0;
			let totalW = 0;

			for (let offset = -windowSize; offset <= windowSize; offset++) {
				const binIdx = (i + offset + binCount) % binCount;
				const w = binWeights[binIdx];
				score += w;

				const binCenterHue = binIdx * 5 + 2.5;
				const centerHue = i * 5 + 2.5;
				const diff = ((binCenterHue - centerHue + 540) % 360) - 180;
				weightedHueDiffSum += diff * w;
				totalW += w;
			}

			if (score > maxScore) {
				maxScore = score;
				const centerHue = i * 5 + 2.5;
				const avgOffset = totalW > 0 ? weightedHueDiffSum / totalW : 0;
				bestHue = (centerHue + avgOffset + 360) % 360;
			}
		}

		return Math.round(bestHue);
	} catch (e) {
		// 跨域或读取失败兜底
		console.warn("[color-extract] Failed to extract hue from image:", e);
		return getHue();
	}
}

/**
 * 沿最短角度平滑过渡 CSS 变量 --hue (0 ~ 360)
 */
export function animateHue(targetHue: number, duration = 700): void {
	if (typeof window === "undefined" || typeof document === "undefined") return;

	if (activeHueAnimationId !== null) {
		cancelAnimationFrame(activeHueAnimationId);
		activeHueAnimationId = null;
	}

	const currentHue = getHue();
	// 计算最短圆周角距离：例如 350° 到 10° 只需要 +20°，而不是 -340°
	const diff = ((targetHue - currentHue + 540) % 360) - 180;

	if (Math.abs(diff) < 1) {
		setHue(targetHue);
		window.dispatchEvent(
			new CustomEvent("hueChange", { detail: { hue: targetHue } }),
		);
		return;
	}

	const startTime = performance.now();

	function step(currentTime: number) {
		const elapsed = currentTime - startTime;
		const progress = Math.min(elapsed / duration, 1);

		// ease-out-cubic
		const ease = 1 - (1 - progress) ** 3;
		let interpolated = (currentHue + diff * ease) % 360;
		if (interpolated < 0) interpolated += 360;

		const currentVal = Math.round(interpolated);
		setHue(currentVal);
		window.dispatchEvent(
			new CustomEvent("hueChange", { detail: { hue: currentVal } }),
		);

		if (progress < 1) {
			activeHueAnimationId = requestAnimationFrame(step);
		} else {
			setHue(targetHue);
			window.dispatchEvent(
				new CustomEvent("hueChange", { detail: { hue: targetHue } }),
			);
			activeHueAnimationId = null;
		}
	}

	activeHueAnimationId = requestAnimationFrame(step);
}

/**
 * 处理壁纸切换时的色彩自适应或预设切换（含全链路过期 token 防旧图晚到覆盖）
 */
export async function handleWallpaperChange(
	img: HTMLImageElement | null,
	_smooth = false,
	explicitSrc?: string,
): Promise<void> {
	if (
		typeof document !== "undefined" &&
		document.documentElement.hasAttribute("data-chat-page")
	) {
		invalidateWallpaperColorExtraction();
		return;
	}
	const mode = getThemeHueMode();
	if (mode === "custom") {
		invalidateWallpaperColorExtraction();
		return;
	}
	if (!img && !explicitSrc) return;

	// 记录并获取当前壁纸路径
	const wallpaperSrc =
		explicitSrc ||
		(img ? img.getAttribute("data-wallpaper-src") : null) ||
		(typeof window !== "undefined"
			? (window as unknown as { __currentWallpaperSrc?: string })
					.__currentWallpaperSrc
			: null) ||
		(img ? img.currentSrc || img.src : "");

	// 每次切换立即推进 token，作废先前任何尚未完成的异步取色
	const token = ++currentExtractionToken;

	// 1. 若为壁纸预设模式：优先查找预设色相
	if (mode === "preset" && wallpaperSrc) {
		const presetHue = getPresetHueForWallpaper(wallpaperSrc);
		if (typeof presetHue === "number") {
			if (activeHueAnimationId !== null) {
				cancelAnimationFrame(activeHueAnimationId);
				activeHueAnimationId = null;
			}
			const currentDocHue =
				typeof document !== "undefined"
					? Number.parseInt(
							document.documentElement.style.getPropertyValue("--hue") || "",
							10,
						)
					: null;
			if (currentDocHue !== presetHue) {
				setHue(presetHue);
				window.dispatchEvent(
					new CustomEvent("hueChange", { detail: { hue: presetHue } }),
				);
			}
			return;
		}
	}

	// 2. 若未找到预设或处于 auto 自动计算模式：走智能色彩提取
	if (!img) return;

	if (activeHueAnimationId !== null) {
		cancelAnimationFrame(activeHueAnimationId);
		activeHueAnimationId = null;
	}

	const targetHue = await extractDominantHue(img);
	// 异步提取返回后严格二次校验：token 未过期、未切进聊天室、未切为 custom、且目标壁纸仍匹配当前活跃壁纸
	if (token !== currentExtractionToken) return;
	if (
		typeof document !== "undefined" &&
		document.documentElement.hasAttribute("data-chat-page")
	) {
		return;
	}
	if (getThemeHueMode() === "custom") return;
	const latestSrc =
		typeof window !== "undefined"
			? (window as unknown as { __currentWallpaperSrc?: string })
					.__currentWallpaperSrc
			: undefined;
	if (
		latestSrc &&
		wallpaperSrc &&
		normalizeWallpaperKey(latestSrc) !== normalizeWallpaperKey(wallpaperSrc)
	) {
		return;
	}

	// 缓存动态提取到的色相，供后续刷新时首屏首帧秒开命中，杜绝闪烁
	if (wallpaperSrc && typeof window !== "undefined") {
		try {
			const clean = normalizeWallpaperKey(wallpaperSrc);
			const filename = clean.split("/").pop() || "";
			const extracted = JSON.parse(
				localStorage.getItem("extractedWallpaperHues") || "{}",
			);
			extracted[clean] = targetHue;
			extracted[filename] = targetHue;
			localStorage.setItem("extractedWallpaperHues", JSON.stringify(extracted));
		} catch {}
	}

	const currentDocHue =
		typeof document !== "undefined"
			? Number.parseInt(
					document.documentElement.style.getPropertyValue("--hue") || "",
					10,
				)
			: null;
	if (currentDocHue !== targetHue) {
		setHue(targetHue);
		window.dispatchEvent(
			new CustomEvent("hueChange", { detail: { hue: targetHue } }),
		);
	}
}

/**
 * 判断壁纸元素在当前视口断点下是否实际处于可见显示状态（排除 display: none）
 */
function isWallpaperVisible(el: Element | null): boolean {
	if (!el || typeof window === "undefined") return false;
	const parent = el.closest(".slide-item, .banner-image-slot") || el;
	return window.getComputedStyle(parent).display !== "none";
}

/**
 * 获取当前页面中处于激活/可见状态的壁纸 <img> 元素
 */
export function getActiveWallpaperImg(): HTMLImageElement | null {
	if (typeof document === "undefined") return null;

	const current = (
		window as unknown as { __currentWallpaperImg?: HTMLImageElement }
	).__currentWallpaperImg;
	if (current instanceof HTMLImageElement && isWallpaperVisible(current)) {
		return current;
	}

	const candidates = document.querySelectorAll<HTMLImageElement>(
		"#banner-images-container .slide-item.active img, #banner-images-container .banner-image-slot img, #dev-wallpaper-overlay-img, #wallpaper-wrapper img",
	);
	for (const img of candidates) {
		if (isWallpaperVisible(img)) {
			(
				window as unknown as { __currentWallpaperImg?: HTMLImageElement }
			).__currentWallpaperImg = img;
			return img;
		}
	}

	return current || candidates[0] || null;
}

/**
 * 提取并应用当前壁纸的主题色
 */
export async function applyCurrentWallpaperHue(smooth = false): Promise<void> {
	if (
		typeof document !== "undefined" &&
		document.documentElement.hasAttribute("data-chat-page")
	) {
		return;
	}
	if (!getFollowWallpaperHue()) return;
	const img = getActiveWallpaperImg();
	const currentSrc =
		(img
			? img.getAttribute("data-wallpaper-src") ||
				img
					.closest("[data-wallpaper-src]")
					?.getAttribute("data-wallpaper-src") ||
				img.currentSrc ||
				img.src
			: null) ||
		(typeof window !== "undefined"
			? (window as unknown as { __currentWallpaperSrc?: string })
					.__currentWallpaperSrc
			: null) ||
		"";

	if (img || currentSrc) {
		await handleWallpaperChange(img, smooth, currentSrc);
	}
}

/**
 * 全局初始化壁纸色调跟随监听器
 */
export function initWallpaperHueFollower(): void {
	if (typeof window === "undefined") return;

	// 1. 监听壁纸切换自定义事件
	window.addEventListener("wallpaperChange", ((
		e: CustomEvent<{ img: HTMLImageElement; smooth?: boolean; src?: string }>,
	) => {
		if (e.detail?.img || e.detail?.src) {
			handleWallpaperChange(e.detail.img, false, e.detail.src);
		}
	}) as EventListener);

	// 2. 监听跟随模式/主题色相模式改变事件
	window.addEventListener("themeHueModeChange", ((
		e: CustomEvent<{ mode: ThemeHueMode }>,
	) => {
		if (e.detail?.mode === "auto" || e.detail?.mode === "preset") {
			applyCurrentWallpaperHue(false);
		} else {
			invalidateWallpaperColorExtraction();
		}
	}) as EventListener);

	window.addEventListener("chatPageChange", ((
		e: CustomEvent<{ isChatPage?: boolean }>,
	) => {
		if (e.detail?.isChatPage) {
			invalidateWallpaperColorExtraction();
		}
	}) as EventListener);

	// 3. 监听历史跟随模式启用事件
	window.addEventListener("followWallpaperHueChange", ((
		e: CustomEvent<{ enable: boolean }>,
	) => {
		if (e.detail?.enable) {
			applyCurrentWallpaperHue(false);
		}
	}) as EventListener);

	// 3. 监听 Swup 切页 / Astro 页面换入事件
	document.addEventListener("astro:page-load", () => {
		applyCurrentWallpaperHue(false);
	});
	document.addEventListener("swup:content:replace", () => {
		applyCurrentWallpaperHue(false);
	});

	// 4. 监听桌面/移动端断点变化（窗口缩放或平板横竖屏切换时自动更新主题色）
	if (window.matchMedia) {
		const lgQuery = window.matchMedia("(min-width: 1024px)");
		const onBreakpointChange = () => {
			requestAnimationFrame(() => {
				applyCurrentWallpaperHue(false);
			});
		};
		if (lgQuery.addEventListener) {
			lgQuery.addEventListener("change", onBreakpointChange);
		} else if (lgQuery.addListener) {
			lgQuery.addListener(onBreakpointChange);
		}
	}

	// 5. 首屏立即执行一次自适应提取
	if (getFollowWallpaperHue()) {
		const img = getActiveWallpaperImg();
		if (img) {
			applyCurrentWallpaperHue(false);
		} else {
			// 若当前图片节点尚未挂载进 DOM，使用 MutationObserver 监听首个壁纸节点的插入
			const wrapper = document.getElementById("wallpaper-wrapper");
			if (wrapper) {
				const observer = new MutationObserver(() => {
					const found = getActiveWallpaperImg();
					if (found) {
						observer.disconnect();
						applyCurrentWallpaperHue(false);
					}
				});
				observer.observe(wrapper, { childList: true, subtree: true });
				setTimeout(() => observer.disconnect(), 3000);
			}
		}
	}
}

/**
 * 从壁纸图片顶部区域提取感知亮度，并返回 header 文字应该使用的明暗主题：
 * - 'dark': 壁纸顶部偏亮，header 文字使用黑色（深色）
 * - 'light': 壁纸顶部偏暗，header 文字使用白色（浅色）
 */
export async function extractHeaderThemeFromWallpaper(
	img: HTMLImageElement,
	dimOpacity = 0.2,
): Promise<"light" | "dark"> {
	const ready = await waitForImage(img);
	if (!ready || !img.naturalWidth || !img.naturalHeight) {
		return document.documentElement.classList.contains("dark")
			? "light"
			: "dark";
	}

	// 只采样壁纸顶部 20% 的高度（这是 Header / Navbar 覆盖的区域）
	const sw = img.naturalWidth;
	const sh = Math.max(1, Math.floor(img.naturalHeight * 0.2));
	const sx = 0;
	const sy = 0;

	const sampleWidth = 64;
	const sampleHeight = 32;
	const canvas = document.createElement("canvas");
	canvas.width = sampleWidth;
	canvas.height = sampleHeight;
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	if (!ctx) {
		return document.documentElement.classList.contains("dark")
			? "light"
			: "dark";
	}

	try {
		ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sampleWidth, sampleHeight);
		const data = ctx.getImageData(0, 0, sampleWidth, sampleHeight).data;

		let totalLuminance = 0;
		let count = 0;

		for (let i = 0; i < data.length; i += 4) {
			const a = data[i + 3];
			if (a < 64) continue; // 忽略高透明像素

			const r = data[i] / 255;
			const g = data[i + 1] / 255;
			const b = data[i + 2] / 255;

			// WCAG 2.0 相对感知亮度公式
			const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
			totalLuminance += lum;
			count++;
		}

		if (count === 0) {
			return document.documentElement.classList.contains("dark")
				? "light"
				: "dark";
		}

		const avgLuminance = totalLuminance / count;
		// 考虑黑色暗化层 dimOpacity (例如 0.2 的暗化层使最终背景亮度乘以 0.8)
		const effectiveLuminance = avgLuminance * (1 - dimOpacity);

		// 亮度阈值：更倾向于使用白色文字（light）。
		// 提高阈值至 0.60：只有当壁纸顶部极其浅亮（> 0.60）时才切换为黑色文字（dark），
		// 只要壁纸稍微有点暗、有点黑或处于普通中等明度，均稳定使用白色文字（light）。
		const HEADER_THEME_LUMINANCE_THRESHOLD = 0.6;
		return effectiveLuminance > HEADER_THEME_LUMINANCE_THRESHOLD
			? "dark"
			: "light";
	} catch (e) {
		console.warn(
			"[color-extract] Failed to extract header theme from wallpaper:",
			e,
		);
		return document.documentElement.classList.contains("dark")
			? "light"
			: "dark";
	}
}

/**
 * 提取并应用当前壁纸下 Header 的明暗主题
 */
export async function applyHeaderThemeFromWallpaper(
	img?: HTMLImageElement | null,
): Promise<void> {
	if (typeof document === "undefined") return;

	const navbar = document.getElementById("navbar");
	if (!navbar) return;

	// 如果壁纸模式是 none，则移除属性，恢复跟随网站常规主题
	const wallpaperMode = document.documentElement.getAttribute(
		"data-wallpaper-mode",
	);
	if (wallpaperMode === "none") {
		navbar.removeAttribute("data-header-theme");
		return;
	}

	const targetImg = img || getActiveWallpaperImg();
	if (!targetImg) return;

	const dimContainer = document.getElementById("banner-dim-container");
	let dimOpacity = 0.2;
	const dimOverlay = dimContainer?.querySelector(
		".banner-dim-overlay",
	) as HTMLElement | null;
	if (dimOverlay) {
		const bg = dimOverlay.style.background || "";
		const match = bg.match(/rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*([\d.]+)\s*\)/);
		if (match) dimOpacity = Number.parseFloat(match[1]);
	}

	const headerToken = ++currentHeaderThemeToken;
	const theme = await extractHeaderThemeFromWallpaper(targetImg, dimOpacity);
	if (headerToken !== currentHeaderThemeToken) return;
	navbar.setAttribute("data-header-theme", theme);
	window.dispatchEvent(
		new CustomEvent("headerThemeChange", { detail: { theme } }),
	);
}

/**
 * 全局初始化 Header 文本颜色主题跟随壁纸亮度的监听器
 */
export function initHeaderThemeFollower(): void {
	if (typeof window === "undefined") return;

	// 1. 监听壁纸切换自定义事件
	window.addEventListener("wallpaperChange", ((
		e: CustomEvent<{ img: HTMLImageElement; smooth?: boolean }>,
	) => {
		if (e.detail?.img) {
			applyHeaderThemeFromWallpaper(e.detail.img);
		}
	}) as EventListener);

	// 2. 监听壁纸模式改变
	window.addEventListener("wallpaperModeChange", ((
		e: CustomEvent<{ mode: string }>,
	) => {
		if (e.detail?.mode === "none") {
			document.getElementById("navbar")?.removeAttribute("data-header-theme");
		} else {
			applyHeaderThemeFromWallpaper();
		}
	}) as EventListener);

	// 3. 监听 Swup 切页 / Astro 页面换入事件
	document.addEventListener("astro:page-load", () => {
		applyHeaderThemeFromWallpaper();
	});
	document.addEventListener("swup:content:replace", () => {
		applyHeaderThemeFromWallpaper();
	});

	// 4. 首屏立即执行一次自适应提取
	const img = getActiveWallpaperImg();
	if (img) {
		applyHeaderThemeFromWallpaper(img);
	} else {
		// 若当前图片节点尚未挂载进 DOM，使用 MutationObserver 监听首个壁纸节点的插入
		const wrapper = document.getElementById("wallpaper-wrapper");
		if (wrapper) {
			const observer = new MutationObserver(() => {
				const found = getActiveWallpaperImg();
				if (found) {
					observer.disconnect();
					applyHeaderThemeFromWallpaper(found);
				}
			});
			observer.observe(wrapper, { childList: true, subtree: true });
			setTimeout(() => observer.disconnect(), 3000);
		}
	}
}
