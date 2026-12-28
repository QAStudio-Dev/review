import { readFile } from 'node:fs/promises';
import { dirname, join, normalize, relative } from 'node:path';
import { error } from '@sveltejs/kit';
import matter from 'gray-matter';
import { marked, type Tokens } from 'marked';
import { codeToHtml } from 'shiki';
import { NAV, navBySlug, type NavItem } from '$lib/nav';
import { GITHUB_BLOB } from '$lib/site';
import type { DocPage } from '$lib/types';

const REPO_ROOT = join(process.cwd(), '..');

const FILE_TO_ROUTE = new Map(NAV.map((item) => [normalize(item.file), item.href]));
FILE_TO_ROUTE.set('README.md', '/');
FILE_TO_ROUTE.set('CONTRIBUTING.md', '/contributing');
FILE_TO_ROUTE.set('docs/release.md', `${GITHUB_BLOB}/docs/release.md`);

function repoPath(file: string): string {
	return join(REPO_ROOT, file);
}

function rewriteHref(href: string, fromFile: string): string {
	if (
		href.startsWith('http://') ||
		href.startsWith('https://') ||
		href.startsWith('mailto:') ||
		href.startsWith('#')
	) {
		return href;
	}

	const [pathPart, hash] = href.split('#');
	if (!pathPart) return href;

	const resolved = normalize(join(dirname(fromFile), pathPart)).replaceAll('\\', '/');
	if (resolved.startsWith('..')) return href;

	const mapped = FILE_TO_ROUTE.get(resolved);
	if (mapped) return hash ? `${mapped}#${hash}` : mapped;

	const github = `${GITHUB_BLOB}/${resolved}`;
	return hash ? `${github}#${hash}` : github;
}

function rewriteMarkdownLinks(markdown: string, fromFile: string): string {
	return markdown.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, text: string, href: string) => {
		return `[${text}](${rewriteHref(href.trim(), fromFile)})`;
	});
}

async function highlight(code: string, lang: string): Promise<string> {
	try {
		return await codeToHtml(code, {
			lang: lang || 'text',
			themes: { light: 'github-light', dark: 'github-dark' }
		});
	} catch {
		return `<pre><code>${code.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</code></pre>`;
	}
}

type HighlightedCode = Tokens.Code & { highlighted?: string };

function headingId(text: string): string {
	return text
		.toLowerCase()
		.replace(/<[^>]+>/g, '')
		.replace(/[^\p{L}\p{N}\s-]/gu, '')
		.trim()
		.replace(/\s+/g, '-');
}

marked.use({
	async: true,
	async walkTokens(token) {
		if (token.type !== 'code') return;
		const code = token as HighlightedCode;
		code.highlighted = await highlight(code.text, code.lang || 'text');
	},
	renderer: {
		code(token) {
			const highlighted = (token as HighlightedCode).highlighted;
			if (highlighted) return highlighted;
			const escaped = token.text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
			return `<pre><code>${escaped}</code></pre>\n`;
		},
		heading({ tokens, depth, text }) {
			const id = headingId(text);
			const body = this.parser.parseInline(tokens);
			return `<h${depth} id="${id}">${body}</h${depth}>\n`;
		}
	}
});

export async function loadDoc(item: NavItem): Promise<DocPage> {
	let raw: string;
	try {
		raw = await readFile(repoPath(item.file), 'utf8');
	} catch {
		throw error(404, `Missing docs source: ${item.file}`);
	}

	const parsed = matter(raw);
	const markdown = rewriteMarkdownLinks(parsed.content, item.file);
	const html = await marked.parse(markdown);
	const title =
		(typeof parsed.data.title === 'string' && parsed.data.title) ||
		markdown.match(/^#\s+(.+)$/m)?.[1] ||
		item.title;
	const description =
		(typeof parsed.data.description === 'string' && parsed.data.description) || item.description;

	return {
		slug: item.slug,
		href: item.href,
		title,
		description,
		html,
		markdown,
		sourceFile: item.file
	};
}

export async function loadDocBySlug(slug: string): Promise<DocPage> {
	const item = navBySlug(slug);
	if (!item || item.slug === '') throw error(404, 'Page not found');
	return loadDoc(item);
}

export async function loadSearchIndex() {
	const pages = await Promise.all(NAV.map((item) => loadDoc(item)));
	return pages.map((page) => ({
		href: page.href,
		title: page.title,
		description: page.description,
		text: page.markdown.replace(/[#*`[\]]/g, ' ').replace(/\s+/g, ' ').trim()
	}));
}

export function repoRelative(file: string): string {
	return relative(REPO_ROOT, repoPath(file));
}
