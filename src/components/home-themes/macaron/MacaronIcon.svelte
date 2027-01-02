<script lang="ts">
import type { MacaronIconName } from "./types";

export type { MacaronIconName };

interface Props {
	name: MacaronIconName;
	size?: number;
	class?: string;
}

let { name, size = 18, class: className = "" }: Props = $props();
</script>

<svg
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width="1.85"
	stroke-linecap="round"
	stroke-linejoin="round"
	class={className}
	aria-hidden="true"
>
	{#if name === "search"}
		<circle cx="11" cy="11" r="7" />
		<path d="m20 20-3.5-3.5" />
	{:else if name === "music"}
		<path d="M9 18V5l12-2v13" />
		<circle cx="6" cy="18" r="3" />
		<circle cx="18" cy="16" r="3" />
	{:else if name === "sun"}
		<circle cx="12" cy="12" r="4" />
		<path d="M12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
	{:else if name === "moon"}
		<path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z" />
	{:else if name === "palette"}
		<path d="M12 20a8 8 0 1 1 8-8c0 2-1.2 3-2.6 3h-1.8a1.6 1.6 0 0 0-1.6 1.6c0 .9.4 1.5.4 2.1 0 .8-.7 1.3-2.4 1.3Z" />
		<circle cx="7.5" cy="10.5" r="1" fill="currentColor" stroke="none" />
		<circle cx="10.5" cy="7.5" r="1" fill="currentColor" stroke="none" />
		<circle cx="14.5" cy="7.5" r="1" fill="currentColor" stroke="none" />
		<circle cx="16.8" cy="10.5" r="1" fill="currentColor" stroke="none" />
	{:else if name === "menu"}
		<path d="M4 7h16M4 12h16M4 17h12" />
	{:else if name === "close"}
		<path d="M18 6 6 18M6 6l12 12" />
	{:else if name === "chevron-down"}
		<path d="m6 9 6 6 6-6" />
	{:else if name === "chevron-right"}
		<path d="m9 6 6 6-6 6" />
	{:else if name === "chevron-left"}
		<path d="m15 6-6 6 6 6" />
	{:else if name === "arrow-right"}
		<path d="M5 12h14M13 6l6 6-6 6" />
	{:else if name === "external"}
		<path d="M14 5h5v5M10 14 19 5M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4" />
	{:else if name === "pin"}
		<path d="M12 17v5M9 4h6l-1 5 3 3v2H7v-2l3-3-1-5Z" />
	{:else if name === "play"}
		<path d="M7.5 5.8v12.4a1 1 0 0 0 1.5.86l10.2-6.2a1 1 0 0 0 0-1.72L9 4.94a1 1 0 0 0-1.5.86Z" fill="currentColor" stroke="none" />
	{:else if name === "pause"}
		<rect x="6.5" y="5" width="4" height="14" rx="1.4" fill="currentColor" stroke="none" />
		<rect x="13.5" y="5" width="4" height="14" rx="1.4" fill="currentColor" stroke="none" />
	{:else if name === "prev"}
		<path d="M6 6v12M18 6.5 9.5 12 18 17.5V6.5Z" />
	{:else if name === "next"}
		<path d="M18 6v12M6 6.5 14.5 12 6 17.5V6.5Z" />
	{:else if name === "list-music"}
		<path d="M4 6h12M4 11h9M4 16h7M17 17V9l4-1v7" />
		<circle cx="15" cy="17" r="2" />
	{:else if name === "repeat"}
		<path d="M17 3l3 3-3 3M4 11V9a3 3 0 0 1 3-3h13M7 21l-3-3 3-3M20 13v2a3 3 0 0 1-3 3H4" />
	{:else if name === "repeat-one"}
		<path d="M17 3l3 3-3 3M4 11V9a3 3 0 0 1 3-3h13M7 21l-3-3 3-3M20 13v2a3 3 0 0 1-3 3H4" />
		<path d="M12 10v4" />
	{:else if name === "shuffle"}
		<path d="M16 4h4v4M4 19 20 4M16 20h4v-4M4 5l5.5 5.5M14.5 15.5 20 20" />
	{:else if name === "sparkle"}
		<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z" />
		<path d="M18.5 16.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z" stroke-width="1.5" />
	{:else if name === "reset"}
		<path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.7M4 4v4.7h4.7" />
	{:else if name === "sticker"}
		<path d="M15.5 3H7a4 4 0 0 0-4 4v10a4 4 0 0 0 4 4h6.5L21 13.5V7a4 4 0 0 0-4-4h-1.5Z" />
		<path d="M14 21v-5.5a2 2 0 0 1 2-2H21" />
		<circle cx="9" cy="10" r="1" fill="currentColor" stroke="none" />
		<circle cx="14" cy="10" r="1" fill="currentColor" stroke="none" />
		<path d="M9.5 13.8a3.2 3.2 0 0 0 4 0" />
	{:else if name === "image"}
		<rect x="3.5" y="4.5" width="17" height="15" rx="3" />
		<circle cx="9" cy="9.5" r="1.4" />
		<path d="m20.5 15.5-4.5-4.2-4.2 4-2.3-2.1-5.5 5.2" />
	{:else if name === "plus"}
		<path d="M12 5v14M5 12h14" />
	{:else if name === "check"}
		<path d="M20 6 9 17l-5-5" />
	{:else if name === "copy"}
		<rect x="9" y="9" width="11" height="11" rx="2.2" />
		<path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5" />
	{:else if name === "mail"}
		<rect x="3" y="5" width="18" height="14" rx="2.8" />
		<path d="m4.5 7 7.5 5.5L19.5 7" />
	{:else if name === "github"}
		<path d="M9 19c-4.3 1.4-4.3-2.2-6-2.8m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21" />
	{:else if name === "bilibili"}
		<rect x="3.5" y="6.5" width="17" height="12.5" rx="3" />
		<path d="m8 3.5 2.5 3M16 3.5l-2.5 3M9 12v2M15 12v2" />
	{:else if name === "youtube"}
		<rect x="3" y="6" width="18" height="12" rx="3.2" />
		<path d="m10 9.5 5 2.5-5 2.5v-5Z" fill="currentColor" stroke="none" />
	{:else if name === "qq"}
		<path d="M12 3.5c-3.5 0-5.4 2.8-5.4 6.5 0 .7-.2 1.4-.7 2.2-.8 1.2-1.4 2.5-.8 3.2.5.6 1.4-.2 2.1-1 .2.8.8 1.6 1.5 2-.8.5-1.3 1.1-1.2 1.7.2.8 1.7 1 3.2.6.5-.1 1-.2 1.3-.2s.8.1 1.3.2c1.5.4 3 .2 3.2-.6.1-.6-.4-1.2-1.2-1.7.7-.4 1.3-1.2 1.5-2 .7.8 1.6 1.6 2.1 1 .6-.7 0-2-.8-3.2-.5-.8-.7-1.5-.7-2.2 0-3.7-1.9-6.5-5.4-6.5Z" />
	{:else if name === "chat"}
		<path d="M5 18.5 3.5 21l4.2-1.1A8.5 8.5 0 1 0 5 18.5Z" />
		<path d="M8.5 11.5h7M8.5 14.5h4.5" />
	{:else if name === "rocket"}
		<path d="M5 19c1.5-4 4-8 8.5-11.5 2.3-1.8 4.8-2.4 6.2-2.2.2 1.4-.4 3.9-2.2 6.2C14 16 10 18.5 6 20l-1-1Z" />
		<path d="M9 15l-4 1 1-4M14 10l.01 0" />
	{:else if name === "book"}
		<path d="M4.5 5.5A2.5 2.5 0 0 1 7 3h12.5v17H7a2.5 2.5 0 0 0-2.5 2V5.5Z" />
		<path d="M4.5 18.5A2.5 2.5 0 0 1 7 16h12.5" />
	{:else if name === "tag"}
		<path d="M11.6 3.5H6a2.5 2.5 0 0 0-2.5 2.5v5.6a2.5 2.5 0 0 0 .73 1.77l6.4 6.4a2.5 2.5 0 0 0 3.54 0l5.6-5.6a2.5 2.5 0 0 0 0-3.54l-6.4-6.4a2.5 2.5 0 0 0-1.77-.73Z" />
		<circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none" />
	{:else if name === "folder"}
		<path d="M3.5 7.5A2.5 2.5 0 0 1 6 5h3.6l2 2.2H18a2.5 2.5 0 0 1 2.5 2.5v7.8A2.5 2.5 0 0 1 18 20H6a2.5 2.5 0 0 1-2.5-2.5v-10Z" />
	{:else if name === "clock"}
		<circle cx="12" cy="12" r="8.5" />
		<path d="M12 7.5v4.8l3.2 2" />
	{:else if name === "calendar"}
		<rect x="3.5" y="5" width="17" height="15.5" rx="2.8" />
		<path d="M8 3v3.5M16 3v3.5M3.5 9.5h17" />
	{:else if name === "heart"}
		<path d="M12 20s-7.5-4.7-7.5-10.3A4.3 4.3 0 0 1 12 6.8a4.3 4.3 0 0 1 7.5 2.9C19.5 15.3 12 20 12 20Z" />
	{:else if name === "camera"}
		<rect x="3.5" y="6.5" width="17" height="13" rx="2.8" />
		<path d="M8.5 6.5 10 4.5h4l1.5 2" />
		<circle cx="12" cy="13" r="3.2" />
	{:else if name === "list"}
		<path d="M8 7h12M8 12h12M8 17h12M4 7h.01M4 12h.01M4 17h.01" />
	{:else if name === "grid"}
		<rect x="4" y="4" width="6.5" height="6.5" rx="1.6" />
		<rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" />
		<rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" />
		<rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" />
	{:else if name === "rss"}
		<path d="M5 11a8 8 0 0 1 8 8M5 5a14 14 0 0 1 14 14" />
		<circle cx="6.2" cy="17.8" r="1.5" fill="currentColor" stroke="none" />
	{:else if name === "receipt"}
		<path d="M5 3.5h14v17l-2.3-1.4-2.3 1.4-2.4-1.4-2.4 1.4-2.3-1.4L5 20.5v-17Z" />
		<path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4.5" />
	{:else if name === "comment"}
		<path d="M4.5 6.5A2.5 2.5 0 0 1 7 4h10a2.5 2.5 0 0 1 2.5 2.5v7A2.5 2.5 0 0 1 17 16H10l-4.5 3.5V16H7a2.5 2.5 0 0 1-2.5-2.5v-7Z" />
	{:else if name === "feather"}
		<path d="M19.5 4.5c-4.5 0-9.5 3.2-12 8.2L4.5 19.5l6.8-3c5-2.5 8.2-7.5 8.2-12Z" />
		<path d="M4.5 19.5 14 10" />
	{:else if name === "tea"}
		<path d="M4.5 10h11v4.5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5V10Z" />
		<path d="M15.5 11.2h1.7a2.3 2.3 0 0 1 0 4.6h-1.7M8 6.5c0-1.2 1-1.5 1-2.5M11.8 6.5c0-1.2 1-1.5 1-2.5" />
	{:else if name === "lock"}
		<rect x="5" y="11" width="14" height="9" rx="2.2" />
		<path d="M8.5 11V8a3.5 3.5 0 1 1 7 0v3" />
	{:else if name === "sort"}
		<path d="M4 7h12M4 12h9M4 17h6M18 8v9m0 0-2.5-2.5M18 17l2.5-2.5" />
	{:else if name === "volume"}
		<path d="M5 10h3.5L13 6v12l-4.5-4H5v-4Z" />
		<path d="M16.5 9.2a4.2 4.2 0 0 1 0 5.6M18.8 7a7.3 7.3 0 0 1 0 10" />
	{:else if name === "volume-off"}
		<path d="M5 10h3.5L13 6v12l-4.5-4H5v-4Z" />
		<path d="m16.5 9.5 5 5M21.5 9.5l-5 5" />
	{:else if name === "lyrics"}
		<rect x="3" y="5" width="18" height="14" rx="2.6" />
		<path d="M7 11.5h4.5M14 11.5h3M7 15h3M12.5 15H17" />
	{:else if name === "lyrics-off"}
		<path d="M8.5 5H18.4A2.6 2.6 0 0 1 21 7.6v8.8a2.6 2.6 0 0 1-.4 1.4M16.8 19H5.6A2.6 2.6 0 0 1 3 16.4V7.6c0-.8.3-1.5.9-2" />
		<path d="M7 15h3.5M14.5 11.5H17M3 3l18 18" />
	{:else if name === "bell"}
		<path d="M18 8a6 6 0 0 0-12 0c0 6-2.5 7.5-2.5 7.5h17S18 14 18 8Z" />
		<path d="M10 19a2.2 2.2 0 0 0 4 0" />
	{:else if name === "bell-off"}
		<path d="M13.73 21a2 2 0 0 1-3.46 0" />
		<path d="M18.63 13A17.89 17.89 0 0 1 18 8a6 6 0 0 0-9.33-5" />
		<path d="M6.26 6.26A5.86 5.86 0 0 0 6 8c0 5.5-2.5 7.5-2.5 7.5h12" />
		<path d="m3 3 18 18" />
	{:else if name === "arrow-down"}
		<path d="M12 5v14M6 13l6 6 6-6" />
	{:else if name === "arrow-up"}
		<path d="M12 19V5M6 11l6-6 6 6" />
	{:else if name === "stamp"}
		<path d="M5 19h14v2H5z" />
		<path d="M6 15.5c0-1.4 1.1-2.5 2.5-2.5h7c1.4 0 2.5 1.1 2.5 2.5V17H6v-1.5Z" />
		<path d="M10.2 13V9.6a2.6 2.6 0 1 1 3.6 0V13" />
	{:else if name === "gift"}
		<rect x="3.5" y="8" width="17" height="4" rx="1.2" />
		<path d="M5.5 12v7.5A1.5 1.5 0 0 0 7 21h10a1.5 1.5 0 0 0 1.5-1.5V12M12 8v13" />
		<path d="M12 8H8.6a2.1 2.1 0 1 1 0-4.2C10.9 3.8 12 8 12 8Z" />
		<path d="M12 8h3.4a2.1 2.1 0 1 0 0-4.2C13.1 3.8 12 8 12 8Z" />
	{:else if name === "fortune"}
		<path d="M8 6.5h8l1.2 12.2a2 2 0 0 1-2 2.2H8.8a2 2 0 0 1-2-2.2L8 6.5Z" />
		<path d="M9.5 6.5V3.5M12 6.5V2.5M14.5 6.5V4" />
		<path d="M9.5 11.5h5M10 15h4" />
	{:else if name === "refresh"}
		<path d="M4.5 12a7.5 7.5 0 0 1 14-3.75" />
		<path d="M18.5 4.75v3.5H15" />
		<path d="M19.5 12a7.5 7.5 0 0 1-14 3.75" />
		<path d="M5.5 19.25v-3.5H9" />
	{:else if name === "star"}
		<path d="M12 3.2l2.6 5.28 5.83.85-4.22 4.11 1 5.8L12 16.5l-5.21 2.74 1-5.8-4.22-4.11 5.83-.85L12 3.2Z" />
	{:else if name === "send"}
		<path d="M21 3 10 14" />
		<path d="m21 3-6.8 18-3.6-7.6L3 9.8 21 3Z" />
	{:else if name === "home"}
		<path d="M3.5 10.5 12 3.8l8.5 6.7" />
		<path d="M5.5 9.5V19a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V9.5" />
		<path d="M9.8 20.5V14.5h4.4v6" />
	{:else if name === "article"}
		<rect x="4.5" y="3.5" width="15" height="17" rx="2.4" />
		<path d="M8.5 8.5h7M8.5 12.2h7M8.5 15.8h4.5" />
	{:else if name === "group"}
		<circle cx="9.2" cy="8.5" r="3" />
		<path d="M3.8 18.8a5.4 5.4 0 0 1 10.8 0" />
		<circle cx="16.5" cy="9.5" r="2.2" />
		<path d="M16 14.5a4.2 4.2 0 0 1 4.2 4.3" />
	{:else if name === "user"}
		<circle cx="12" cy="8.2" r="3.5" />
		<path d="M5 19.2a7 7 0 0 1 14 0" />
	{:else if name === "info"}
		<circle cx="12" cy="12" r="8.5" />
		<path d="M12 11.2v4.8" />
		<circle cx="12" cy="8.2" r="0.9" fill="currentColor" stroke="none" />
	{:else if name === "archive"}
		<rect x="3.5" y="4.5" width="17" height="4.2" rx="1.2" />
		<path d="M5.2 8.7V18a1.8 1.8 0 0 0 1.8 1.8h10a1.8 1.8 0 0 0 1.8-1.8V8.7" />
		<path d="M9.8 12.8h4.4" />
	{:else if name === "layers"}
		<path d="M12 4 3.8 8.4 12 12.8l8.2-4.4L12 4Z" />
		<path d="M3.8 12.6 12 17l8.2-4.4" />
		<path d="M3.8 16.6 12 21l8.2-4.4" />
	{:else if name === "atom"}
		<circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
		<ellipse cx="12" cy="12" rx="8.5" ry="3.6" transform="rotate(45 12 12)" />
		<ellipse cx="12" cy="12" rx="8.5" ry="3.6" transform="rotate(-45 12 12)" />
	{:else if name === "link"}
		<path d="M10 13.5a4.2 4.2 0 0 0 6 .3l2.4-2.4a4.2 4.2 0 0 0-6-6l-1.3 1.3" />
		<path d="M14 10.5a4.2 4.2 0 0 0-6-.3L5.6 12.6a4.2 4.2 0 1 0 6 6l1.3-1.3" />
	{:else if name === "aperture"}
		<circle cx="12" cy="12" r="8.5" />
		<path d="m14.3 8 5.2 9M9.7 8h9.8M7.4 12l4.8-8.2M9.7 16 4.5 7M14.3 16H4.5M16.6 12l-4.8 8.2" />
	{:else if name === "train"}
		<rect x="5.5" y="4" width="13" height="12.5" rx="3" />
		<path d="M5.5 11h13M9 19.5l1.5-3M15 19.5l-1.5-3M7 19.5h10" />
		<circle cx="9" cy="13.8" r="0.9" fill="currentColor" stroke="none" />
		<circle cx="15" cy="13.8" r="0.9" fill="currentColor" stroke="none" />
	{:else if name === "cyclone"}
		<circle cx="12" cy="12" r="3" />
		<path d="M12 9a6.5 6.5 0 0 1 6.8-4.2" />
		<path d="M12 15a6.5 6.5 0 0 1-6.8 4.2" />
		<path d="M15 12a6.5 6.5 0 0 1-3 7.5" />
		<path d="M9 12a6.5 6.5 0 0 1 3-7.5" />
	{:else if name === "timeline"}
		<path d="M4 17 9 12l4 3.5L20 7" />
		<path d="M15.5 7H20v4.5" />
	{:else if name === "devices"}
		<rect x="3.5" y="5" width="12.5" height="9" rx="1.6" />
		<path d="M7.5 17.5h4.5M9.75 14v3.5" />
		<rect x="14.5" y="9" width="6" height="10" rx="1.3" />
	{:else if name === "bookmark"}
		<path d="M6.5 4.5h11a1 1 0 0 1 1 1v14.8l-6.5-3.8-6.5 3.8V5.5a1 1 0 0 1 1-1Z" />
	{:else if name === "film"}
		<rect x="4" y="4.5" width="16" height="15" rx="2.2" />
		<path d="M8 4.5v15M16 4.5v15M4 9.5h4M4 14.5h4M16 9.5h4M16 14.5h4" />
	{:else if name === "gamepad"}
		<rect x="3.5" y="7" width="17" height="10" rx="4.5" />
		<path d="M8.5 10v4M6.5 12h4" />
		<circle cx="15.2" cy="10.8" r="0.9" fill="currentColor" stroke="none" />
		<circle cx="17.2" cy="13.2" r="0.9" fill="currentColor" stroke="none" />
	{:else if name === "chart"}
		<path d="M4.5 19.5h15" />
		<rect x="6" y="12.5" width="3" height="7" rx="0.8" />
		<rect x="10.5" y="7.5" width="3" height="12" rx="0.8" />
		<rect x="15" y="10" width="3" height="9.5" rx="0.8" />
	{:else if name === "cloud"}
		<path d="M7 18.5h10a4 4 0 0 0 .8-7.92A5.5 5.5 0 0 0 7.2 8.7 3.8 3.8 0 0 0 7 18.5Z" />
	{:else if name === "wrench"}
		<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.1-3.1a5.4 5.4 0 0 1-7.2 7.2l-6.3 6.3a1.9 1.9 0 0 1-2.7-2.7l6.3-6.3a5.4 5.4 0 0 1 7.2-7.2l-3.4 2.8Z" />
	{/if}
</svg>