import { json } from '@sveltejs/kit';
import { loadSearchIndex } from '$lib/server/docs';

export const prerender = true;

export async function GET() {
	return json(await loadSearchIndex());
}
