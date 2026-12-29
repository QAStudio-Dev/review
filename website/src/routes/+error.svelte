<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
</script>

<svelte:head>
	<title>Not found · QA Studio Review</title>
</svelte:head>

<section class="article prose max-w-none dark:prose-invert">
	<h1>{page.status === 404 ? 'Page not found' : 'Something went wrong'}</h1>
	<p>{page.error?.message ?? 'The docs page could not be loaded.'}</p>
	<p><a class="qa-link" href={resolve('/')}>Back to overview</a></p>
</section>
