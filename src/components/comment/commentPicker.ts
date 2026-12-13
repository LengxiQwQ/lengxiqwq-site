export {};
// Waline recreates the toolbar when switching reply targets. Delegate clicks
// before Vue toggles the native panel, keeping its shortcode parser intact.
const trigger = '#waline .wl-actions button:is([title*="表情"], [title*="emoji" i])';
let active: HTMLButtonElement | null = null;
let picker: Awaited<ReturnType<typeof createPicker>> | undefined;
let generation = 0;

async function createPicker() {
	const [{ mount, unmount }, { default: CommentPicker }] = await Promise.all([
		import("svelte"), import("./CommentPicker.svelte"),
	]);
	const instance = mount(CommentPicker, { target: document.body, props: { onClose: closePicker } });
	return {
		show: instance.show,
		hide: instance.hide,
		destroy: () => void unmount(instance),
	};
}

function closePicker() {
	generation++;
	active?.setAttribute("aria-expanded", "false");
	active = null;
	picker?.hide();
}

function refresh() {
	if (active && !active.isConnected) closePicker();
	for (const button of document.querySelectorAll<HTMLButtonElement>(trigger)) {
		button.setAttribute("aria-label", "表情与贴纸");
		button.setAttribute("aria-haspopup", "dialog");
		button.setAttribute("aria-expanded", String(active === button));
	}
}

document.addEventListener("waline:rendered", refresh);
document.addEventListener("waline:cleanup", () => {
	closePicker();
	picker?.destroy();
	picker = undefined;
});
refresh();

document.addEventListener("click", async (event) => {
	if (!(event.target instanceof Element)) return;
	const button = event.target.closest<HTMLButtonElement>(trigger);
	if (!button) {
		if (active && !event.target.closest(".comment-emoji-panel")) closePicker();
		return;
	}
	event.preventDefault();
	event.stopPropagation();
	const toggleOff = active === button;
	closePicker();
	if (toggleOff) return;
	const editor = button.closest(".wl-panel")?.querySelector<HTMLTextAreaElement>("textarea.wl-editor");
	if (!editor) return;
	active = button;
	button.setAttribute("aria-expanded", "true");
	const current = generation;
	try {
		if (!picker) {
			const created = await createPicker();
			if (generation !== current || !button.isConnected) {
				created.destroy();
				return;
			}
			picker = created;
		}
		picker.show(button, editor, event.detail === 0);
	} catch (error) {
		if (generation === current) closePicker();
		console.error("[Comment picker]", error);
	}
}, true);

document.addEventListener("keydown", (event) => {
	if (active && event.key === "Escape") {
		event.preventDefault();
		active.focus({ preventScroll: true });
		closePicker();
	}
}, true);
