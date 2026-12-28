import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),
	kit: {
		adapter: adapter(),
		paths: {
			relative: false // pragma: allowlist secret
		},
		prerender: {
			entries: ['*', '/search-index.json', '/sitemap.xml'],
			handleHttpError: 'fail',
			handleMissingId: 'fail'
		}
	}
};

export default config;
