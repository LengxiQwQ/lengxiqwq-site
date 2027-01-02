import { createNodeEngine } from "@mermanjs/node";
import { fromHtml } from "hast-util-from-html";
import { h } from "hastscript";
import { visit } from "unist-util-visit";
import {
	DIAGRAM_CONTAINER,
	DIAGRAM_WRAPPER,
	MERMAID_CONTAINER,
	MERMAID_ERROR,
	MERMAID_FALLBACK_CODE,
	MERMAID_SVG_DARK,
	MERMAID_SVG_LIGHT,
	MERMAID_WRAPPER,
} from "./utils/diagramConstants.js";
import { extractText } from "./utils/extractText.js";

const engine = await createNodeEngine();
const presetAppearances = new Map(
	engine
		.themeCatalog()
		.presets.map((preset) => [preset.id, new Set(preset.appearances)]),
);

/**
 * 兼容旧版 0.8.x 宿主主题名到 Theme v2 预设的映射
 */
const LEGACY_THEME_PRESET_MAP = {
	"editor-light": { preset: "studio", appearance: "light" },
	"editor-dark": { preset: "studio", appearance: "dark" },
	"gruvbox-light": { preset: "gruvbox", appearance: "light" },
	"gruvbox-dark": { preset: "gruvbox", appearance: "dark" },
	"one-dark": { preset: "tokyo", appearance: "dark" },
	"ayu-light": { preset: "paper", appearance: "light" },
	"ayu-dark": { preset: "tokyo", appearance: "dark" },
};

/**
 * 将主题配置归一化为 merman Options JSON v4 的 Theme v2 选择器
 *
 * @param {import("@mermanjs/node").DiagramThemeSelection | undefined} theme
 * @param {"light" | "dark"} fallbackAppearance
 * @returns {import("@mermanjs/node").DiagramThemeSelection}
 */
function resolveThemeSelection(theme, fallbackAppearance) {
	if (!theme) {
		return { preset: "studio", appearance: fallbackAppearance };
	}
	if (typeof theme === "string") {
		if (theme in LEGACY_THEME_PRESET_MAP) {
			return LEGACY_THEME_PRESET_MAP[theme];
		}
		const supported = presetAppearances.get(theme);
		if (supported?.has(fallbackAppearance)) {
			return { preset: theme, appearance: fallbackAppearance };
		}
		return theme;
	}
	return theme;
}

/**
 * 构建期基础 SVG 安全边界断言，阻断脚本标签与内联事件/javascript: URI
 *
 * @param {string} svg
 */
function assertSafeStaticSvg(svg) {
	if (typeof svg !== "string" || !svg.trimStart().startsWith("<svg")) {
		throw new Error("Mermaid renderer did not return a valid SVG root");
	}
	if (
		/<script\b/i.test(svg) ||
		/\s+on[a-z]+\s*=/i.test(svg) ||
		/javascript\s*:/i.test(svg)
	) {
		throw new Error("Unsafe active content detected in rendered Mermaid SVG");
	}
}

/**
 * 移除 SVG 内联 style 中的 max-width 限制，
 * 使图表能根据容器宽度自适应缩放
 */
function removeSvgMaxWidth(svg) {
	return svg.replace(/(<svg[^>]*style="[^"]*?)max-width:\s*[^;]+;?/, "$1");
}

/**
 * 在构建时将 Mermaid 源码渲染为浅色和深色两套静态 SVG
 *
 * @param {string} mermaidCode - Mermaid 图表源码
 * @param {object} themeConfig - { lightTheme, darkTheme } 主题配置
 * @param {number} diagramIndex - 当前文档中的图表序号
 * @returns {{ lightSvg: string, darkSvg: string }}
 */
function buildMermaidSvgs(mermaidCode, themeConfig, diagramIndex) {
	const lightSvg = engine.renderSvgSync(mermaidCode, {
		options: {
			theme: resolveThemeSelection(themeConfig.lightTheme, "light"),
			svg: {
				diagram_id: `mermaid-${diagramIndex}-light`,
				pipeline: "parity",
			},
		},
	});
	const darkSvg = engine.renderSvgSync(mermaidCode, {
		options: {
			theme: resolveThemeSelection(themeConfig.darkTheme, "dark"),
			svg: {
				diagram_id: `mermaid-${diagramIndex}-dark`,
				pipeline: "parity",
			},
		},
	});

	assertSafeStaticSvg(lightSvg);
	assertSafeStaticSvg(darkSvg);

	return {
		lightSvg: removeSvgMaxWidth(lightSvg),
		darkSvg: removeSvgMaxWidth(darkSvg),
	};
}

/**
 * @param {object} [options] - 配置选项
 * @param {import("@mermanjs/node").DiagramThemeSelection} [options.lightTheme] - 亮色主题
 * @param {import("@mermanjs/node").DiagramThemeSelection} [options.darkTheme] - 暗色主题
 */
export function rehypeMermaid(options = {}) {
	const themeConfig = {
		lightTheme: options.lightTheme || { preset: "studio", appearance: "light" },
		darkTheme: options.darkTheme || { preset: "studio", appearance: "dark" },
	};

	return (tree) => {
		let diagramIndex = 0;

		visit(tree, "element", (node) => {
			if (
				node.tagName !== "div" ||
				!node.properties?.className?.includes("mermaid-container")
			) {
				return;
			}

			// 优先使用 data-mermaid-code 属性，为空时从子节点文本提取（MDX 兼容）
			let mermaidCode = node.properties["data-mermaid-code"] || "";
			if (!mermaidCode) {
				mermaidCode = extractText(node).trim();
			}

			let lightSvg;
			let darkSvg;
			try {
				({ lightSvg, darkSvg } = buildMermaidSvgs(
					mermaidCode,
					themeConfig,
					diagramIndex,
				));
				diagramIndex += 1;
			} catch (e) {
				const preview =
					mermaidCode.length > 200
						? `${mermaidCode.slice(0, 200)}…[truncated]`
						: mermaidCode;
				if (process.env.NODE_ENV === "development") {
					console.error("[rehype-mermaid] Render failed:", e, preview);
				} else {
					console.error(
						"[rehype-mermaid] Render failed:",
						e instanceof Error ? e.message : String(e),
					);
				}
				node.properties = {
					class: `${DIAGRAM_CONTAINER} ${MERMAID_CONTAINER}`,
				};
				node.children = [
					h("div", { class: MERMAID_ERROR }, [
						h("p", {}, "Mermaid 图表渲染失败，请检查图表语法是否正确"),
						h("pre", { class: MERMAID_FALLBACK_CODE }, mermaidCode),
					]),
				];
				return;
			}

			// 替换为静态 SVG（浅色 + 深色双版本，CSS 控制显示）。
			// 用 fromHtml 把 SVG 字符串解析成 element 节点，而不是塞进 { type: "raw" }：
			// MDX 的 hast-util-to-estree 不支持 raw 节点（会抛 "Cannot handle unknown node `raw`"），
			// 解析成元素后 MDX / Markdown 两条渲染管线都能正常输出。
			node.properties = { class: `${DIAGRAM_CONTAINER} ${MERMAID_CONTAINER}` };
			const lightChildren = fromHtml(lightSvg, { fragment: true }).children;
			const darkChildren = fromHtml(darkSvg, { fragment: true }).children;
			node.children = [
				h("div", { class: `${DIAGRAM_WRAPPER} ${MERMAID_WRAPPER}` }, [
					h("div", { class: MERMAID_SVG_LIGHT }, lightChildren),
					h("div", { class: MERMAID_SVG_DARK }, darkChildren),
				]),
			];
		});
	};
}
