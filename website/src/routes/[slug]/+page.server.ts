import type { EntryGenerator, PageServerLoad } from './$types';
import { NAV } from '$lib/nav';
import { loadDocBySlug } from '$lib/server/docs';

export const entries: EntryGenerator = () =>
	NAV.filter((item) => item.slug !== '').map((item) => ({ slug: item.slug }));

export const load: PageServerLoad = async ({ params }) => {
	return { page: await loadDocBySlug(params.slug) };
};
