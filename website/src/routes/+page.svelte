<script lang="ts">
	import DocArticle from '$lib/DocArticle.svelte';

	let { data } = $props();
</script>

<svelte:head>
	<title>{data.page.title} · QA Studio Review</title>
	<meta name="description" content={data.page.description} />
	<link rel="canonical" href="https://review.qastudio.dev/" />
</svelte:head>

{#key data.page.href}
	<DocArticle page={data.page} />
{/key}
