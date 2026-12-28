import { NAV } from '$lib/nav';
import { SITE_URL } from '$lib/site';

export const prerender = true;

export function GET() {
	const urls = NAV.map(
		(item) => `  <url><loc>${SITE_URL}${item.href === '/' ? '' : item.href}</loc></url>`
	).join('\n');

	return new Response(
		`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
		{ headers: { 'Content-Type': 'application/xml' } }
	);
}
