<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import type { DocPage } from '$lib/types';

	let { page }: { page: DocPage } = $props();

	const enhanceCodeBlocks: Attachment<HTMLElement> = (root) => {
		const cleanups: Array<() => void> = [];

		for (const pre of root.querySelectorAll('pre')) {
			if (pre.parentElement?.classList.contains('code-wrap')) continue;
			const wrap = document.createElement('div');
			wrap.className = 'code-wrap';
			pre.replaceWith(wrap);
			const button = document.createElement('button');
			button.type = 'button';
			button.className = 'copy-btn btn btn-sm preset-outlined-surface-500';
			button.textContent = 'Copy';
			const onClick = async () => {
				const text = pre.textContent ?? '';
				try {
					await navigator.clipboard.writeText(text);
					button.textContent = 'Copied';
					setTimeout(() => {
						button.textContent = 'Copy';
					}, 1200);
				} catch {
					button.textContent = 'Copy failed';
				}
			};
			button.addEventListener('click', onClick);
			cleanups.push(() => button.removeEventListener('click', onClick));
			wrap.append(button, pre);
		}

		return () => {
			for (const cleanup of cleanups) cleanup();
		};
	};
</script>

<article class="article prose prose-lg max-w-none dark:prose-invert" {@attach enhanceCodeBlocks}>
	<!-- First-party Markdown from this repository, rendered at prerender time. -->
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html page.html}
	<p class="page-meta not-prose">
		<a
			class="qa-link"
			href={`https://github.com/QAStudio-Dev/review/blob/main/${page.sourceFile}`}
			>Edit this page on GitHub</a
		>
		<a class="qa-link" href="https://qastudio.dev">QA Studio</a> <!-- pragma: allowlist secret -->
	</p>
</article>
