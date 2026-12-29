<script lang="ts">
	import { resolve, asset } from '$app/paths';
	import { page } from '$app/state';
	import '../app.css';
	import '$lib/fonts/qa-facet.css';

	let { children, data } = $props();

	let menuOpen = $state(false); // pragma: allowlist secret
	let query = $state('');
	let searchIndex = $state<{ href: string; title: string; description: string; text: string }[]>(
		[]
	);

	const currentPath = $derived(page.url.pathname);
	const results = $derived.by(() => {
		const q = query.trim().toLowerCase();
		if (q.length < 2) return [];
		return searchIndex
			.filter(
				(item) =>
					item.title.toLowerCase().includes(q) ||
					item.description.toLowerCase().includes(q) ||
					item.text.toLowerCase().includes(q)
			)
			.slice(0, 8);
	});

	async function ensureIndex() {
		if (searchIndex.length > 0) return;
		const response = await fetch('/search-index.json');
		if (response.ok) searchIndex = await response.json();
	}

	function toggleMode() {
		const current =
			document.documentElement.getAttribute('data-mode') === 'dark' ? 'dark' : 'light';
		const mode = current === 'dark' ? 'light' : 'dark';
		document.documentElement.setAttribute('data-mode', mode);
		try {
			localStorage.setItem('review-docs-mode', mode);
		} catch {
			/* storage denied */
		}
	}

	function closeMenu() {
		menuOpen = false; // pragma: allowlist secret
		query = '';
	}
</script>

<svelte:head>
	<title>QA Studio Review docs</title>
</svelte:head>

<a class="skip" href="#content">Skip to content</a>

<div class="shell bg-surface-50-950 text-surface-950-50">
	<header
		class="top sticky top-0 z-50 border-b border-surface-200-800 bg-surface-50-950/85 backdrop-blur-md"
	>
		<button
			class="menu-btn btn preset-outlined-surface-500"
			type="button"
			aria-expanded={menuOpen}
			aria-controls="docs-nav"
			onclick={() => (menuOpen = !menuOpen)}
		>
			Menu
		</button>
		<a class="brand" href={resolve('/')} onclick={closeMenu} aria-label="QA Studio Review docs">
			<img
				class="wordmark-light"
				src={asset('/qa-studio-wordmark.png')}
				alt=""
				width="160"
				height="28"
			/>
			<img
				class="wordmark-dark"
				src={asset('/qa-studio-wordmark-on-dark.png')}
				alt=""
				width="160"
				height="28"
			/>
			<span aria-hidden="true">Review docs</span>
		</a>
		<div class="search">
			<label class="skip" for="docs-search">Search docs</label>
			<input
				id="docs-search"
				class="input"
				type="search"
				placeholder="Search docs"
				bind:value={query}
				onfocus={ensureIndex}
				oninput={ensureIndex}
			/>
			{#if results.length > 0}
				<div
					class="search-results card border border-surface-200-800 bg-surface-100-900"
					role="listbox"
				>
					{#each results as result (result.href)}
						<a href={resolve(result.href as `/${string}`)} onclick={closeMenu}>
							{result.title}
							<small>{result.description}</small>
						</a>
					{/each}
				</div>
			{/if}
		</div>
		<div class="top-actions">
			<button
				class="btn preset-outlined-surface-500"
				type="button"
				onclick={toggleMode}
				aria-label="Toggle color mode"
			>
				<span class="mode-light">Dark</span>
				<span class="mode-dark">Light</span>
			</button>
			<a class="btn preset-outlined-surface-500" href="https://github.com/QAStudio-Dev/review"
				>GitHub</a
			>
		</div>
	</header>

	<div class="frame">
		<aside
			id="docs-nav"
			class={['sidebar', 'border-r border-surface-200-800 bg-surface-50-950', { open: menuOpen }]}
		>
			<nav aria-label="Documentation">
				{#each data.nav as item (item.href)}
					<a
						href={resolve(item.href as `/${string}`)}
						class={currentPath === item.href ? 'preset-tonal-primary' : undefined}
						aria-current={currentPath === item.href ? 'page' : undefined}
						onclick={closeMenu}
					>
						{item.title}
					</a>
				{/each}
			</nav>
		</aside>
		<main id="content" class="main">
			{@render children()}
		</main>
	</div>

	<footer class="footer border-t border-surface-200-800 text-surface-600-400">
		<span>QA Studio Review · MIT</span>
		<span>
			<a class="qa-link" href="https://qastudio.dev">qastudio.dev</a> <!-- pragma: allowlist secret -->
			·
			<a class="qa-link" href="https://github.com/QAStudio-Dev/review/releases">Releases</a>
		</span>
	</footer>
</div>

<style>
	.mode-dark,
	.wordmark-dark {
		display: none;
	}

	:global(:root[data-mode='dark']) .mode-light {
		display: none;
	}

	:global(:root[data-mode='dark']) .mode-dark {
		display: inline;
	}

	:global(:root[data-mode='dark']) .wordmark-light {
		display: none;
	}

	:global(:root[data-mode='dark']) .wordmark-dark {
		display: inline;
	}

	.menu-btn {
		display: none;
	}

	@media (max-width: 860px) {
		.menu-btn {
			display: inline-flex;
			align-items: center;
		}
	}
</style>
