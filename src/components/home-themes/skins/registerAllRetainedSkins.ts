import type { HomeThemeId, ThemeSkinModule } from "../registry";
import cyberVaporSkin from "./cyber-vapor/index";
import oceanSodaSkin from "./ocean-soda/index";
import strawberryLaceSkin from "./strawberry-lace/index";
import zakkaPaperSkin from "./zakka-paper/index";

/**
 * 4 套保留自定义皮肤的同步预注册聚合入口（零循环依赖）：
 * 在 SSR 与客户端首包同步完成皮肤元数据及轻量 SVG 装饰插槽注册，
 * 配合 macaron-journal.css 静态样式表与 [data-skin-only] 同构显隐，彻底消除 F5 换肤闪跳。
 */
export const PRELOADED_RETAINED_SKINS: Partial<
	Record<HomeThemeId, ThemeSkinModule>
> = {
	"macaron-journal": zakkaPaperSkin,
	"macaron-v01": strawberryLaceSkin,
	"theme-ocean-soda": oceanSodaSkin,
	"theme-cyber-vapor": cyberVaporSkin,
};
