declare module "virtual:lengxi-dev-themes" {
	import type {
		ThemeDeclaration,
		ThemeFamilyDefinition,
	} from "@/themes/contracts";

	export const DEV_FAMILY_DEFINITIONS: readonly ThemeFamilyDefinition[];
	export const DEV_FAMILIES_WITH_CUSTOM_CHROME: readonly string[];
	export const DEV_EXTENSION_THEME_DECLARATIONS: readonly ThemeDeclaration[];
	export const DEV_THEMES_STORAGE_KEY: string;
	export function isDevThemesEnabledInBrowser(): boolean;
}
