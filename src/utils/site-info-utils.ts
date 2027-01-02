import { createRequire } from "node:module";
import ci from "ci-info";
import { licenseConfig, sidebarLayoutConfig, siteConfig } from "@/config";
import type { SiteInfoData } from "@/themes/contracts";
import type { WidgetComponentConfig } from "@/types/config";
import { detectBuildPlatform } from "@/utils/build-platform";
import { formatDateI18nWithTime } from "@/utils/date-utils";
import { getInitialHostingPlatform } from "@/utils/hosting-platform";
import pkg from "../../package.json";

const PLATFORM_MAP: Record<string, string> = {
	win32: "Windows",
	darwin: "macOS",
	linux: "Linux",
	freebsd: "FreeBSD",
};

const ARCH_MAP: Record<string, string> = {
	x64: "x86_64",
	arm64: "ARM64",
	arm: "ARM",
	ia32: "x86",
};

function findConfiguredSiteInfoWidget():
	| Pick<WidgetComponentConfig, "specificConfig">
	| undefined {
	const pools: Array<{
		type: string;
		specificConfig?: WidgetComponentConfig["specificConfig"];
	}> = [
		...(sidebarLayoutConfig.rightComponents ?? []),
		...(sidebarLayoutConfig.leftComponents ?? []),
		...(sidebarLayoutConfig.mobileBottomComponents ?? []),
	];
	return pools.find((item) => item.type === "siteInfo");
}

/**
 * 构建期统一采集站点环境与部署元信息（流萤 SiteInfo.astro 与手账右侧栏共用同一真源）
 */
export function collectSiteInfoData(
	widgetConfig?: WidgetComponentConfig,
): SiteInfoData {
	const effectiveWidget = widgetConfig ?? findConfiguredSiteInfoWidget();
	const specific = effectiveWidget?.specificConfig?.siteInfo;

	const blogVersion =
		typeof pkg?.version === "string" && pkg.version.trim()
			? pkg.version.trim()
			: "unknown";

	let astroVersion = "unknown";
	try {
		const require = createRequire(import.meta.url);
		const astroPkg = require("astro/package.json");
		astroVersion = astroPkg.version || "unknown";
	} catch {}

	const nodeVersion = process.version;

	let pnpmVersion = "unknown";
	const userAgent = process.env.npm_config_user_agent || "";
	const pnpmMatch = userAgent.match(/pnpm\/([\d.]+)/);
	if (pnpmMatch) {
		pnpmVersion = `v${pnpmMatch[1]}`;
	}

	const buildTime = formatDateI18nWithTime(new Date());

	const unknownBuildPlatform = specific?.unknownBuildPlatform || "Unknown CI";
	const buildPlatform = detectBuildPlatform({
		env: process.env,
		isCI: ci.isCI,
		ciName: ci.name,
		isDev: import.meta.env.DEV,
		unknownBuildPlatform,
	});

	const autoDetectHosting = specific?.autoDetectHosting !== false;
	const hostingPlatform = getInitialHostingPlatform({
		env: process.env,
		configuredHostingPlatform: specific?.hostingPlatform,
	});

	const osName = PLATFORM_MAP[process.platform] || process.platform;
	const archName = ARCH_MAP[process.arch] || process.arch;
	const systemInfo = `${osName} / ${archName}`;

	const siteDomain = siteConfig.site_url
		? siteConfig.site_url.replace(/^https?:\/\//, "").replace(/\/$/, "")
		: "unknown";

	const licenseName = licenseConfig.enable ? licenseConfig.name : "None";

	return {
		buildPlatform,
		hostingPlatform,
		autoDetectHosting,
		blogVersion,
		blogRepoUrl: "https://github.com/CuteLeaf/Firefly",
		licenseName,
		siteDomain,
		astroVersion,
		nodeVersion,
		pnpmVersion,
		buildTime,
		systemInfo,
	};
}
