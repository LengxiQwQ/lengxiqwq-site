import type { DiagramThemeSelection } from "@mermanjs/node";

/**
 * merman Theme v2 主题选择（支持内置预设 ID、`{ preset, appearance }` 或完整 ThemeDocument）
 */
export type MermaidThemeName = DiagramThemeSelection;

/**
 * Mermaid 图表渲染配置
 *
 * 控制 markdown 文章中 ` ```mermaid ` 代码块在构建时的服务端 SVG 渲染行为。
 */
export type MermaidConfig = {
	/** 亮色模式下使用的 merman 主题配置 */
	lightTheme: MermaidThemeName;
	/** 暗色模式下使用的 merman 主题配置 */
	darkTheme: MermaidThemeName;
};
