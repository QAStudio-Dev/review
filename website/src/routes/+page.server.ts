import { NAV } from '$lib/nav';
import { loadDoc } from '$lib/server/docs';

export async function load() {
	return { page: await loadDoc(NAV[0]) };
}
